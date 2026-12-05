import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { History, Plus } from 'lucide-react'
import { useRows } from '@/lib/useRows'
import { useAuth } from '@/lib/auth'
import { useMe } from '@/lib/hooks'
import { startCalibration } from '@/lib/calibrationActions'
import { crossheadPlan, equipmentLabel, parseConfig, sectionsFor, type CalConfig, type Dir } from '@/lib/sheets'
import { fmtDate } from '@/lib/format'
import type { Equipment } from '@/powersync/AppSchema'
import { EquipmentForm } from './forms'
import { Segmented } from './Segmented'
import { Button, Field, Modal, Select } from './ui'

type Eq = Equipment & { id: string }
type Both<A extends string, B extends string> = A | B | 'both'
type DirChoice = 'off' | Both<'up', 'down'>
const toDirs = (c: DirChoice): Dir[] => (c === 'off' ? [] : c === 'both' ? ['up', 'down'] : [c])
const toChoice = (d: Dir[]): DirChoice => (d.length === 0 ? 'off' : d.length > 1 ? 'both' : d[0])

const DIR_OPTIONS: { value: DirChoice; label: string }[] = [{ value: 'off', label: 'Off' }, { value: 'up', label: 'Up' }, { value: 'down', label: 'Down' }, { value: 'both', label: 'Both' }]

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

  const config: CalConfig =
    eq?.equipment_type === 'load_cell' ? { modes: mode === 'both' ? ['tension', 'compression'] : [mode] }
    : eq?.equipment_type === 'crosshead' ? {
        crosshead: { displacement: toDirs(disp), speed: toDirs(speed) },
        // older app versions read these (every test × every direction)
        tests: [...(disp !== 'off' ? ['displacement' as const] : []), ...(speed !== 'off' ? ['speed' as const] : [])],
        directions: [...new Set([...toDirs(disp), ...toDirs(speed)])],
        length_units: lu
      }
    : {}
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
            <div className="flex gap-2">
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
              <Segmented label="Units" value={lu} onChange={setLu} options={[{ value: 'in', label: 'in' }, { value: 'mm', label: 'mm' }]} />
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
function describe(type: string | null | undefined, c: CalConfig): string {
  const both = (xs: string[] | undefined) => (xs ?? []).map((x) => x[0].toUpperCase() + x.slice(1)).join(' & ')
  if (type === 'load_cell') return both(c.modes)
  if (type === 'crosshead') {
    const p = crossheadPlan(c)
    const part = (name: string, d: Dir[]) => (d.length ? `${name} ${d.join(' & ')}` : '')
    return [part('Speed', p.speed), part('Displacement', p.displacement), c.length_units].filter(Boolean).join(' · ')
  }
  return ''
}
