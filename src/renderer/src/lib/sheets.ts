/**
 * Calibration sheets: which tables a calibration has, and the maths on them.
 * Pure functions (no database / React) so they are unit-tested
 * (tests/unit/sheets.test.ts) and shared by the editor, certificate and CSV.
 */
import { num } from './format'

export type EquipmentType = 'load_cell' | 'extensometer' | 'crosshead'

export const EQUIPMENT_TYPES: { value: EquipmentType; label: string }[] = [
  { value: 'load_cell', label: 'Load cell' },
  { value: 'extensometer', label: 'Extensometer' },
  { value: 'crosshead', label: 'Crosshead' }
]
export const LOAD_UNITS = ['lbf', 'klbf', 'N', 'kN', 'kgf'] as const
export const LENGTH_UNITS = ['in', 'mm'] as const
export const DEFAULT_TOLERANCE_PCT = 1.0

export function typeLabel(t: string | null | undefined): string {
  return EQUIPMENT_TYPES.find((x) => x.value === t)?.label ?? 'Equipment'
}

/** Options chosen when a calibration is started (stored as JSON on the calibration). */
export type Dir = 'up' | 'down'

export interface CalConfig {
  modes?: ('tension' | 'compression')[] // load cell
  /** Crosshead: directions per test, e.g. speed up & down, displacement up only. */
  crosshead?: { displacement?: Dir[]; speed?: Dir[] }
  /** Older crosshead format (every test in every direction); still read, and written for older app versions. */
  tests?: ('displacement' | 'speed')[]
  directions?: Dir[]
  length_units?: 'in' | 'mm' // crosshead: displacement in these units
  speed_units?: 'in' | 'mm' // crosshead: speed in these units per minute (defaults to length_units)
  /** Load cell: highest force verified (blank = full capacity) and why. */
  verified_capacity?: string
  range?: 'full_scale' | 'customer_requested'
  /** Load cell: indicator resolution, in the load cell's units. */
  resolution?: string
  /** Load cell: follow the force or set the force. */
  method?: 'ftf' | 'stf'
}

/** Setup that carries over from one calibration of the same equipment to the next. */
export const CARRIED_SETUP = ['speed_units', 'verified_capacity', 'range', 'resolution', 'method'] as const

export function carrySetup(config: CalConfig, from: CalConfig): CalConfig {
  const out: CalConfig = { ...config }
  for (const k of CARRIED_SETUP) if (out[k] === undefined && from[k] !== undefined) (out as Record<string, unknown>)[k] = from[k]
  return out
}

/** Conditions that must be filled in before a calibration can be completed. */
export function missingSetup(type: string | null | undefined, condition: string | null | undefined, config: CalConfig): ('condition' | 'resolution')[] {
  const out: ('condition' | 'resolution')[] = []
  if (!condition) out.push('condition')
  if (type === 'load_cell' && !config.resolution?.trim()) out.push('resolution')
  return out
}

/** Warns when the resolution can't be right: the lowest verified force it gives
 *  (200 x resolution) is above the force being verified. Null when it looks fine. */
export function resolutionWarning(resolution: string | undefined, capacity: string | null | undefined, verifiedCapacity?: string): string | null {
  const lvf = lowestVerifiedForce(resolution)
  const top = Number(verifiedCapacity || capacity)
  if (lvf === null || !(top > 0) || lvf <= top) return null
  return `Lowest verified force (${fmtNum(lvf, 4)}) is above the ${verifiedCapacity ? 'verified' : 'full'} capacity (${fmtNum(top, 4)}). Check the resolution.`
}

/** ASTM E4 lowest verified force: 200 x the resolution. Null if no valid resolution. */
export function lowestVerifiedForce(resolution: string | undefined): number | null {
  const r = Number(resolution)
  return resolution && Number.isFinite(r) && r > 0 ? 200 * r : null
}

