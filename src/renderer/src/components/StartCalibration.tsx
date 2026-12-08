import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, History, Plus } from 'lucide-react'
import { useRows } from '@/lib/useRows'
import { useAuth } from '@/lib/auth'
import { useMe } from '@/lib/hooks'
import { changeCalibrationSetup, hasReadings, startCalibration } from '@/lib/calibrationActions'
import { crossheadPlan, equipmentLabel, parseConfig, sectionsFor, type CalConfig, type Dir, type RowValues } from '@/lib/sheets'
import { fmtDate } from '@/lib/format'
import type { Equipment } from '@/powersync/AppSchema'
import { EquipmentForm } from './forms'
import { Segmented } from './Segmented'
import { Button, Field, Modal, Select } from './ui'
import { EquipmentArt } from '@/components/EquipmentArt'

type Eq = Equipment & { id: string }
type Both<A extends string, B extends string> = A | B | 'both'
type DirChoice = 'off' | Both<'up', 'down'>
const toDirs = (c: DirChoice): Dir[] => (c === 'off' ? [] : c === 'both' ? ['up', 'down'] : [c])
const toChoice = (d: Dir[]): DirChoice => (d.length === 0 ? 'off' : d.length > 1 ? 'both' : d[0])

const DIR_OPTIONS: { value: DirChoice; label: string }[] = [{ value: 'off', label: 'Off' }, { value: 'up', label: 'Up' }, { value: 'down', label: 'Down' }, { value: 'both', label: 'Both' }]

/** The stored setup for the choices made on screen. */
function buildConfig(type: string | null | undefined, mode: Both<'tension', 'compression'>, disp: DirChoice, speed: DirChoice, lu: 'in' | 'mm'): CalConfig {
  return type === 'load_cell' ? { modes: mode === 'both' ? ['tension', 'compression'] : [mode] }
    : type === 'crosshead' ? {
        crosshead: { displacement: toDirs(disp), speed: toDirs(speed) },
        // older app versions read these (every test × every direction)
        tests: [...(disp !== 'off' ? ['displacement' as const] : []), ...(speed !== 'off' ? ['speed' as const] : [])],
        directions: [...new Set([...toDirs(disp), ...toDirs(speed)])],
        length_units: lu
      }
    : {}
}

/** Change a draft calibration's directions/tests. Free while a sheet is empty;
 *  a big warning when the change would delete sheets that already have readings. */
