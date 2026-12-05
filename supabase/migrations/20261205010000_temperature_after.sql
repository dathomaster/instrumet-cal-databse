-- Temperature is recorded before and after each calibration (humidity is no
-- longer recorded; the old humidity_pct column is kept so older app versions
-- and existing records keep working). Additive change.
alter table public.calibrations
  add column if not exists temperature_after_c numeric;
