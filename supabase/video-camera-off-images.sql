-- Camera-off pictures for admins and instructors (Videocall.html → Session tab → Camera-off picture). Idempotent.
-- One row per person (owner_id = the id they join classes with: admin_users.id or teachers.id). Shown in their video tile while their
-- camera is off; without a row the ACNHS logo is shown. Students show their ID photo from their application instead (no row here).
-- Private: no access with the public key. Each admin / instructor saves, replaces and removes their own picture through the admin-data
-- gateway (app-access.ts); class participants receive it from generate-livekit-token (action cameraOff), which checks the class.
-- Rollback: drop table if exists public.video_camera_off_images;

begin;

create table if not exists public.video_camera_off_images (
  owner_id text primary key check (char_length(owner_id) between 1 and 128),
  -- a data URL; the page shrinks uploads first (longest side 1280 px)
  image text not null check (image like 'data:image/%' and char_length(image) <= 1500000),
  updated_at timestamptz not null default now()
);

alter table public.video_camera_off_images enable row level security;
revoke all on public.video_camera_off_images from anon, authenticated;
grant all on public.video_camera_off_images to service_role;

commit;
