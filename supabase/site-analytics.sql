-- Website visit counter behind admin-analytics.html (Edge Function: site-analytics). Safe to run again.
-- No names, IP addresses or cookies are stored. "visitor" is a code made from the IP address, the browser and a random daily salt; the
-- salt is deleted the next day, so a person cannot be recognised from one day to the next.

create table if not exists public.site_visits (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  day date not null default (now() at time zone 'Asia/Yerevan')::date,
  visitor text not null,
  kind text not null check (kind in ('view', 'contact')),
  page text not null,            -- path of the page, without query or .html
  detail text,                   -- contact only: call | whatsapp | email | form
  source text,                   -- first page of a visit only: where the visitor came from
  country text,                  -- ISO code
  device text                    -- phone | tablet | computer
);
create index if not exists site_visits_day_idx on public.site_visits (day);
create index if not exists site_visits_visitor_idx on public.site_visits (day, visitor);

create table if not exists public.site_visit_salts (
  day date primary key,
  salt text not null default encode(extensions.gen_random_bytes(32), 'hex')
);

alter table public.site_visits enable row level security;
alter table public.site_visit_salts enable row level security;
revoke all on public.site_visits, public.site_visit_salts from anon, authenticated;

-- Today's salt. The first call of a day removes the older salts and visits older than 25 months.
create or replace function public.site_visit_salt() returns text
language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Yerevan')::date;
  s text;
begin
  select salt into s from public.site_visit_salts where day = today;
  if s is null then
    insert into public.site_visit_salts (day) values (today) on conflict (day) do nothing;
    delete from public.site_visit_salts where day < today;
    delete from public.site_visits where day < today - interval '25 months';
    select salt into s from public.site_visit_salts where day = today;
  end if;
  return s;
end $$;

-- Adds one line. A reload within 10 seconds is not counted again, and one visitor adds at most 300 lines a day.
create or replace function public.site_visit_add(p_visitor text, p_kind text, p_page text, p_detail text, p_source text, p_country text, p_device text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Yerevan')::date;
begin
  if exists (select 1 from public.site_visits v where v.day = today and v.visitor = p_visitor and v.kind = p_kind and v.page = p_page
             and v.detail is not distinct from p_detail and v.at > now() - interval '10 seconds')
     or (select count(*) from public.site_visits v where v.day = today and v.visitor = p_visitor) >= 300 then
    return;
  end if;
  insert into public.site_visits (day, visitor, kind, page, detail, source, country, device)
  values (today, p_visitor, p_kind, p_page, p_detail, p_source, p_country, p_device);
end $$;

-- Totals of a period. "visitors" counts a person once per day.
create or replace function public.site_totals(p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'visitors', count(distinct (day, visitor)) filter (where kind = 'view'),
    'views', count(*) filter (where kind = 'view'),
    'contacts', count(*) filter (where kind = 'contact'),
    'opened', count(distinct (day, visitor)) filter (where kind = 'view' and page = '/admission-form'),
    'applications', (select count(*) from public.applications a
                     where (a.submission_date at time zone 'Asia/Yerevan')::date between p_from and p_to),
    'waiting', (select count(*) from public.registrations r
                where (r.registration_date at time zone 'Asia/Yerevan')::date between p_from and p_to))
  from public.site_visits where day between p_from and p_to
$$;

create or replace function public.site_report(p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = '' as $$
  with v as (
    select *, extract(hour from at at time zone 'Asia/Yerevan')::int as hour from public.site_visits where day between p_from and p_to
  ), person as (   -- one line per visitor and day
    select day, visitor,
      coalesce((array_agg(source order by at) filter (where source is not null))[1], 'direct') as source,
      coalesce((array_agg(country order by at) filter (where country is not null))[1], '') as country,
      coalesce((array_agg(device order by at) filter (where device is not null))[1], '') as device
    from v where kind = 'view' group by day, visitor
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'since', (select min(day) from public.site_visits),
    'now', public.site_totals(p_from, p_to),
    'before', public.site_totals(p_from - (p_to - p_from + 1), p_from - 1),
    'days', case when p_from = p_to then
      (select jsonb_agg(jsonb_build_object('hour', h, 'visitors', (select count(distinct visitor) from v where kind = 'view' and hour = h),
        'views', (select count(*) from v where kind = 'view' and hour = h),
        'applications', (select count(*) from public.applications a where (a.submission_date at time zone 'Asia/Yerevan')::date = p_from
                         and extract(hour from a.submission_date at time zone 'Asia/Yerevan') = h)) order by h)
       from generate_series(0, 23) h)
    else
      (select jsonb_agg(jsonb_build_object('day', d.day, 'visitors', coalesce(x.visitors, 0), 'views', coalesce(x.views, 0),
        'applications', coalesce(y.n, 0)) order by d.day)
       from (select g::date as day from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g) d
       left join (select day, count(distinct visitor) visitors, count(*) views from v where kind = 'view' group by day) x using (day)
       left join (select (submission_date at time zone 'Asia/Yerevan')::date as day, count(*) n from public.applications group by 1) y using (day))
    end,
    'pages', (select coalesce(jsonb_agg(p), '[]') from (select page, count(distinct (day, visitor)) visitors, count(*) views from v
              where kind = 'view' group by page order by 2 desc, 3 desc, 1 limit 60) p),
    'sources', (select coalesce(jsonb_agg(p), '[]') from (select source as name, count(*) visitors from person group by 1 order by 2 desc, 1 limit 30) p),
    'countries', (select coalesce(jsonb_agg(p), '[]') from (select country as name, count(*) visitors from person group by 1 order by 2 desc, 1 limit 60) p),
    'devices', (select coalesce(jsonb_agg(p), '[]') from (select device as name, count(*) visitors from person group by 1 order by 2 desc, 1) p),
    'contacts', (select coalesce(jsonb_agg(p), '[]') from (select detail as name, count(*) clicks from v where kind = 'contact' group by 1 order by 2 desc, 1) p),
    'college', jsonb_build_object(
      'applications', (select coalesce(jsonb_object_agg(s, n), '{}') from (select upper(coalesce(nullif(trim(status), ''), 'SUBMITTED')) s, count(*) n from public.applications group by 1) q),
      'waiting', (select count(*) from public.registrations where status = 'pending'),
      'students', (select count(*) from public.students where enrollment_status = 'active')))
$$;

-- Only the Edge Function (service role) may call these
revoke all on function public.site_visit_salt(), public.site_visit_add(text, text, text, text, text, text, text),
  public.site_totals(date, date), public.site_report(date, date) from public, anon, authenticated;
grant execute on function public.site_visit_salt(), public.site_visit_add(text, text, text, text, text, text, text),
  public.site_totals(date, date), public.site_report(date, date) to service_role;
