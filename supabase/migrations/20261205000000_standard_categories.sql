-- Reference standards are grouped by what they calibrate. A calibration uses
-- every standard in its equipment type's group (no per-calibration ticking).
-- Additive change: older app versions simply ignore the new column.
alter table public.reference_standards
  add column if not exists category text
  check (category in ('load_cell', 'extensometer', 'crosshead'));

create index if not exists reference_standards_org_category_idx
  on public.reference_standards (org_id, category);
