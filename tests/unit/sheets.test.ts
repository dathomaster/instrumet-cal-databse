import { describe, expect, it } from 'vitest'
import { crossheadPlan, equipmentLabel, evaluateRow, isIncomplete, overallResult, pctError, sectionsFor, speedPerMin, withinTolerance } from '@/lib/sheets'

describe('sheets for each equipment type', () => {
  it('load cell: one 20-row sheet per mode, default tension', () => {
    expect(sectionsFor('load_cell', {}, { units: 'kN' }).map((s) => [s.key, s.rows, s.units])).toEqual([['tension', 20, 'kN']])
    const both = sectionsFor('load_cell', { modes: ['tension', 'compression'] }, { units: 'lbf' })
    expect(both.map((s) => s.title)).toEqual(['Tension', 'Compression'])
    expect(both.every((s) => s.kind === 'reading' && s.appliedLabel === 'Applied' && s.readingLabel === 'Indicated')).toBe(true)
  })
  it('extensometer: one 20-row sheet (Device / Indicated) in gauge-length units', () => {
    const [s] = sectionsFor('extensometer', {}, { gauge_length_units: 'mm' })
    expect([s.key, s.rows, s.appliedLabel, s.readingLabel, s.units]).toEqual(['main', 20, 'Device', 'Indicated', 'mm'])
  })
  it('crosshead: 5-row sheets for each test × direction chosen', () => {
    const all = sectionsFor('crosshead', { tests: ['displacement', 'speed'], directions: ['up', 'down'], length_units: 'mm' }, {})
    expect(all.map((s) => s.key)).toEqual(['displacement_up', 'displacement_down', 'speed_up', 'speed_down'])
    expect(all.every((s) => s.rows === 5)).toBe(true)
    expect(all.find((s) => s.key === 'speed_up')).toMatchObject({ kind: 'speed', units: 'mm/min', lengthUnits: 'mm' })
    expect(sectionsFor('crosshead', { tests: ['speed'], directions: ['down'] }, {}).map((s) => s.key)).toEqual(['speed_down'])
  })
  it('unknown type has no sheets', () => {
    expect(sectionsFor('scale', {}, {})).toEqual([])
  })
})

describe('maths', () => {
  it('% error against the applied value', () => {
    expect(pctError(1010, 1000)).toBeCloseTo(1)
    expect(pctError(990, 1000)).toBeCloseTo(-1)
    expect(pctError(5, 0)).toBeNull() // no division by zero
    expect(pctError(null, 10)).toBeNull()
  })
  it('speed from time and distance, per minute', () => {
    expect(speedPerMin(30, 1)).toBeCloseTo(2) // 1 in in 30 s = 2 in/min
    expect(speedPerMin(0, 1)).toBeNull()
    expect(speedPerMin(null, 1)).toBeNull()
  })
  it('row evaluation: both runs and their difference', () => {
    const r = evaluateRow({ nominal: '1000', run1: '1010', run2: '1004' }, 'reading')
    expect(r.e1).toBeCloseTo(1.0)
    expect(r.e2).toBeCloseTo(0.4)
    expect(r.diff).toBeCloseTo(0.6) // = (1010 − 1004) / 1000 × 100
  })
  it('speed row: target vs measured from time/distance', () => {
    const r = evaluateRow({ nominal: '2', run1_time: '30', run1_distance: '1.01', run2_time: '30', run2_distance: '0.99' }, 'speed')
    expect(r.r1).toBeCloseTo(2.02)
    expect(r.e1).toBeCloseTo(1)
    expect(r.e2).toBeCloseTo(-1)
    expect(r.diff).toBeCloseTo(2)
  })
  it('tolerance check, including a reading exactly on the limit', () => {
    expect(withinTolerance(1.0, 1)).toBe(true)
    expect(withinTolerance(-1.0, 1)).toBe(true)
    expect(withinTolerance(pctError(10.1, 10), 1)).toBe(true) // 0.99999… or 1.00000…1 from float maths
    expect(withinTolerance(1.01, 1)).toBe(false)
    expect(withinTolerance(null, 1)).toBeNull()
  })
})

