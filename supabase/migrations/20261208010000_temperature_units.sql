-- Temperature units chosen per calibration: 'C' (default when null) or 'F'.
alter table public.calibrations add column if not exists temperature_units text;
alter table public.calibrations drop constraint if exists calibrations_temperature_units_check;
alter table public.calibrations add constraint calibrations_temperature_units_check
  check (temperature_units is null or temperature_units in ('C','F'));

-- Existing calibrations were entered in °C; new ones default to °F.
update public.calibrations set temperature_units = 'C' where temperature_units is null;
alter table public.calibrations alter column temperature_units set default 'F';
