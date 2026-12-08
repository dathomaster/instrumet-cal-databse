-- Condition of the equipment as found, recorded on each calibration.
alter table public.calibrations add column if not exists equipment_condition text;
alter table public.calibrations drop constraint if exists calibrations_equipment_condition_check;
alter table public.calibrations add constraint calibrations_equipment_condition_check
  check (equipment_condition is null or equipment_condition in ('good','fair','poor','needs_repair'));
