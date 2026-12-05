import { memo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, ArrowRight, CalendarDays, CheckCircle2, CircleAlert, FileSpreadsheet, FileText, ChevronDown, Lock, Percent, RotateCcw, Thermometer } from 'lucide-react'
import { useRows } from '@/lib/useRows'
import { Badge, Button, Card, CardHeader, EmptyState, Field, cx } from '@/components/ui'
import { BackLink } from '@/components/BackLink'
import { ConfirmDelete } from '@/components/ConfirmDelete'
import { AutoInput, AutoTextarea } from '@/components/AutoInput'
import { ResultBadge } from '@/components/DueBadge'
import { addDays, dateOnly, fmtDate, joinNonEmpty, num, standardValidOn, todayISO } from '@/lib/format'
import { completeCalibration, countIncomplete, deleteCalibration, reopenCalibration, sectionsOf, type StandardSnapshot } from '@/lib/calibrationActions'
import { DEFAULT_TOLERANCE_PCT, standardCategoryLabel, evaluateRow, fmtNum, fmtPct, overallResult, typeLabel, withinTolerance, type SectionDef } from '@/lib/sheets'
import { exportCalibrationCsv } from '@/lib/exportCsv'
import { db } from '@/powersync/db'
import { usePref } from '@/lib/prefs'
import { Certificate } from '@/pages/Certificate'
import { updateRow } from '@/lib/data'
import type { Calibration, CalibrationPoint, Customer, Equipment, ReferenceStandard, Visit } from '@/powersync/AppSchema'

type Cal = Calibration & { id: string }
type Pt = CalibrationPoint & { id: string }