export function ChangeSetupModal({ open, onClose, calId, config: current, eq, points }: {
  open: boolean; onClose: () => void; calId: string; config: string | null
  eq: Eq; points: readonly (RowValues & { section: string | null })[]
}) {
  const [mode, setMode] = useState<Both<'tension', 'compression'>>('tension')
  const [disp, setDisp] = useState<DirChoice>('both')
  const [speed, setSpeed] = useState<DirChoice>('both')
  const [lu, setLu] = useState<'in' | 'mm'>('in')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    const c = parseConfig(current)
    setMode(c.modes?.length ? (c.modes.length > 1 ? 'both' : c.modes[0]) : 'tension')
    const plan = crossheadPlan(c)
    setDisp(toChoice(plan.displacement)); setSpeed(toChoice(plan.speed))
    setLu(c.length_units ?? 'in'); setError(null)
  }, [open, current])

  const next = buildConfig(eq.equipment_type, mode, disp, speed, lu)
  const before = sectionsFor(eq.equipment_type, parseConfig(current), eq)
  const after = sectionsFor(eq.equipment_type, next, eq)
  const afterKeys = new Set(after.map((x) => x.key))
  const removed = before.filter((x) => !afterKeys.has(x.key))
  const losing = removed.map((x) => ({ sec: x, n: points.filter((p) => p.section === x.key && hasReadings(p)).length })).filter((x) => x.n > 0)
  const added = after.filter((x) => !before.some((b) => b.key === x.key))
  const changed = JSON.stringify(next) !== JSON.stringify(buildConfig(eq.equipment_type, ...fromConfig(current)))

  async function save() {
    setBusy(true)
    try { await changeCalibrationSetup(calId, next); onClose() }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not change the setup.') }
    finally { setBusy(false) }
  }

  return (
    <Modal open={open} onClose={onClose} title="Change setup"
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button onClick={save} disabled={busy || !changed || after.length === 0}
          className={losing.length ? 'bg-red-600 hover:bg-red-700' : undefined}>
          {losing.length ? 'Delete readings and change' : 'Change setup'}
        </Button>
      </>}>
      <div className="space-y-5">
        {eq.equipment_type === 'load_cell' && (
          <Segmented label="Direction" value={mode} onChange={setMode} options={[{ value: 'tension', label: 'Tension' }, { value: 'compression', label: 'Compression' }, { value: 'both', label: 'Both' }]} />
        )}
        {eq.equipment_type === 'crosshead' && (
          <div className="flex flex-wrap gap-5">
            <Segmented label="Speed" value={speed} onChange={setSpeed} options={DIR_OPTIONS} />
            <Segmented label="Displacement" value={disp} onChange={setDisp} options={DIR_OPTIONS} />
          </div>
        )}
        {changed && after.length > 0 && (
          <ul className="space-y-1 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
            {added.length > 0 && <li>Adds {added.map((x) => x.title).join(', ')}</li>}
            {removed.length > 0 && <li>Removes {removed.map((x) => x.title).join(', ')}</li>}
            {!added.length && !removed.length && <li>Same sheets; only the units change.</li>}
          </ul>
        )}
        {losing.length > 0 && (
          <div className="flex gap-3 rounded-lg border-2 border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
            <AlertTriangle size={20} className="mt-0.5 shrink-0 text-red-600" />
            <div>
              <div className="font-semibold">This deletes readings you already entered</div>
              <div className="mt-0.5">{losing.map((x) => `${x.sec.title} (${x.n} line${x.n === 1 ? '' : 's'})`).join(', ')}. This can’t be undone.</div>
            </div>
          </div>
        )}
        {after.length === 0 && <p className="text-sm text-red-700">Pick at least one test.</p>}
        {error && <p className="text-sm text-red-700">{error}</p>}
      </div>
    </Modal>
  )
}

/** The on-screen choices for a stored setup. */
function fromConfig(raw: string | null): [Both<'tension', 'compression'>, DirChoice, DirChoice, 'in' | 'mm'] {
  const c = parseConfig(raw)
  const plan = crossheadPlan(c)
  return [c.modes?.length ? (c.modes.length > 1 ? 'both' : c.modes[0]) : 'tension', toChoice(plan.displacement), toChoice(plan.speed), c.length_units ?? 'in']
}

