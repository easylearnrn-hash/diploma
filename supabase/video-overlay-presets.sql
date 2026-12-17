-- Saved video overlays (Videocall.html → Set Overlay → Saved overlays). Idempotent.
-- One row per instructor overlay (name banner, logo, positions) so whoever hosts a class can pick it again on any computer.
-- Private: no access with the public key; admins and teachers use it through the admin-data gateway (app-access.ts).
-- Rollback: drop table if exists public.video_overlay_presets;

begin;

create table if not exists public.video_overlay_presets (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  title text not null default '' check (char_length(title) <= 60),
  subtitle text not null default '' check (char_length(subtitle) <= 70),
  title_align text not null default 'left' check (title_align in ('left', 'center', 'right')),
  -- null = no logo, 'acnhs-seal' = the built-in seal, otherwise a small image as a data URL (the page shrinks uploads first)
  logo text check (logo is null or logo = 'acnhs-seal' or (logo like 'data:image/%' and char_length(logo) <= 1500000)),
  logo_scale real not null default 18 check (logo_scale between 5 and 60),
  logo_x real not null default 97 check (logo_x between 0 and 100),
  logo_y real not null default 5 check (logo_y between 0 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.video_overlay_presets enable row level security;
revoke all on public.video_overlay_presets from anon, authenticated;
grant all on public.video_overlay_presets to service_role;

commit;