export function CalibrationEditor() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const [saved, setSaved] = useState<string | null>(null)
  const stepView = usePref('calibrationLayout') === 'steps'
  const [showStds, setShowStds] = useState(false)
  const [step, setStep] = useState(1)
  const { data: cals, isLoading } = useRows<Cal>('SELECT * FROM calibrations WHERE id = ?', [id])
  const cal = cals[0]
  const { data: eqs } = useRows<Equipment & { id: string; customer_name: string }>(
    'SELECT e.*, c.name AS customer_name FROM equipment e JOIN customers c ON c.id = e.customer_id WHERE e.id = ?',
    [cal?.equipment_id ?? '']
  )
  const eq = eqs[0]
  const { data: points } = useRows<Pt>('SELECT * FROM calibration_points WHERE calibration_id = ? ORDER BY section, seq', [id])
  const { data: custs } = useRows<Customer & { id: string }>('SELECT * FROM customers WHERE id = ?', [cal?.customer_id ?? ''])
  const { data: visits } = useRows<Visit & { id: string }>('SELECT * FROM visits WHERE id = ?', [cal?.visit_id ?? ''])
  const { data: frames } = useRows<Equipment & { id: string }>('SELECT * FROM equipment WHERE id = ?', [eq?.test_frame_id ?? ''])
  // Every standard in this equipment type's group is used
  const { data: standards } = useRows<ReferenceStandard & { id: string }>(
    'SELECT * FROM reference_standards WHERE category = ? ORDER BY name COLLATE NOCASE', [eq?.equipment_type ?? ''])

  if (!cal) return isLoading ? null : <EmptyState title="Calibration not found">It may have been deleted by another technician.</EmptyState>
  const locked = cal.status === 'completed'
  const sections = eq ? sectionsOf(cal, eq) : []
  const tol = num(cal.tolerance_pct) ?? DEFAULT_TOLERANCE_PCT
  const live = overallResult(points, sections, tol)
  // Date check is against the calibration date, not today
  const snapshot: StandardSnapshot[] | null = (() => {
    if (!locked || !cal.standards_snapshot) return null
    try { return JSON.parse(cal.standards_snapshot) } catch { return null }
  })()
  const expiredUsed = standards.filter((s) => !standardValidOn(s.due_at, cal.performed_at))

  async function complete() {
    // Clicking "Complete" right after typing in a cell: that cell's save is still
    // queued. Reading through the write queue sees it, so the checks below use the
    // value just typed rather than what was on screen a moment ago.
    await new Promise((r) => setTimeout(r, 0))
    const rows = await db.writeTransaction((tx) => tx.getAll<Pt>('SELECT * FROM calibration_points WHERE calibration_id = ?', [id]))
    if (overallResult(rows, sections, tol) === null) return alert('Enter at least one applied value with a reading before completing.')
    const missing = countIncomplete(rows, sections)
    if (missing && !confirm(`${missing} line${missing === 1 ? ' has' : 's have'} an applied value but a missing run. Complete anyway?`)) return
    await completeCalibration(id)
  }

  async function exportCsv() {
    const r = await exportCalibrationCsv(id)
    if (r.ok) setSaved(r.filePath ?? 'CSV saved')
  }

  const C = { table: 'calibrations', rowId: id } as const
  // Next due: shown pre-calculated (date performed + equipment interval); typing a date overrides it
  const interval = Number(eq?.calibration_interval_days) || 0
  const autoDue = interval ? addDays(dateOnly(cal.performed_at) || todayISO(), interval) : ''
  const goTo = (n: number) => stepView ? setStep(n) : document.getElementById(`step-${n}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const incomplete = countIncomplete(points, sections)
  const emptySheets = sections.filter((sec) => overallResult(points.filter((p) => p.section === sec.key), [sec], tol) === null)
  type Check = { label: string; state: 'ok' | 'warn' | 'missing'; detail?: string; step: number }
  const checks: Check[] = [
    { label: 'Temperature before & after', step: 1, state: cal.temperature_c && cal.temperature_after_c ? 'ok' : 'missing',
      detail: cal.temperature_c && cal.temperature_after_c ? `${cal.temperature_c} °C → ${cal.temperature_after_c} °C`
        : !cal.temperature_c && !cal.temperature_after_c ? 'Required, not recorded' : cal.temperature_c ? 'After not recorded yet' : 'Before not recorded' },
    { label: 'Readings', step: 2, state: live === null ? 'missing' : incomplete || emptySheets.length ? 'warn' : 'ok',
      detail: live === null ? 'No readings entered yet'
        : [incomplete && `${incomplete} line${incomplete === 1 ? '' : 's'} missing a run`, emptySheets.length && `${emptySheets.map((x) => x.title).join(', ')} empty`].filter(Boolean).join(' · ') || 'All sheets filled' },
    { label: 'Reference standards', step: 4, state: expiredUsed.length ? 'missing' : standards.length === 0 ? 'warn' : 'ok',
      detail: expiredUsed.length ? `${expiredUsed.map((x) => x.name).join(', ')} past due on the calibration date`
        : standards.length === 0 ? `No ${standardCategoryLabel(eq?.equipment_type).toLowerCase()} standards set up` : `${standards.length} ${standardCategoryLabel(eq?.equipment_type).toLowerCase()} standard${standards.length === 1 ? '' : 's'}` },
    { label: 'Remarks', step: 3, state: 'ok', detail: cal.notes ? 'Added' : 'None (optional)' }
  ]
  const cust = custs[0]
  const visit = visits[0]
  const frame = frames[0]
  const instrument: [string, string | null | undefined][] = !eq ? [] :
    eq.equipment_type === 'crosshead'
      ? [['Machine', joinNonEmpty([eq.model, eq.serial_number && `SN ${eq.serial_number}`], ' · ')], ['Indicating device', joinNonEmpty([eq.indicator_model, eq.indicator_serial && `SN ${eq.indicator_serial}`], ' · ')]]
      : eq.equipment_type === 'load_cell'
        ? [['Load cell', joinNonEmpty([eq.model, eq.serial_number && `SN ${eq.serial_number}`], ' · ')], ['Capacity', eq.capacity ? `${eq.capacity} ${eq.units ?? ''}` : null], ['Test frame', frame ? joinNonEmpty([frame.model, frame.serial_number && `SN ${frame.serial_number}`], ' · ') : null]]
        : [['Extensometer', joinNonEmpty([eq.model, eq.serial_number && `SN ${eq.serial_number}`], ' · ')], ['Gauge length', eq.gauge_length ? `${eq.gauge_length} ${eq.gauge_length_units ?? ''}` : null]]

  return (
    <>
      <BackLink to={`/visits/${cal.visit_id}`} label="Visit" />
      <div className="mb-6 flex flex-wrap items-center gap-5">
        <CertThumb calId={id} locked={locked} onOpen={() => nav(`/calibrations/${id}/certificate`)} />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{typeLabel(eq?.equipment_type)} calibration</h1>
          <p className="mt-1 font-mono text-sm text-slate-500">{cal.certificate_number}</p>
          <p className="mt-0.5 text-sm text-slate-500">{eq?.customer_name}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={exportCsv}><FileSpreadsheet size={15} />Save CSV</Button>
          {locked ? (
            <Button variant="secondary" onClick={() => reopenCalibration(id)}><RotateCcw size={15} />Reopen to edit</Button>
          ) : (
            <Button onClick={() => goTo(4)}><CheckCircle2 size={16} />Review &amp; complete</Button>
          )}
        </div>
      </div>

      {saved && <div className="mb-4 rounded-lg bg-emerald-50 px-4 py-2 text-sm text-emerald-800" data-testid="csv-saved">Saved {saved}</div>}
      {locked && (
        <div className="mb-6 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <CheckCircle2 size={16} />
          Completed {fmtDate(cal.performed_at)} · Result <ResultBadge result={cal.result} /> · Next due {fmtDate(cal.due_at)}. Spotted a mistake? Reopen it, correct it, and complete again.
        </div>
      )}

      {/* Fixed information, like the top of the certificate */}
      <Card className="mb-2 bg-slate-50/60">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-2.5">
          <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500"><Lock size={12} />Filled in automatically</span>
          {eq && <Link to={`/equipment/${eq.id}`} className="text-xs font-medium text-brand-700 hover:underline">Edit equipment</Link>}
        </div>
        <div className="grid gap-6 p-5 md:grid-cols-2">
          <InfoBlock title="Customer" rows={[
            ['Company', cust?.name],
            ['Address', joinNonEmpty([cust?.address_line1, cust?.city, joinNonEmpty([cust?.state, cust?.postal_code], ' ')], ', ')],
            ['Location', visit?.location || cust?.location || 'Test Lab'],
            ['Visit date', fmtDate(visit?.visit_date)]
          ]} />
          <InfoBlock title="Instrument" rows={instrument} />
        </div>
      </Card>

      {stepView && <Stepper step={step} onStep={setStep} />}
      {(!stepView || step === 1) && (
        <>
          <Step n={1} title="Conditions" hint="Fill in before you start" />
          <Card>
            <div className="grid divide-y divide-slate-100 md:grid-cols-3 md:divide-x md:divide-y-0">
              <section className="space-y-4 p-5">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400"><CalendarDays size={14} />Dates</h3>
                <Field label="Date performed"><AutoInput {...C} field="performed_at" value={dateOnly(cal.performed_at) || todayISO()} type="date" boxed disabled={locked} required /></Field>
                <Field label="Next due" hint={
                  cal.due_at && !locked
                    ? <>Set by hand · <button type="button" className="text-brand-700 hover:underline" onClick={() => updateRow('calibrations', id, { due_at: null }, { due_at: cal.due_at ?? null })}>Use automatic</button></>
                    : interval ? `Auto-filled · ${interval} days after date performed` : 'No interval set on this equipment'
                }>
                  <AutoInput {...C} field="due_at" value={dateOnly(cal.due_at) || autoDue} type="date" boxed disabled={locked} />
                </Field>
              </section>
              <section className="space-y-4 p-5">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400"><Thermometer size={14} />Temperature (°C)</h3>
                <Field label="Before"><AutoInput {...C} field="temperature_c" value={cal.temperature_c} type="number" step="any" boxed disabled={locked} placeholder="At start" /></Field>
                <Field label="After"><AutoInput {...C} field="temperature_after_c" value={cal.temperature_after_c} type="number" step="any" boxed disabled={locked} placeholder="When finished" /></Field>
              </section>
              <section className="space-y-4 p-5">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400"><Percent size={14} />Tolerance</h3>
                <Field label="Tolerance (± %)"><AutoInput {...C} field="tolerance_pct" value={cal.tolerance_pct} type="number" step="any" min={0} boxed disabled={locked} required /></Field>
              </section>
            </div>
          </Card>
        </>
      )}
      {(!stepView || step === 2) && (
        <>
          <Step n={2} title="Readings" hint="Both runs for each line" right={<span className="flex items-center gap-2 text-sm text-slate-600">Result so far (±{tol}%): <ResultBadge result={live} /></span>} />
          {sections.map((s) => (
            <SheetCard key={s.key} section={s} rows={points.filter((p) => p.section === s.key)} tol={tol} locked={locked} />
          ))}
          {eq && sections.length === 0 && <EmptyState title="No sheets for this equipment type" />}
        </>
      )}
      {(!stepView || step === 3) && (
        <>
          <Step n={3} title="Remarks" hint="Printed on the certificate" />
          <Card>
            <div className="p-4">
              <AutoTextarea {...C} field="notes" value={cal.notes} rows={3} disabled={locked} placeholder="Adjustments made, observations, condition as received…" aria-label="Remarks" className="w-full" />
            </div>
          </Card>
        </>
      )}
      {(!stepView || step === 4) && (
        <>
          <Step n={4} title="Review" hint={locked ? 'This calibration is completed' : 'Check everything, then complete'} />
          <Card className="mb-4">
            <button type="button" onClick={() => setShowStds((v) => !v)} className="flex w-full items-center gap-3 px-5 py-3.5 text-left">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-slate-900">Reference standards</span>
                <span className="block text-xs text-slate-500">{(locked && snapshot ? snapshot.length : standards.length)} {standardCategoryLabel(eq?.equipment_type).toLowerCase()} standard{(locked && snapshot ? snapshot.length : standards.length) === 1 ? '' : 's'}</span>
              </span>
              {!locked && expiredUsed.length > 0
                ? <Badge tone="red"><AlertTriangle size={12} />{expiredUsed.length} expired</Badge>
                : !locked && standards.length === 0
                  ? <Badge tone="gray">None set up</Badge>
                  : <Badge tone="green"><CheckCircle2 size={12} />All good</Badge>}
              <ChevronDown size={16} className={cx('text-slate-400 transition-transform', showStds && 'rotate-180')} />
            </button>
            {showStds && (
              <div className="border-t border-slate-100">
                {locked && snapshot ? (
                  <ul className="divide-y divide-slate-100">
                    {snapshot.map((s) => (
                      <li key={s.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                        <span className="min-w-0 flex-1"><span className="font-medium text-slate-800">{s.name}</span>
                          <span className="ml-2 text-xs text-slate-500">{[s.serial_number && `S/N ${s.serial_number}`, s.certificate_number && `Cert ${s.certificate_number}`].filter(Boolean).join(' · ')}</span></span>
                        <span className="text-xs text-slate-500">Due {fmtDate(s.due_at)}</span>
                      </li>
                    ))}
                    {snapshot.length === 0 && <li className="px-5 py-3 text-sm text-slate-500">None recorded.</li>}
                  </ul>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {standards.length === 0 && (
                      <li className="px-5 py-3 text-sm text-slate-500">No {standardCategoryLabel(eq?.equipment_type).toLowerCase()} standards yet. <Link to="/standards" className="text-brand-700 hover:underline">Add them in Reference standards</Link>.</li>
                    )}
                    {standards.map((s) => {
                      const expired = !standardValidOn(s.due_at, cal.performed_at)
                      return (
                        <li key={s.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                          <span className="min-w-0 flex-1"><span className="font-medium text-slate-800">{s.name}</span>
                            <span className="ml-2 text-xs text-slate-500">{[s.serial_number && `S/N ${s.serial_number}`, s.certificate_number && `Cert ${s.certificate_number}`].filter(Boolean).join(' · ')}</span></span>
                          {expired ? <Badge tone="red">Expired {fmtDate(s.due_at)}</Badge> : <Badge tone="green">{s.due_at ? `Good until ${fmtDate(s.due_at)}` : 'Good'}</Badge>}
                        </li>
                      )
                    })}
                  </ul>
                )}
                {!locked && expiredUsed.length > 0 && (
                  <p className="flex items-start gap-2 border-t border-slate-100 px-5 py-3 text-xs text-red-700">
                    <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {expiredUsed.map((s) => s.name).join(', ')} {expiredUsed.length === 1 ? 'was' : 'were'} past due on the calibration date. Update {expiredUsed.length === 1 ? 'its' : 'their'} dates in Reference standards before completing.
                  </p>
                )}
              </div>
            )}
          </Card>
          <Card>
            <ul className="divide-y divide-slate-100">
              {checks.map((k) => (
                <li key={k.label} className="flex items-center gap-3 px-5 py-3 text-sm">
                  {k.state === 'ok' ? <CheckCircle2 size={18} className="shrink-0 text-emerald-600" />
                    : k.state === 'warn' ? <AlertTriangle size={18} className="shrink-0 text-amber-500" />
                      : <CircleAlert size={18} className="shrink-0 text-red-600" />}
                  <span className="min-w-0 flex-1">
                    <span className="font-medium text-slate-800">{k.label}</span>
                    {k.detail && <span className="ml-2 text-slate-500">{k.detail}</span>}
                  </span>
                  {!locked && (k.step === 4
                ? <Link to="/standards" className="text-sm font-medium text-brand-700 hover:underline">Manage</Link>
                : <button type="button" onClick={() => goTo(k.step)} className="text-sm font-medium text-brand-700 hover:underline">Edit</button>)}
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between gap-4 border-t border-slate-100 bg-slate-50/60 px-5 py-4">
              <span className="flex items-center gap-2 text-sm text-slate-600">Result (±{tol}%): <ResultBadge result={live} /></span>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => nav(`/calibrations/${id}/certificate`)}><FileText size={15} />Preview certificate</Button>
                {locked
                  ? <Button variant="secondary" onClick={() => reopenCalibration(id)}><RotateCcw size={15} />Reopen to edit</Button>
                  : <Button onClick={complete} disabled={checks.some((k) => k.state === 'missing')}><CheckCircle2 size={16} />Complete calibration</Button>}
              </div>
            </div>
          </Card>
        </>
      )}
      {stepView && (
        <div className="mt-6 flex items-center justify-between">
          {step > 1 ? <Button variant="secondary" onClick={() => setStep(step - 1)}><ArrowLeft size={15} />Back</Button> : <span />}
          {step < 4 && <Button onClick={() => setStep(step + 1)}>{step === 3 ? 'Review' : 'Next'}<ArrowRight size={15} /></Button>}
        </div>
      )}
      <div className="mt-12 border-t border-slate-100 pt-4 text-center"><ConfirmDelete what="calibration" detail={undefined} onConfirm={async () => { await deleteCalibration(id); nav(`/visits/${cal.visit_id}`) }} /></div>
    </>
  )
}

/** One read-only block of the "filled in automatically" panel. */
function InfoBlock({ title, rows }: { title: string; rows: [string, string | null | undefined][] }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">{title}</h3>
      <dl className="space-y-1 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex gap-3"><dt className="w-28 shrink-0 text-slate-500">{k}</dt><dd className="min-w-0 truncate text-slate-800">{v || '—'}</dd></div>
        ))}
      </dl>
    </section>
  )
}

/** Live miniature of the certificate with its status on it; click to open it full size. */
function CertThumb({ calId, locked, onOpen }: { calId: string; locked: boolean; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} title="Open certificate" aria-label="Open certificate"
      className="group relative h-[124px] w-[96px] shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:border-brand-500 hover:shadow-md">
      <div className="pointer-events-none origin-top-left scale-[0.1176]" aria-hidden>
        <Certificate calId={calId} thumbnail />
      </div>
      <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        {locked ? <Badge tone="green"><CheckCircle2 size={12} />Completed</Badge> : <Badge tone="blue">Draft</Badge>}
      </span>
      <span className="absolute inset-x-0 bottom-0 border-t border-slate-100 bg-white/95 py-1 text-center text-[10px] font-medium text-slate-600 group-hover:text-brand-700">Open certificate</span>
    </button>
  )
}

const STEPS = ['Conditions', 'Readings', 'Remarks', 'Review']

/** Step tabs (step-by-step layout): click any step to jump to it. */
function Stepper({ step, onStep }: { step: number; onStep: (n: number) => void }) {
  return (
    <div className="mt-6 flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1.5">
      {STEPS.map((label, i) => (
        <button
          key={label}
          type="button"
          onClick={() => onStep(i + 1)}
          className={cx('flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium',
            step === i + 1 ? 'bg-brand-600 text-white' : step > i + 1 ? 'text-brand-700 hover:bg-slate-50' : 'text-slate-500 hover:bg-slate-50')}
        >
          <span className={cx('flex h-5 w-5 items-center justify-center rounded-full text-[11px]', step === i + 1 ? 'bg-white/20' : 'bg-slate-100')}>{i + 1}</span>
          {label}
        </button>
      ))}
    </div>
  )
}

/** Numbered heading for each part the technician fills in. */
function Step({ n, title, hint, right }: { n: number; title: string; hint?: string; right?: React.ReactNode }) {
  return (
    <div id={`step-${n}`} className="mb-3 mt-8 flex scroll-mt-6 items-center gap-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-semibold text-white">{n}</span>
      <h2 className="text-base font-semibold text-slate-900">{title}</h2>
      {hint && <span className="text-sm text-slate-500">{hint}</span>}
      {right && <span className="ml-auto">{right}</span>}
    </div>
  )
}

function SheetCard({ section: s, rows, tol, locked }: { section: SectionDef; rows: Pt[]; tol: number; locked: boolean }) {
  const res = overallResult(rows, [s], tol)
  const u = s.units ? ` (${s.units})` : ''
  return (
    <Card className="mb-6">
      <CardHeader title={s.title} subtitle={`${rows.length} lines · 2 runs`} actions={<ResultBadge result={res} />} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-sm" data-testid={`sheet-${s.key}`}>
          <thead className="bg-slate-50/60 text-xs font-medium uppercase tracking-wide text-slate-500">
            {s.kind === 'speed' ? (
              <tr>
                <th className="w-8 px-3 py-2.5 text-left">#</th>
                <th className="px-1 py-2.5 text-left">{s.appliedLabel}{u}</th>
                <th className="px-1 py-2.5 text-left">R1 time (s)</th>
                <th className="px-1 py-2.5 text-left">R1 distance{s.lengthUnits ? ` (${s.lengthUnits})` : ''}</th>
                <th className="px-1 py-2.5 text-left">R1 speed</th>
                <th className="px-1 py-2.5 text-left">R1 % err</th>
                <th className="px-1 py-2.5 text-left">R2 time (s)</th>
                <th className="px-1 py-2.5 text-left">R2 distance{s.lengthUnits ? ` (${s.lengthUnits})` : ''}</th>
                <th className="px-1 py-2.5 text-left">R2 speed</th>
                <th className="px-1 py-2.5 text-left">R2 % err</th>
                <th className="px-1 py-2.5 text-left">R1 − R2 (%)</th>
              </tr>
            ) : (
              <tr>
                <th className="w-8 px-3 py-2.5 text-left">#</th>
                <th className="px-1 py-2.5 text-left">{s.appliedLabel}{u}</th>
                <th className="px-1 py-2.5 text-left">Run 1 {s.readingLabel.toLowerCase()}</th>
                <th className="w-24 px-1 py-2.5 text-left">Run 1 % err</th>
                <th className="px-1 py-2.5 text-left">Run 2 {s.readingLabel.toLowerCase()}</th>
                <th className="w-24 px-1 py-2.5 text-left">Run 2 % err</th>
                <th className="w-28 px-1 py-2.5 text-left">Run 1 − Run 2 (%)</th>
              </tr>
            )}
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((p) => <SheetRow key={p.id} p={p} kind={s.kind} tol={tol} locked={locked} />)}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

const P = { table: 'calibration_points' } as const

/** % error cell, green within tolerance, red outside. */
function Err({ v, tol, testid }: { v: number | null; tol: number; testid: string }) {
  const ok = withinTolerance(v, tol)
  return (
    <span data-testid={testid} className={cx('inline-block min-w-14 rounded px-1.5 py-0.5 text-right font-mono text-xs', ok === null ? 'text-slate-300' : ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 font-semibold text-red-700')}>
      {v === null ? '—' : fmtPct(v)}
    </span>
  )
}

/** One sheet line. Memoized: typing in one line (or a sync updating another)
 *  doesn't re-render the rest of the sheet. */
const SheetRow = memo(function SheetRow({ p, kind, tol, locked }: { p: Pt; kind: SectionDef['kind']; tol: number; locked: boolean }) {
  const r = evaluateRow(p, kind)
  const tid = (f: string) => `cell-${p.section}-${p.seq}-${f}`
  const cell = (field: keyof Pt, extra: Record<string, unknown> = {}) => (
    <AutoInput {...P} rowId={p.id} field={field as string} value={p[field] as string} type="number" step="any" disabled={locked} data-testid={tid(field as string)} aria-label={`${field} line ${p.seq}`} {...extra} />
  )
  if (kind === 'speed') {
    return (
      <tr>
        <td className="px-3 py-1 text-xs text-slate-400">{p.seq}</td>
        <td className="px-1 py-1">{cell('nominal')}</td>
        <td className="px-1 py-1">{cell('run1_time')}</td>
        <td className="px-1 py-1">{cell('run1_distance')}</td>
        <td className="px-1 py-1 font-mono text-xs text-slate-600" data-testid={tid('speed1')}>{fmtNum(r.r1) || '—'}</td>
        <td className="px-1 py-1"><Err v={r.e1} tol={tol} testid={tid('err1')} /></td>
        <td className="px-1 py-1">{cell('run2_time')}</td>
        <td className="px-1 py-1">{cell('run2_distance')}</td>
        <td className="px-1 py-1 font-mono text-xs text-slate-600" data-testid={tid('speed2')}>{fmtNum(r.r2) || '—'}</td>
        <td className="px-1 py-1"><Err v={r.e2} tol={tol} testid={tid('err2')} /></td>
        <td className="px-1 py-1 font-mono text-xs text-slate-600" data-testid={tid('diff')}>{r.diff === null ? '—' : fmtPct(r.diff)}</td>
      </tr>
    )
  }
  return (
    <tr>
      <td className="px-3 py-1 text-xs text-slate-400">{p.seq}</td>
      <td className="px-1 py-1">{cell('nominal')}</td>
      <td className="px-1 py-1">{cell('run1')}</td>
      <td className="px-1 py-1"><Err v={r.e1} tol={tol} testid={tid('err1')} /></td>
      <td className="px-1 py-1">{cell('run2')}</td>
      <td className="px-1 py-1"><Err v={r.e2} tol={tol} testid={tid('err2')} /></td>
      <td className="px-1 py-1 font-mono text-xs text-slate-600" data-testid={tid('diff')}>{r.diff === null ? '—' : fmtPct(r.diff)}</td>
    </tr>
  )
})