describe('completeness and overall result', () => {
  const sections = sectionsFor('load_cell', { modes: ['tension', 'compression'] }, { units: 'kN' })
  it('a line with an applied value but a missing run is incomplete; blank lines are fine', () => {
    expect(isIncomplete({ nominal: '10', run1: '10' }, 'reading')).toBe(true)
    expect(isIncomplete({ nominal: '10', run1: '10', run2: '10' }, 'reading')).toBe(false)
    expect(isIncomplete({}, 'reading')).toBe(false)
    expect(isIncomplete({ nominal: '2', run1_time: '30', run1_distance: '1', run2_time: '30' }, 'speed')).toBe(true)
  })
  it('fails if any run of any sheet is out of tolerance', () => {
    const ok = [{ section: 'tension', nominal: '10', run1: '10.05', run2: '9.95' }]
    expect(overallResult(ok, sections, 1)).toBe('pass')
    expect(overallResult([...ok, { section: 'compression', nominal: '10', run1: '10', run2: '10.2' }], sections, 1)).toBe('fail')
    expect(overallResult([], sections, 1)).toBeNull()
    // readings on a sheet that isn't part of this calibration are ignored
    expect(overallResult([{ section: 'speed_up', nominal: '10', run1: '99', run2: '99' }], sections, 1)).toBeNull()
  })
})

describe('equipmentLabel', () => {
  it('uses type, model (or description) and SN', () => {
    expect(equipmentLabel({ equipment_type: 'load_cell', model: '2580-50kN', serial_number: 'LC-1' })).toBe('Load cell · 2580-50kN · SN LC-1')
    expect(equipmentLabel({ equipment_type: 'crosshead', model: '5967', description: 'Frame #2' })).toBe('Crosshead · Frame #2')
  })
})

describe('crosshead per-test directions', () => {
  it('runs each test in its own directions', () => {
    const keys = sectionsFor('crosshead', { crosshead: { speed: ['up', 'down'], displacement: ['up'] } }, {}).map((s) => s.key)
    expect(keys).toEqual(['displacement_up', 'speed_up', 'speed_down'])
  })
  it('can leave a test out', () => {
    expect(sectionsFor('crosshead', { crosshead: { speed: [], displacement: ['down'] } }, {}).map((s) => s.key)).toEqual(['displacement_down'])
  })
  it('still reads the older tests × directions format', () => {
    expect(crossheadPlan({ tests: ['speed', 'displacement'], directions: ['down'] })).toEqual({ displacement: ['down'], speed: ['down'] })
  })
})

describe('crosshead units', () => {
  it('speed can use different units from displacement', () => {
    const secs = sectionsFor('crosshead', { crosshead: { speed: ['up'], displacement: ['up'] }, length_units: 'in', speed_units: 'mm' }, {})
    expect(secs.find((s) => s.key === 'displacement_up')?.units).toBe('in')
    expect(secs.find((s) => s.key === 'speed_up')?.units).toBe('mm/min')
  })
  it('speed follows displacement units when not set', () => {
    const secs = sectionsFor('crosshead', { crosshead: { speed: ['up'], displacement: [] }, length_units: 'mm' }, {})
    expect(secs[0].units).toBe('mm/min')
  })
})

describe('load cell setup carry-over', () => {
  it('carries verified capacity, range, resolution and method from last time', async () => {
    const { carrySetup } = await import('../../src/renderer/src/lib/sheets')
    const last = { modes: ['tension'] as ('tension' | 'compression')[], verified_capacity: '150', range: 'customer_requested' as const, resolution: '0.0075', method: 'stf' as const }
    expect(carrySetup({ modes: ['compression'] }, last)).toEqual({ modes: ['compression'], verified_capacity: '150', range: 'customer_requested', resolution: '0.0075', method: 'stf' })
  })
  it('keeps values already set', async () => {
    const { carrySetup } = await import('../../src/renderer/src/lib/sheets')
    expect(carrySetup({ resolution: '0.01' }, { resolution: '0.0075' }).resolution).toBe('0.01')
  })
  it('lowest verified force is 200 x resolution', async () => {
    const { lowestVerifiedForce } = await import('../../src/renderer/src/lib/sheets')
    expect(lowestVerifiedForce('0.0075')).toBeCloseTo(1.5)
    expect(lowestVerifiedForce('')).toBeNull()
    expect(lowestVerifiedForce('abc')).toBeNull()
  })
})

describe('resolution warning', () => {
  it('warns when the lowest verified force is above the capacity', async () => {
    const { resolutionWarning } = await import('../../src/renderer/src/lib/sheets')
    expect(resolutionWarning('5', '50')).toMatch(/above the full capacity/)
    expect(resolutionWarning('0.5', '150', '50')).toMatch(/above the verified capacity/)
  })
  it('is quiet for a sensible resolution or missing values', async () => {
    const { resolutionWarning } = await import('../../src/renderer/src/lib/sheets')
    expect(resolutionWarning('0.0075', '150')).toBeNull()
    expect(resolutionWarning('', '150')).toBeNull()
    expect(resolutionWarning('0.01', null)).toBeNull()
  })
})