/** Which directions each crosshead test runs in, from either config format. */
export function crossheadPlan(config: CalConfig): { displacement: Dir[]; speed: Dir[] } {
  if (config.crosshead) return { displacement: config.crosshead.displacement ?? [], speed: config.crosshead.speed ?? [] }
  const tests = config.tests?.length ? config.tests : ['displacement']
  const dirs = config.directions?.length ? config.directions : (['up'] as Dir[])
  return { displacement: tests.includes('displacement') ? dirs : [], speed: tests.includes('speed') ? dirs : [] }
}

export function parseConfig(json: string | null | undefined): CalConfig {
  try {
    return json ? (JSON.parse(json) as CalConfig) : {}
  } catch {
    return {}
  }
}

/** A "reading" sheet compares a reading against an applied value; a "speed"
 *  sheet derives the actual speed from time and distance. */
export type SheetKind = 'reading' | 'speed'

export interface SectionDef {
  key: string // stored in calibration_points.section
  title: string
  kind: SheetKind
  rows: number
  appliedLabel: string
  readingLabel: string
  units: string // units of the applied/reading values (speed sheets: units/min)
  lengthUnits?: string // speed sheets: distance units
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** The sheets a calibration has, from its equipment type and chosen options. */
export function sectionsFor(
  type: string | null | undefined,
  config: CalConfig,
  equipment: { units?: string | null; gauge_length_units?: string | null }
): SectionDef[] {
  if (type === 'load_cell') {
    const units = equipment.units || ''
    return (config.modes?.length ? config.modes : ['tension']).map((m) => ({
      key: m,
      title: cap(m),
      kind: 'reading' as const,
      rows: 20,
      appliedLabel: 'Applied',
      readingLabel: 'Indicated',
      units
    }))
  }
  if (type === 'extensometer') {
    return [{ key: 'main', title: 'Extensometer', kind: 'reading', rows: 20, appliedLabel: 'Device', readingLabel: 'Indicated', units: equipment.gauge_length_units || '' }]
  }
  if (type === 'crosshead') {
    const lu = config.length_units || 'in'
    const plan = crossheadPlan(config)
    const order: Dir[] = ['up', 'down']
    const out: SectionDef[] = []
    for (const d of order.filter((x) => plan.displacement.includes(x))) {
      out.push({ key: `displacement_${d}`, title: `Displacement · ${cap(d)}`, kind: 'reading', rows: 5, appliedLabel: 'Applied displacement', readingLabel: 'Actual displacement', units: lu })
    }
    for (const d of order.filter((x) => plan.speed.includes(x))) {
      out.push({ key: `speed_${d}`, title: `Speed · ${cap(d)}`, kind: 'speed', rows: 5, appliedLabel: 'Target speed', readingLabel: 'Speed', units: `${config.speed_units || lu}/min`, lengthUnits: config.speed_units || lu })
    }
    return out
  }
  return []
}

/** The stored values of one sheet line (all optional text from SQLite). */
export interface RowValues {
  nominal?: string | number | null
  run1?: string | number | null
  run2?: string | number | null
  run1_time?: string | number | null
  run1_distance?: string | number | null
  run2_time?: string | number | null
  run2_distance?: string | number | null
}

/** % error of a reading against the applied/target value. */
export function pctError(reading: number | null, applied: number | null): number | null {
  if (reading === null || applied === null || applied === 0) return null
  return ((reading - applied) / applied) * 100
}

/** Crosshead speed from a timed move: distance ÷ time (seconds), per minute. */
export function speedPerMin(timeSec: number | null, distance: number | null): number | null {
  if (timeSec === null || distance === null || timeSec <= 0) return null
  return (distance / timeSec) * 60
}

export interface RowResult {
  applied: number | null
  r1: number | null // reading (or calculated speed) for run 1
  r2: number | null
  e1: number | null // % error run 1
  e2: number | null
  diff: number | null // run 1 % error − run 2 % error  (= (r1 − r2) ÷ applied × 100)
}

export function evaluateRow(row: RowValues, kind: SheetKind): RowResult {
  const applied = num(row.nominal)
  const r1 = kind === 'speed' ? speedPerMin(num(row.run1_time), num(row.run1_distance)) : num(row.run1)
  const r2 = kind === 'speed' ? speedPerMin(num(row.run2_time), num(row.run2_distance)) : num(row.run2)
  const e1 = pctError(r1, applied)
  const e2 = pctError(r2, applied)
  return { applied, r1, r2, e1, e2, diff: e1 !== null && e2 !== null ? e1 - e2 : null }
}

/** Within tolerance? Tiny epsilon so a reading exactly on the limit isn't failed by float noise. */
export function withinTolerance(err: number | null, tolPct: number): boolean | null {
  if (err === null) return null
  return Math.abs(err) <= Math.abs(tolPct) + 1e-9
}

/** A line has an applied value but a run is missing (warn before completing). */
export function isIncomplete(row: RowValues, kind: SheetKind): boolean {
  if (num(row.nominal) === null) return false
  if (kind === 'speed') return [row.run1_time, row.run1_distance, row.run2_time, row.run2_distance].some((v) => num(v) === null)
  return num(row.run1) === null || num(row.run2) === null
}

/** Overall result: fail if any run of any line is out of tolerance. */
export function overallResult(
  rows: readonly (RowValues & { section?: string | null })[],
  sections: readonly SectionDef[],
  tolPct: number
): 'pass' | 'fail' | null {
  let any = false
  for (const s of sections) {
    for (const r of rows.filter((x) => (x.section ?? 'main') === s.key)) {
      const { e1, e2 } = evaluateRow(r, s.kind)
      for (const e of [e1, e2]) {
        const ok = withinTolerance(e, tolPct)
        if (ok === null) continue
        any = true
        if (!ok) return 'fail'
      }
    }
  }
  return any ? 'pass' : null
}

/** "1.234" style formatting for computed values; '' when missing. */
export function fmtNum(v: number | null, digits = 3): string {
  if (v === null || !Number.isFinite(v)) return ''
  return String(+v.toFixed(digits))
}
export function fmtPct(v: number | null): string {
  return v === null || !Number.isFinite(v) ? '' : v.toFixed(2)
}

/** Short human name for a piece of equipment, e.g. "Load cell · 2580-50kN · SN LC-1". */
export function equipmentLabel(e: { equipment_type?: string | null; model?: string | null; serial_number?: string | null; description?: string | null } | null | undefined): string {
  if (!e) return ''
  const parts = [typeLabel(e.equipment_type), e.description || e.model, e.serial_number && `SN ${e.serial_number}`]
  return parts.filter(Boolean).join(' · ')
}

/** Reference standard groups: a calibration uses every standard in its equipment type's group. */
export const STANDARD_CATEGORIES: { value: string; label: string }[] = [
  { value: 'load_cell', label: 'Load cell' },
  { value: 'extensometer', label: 'Extensometer' },
  { value: 'crosshead', label: 'Speed & displacement' }
]
export const standardCategoryLabel = (c: string | null | undefined) => STANDARD_CATEGORIES.find((x) => x.value === c)?.label ?? 'Not set'

/** Every calibration is done to this procedure (printed on the certificate and CSV). */
export const PROCEDURE = 'ASTM E4'

/** Condition of the equipment as found, recorded on each calibration. */
export const EQUIPMENT_CONDITIONS = [
  { value: 'good', label: 'Good' },
  { value: 'fair', label: 'Fair' },
  { value: 'poor', label: 'Poor' },
  { value: 'needs_repair', label: 'In Need of Repair' }
] as const

export function conditionLabel(v: string | null | undefined): string {
  return EQUIPMENT_CONDITIONS.find((c) => c.value === v)?.label ?? '—'
}

/** Plain-English summary of a calibration setup, e.g. "Speed & displacement · Up & down · in". */
export function describeSetup(type: string | null | undefined, c: CalConfig): string {
  const both = (xs: string[] | undefined) => (xs ?? []).map((x) => x[0].toUpperCase() + x.slice(1)).join(' & ')
  if (type === 'load_cell') return both(c.modes)
  if (type === 'crosshead') {
    const p = crossheadPlan(c)
    const part = (name: string, d: Dir[]) => (d.length ? `${name} ${d.join(' & ')}` : '')
    return [part('Speed', p.speed), part('Displacement', p.displacement), c.length_units].filter(Boolean).join(' · ')
  }
  return ''
}

type Eq = {
  equipment_type?: string | null; model?: string | null; serial_number?: string | null; capacity?: string | null; units?: string | null
  indicator_model?: string | null; indicator_serial?: string | null; gauge_length?: string | null; gauge_length_units?: string | null
}
export type DetailRow = [string, string | null | undefined]

/** Equipment details in the order of the paper certificate:
 *  machine & indicating device, then the device (locked, from the equipment record),
 *  then what was set for this calibration, then direction & method.
 *  Condition goes between `setup` and `procedure`. */
export function equipmentDetails(eq: Eq, frame: Eq | null | undefined, cfg: CalConfig, tol: number):
  { identity: DetailRow[][]; setup: DetailRow[]; procedure: DetailRow[] } {
  const dirs = (d: string[]) => d.length ? d.map((x, i) => i ? x : x[0].toUpperCase() + x.slice(1)).join(' & ') : 'Off'
  const tolerance: DetailRow = ['Tolerance', `± ${tol}%`]
  const machine = (m: Eq | null | undefined): DetailRow[] => m
    ? [['Machine make / model', m.model], ['Machine SN', m.serial_number], ['Indicating device', m.indicator_model], ['Indicating device SN', m.indicator_serial]]
    : []
  if (eq.equipment_type === 'crosshead') {
    const plan = crossheadPlan(cfg)
    const lu = cfg.length_units || 'in'
    return {
      identity: [machine(eq)],
      setup: [['Speed', dirs(plan.speed)], ['Displacement', dirs(plan.displacement)], ['Displacement units', lu], ['Speed units', `${cfg.speed_units || lu}/min`], tolerance],
      procedure: []
    }
  }
  if (eq.equipment_type === 'load_cell') {
    const units = eq.units ?? ''
    const cap = Number(eq.capacity)
    const res = Number(cfg.resolution)
    const pctFs = cfg.resolution && cap > 0 && res > 0 ? ` (${fmtNum((res / cap) * 100, 4)}% FS)` : ''
    const lvf = lowestVerifiedForce(cfg.resolution)
    return {
      identity: [machine(frame), [['Load cell model', eq.model], ['Load cell SN', eq.serial_number], ['Fullscale capacity', eq.capacity ? `${eq.capacity} ${units}` : null]]],
      setup: [
        ['Verified capacity', `${cfg.verified_capacity || eq.capacity || '—'} ${units}`],
        ['Range', cfg.range === 'customer_requested' ? 'Customer requested' : 'Full scale'],
        ['Resolution', cfg.resolution ? `${cfg.resolution} ${units}${pctFs}` : null],
        ['Lowest verified force', lvf !== null ? `${fmtNum(lvf, 4)} ${units}` : null],
        tolerance
      ],
      procedure: [['Direction(s) verified', describeSetup(eq.equipment_type, cfg) || null], ['Load units', eq.units], ['Method', cfg.method === 'stf' ? 'Set the force' : 'Follow the force']]
    }
  }
  const tests = describeSetup(eq.equipment_type, cfg)
  return {
    identity: [[['Model', eq.model], ['SN', eq.serial_number], ['Gauge length', eq.gauge_length ? `${eq.gauge_length} ${eq.gauge_length_units ?? ''}` : null]]],
    setup: [...(tests ? [['Tests', tests] as DetailRow] : []), tolerance],
    procedure: []
  }
}
