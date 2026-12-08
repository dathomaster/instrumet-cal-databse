-- Technician profile photo (small JPEG data URL, resized in the app to 256x256).
-- Shown next to "Calibrated by" on certificates and service reports.
alter table public.org_members add column if not exists photo text;
alter table public.org_members drop constraint if exists org_members_photo_size;
alter table public.org_members add constraint org_members_photo_size
  check (photo is null or (photo like 'data:image/jpeg;base64,%' and length(photo) <= 150000));