/** Choose the equipment (or add it) and the type-specific options, then start. */
export function StartCalibrationModal({ open, onClose, visitId, customerId, preselect }: { open: boolean; onClose: () => void; visitId: string; customerId: string; preselect?: string }) {
  const { user } = useAuth()
  const { me } = useMe()
  const nav = useNavigate()
  const [eqId, setEqId] = useState('')
  const [adding, setAdding] = useState(false)
  const [mode, setMode] = useState<Both<'tension', 'compression'>>('tension')
  const [disp, setDisp] = useState<DirChoice>('both')
  const [speed, setSpeed] = useState<DirChoice>('both')
  const [lu, setLu] = useState<'in' | 'mm'>('in')
  const [busy, setBusy] = useState(false)
  const { data: equipment } = useRows<Eq>(
    "SELECT * FROM equipment WHERE customer_id = ? ORDER BY status != 'active', equipment_type, model COLLATE NOCASE",
    [customerId]
  )
  useEffect(() => { if (open) setEqId(preselect ?? '') }, [open, preselect])
  const eq = equipment.find((e) => e.id === eqId)

  // Last calibration of this equipment: its setup is the default for this one
  const { data: lastRows } = useRows<{ config: string | null; performed_at: string; status: string }>(
    `SELECT config, performed_at, status FROM calibrations WHERE equipment_id = ?
     ORDER BY status = 'completed' DESC, substr(performed_at, 1, 10) DESC, created_at DESC LIMIT 1`,
    [eqId]
  )
  const last = eq && eq.equipment_type !== 'extensometer' ? lastRows[0] : undefined
  const [changing, setChanging] = useState(false)
  function applyLast() {
    setChanging(false)
    if (!last) return
    const c = parseConfig(last.config)
    if (c.modes?.length) setMode(c.modes.length > 1 ? 'both' : c.modes[0])
    if (eq?.equipment_type === 'crosshead') {
      const plan = crossheadPlan(c)
      setDisp(toChoice(plan.displacement))
      setSpeed(toChoice(plan.speed))
    }
    if (c.length_units) setLu(c.length_units)
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(applyLast, [eqId, last?.config])
  const showOptions = !last || changing

  const config = buildConfig(eq?.equipment_type, mode, disp, speed, lu)
  const sheets = eq ? sectionsFor(eq.equipment_type, config, eq) : []

  async function start() {
    if (!eq || !user) return
    setBusy(true)
    try {
      const id = await startCalibration(visitId, eq.id, config, { userId: user.id, name: me?.full_name || user.email })
      onClose()
      nav(`/calibrations/${id}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Modal
        open={open && !adding}
        onClose={onClose}
        title="Start new calibration"
        footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={start} disabled={!eq || busy || sheets.length === 0}>Start calibration</Button></>}
      >
        <div className="space-y-5">
          <Field label="Equipment">
            <div className="flex items-center gap-2">
              {eq && <EquipmentArt type={eq.equipment_type} size={36} />}
              <Select value={eqId} onChange={(e) => setEqId(e.target.value)} aria-label="Equipment">
                <option value="">Select equipment…</option>
                {equipment.map((e) => <option key={e.id} value={e.id}>{equipmentLabel(e)}{e.status !== 'active' ? ' (inactive)' : ''}</option>)}
              </Select>
              <Button variant="secondary" type="button" onClick={() => setAdding(true)}><Plus size={15} />Add new</Button>
            </div>
          </Field>

          {last && !changing && (
            <div className="flex items-start gap-3 rounded-lg border border-brand-100 bg-brand-50 px-4 py-3">
              <History size={18} className="mt-0.5 shrink-0 text-brand-600" />
              <div className="min-w-0 flex-1 text-sm">
                <div className="font-semibold text-slate-900">Same as last time</div>
                <div className="text-slate-600">{describe(eq?.equipment_type, config)}</div>
                <div className="text-xs text-slate-500">From the calibration on {fmtDate(last.performed_at)}</div>
              </div>
              <Button variant="secondary" size="sm" type="button" onClick={() => setChanging(true)}>Change</Button>
            </div>
          )}
          {showOptions && last && (
            <button type="button" onClick={applyLast} className="text-sm font-medium text-brand-700 hover:underline">← Use same as last time</button>
          )}
          {showOptions && eq?.equipment_type === 'load_cell' && (
            <Segmented label="Direction" value={mode} onChange={setMode} options={[{ value: 'tension', label: 'Tension' }, { value: 'compression', label: 'Compression' }, { value: 'both', label: 'Both' }]} />
          )}
          {showOptions && eq?.equipment_type === 'crosshead' && (
            <div className="flex flex-wrap gap-5">
              <Segmented label="Speed" value={speed} onChange={setSpeed} options={DIR_OPTIONS} />
              <Segmented label="Displacement" value={disp} onChange={setDisp} options={DIR_OPTIONS} />
            </div>
          )}
          {sheets.length > 0 && (
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
              Creates {sheets.map((s) => `${s.title} (${s.rows} lines)`).join(', ')}, each with Run 1 and Run 2.
            </p>
          )}
        </div>
      </Modal>
      <EquipmentForm open={adding} onClose={() => setAdding(false)} customerId={customerId} onCreated={(id) => setEqId(id)} />
    </>
  )
}

/** Plain-English summary of a calibration setup, e.g. "Speed & displacement · Up & down · in". */
export function describe(type: string | null | undefined, c: CalConfig): string {
  const both = (xs: string[] | undefined) => (xs ?? []).map((x) => x[0].toUpperCase() + x.slice(1)).join(' & ')
  if (type === 'load_cell') return both(c.modes)
  if (type === 'crosshead') {
    const p = crossheadPlan(c)
    const part = (name: string, d: Dir[]) => (d.length ? `${name} ${d.join(' & ')}` : '')
    return [part('Speed', p.speed), part('Displacement', p.displacement), c.length_units].filter(Boolean).join(' · ')
  }
  return ''
}
