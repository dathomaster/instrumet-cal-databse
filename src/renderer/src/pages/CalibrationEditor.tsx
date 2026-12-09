import { memo, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, ArrowRight, CalendarCheck, CalendarClock, CheckCircle2, ChevronRight, CircleAlert, FileText, ChevronDown, RotateCcw, Flag, Lock, Thermometer, WandSparkles, Smile, Meh, Frown, Wrench } from 'lucide-react'
import { useRows } from '@/lib/useRows'
import logo from '@/assets/logo.png'
import { Badge, Button, Card, EmptyState, Field, cx } from '@/components/ui'
import { ConfirmDelete } from '@/components/ConfirmDelete'
import { AutoInput, AutoTextarea, box } from '@/components/AutoInput'
import { ResultBadge } from '@/components/DueBadge'
import { addDays, dateOnly, fmtDate, joinNonEmpty, num, standardValidOn, todayISO } from '@/lib/format'
import { completeCalibration, countIncomplete, deleteCalibration, reopenCalibration, sectionsOf, type StandardSnapshot } from '@/lib/calibrationActions'
import { DEFAULT_TOLERANCE_PCT, crossheadPlan, parseConfig, type CalConfig, missingSetup, resolutionWarning, equipmentDetails, EQUIPMENT_CONDITIONS, conditionLabel, isIncomplete, standardCategoryLabel, evaluateRow, fmtNum, fmtPct, overallResult, typeLabel, withinTolerance, type SectionDef } from '@/lib/sheets'
import { db } from '@/powersync/db'
import { Certificate } from '@/pages/Certificate'
import { updateRow } from '@/lib/data'
import type { Calibration, CalibrationPoint, Customer, Equipment, ReferenceStandard, Visit } from '@/powersync/AppSchema'
import { EquipmentArt } from '@/components/EquipmentArt'
import { ChangeSetupModal, describe } from '@/components/StartCalibration'

type Cal = Calibration & { id: string }
type Pt = CalibrationPoint & { id: string }

export function CalibrationEditor() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const [showStds, setShowStds] = useState(false)
  const [step, setStep] = useState(1)
  // Switching steps starts you at the top of the page
  useEffect(() => { document.querySelector('main')?.scrollTo({ top: 0 }) }, [step])
  const [changingSetup, setChangingSetup] = useState(false)
  const [editSetup, setEditSetup] = useState(false)
  // While setup is being modified, the summary at the top stays as it was (no jumping)
  const [summaryWhileEditing, setSummaryWhileEditing] = useState<boolean | null>(null)
  const [overrideDue, setOverrideDue] = useState(false)
  // null = automatic: open until data is entered
  const [infoOpen, setInfoOpen] = useState<boolean | null>(null)
  useEffect(() => setInfoOpen(null), [step]) // each step starts with the automatic rule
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
  const { data: lastCals } = useRows<{ performed_at: string; notes: string | null }>(
    `SELECT performed_at, notes FROM calibrations WHERE equipment_id = ? AND id != ?
     ORDER BY status = 'completed' DESC, substr(performed_at, 1, 10) DESC, created_at DESC LIMIT 1`, [cal?.equipment_id ?? '', id])
  const lastCal = lastCals[0]
  const { data: frames } = useRows<Equipment & { id: string }>('SELECT * FROM equipment WHERE id = ?', [eq?.test_frame_id ?? ''])
  // Every standard in this equipment type's group is used
  const { data: standards } = useRows<ReferenceStandard & { id: string }>(
    'SELECT * FROM reference_standards WHERE category = ? ORDER BY name COLLATE NOCASE', [eq?.equipment_type ?? ''])

  if (!cal) return isLoading ? null : <EmptyState title="Calibration not found">It may have been deleted by another technician.</EmptyState>
  const locked = cal.status === 'completed'
  const tu = cal.temperature_units === 'C' ? 'C' : 'F' // °F unless set to °C
  const tempOff = !!(tempWarning(cal.temperature_c, tu) || tempWarning(cal.temperature_after_c, tu))
  const tempDrift = !!driftWarning(cal.temperature_c, cal.temperature_after_c, tu)
  // Shown on Conditions; folded away from Data on (or once readings exist, on the one-page layout)
  const showInfo = infoOpen ?? (step === 1 || step === 4)
  const sections = eq ? sectionsOf(cal, eq) : []
  const cfg = parseConfig(cal.config)
  const tol = num(cal.tolerance_pct) ?? DEFAULT_TOLERANCE_PCT
  const resWarn = eq?.equipment_type === 'load_cell' ? resolutionWarning(cfg.resolution, eq.capacity, cfg.verified_capacity) : null
  const setupDone = missingSetup(eq?.equipment_type, cal.equipment_condition, cfg).length === 0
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
    try { await completeCalibration(id) } catch (e) { alert(e instanceof Error ? e.message : String(e)) }
  }

  const C = { table: 'calibrations', rowId: id } as const
  // Next due: shown pre-calculated (date performed + equipment interval); typing a date overrides it
  const interval = Number(eq?.calibration_interval_days) || 0
  const autoDue = interval ? addDays(dateOnly(cal.performed_at) || todayISO(), interval) : ''
  const goTo = (n: number) => setStep(n)
  const incomplete = countIncomplete(points, sections)
  const emptySheets = sections.filter((sec) => overallResult(points.filter((p) => p.section === sec.key), [sec], tol) === null)
  // Started but not every line filled (blank lines count too)
  const partSheets = sections.filter((sec) => {
    const rows = points.filter((p) => p.section === sec.key)
    return !emptySheets.includes(sec) && linesDone(rows, sec.kind) < rows.length
  })
  type Check = { label: string; state: 'ok' | 'warn' | 'missing'; detail?: string; step: number }
  const checks: Check[] = [
    { label: 'Condition of equipment', step: 1, state: cal.equipment_condition ? (cal.equipment_condition === 'needs_repair' || cal.equipment_condition === 'poor' ? 'warn' : 'ok') : 'missing',
      detail: cal.equipment_condition ? conditionLabel(cal.equipment_condition) : 'Required, not selected' },
    ...(eq?.equipment_type === 'load_cell' ? [{ label: 'Resolution', step: 1, state: !cfg.resolution?.trim() ? 'missing' : resWarn ? 'warn' : 'ok',
      detail: !cfg.resolution?.trim() ? 'Required, not entered' : resWarn ?? `${cfg.resolution} ${eq.units ?? ''}` } as Check] : []),
    { label: 'Temperature before & after', step: 2, state: !(cal.temperature_c && cal.temperature_after_c) ? 'missing' : tempOff || tempDrift ? 'warn' : 'ok',
      detail: cal.temperature_c && cal.temperature_after_c ? `${cal.temperature_c} °${tu} → ${cal.temperature_after_c} °${tu}${tempOff ? ' · looks unusual, check the units' : tempDrift ? ' · changed a lot during the calibration' : ''}`
        : !cal.temperature_c && !cal.temperature_after_c ? 'Required, not recorded' : cal.temperature_c ? 'After not recorded yet' : 'Before not recorded' },
    { label: 'Data', step: 2, state: live === null ? 'missing' : incomplete || emptySheets.length || partSheets.length ? 'warn' : 'ok',
      detail: live === null ? 'No readings entered yet'
        : [incomplete && `${incomplete} line${incomplete === 1 ? '' : 's'} missing a run`, partSheets.length && `${partSheets.map((x) => x.title).join(', ')} not finished`, emptySheets.length && `${emptySheets.map((x) => x.title).join(', ')} empty`].filter(Boolean).join(' · ') || 'All sheets filled' },
    { label: 'Reference standards', step: 4, state: expiredUsed.length ? 'missing' : standards.length === 0 ? 'warn' : 'ok',
      detail: expiredUsed.length ? `${expiredUsed.map((x) => x.name).join(', ')} past due on the calibration date`
        : standards.length === 0 ? `No ${standardCategoryLabel(eq?.equipment_type).toLowerCase()} standards set up` : `${standards.length} ${standardCategoryLabel(eq?.equipment_type).toLowerCase()} standard${standards.length === 1 ? '' : 's'}` },
    { label: 'Notes', step: 3, state: 'ok', detail: cal.notes ? 'Added' : 'None (optional)' }
  ]
  const cust = custs[0]
  const visit = visits[0]
  const frame = frames[0]
  const instrument: Row[] = !eq ? [] :
    eq.equipment_type === 'crosshead'
      ? [['Machine', joinNonEmpty([eq.model, eq.serial_number && `SN ${eq.serial_number}`], ' · ')], ['Indicating device', joinNonEmpty([eq.indicator_model, eq.indicator_serial && `SN ${eq.indicator_serial}`], ' · ')]]
      : eq.equipment_type === 'load_cell'
        ? [['Load cell', joinNonEmpty([eq.model, eq.serial_number && `SN ${eq.serial_number}`], ' · ')], ['Capacity', eq.capacity ? `${eq.capacity} ${eq.units ?? ''}` : null], ['Test frame', frame ? joinNonEmpty([frame.model, frame.serial_number && `SN ${frame.serial_number}`], ' · ') : null], ...(frame?.indicator_model || frame?.indicator_serial ? [['Indicating device', joinNonEmpty([frame.indicator_model, frame.indicator_serial && `SN ${frame.indicator_serial}`], ' · ')] as Row] : [])]
        : [['Extensometer', joinNonEmpty([eq.model, eq.serial_number && `SN ${eq.serial_number}`], ' · ')], ['Gauge length', eq.gauge_length ? `${eq.gauge_length} ${eq.gauge_length_units ?? ''}` : null]]

  // Page width: the review step is wider, to fit the certificate and the checklist side by side
  const W = cx(step === 4 ? 'max-w-6xl' : 'max-w-[960px]', 'transition-[max-width] duration-300 ease-out')

  // Standards + checklist + complete: the column beside the certificate on Review
  const review = (
        <>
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
                    {k.detail && <span className="block text-xs text-slate-500">{k.detail}</span>}
                  </span>
                  {!locked && (k.step === 4
                ? <Link to="/standards" className="text-sm font-medium text-brand-700 hover:underline">Manage</Link>
                : <button type="button" onClick={() => goTo(k.step)} className="text-sm font-medium text-brand-700 hover:underline">Edit</button>)}
                </li>
              ))}
            </ul>
            <div className="space-y-3 border-t border-slate-100 bg-slate-50/60 px-5 py-4">
              <span className="flex items-center gap-2 text-sm text-slate-600">Result (±{tol}%): <ResultBadge result={live} /></span>
              <div className="flex flex-col gap-2">
                {locked
                  ? <Button variant="secondary" onClick={() => reopenCalibration(id)}><RotateCcw size={15} />Reopen to edit</Button>
                  : <Button onClick={complete} disabled={checks.some((k) => k.state === 'missing')}><CheckCircle2 size={16} />Complete calibration</Button>}
              </div>
            </div>
          </Card>
        </>
  )

  // Customer & instrument, like the top of the certificate. Open on Conditions,
  // folded to one line on Data/Notes/Review (smoothly, so nothing jumps).
  const details = eq ? equipmentDetails(eq, frame, cfg, tol) : null
  const liveSummary = (step === 1 && setupDone) || step === 4
  const showSummary = editSetup && summaryWhileEditing !== null ? summaryWhileEditing : liveSummary
  const infoBlock = (
        <div data-info className={cx('border-b transition-colors duration-300', showInfo ? 'border-slate-200' : 'border-transparent')}>
          <div className={cx('grid transition-[grid-template-rows,opacity] duration-300 ease-out', showInfo ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')}>
            <div className="overflow-hidden">
            <div className="relative grid gap-8 py-4 md:grid-cols-2">
              <button type="button" onClick={() => setInfoOpen(false)} tabIndex={showInfo ? 0 : -1}
                className="absolute right-0 top-4 flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-slate-700">Hide<ChevronDown size={13} className="rotate-180" /></button>
              <div className="space-y-5">
                <div>
                  <InfoBlock title="Equipment" groups={details ? [
                    ...details.identity,
                    ...(showSummary ? [details.setup, [['Condition', cal.equipment_condition ? <ConditionValue value={cal.equipment_condition} /> : null] as Row], details.procedure] : [])
                  ].map((g) => g.filter(([, v]) => v !== undefined)) : []} />
                  <div className="mt-2 flex items-center gap-4 text-xs font-medium">
                    {eq && <Link to={`/equipment/${eq.id}`} className="text-brand-700 hover:underline">Edit equipment</Link>}
                  </div>
                </div>
              </div>
              <div className="space-y-5">
              <InfoBlock title="Customer" groups={[[
                ['Company', cust?.name],
                ['Address', joinNonEmpty([cust?.address_line1, cust?.city, joinNonEmpty([cust?.state, cust?.postal_code], ' ')], ', ')],
                ['Location', visit?.location || cust?.location || 'Test Lab'],
                ['Contact', joinNonEmpty([cust?.contact_name, cust?.phone], ' · ')],
                ['Email', cust?.email]
              ]]} />
              {showSummary && (
                <InfoBlock title="Calibration" groups={[[
                  ['Date', fmtDate(cal.performed_at)],
                  ['Due date', fmtDate(cal.due_at || autoDue)],
                  ['Calibrated by', cal.technician_name]
                ]]} />
              )}
              </div>
            </div>
            </div>
          </div>
          <div className={cx('grid transition-[grid-template-rows,opacity] duration-300 ease-out', showInfo ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100')}>
            <div className="overflow-hidden">
            <button type="button" tabIndex={showInfo ? -1 : 0} onClick={() => setInfoOpen(true)} className="group flex w-full items-center gap-2 py-2.5 text-left text-sm text-slate-500">
              <Lock size={11} className="shrink-0 text-slate-300" />
              <span className="min-w-0 flex-1 truncate">{joinNonEmpty([instrument[0]?.[1] as string | undefined, cust?.name, visit?.location || cust?.location || 'Test Lab'], ' · ')}</span>
              <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-slate-400 group-hover:text-slate-700">Details<ChevronDown size={13} /></span>
            </button>
            </div>
          </div>
        </div>
  )

  return (
    <>
      {/* Toolbar above the page: where you are + actions */}
      <nav aria-label="Where you are" className={cx('mx-auto mb-2 flex items-center gap-1.5 text-sm text-slate-500', W)}>
        <Link to={`/visits/${cal.visit_id}`} className="hover:text-slate-800 hover:underline">Visit</Link>
        <ChevronRight size={14} className="text-slate-300" />
        <span className="font-medium text-slate-700">{typeLabel(eq?.equipment_type)} calibration</span>
      </nav>
      <div className={cx('mx-auto mb-4 flex flex-wrap items-center justify-between gap-3', W)}>
        <div className="flex items-center gap-3">
          <EquipmentArt type={eq?.equipment_type} size={56} />
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{typeLabel(eq?.equipment_type)} calibration</h1>
          {locked ? <Badge tone="green"><CheckCircle2 size={12} />Completed</Badge> : <Badge tone="blue">Draft</Badge>}
        </div>
        <div className="flex items-center gap-2">
          {locked ? (
            <Button variant="secondary" onClick={() => reopenCalibration(id)}><RotateCcw size={15} />Reopen to edit</Button>
          ) : step !== 4 && (
            <Button onClick={() => goTo(4)}
              className={cx('transition-opacity', checks.some((k) => k.state === 'missing') && 'opacity-40 hover:opacity-70')}
              title={checks.some((k) => k.state === 'missing') ? 'Still things to fill in. Click to see what’s left' : 'Everything is filled in'}>
              <CheckCircle2 size={16} />Review &amp; complete
            </Button>
          )}
        </div>
      </div>

      {locked && (
        <div className={cx('mx-auto mb-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800', W)}>
          <CheckCircle2 size={16} />
          Completed {fmtDate(cal.performed_at)} · Result <ResultBadge result={cal.result} /> · Next due {fmtDate(cal.due_at)}. Spotted a mistake? Reopen it, correct it, and complete again.
        </div>
      )}

      {step === 4 && <div className="motion-safe:animate-step-in"><Stepper top step={step} onStep={setStep} /></div>}

      {step === 4 ? (
        // Review: the certificate exactly as it will print, with the checklist beside it
        <div className="mx-auto flex max-w-6xl items-start gap-6 motion-safe:animate-step-in">
          <div className="min-w-0 flex-1"><Certificate calId={id} embedded /></div>
          <aside className="sticky top-6 w-[300px] shrink-0">{review}</aside>
        </div>
      ) : (
      /* The calibration itself, laid out as a sheet of paper */
      <article className="relative mx-auto max-w-[960px] rounded-sm motion-safe:animate-step-in bg-white px-12 pb-12 pt-8 shadow-[0_1px_2px_rgba(15,23,42,0.06),0_12px_32px_-8px_rgba(15,23,42,0.14)] ring-1 ring-slate-200/80">
        {/* Certificate tab on the page edge: hover to peek, click to open */}
        <div className="absolute left-full top-10 h-[calc(100%-2.5rem)]">
          <div className="sticky top-6"><CertTab calId={id} locked={locked} onOpen={() => nav(`/calibrations/${id}/certificate`)} /></div>
        </div>
        <header className="flex items-center gap-5 border-b-2 border-slate-800 pb-3">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <img src={logo} alt="Instrumet" className="h-11 w-auto" />
          </div>
          <div className="flex flex-col items-end gap-1 self-end text-right text-sm">
            <div className="text-xs uppercase text-slate-500">Certificate No.</div>
            <div className="font-mono text-base font-semibold leading-none text-slate-900">{cal.certificate_number}</div>
          </div>
        </header>

        {infoBlock}

      <Stepper step={step} onStep={setStep} />

      {step === 1 && (
        <>
          <Step n={1} />
          <div data-conditions className="flex flex-wrap items-start gap-10">
            <div className="w-[240px] shrink-0 space-y-5">
              <section className="grid grid-cols-1 gap-y-10">
                <Field label={<span className="flex items-center gap-1.5 text-sm font-semibold text-slate-700"><CalendarCheck size={15} className="text-slate-400" />Date performed
                  {(dateOnly(cal.performed_at) || todayISO()) === todayISO() && <span className="rounded-full bg-slate-100 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-slate-500">Today</span>}</span>}><AutoInput {...C} field="performed_at" value={dateOnly(cal.performed_at) || todayISO()} type="date" boxed disabled={locked} required /></Field>
                <Field label={<span className="flex items-center gap-1.5 text-sm font-semibold text-slate-700"><CalendarClock size={15} className="text-slate-400" />Next due</span>} hint={
                  (cal.due_at || overrideDue) && !locked
                    ? <><span className="font-medium text-red-600">Overridden</span> · <button type="button" className="text-brand-700 hover:underline" onClick={() => { setOverrideDue(false); if (cal.due_at) void updateRow('calibrations', id, { due_at: null }, { due_at: cal.due_at }) }}>Use automatic</button></>
                    : interval ? `Automatic · ${interval} days after date performed` : 'No interval set on this equipment'
                }>
                  {!cal.due_at && !overrideDue && interval > 0 && !locked ? (
                    // Automatic: greyed out; clicking offers to override it
                    <button type="button" onClick={() => setOverrideDue(true)} title="Override auto due date"
                      className="group relative flex w-full items-center rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-left text-sm text-slate-400 hover:border-slate-300">
                      <span className="whitespace-nowrap group-hover:opacity-0">{fmtDate(autoDue)}</span>
                      <span className="absolute inset-0 hidden items-center px-3 text-xs font-medium text-red-600 group-hover:flex">Override auto due date</span>
                    </button>
                  ) : (
                    <AutoInput {...C} field="due_at" value={dateOnly(cal.due_at) || autoDue} type="date" boxed disabled={locked} autoFocus={overrideDue && !cal.due_at} />
                  )}
                </Field>
              </section>
            </div>
            {eq && (
              <SetupPanel eq={eq} cfg={cfg} last={lastCal} locked={locked}
                editing={editSetup} onEdit={(v) => { setSummaryWhileEditing(v ? liveSummary : null); setEditSetup(v) }} onChangeTests={() => setChangingSetup(true)}
                tolerance={<span className="inline-block w-24"><AutoInput {...C} field="tolerance_pct" value={cal.tolerance_pct} type="number" step="any" min={0} boxed disabled={locked || !editSetup} required aria-label="Tolerance (± %)" className="px-2 py-1 text-right" /></span>}
                tol={tol}
                condition={cal.equipment_condition ?? ''}
                setCondition={(v) => updateRow('calibrations', id, { equipment_condition: v || null }, { equipment_condition: cal.equipment_condition ?? null })}
                setUnits={(patch) => updateRow('calibrations', id, { config: JSON.stringify({ ...cfg, ...patch }) }, { config: cal.config ?? null })} />
            )}
          </div>
        </>
      )}
      {step === 2 && (
        <>
          <Step n={2} />
          <div className="mb-8 flex flex-wrap items-start gap-8">
          <div className="w-[360px] shrink-0">
          <h3 className="mb-3 flex items-center justify-between border-b border-slate-300 pb-2 text-sm font-semibold text-slate-800">Temperature
            <span role="radiogroup" aria-label="Temperature units" className="inline-flex rounded-md bg-slate-100 p-0.5 text-xs font-medium">
              {(['F', 'C'] as const).map((u) => (
                <button key={u} type="button" role="radio" aria-checked={tu === u} disabled={locked}
                  onClick={() => tu !== u && updateRow('calibrations', id, { temperature_units: u }, { temperature_units: cal.temperature_units ?? null })}
                  className={cx('rounded px-2 py-0.5', tu === u ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800')}>°{u}</button>
              ))}
            </span>
          </h3>
          <section className="grid grid-cols-2 gap-4">
            <Field label={<span className="flex items-center gap-1.5"><Thermometer size={13} className="text-slate-400" />Before Temp (°{tu})</span>} hint={tempWarning(cal.temperature_c, tu)}><AutoInput {...C} field="temperature_c" value={cal.temperature_c} type="number" step="any" boxed disabled={locked} /></Field>
            <Field label={<span className="flex items-center gap-1.5"><TempIcon />After Temp (°{tu})</span>} hint={tempWarning(cal.temperature_after_c, tu) ?? driftWarning(cal.temperature_c, cal.temperature_after_c, tu)}><AutoInput {...C} field="temperature_after_c" value={cal.temperature_after_c} type="number" step="any" boxed disabled={locked} /></Field>
          </section>
          </div>
          <ResultsSummary sections={sections} points={points} tol={tol} onChangeSetup={!locked && eq && eq.equipment_type !== 'extensometer' ? () => setChangingSetup(true) : undefined} />
          </div>
          {sections.map((s) => (
            <SheetCard key={s.key} section={s} rows={points.filter((p) => p.section === s.key)} tol={tol} locked={locked} />
          ))}
          {eq && sections.length === 0 && <EmptyState title="No sheets for this equipment type" />}
        </>
      )}
      {step === 3 && (
        <>
          <Step n={3} />
          <div>
            <div>
              <AutoTextarea {...C} field="notes" value={cal.notes} rows={3} disabled={locked} placeholder="Adjustments made, observations, condition as received…" aria-label="Notes" className="w-full" />
              {!locked && !cal.notes?.trim() && lastCal?.notes?.trim() && (
                <div className="mt-2 flex items-center gap-2 rounded-lg border border-brand-100 bg-linear-to-r from-brand-50 via-white to-sky-50/60 px-3 py-2 text-xs">
                  <WandSparkles size={13} className="shrink-0 text-brand-600" />
                  <span className="shrink-0 font-medium text-slate-700">Last time:</span>
                  <span className="min-w-0 flex-1 truncate text-slate-500" title={lastCal.notes}>{lastCal.notes}</span>
                  <button type="button" className="shrink-0 font-medium text-brand-700 hover:underline"
                    onClick={() => updateRow('calibrations', id, { notes: lastCal.notes }, { notes: cal.notes ?? null })}>Use these</button>
                </div>
              )}
            </div>
          </div>
        </>
      )}
      <div className="mt-6 flex items-center justify-between">
        {step > 1 ? <Button variant="secondary" onClick={() => setStep(step - 1)}><ArrowLeft size={15} />Back</Button> : <span />}
        {step > 1 && <Button onClick={() => setStep(step + 1)}>{step === 3 ? 'Review' : 'Next'}<ArrowRight size={15} /></Button>}
      </div>
      </article>
      )}
      {eq && <ChangeSetupModal open={changingSetup} onClose={() => setChangingSetup(false)} calId={id} config={cal.config} eq={eq} points={points} />}
      <div className="mx-auto mt-10 max-w-[960px] text-center"><ConfirmDelete what="calibration" detail={undefined} onConfirm={async () => { await deleteCalibration(id); nav(`/visits/${cal.visit_id}`) }} /></div>
    </>
  )
}

/** One read-only block of the "filled in automatically" panel. */
type Row = [string, React.ReactNode]

/** Label/value rows in groups, with a thin line between groups (like the certificate). */
function InfoBlock({ title, groups }: { title: string; groups: Row[][] }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400" title="Filled in automatically"><span className="relative pr-2.5">{title}<Lock size={8} strokeWidth={2.5} className="absolute right-0 top-0 text-slate-300" /></span></h3>
      {groups.filter((g) => g.length).map((g, gi) => (
        <dl key={gi} className={cx('space-y-1 text-sm', gi > 0 && 'mt-2 border-t border-slate-100 pt-2')}>
          {g.map(([k, v]) => (
            <div key={k} className="flex gap-3"><dt className="w-44 shrink-0 whitespace-nowrap text-slate-500">{k}</dt><dd className="min-w-0 truncate text-slate-800">{v || '—'}</dd></div>
          ))}
        </dl>
      ))}
    </section>
  )
}

/** Blue tab on the page edge; hovering slides out a live preview of the certificate, clicking opens it. */
function CertTab({ calId, locked, onOpen }: { calId: string; locked: boolean; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} title="Open certificate" aria-label="Open certificate" className="group flex items-start">
      <span className="flex h-32 w-8 flex-col items-center justify-center gap-2 rounded-r-lg border border-l-0 border-brand-100 bg-brand-50 py-3 text-brand-600/80 shadow-sm transition-colors group-hover:bg-brand-100 group-hover:text-brand-700">
        <FileText size={15} />
        <span className="text-[11px] font-semibold tracking-wide [writing-mode:vertical-rl]">Certificate</span>
      </span>
      <span className="ml-2 w-0 overflow-hidden opacity-0 transition-all duration-200 ease-out group-hover:w-[136px] group-hover:opacity-100 group-focus-visible:w-[136px] group-focus-visible:opacity-100">
        <span className="relative block h-[172px] w-[128px] overflow-hidden rounded-md border border-slate-200 bg-white shadow-lg">
          <span className="pointer-events-none block origin-top-left scale-[0.1569]" aria-hidden><Certificate calId={calId} thumbnail /></span>
          <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
            {locked ? <Badge tone="green"><CheckCircle2 size={12} />Completed</Badge> : <Badge tone="blue">Draft</Badge>}
          </span>
          <span className="absolute inset-x-0 bottom-0 border-t border-slate-100 bg-white/95 py-1 text-center text-[10px] font-medium text-brand-700">Click to open</span>
        </span>
      </span>
    </button>
  )
}

/** Thermometer with a small finish flag, for the "after" temperature. */
function TempIcon() {
  return (
    <span className="relative inline-flex h-4 w-4 items-center justify-center text-slate-400" aria-hidden>
      <Thermometer size={14} />
      <span className="absolute -bottom-0.5 -right-1 flex h-2.5 w-2.5 items-center justify-center rounded-full bg-white">
        <Flag size={8} strokeWidth={3} className="text-slate-500" />
      </span>
    </span>
  )
}

/** Checklist of each sheet's result (like Review); click a line to jump to its sheet. */
function ResultsSummary({ sections, points, tol, onChangeSetup }: { sections: SectionDef[]; points: readonly Pt[]; tol: number; onChangeSetup?: () => void }) {
  if (sections.length === 0) return null
  return (
    <div className="ml-auto w-[280px]">
    <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white text-sm">
      {sections.map((sec) => {
        const rows = points.filter((p) => p.section === sec.key)
        const r = overallResult(rows, [sec], tol)
        const done = linesDone(rows, sec.kind)
        const open = r !== null && done < rows.length
        return (
          <li key={sec.key}>
            <button type="button" onClick={() => document.getElementById(`sheet-${sec.key}`)?.scrollIntoView({ behavior: 'smooth' })}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-slate-50" title={`Go to ${sec.title}`}>
              {r === 'pass' && !open ? <CheckCircle2 size={16} className="shrink-0 text-emerald-600" />
                : r === 'fail' ? <CircleAlert size={16} className="shrink-0 text-red-600" />
                  : r ? <AlertTriangle size={16} className="shrink-0 text-amber-500" />
                    : <span className="h-4 w-4 shrink-0 rounded-full border-2 border-slate-300" />}
              <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{sec.title}</span>
              <span className={cx('text-xs', r === 'pass' ? 'text-emerald-700' : r === 'fail' ? 'font-semibold text-red-700' : 'text-slate-400')}>{r ? r.charAt(0).toUpperCase() + r.slice(1) : 'Not started'}</span>
            </button>
          </li>
        )
      })}
    </ul>
    {onChangeSetup && <button type="button" onClick={onChangeSetup} className="mt-1.5 text-xs font-medium text-brand-700 hover:underline">Change tests or directions…</button>}
    </div>
  )
}

/** How many lines of a sheet are fully filled in (applied value and both runs). */
function linesDone(rows: readonly Pt[], kind: SectionDef['kind']): number {
  return rows.filter((p) => num(p.nominal) !== null && !isIncomplete(p, kind)).length
}

/** Anything a cold or hot factory could plausibly be; outside this a reading is
 *  almost certainly a typo or the wrong units (e.g. 22 entered as °F). */
const TEMP_RANGE = { F: [32, 120], C: [0, 49] } as const

/** Amber note under a temperature that looks wrong, e.g. "Seems low for °F. Did you mean °C?" */
function tempWarning(value: string | number | null | undefined, unit: 'C' | 'F') {
  const t = num(value)
  if (t === null) return undefined
  const [lo, hi] = TEMP_RANGE[unit]
  if (t >= lo && t <= hi) return undefined
  const other = unit === 'F' ? 'C' : 'F'
  const [olo, ohi] = TEMP_RANGE[other]
  const fits = t >= olo && t <= ohi
  return (
    <span className="flex items-center gap-1 font-medium text-amber-600">
      <AlertTriangle size={12} className="shrink-0" />
      Seems {t < lo ? 'low' : 'high'} for °{unit}.{fits ? ` Did you mean °${other}?` : ' Check this reading.'}
    </span>
  )
}

/** Most the temperature should move between before and after (5 °F ≈ 3 °C). */
const MAX_DRIFT = { F: 5, C: 3 } as const

/** Amber note when the temperature changed a lot during the calibration. */
function driftWarning(before: string | number | null | undefined, after: string | number | null | undefined, unit: 'C' | 'F') {
  const b = num(before), a = num(after)
  if (b === null || a === null) return undefined
  const d = Math.abs(a - b)
  if (d <= MAX_DRIFT[unit]) return undefined
  return (
    <span className="flex items-center gap-1 font-medium text-amber-600">
      <AlertTriangle size={12} className="shrink-0" />
      Changed {fmtNum(d)} °{unit} since before. Is that right?
    </span>
  )
}

/** in | mm switch (or in/min | mm/min for speed); carries over to the next calibration. */
function UnitSwitch({ value, onChange, suffix, disabled }: { value: 'in' | 'mm'; onChange: (u: 'in' | 'mm') => void; suffix: string; disabled?: boolean }) {
  return (
    <span role="radiogroup" aria-label="Units" className="inline-flex rounded-md bg-slate-100 p-0.5 text-xs font-medium">
      {(['in', 'mm'] as const).map((u) => (
        <button key={u} type="button" role="radio" aria-checked={value === u} disabled={disabled}
          onClick={() => value !== u && onChange(u)}
          className={cx('rounded px-2 py-0.5', value === u ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800')}>{u}{suffix}</button>
      ))}
    </span>
  )
}

/** Setup carried over from the last calibration of this equipment: tests,
 *  units and tolerance. Greyed out until you choose to change it. */
function SetupPanel({ eq, cfg, last, locked, editing, onEdit, onChangeTests, tolerance, tol, condition, setCondition, setUnits }: {
  eq: Equipment & { id: string }; cfg: CalConfig; last?: { performed_at: string }; locked: boolean
  editing: boolean; onEdit: (v: boolean) => void; onChangeTests: () => void
  tolerance: React.ReactNode; tol: number; condition: string; setCondition: (v: string) => void; setUnits: (patch: Partial<CalConfig>) => void
}) {
  const lu = cfg.length_units || 'in'
  const su = cfg.speed_units || lu
  const plan = crossheadPlan(cfg)
  const dirs = (d: string[]) => d.length ? d.map((x, i) => i ? x : x[0].toUpperCase() + x.slice(1)).join(' & ') : 'Off'
  const tests = eq.equipment_type === 'crosshead' ? null : describe(eq.equipment_type, { ...cfg, length_units: undefined })
  // Required setup that's still blank: shown ready to fill in, without pressing Change
  const missing = locked ? [] : missingSetup(eq.equipment_type, condition, cfg)
  const needResolution = missing.includes('resolution')
  // While editing, tests/directions show a Change link right beside them
  const withChange = (text: string) => editing && eq.equipment_type !== 'extensometer'
    ? <button type="button" onClick={onChangeTests} className="group inline-flex items-center gap-2">{text}<span className="text-xs font-medium text-brand-700 group-hover:underline">Change…</span></button>
    : text
  // Done: save whatever box is being typed in, without the click getting lost
  // when the layout shifts as that box saves
  const finish = (e: React.MouseEvent) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur() }
  // A little space and a line between groups of rows
  const gap = <div aria-hidden className="mt-1 h-3 border-t border-slate-200" />
  const row = (label: React.ReactNode, value: React.ReactNode) => (
    <div className="flex items-center justify-between gap-3 px-4 py-2.5">
      <span className="text-sm font-semibold text-slate-500">{label}</span>
      <span className="text-right text-base font-semibold text-slate-900">{value}</span>
    </div>
  )
  // Something to type or pick: label on top and a full-width box, like Date performed
  const field = (label: string, input: React.ReactNode, need = false) => (
    <div className="px-4 py-3">
      <span className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-slate-700">{label}
        {need && <span className="rounded-full bg-brand-50 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-brand-700">Fill in</span>}</span>
      {input}
    </div>
  )
  return (
    <aside className={cx('relative ml-auto min-w-[300px] max-w-md flex-1 rounded-xl border transition-colors', editing ? 'border-slate-300 bg-white' : 'border-brand-100 bg-linear-to-br from-brand-50 via-white to-sky-50/60')}>
      {/* Tab sitting on the top edge: flags blank setup fields */}
      {missing.length > 0 && !editing && (
        <span role="status" className="absolute left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-900 ring-1 ring-amber-200">
          Incomplete
        </span>
      )}
      <div className={cx('flex items-center justify-between gap-2 border-b px-4 py-2.5', editing ? 'border-slate-200' : 'border-brand-100/70')}>
        <span className="min-w-0">
          <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-800">{last && <WandSparkles size={13} className="text-brand-600" />}{last ? 'Prefilled' : 'Setup'}</span>
          {last && <span className="block whitespace-nowrap text-xs text-slate-500">From {fmtDate(last.performed_at)} calibration</span>}
        </span>
        <span>{!locked && (editing
          ? <button type="button" onMouseDown={finish} onClick={() => onEdit(false)} className="flex items-center gap-1 rounded-md bg-brand-600 px-2.5 py-1 text-xs font-medium text-white shadow-sm hover:bg-brand-700"><CheckCircle2 size={13} />Done</button>
          : <button type="button" onClick={() => onEdit(true)} className="text-xs font-medium text-brand-700 hover:underline">Modify</button>)}</span>
      </div>
      {/* Same order as the certificate: what was set, condition, then direction & method */}
      <div className="divide-y divide-slate-100">
        {eq.equipment_type === 'crosshead' && row('Speed', withChange(dirs(plan.speed)))}
        {eq.equipment_type === 'crosshead' && row('Displacement', withChange(dirs(plan.displacement)))}
        {eq.equipment_type === 'crosshead' && row('Displacement units', editing
          ? <UnitSwitch value={lu} suffix="" onChange={(u) => setUnits({ length_units: u, speed_units: su })} />
          : lu)}
        {eq.equipment_type === 'crosshead' && row('Speed units', editing
          ? <UnitSwitch value={su} suffix="/min" onChange={(u) => setUnits({ speed_units: u })} />
          : `${su}/min`)}
        {eq.equipment_type === 'load_cell' && (() => {
          const units = eq.units ?? ''
          const cap = Number(eq.capacity)
          const res = Number(cfg.resolution)
          const pctFs = cfg.resolution && cap > 0 && res > 0 ? `${fmtNum((res / cap) * 100, 4)}% FS` : null
          return <>
            {row('Verified capacity', editing
              ? <span className="flex items-center gap-1.5"><ConfigInput compact value={cfg.verified_capacity} placeholder={eq.capacity ?? ''} onSave={(v) => setUnits({ verified_capacity: v || undefined })} />{units}</span>
              : `${cfg.verified_capacity || eq.capacity || '—'} ${units}`)}
            {row('Range', editing
              ? <Choice value={cfg.range ?? 'full_scale'} options={[['full_scale', 'Full scale'], ['customer_requested', 'Customer requested']]} onChange={(v) => setUnits({ range: v as CalConfig['range'] })} />
              : cfg.range === 'customer_requested' ? 'Customer requested' : 'Full scale')}
            {needResolution && !editing
              ? field('Resolution', <ConfigInput value={cfg.resolution} placeholder="e.g. 0.001" suffix={units} need onSave={(v) => setUnits({ resolution: v || undefined })} />, true)
              : row(<>Resolution{pctFs && <span className="ml-1.5 text-xs font-normal text-slate-400">({pctFs})</span>}</>, editing ? <span className="flex items-center gap-1.5"><ConfigInput compact value={cfg.resolution} onSave={(v) => setUnits({ resolution: v || undefined })} />{units}</span> : cfg.resolution ? <span className="flex flex-col items-end">
                  <span>{cfg.resolution} {units}</span>
                  {resolutionWarning(cfg.resolution, eq.capacity, cfg.verified_capacity) && <span className="flex items-center gap-1 text-xs text-amber-700"><AlertTriangle size={12} />Looks too large for this capacity</span>}
                </span> : <span className="text-slate-400">Not set</span>)}
          </>
        })()}
        {eq.equipment_type === 'extensometer' && tests && row('Tests', tests)}
        {row('Tolerance (± %)', editing ? tolerance : `± ${tol}%`)}
      </div>
      {gap}
      <div className="divide-y divide-slate-100">
        {!condition && !locked && !editing
          ? field('Condition', <ConditionPicker value={condition} onChange={setCondition} />, true)
          : row('Condition', editing && !locked ? <ConditionPicker compact value={condition} onChange={setCondition} /> : <ConditionValue value={condition} />)}
      </div>
      {eq.equipment_type === 'load_cell' && <>
        {gap}
        <div className="divide-y divide-slate-100">
          {tests && row('Direction(s) verified', withChange(tests))}
          {row('Load units', eq.units || '—')}
          {row('Method', editing
            ? <Choice value={cfg.method ?? 'ftf'} options={[['ftf', 'Follow'], ['stf', 'Set']]} onChange={(v) => setUnits({ method: v as CalConfig['method'] })} />
            : cfg.method === 'stf' ? 'Set the force' : 'Follow the force')}
        </div>
      </>}
      {editing && !locked && (
        <div className="border-t border-slate-200 px-4 py-3">
          <button type="button" onMouseDown={finish} onClick={() => onEdit(false)}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2 text-sm font-medium text-white shadow-sm hover:bg-brand-700">
            <CheckCircle2 size={15} />Done
          </button>
        </div>
      )}

    </aside>
  )
}

/** A blank field that still needs filling in: the normal box, brand outline and a soft glow. */
const NEEDS = box.replace('border-slate-300 bg-slate-50', 'border-brand-500/60 bg-white') + ' motion-safe:animate-needs focus:animate-none'

/** The compact inline box used while changing setup values. */
const SMALL_BOX = 'w-24 rounded-md border border-slate-300 bg-slate-50 px-2 py-1 text-right text-sm hover:border-slate-400 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20'

/** Text box for a setup value; saves when you leave it. */
function ConfigInput({ value, placeholder, need, suffix, compact, onSave }: { value?: string; placeholder?: string; need?: boolean; suffix?: string; compact?: boolean; onSave: (v: string) => void }) {
  const [v, setV] = useState(value ?? '')
  useEffect(() => setV(value ?? ''), [value])
  const save = () => { if (v.trim() !== (value ?? '')) onSave(v.trim()) }
  // A blank required field gets a Done button once something is typed
  const showDone = need && !compact && v.trim() !== '' && v.trim() !== (value ?? '')
  return (
    <span className="flex items-center gap-2">
      <span className="relative block flex-1">
        <input value={v} placeholder={placeholder} inputMode="decimal" onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
          onBlur={save}
          className={compact ? SMALL_BOX : cx(need && !v ? NEEDS : box, suffix && 'pr-12')} />
        {suffix && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-slate-500">{suffix}</span>}
      </span>
      {showDone && (
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={save}
          className="flex shrink-0 items-center gap-1 rounded-lg bg-brand-600 px-3 py-2 text-sm font-medium text-white shadow-sm hover:bg-brand-700">
          <CheckCircle2 size={14} />Done
        </button>
      )}
    </span>
  )
}

/** Two-or-more option switch, like the unit switch. */
function Choice({ value, options, onChange }: { value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <span role="radiogroup" className="inline-flex rounded-md border border-slate-300 bg-slate-50 p-0.5 text-xs">
      {options.map(([k, label]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(k)}
          className={cx('rounded px-2 py-0.5', value === k ? 'bg-white font-medium text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}>{label}</button>
      ))}
    </span>
  )
}

const conditionTone = (c: string) => c === 'needs_repair' ? 'text-red-700' : c === 'poor' ? 'text-amber-700' : 'text-slate-700'

const CONDITION_ICONS: Record<string, { Icon: typeof Smile; tone: string }> = {
  good: { Icon: Smile, tone: 'text-emerald-600' },
  fair: { Icon: Meh, tone: 'text-sky-600' },
  poor: { Icon: Frown, tone: 'text-amber-600' },
  needs_repair: { Icon: Wrench, tone: 'text-red-600' }
}

function ConditionValue({ value }: { value: string }) {
  const ic = CONDITION_ICONS[value]
  return (
    <span className={cx('inline-flex items-center gap-1.5', conditionTone(value))}>
      {ic && <ic.Icon size={15} className={ic.tone} />}{conditionLabel(value)}
    </span>
  )
}

/** Condition dropdown with an icon for each choice. */
function ConditionPicker({ value, compact, onChange }: { value: string; compact?: boolean; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="relative">
      <button type="button" aria-label="Condition of equipment" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}
        className={compact
          ? 'flex items-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-2 py-1 text-sm hover:border-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20'
          : cx(value ? box : NEEDS, 'flex items-center justify-between gap-1.5 text-left')}>
        {value ? <ConditionValue value={value} /> : <span className="text-slate-400">Choose condition…</span>}
        <ChevronDown size={15} className="text-slate-400" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <ul role="listbox" className={cx("absolute z-20 mt-1 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 text-left shadow-lg", compact ? "right-0 w-52" : "inset-x-0")}>
            {EQUIPMENT_CONDITIONS.map((c) => (
              <li key={c.value} role="option" aria-selected={value === c.value}>
                <button type="button" onClick={() => { onChange(c.value); setOpen(false) }}
                  className={cx('flex w-full items-center px-3 py-2 text-sm hover:bg-slate-50', value === c.value && 'bg-brand-50')}>
                  <ConditionValue value={c.value} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

const STEPS = ['Conditions', 'Data', 'Notes', 'Review']

/** Step tabs (step-by-step layout): click any step to jump to it. */
function Stepper({ step, onStep, top }: { step: number; onStep: (n: number) => void; top?: boolean }) {
  return (
    <nav aria-label="Steps" className={cx('flex items-stretch border-slate-200 bg-slate-50 py-1.5', top ? 'mx-auto mb-4 max-w-6xl rounded-sm border px-1.5' : '-mx-12 mt-6 border-y px-12')}>
      {STEPS.map((label, i) => (
        <button
          key={label}
          type="button"
          onClick={() => onStep(i + 1)}
          className={cx('flex flex-1 items-center justify-center gap-2 rounded px-3 py-2.5 text-sm font-medium',
            step === i + 1 ? 'bg-brand-600 text-white' : step > i + 1 ? 'text-brand-700 hover:bg-slate-50' : 'text-slate-500 hover:bg-slate-50')}
        >
          <span className={cx('flex h-5 w-5 items-center justify-center rounded-full text-[11px]', step === i + 1 ? 'bg-white/20' : 'bg-slate-100')}>{i + 1}</span>
          {label}
        </button>
      ))}
    </nav>
  )
}

/** Top of each step, under the tabs: spacing plus anything shown on the right. */
function Step({ n, right }: { n: number; right?: React.ReactNode }) {
  return <div id={`step-${n}`} className="mb-4 mt-6 flex min-h-2 justify-end">{right}</div>
}

function SheetCard({ section: s, rows, tol, locked }: { section: SectionDef; rows: Pt[]; tol: number; locked: boolean }) {
  const res = overallResult(rows, [s], tol)
  const u = s.units ? ` (${s.units})` : ''
  return (
    <section id={`sheet-${s.key}`} className="mb-8 scroll-mt-6">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-slate-800">{s.title} <span className="font-normal text-slate-400">· {rows.length} lines · 2 runs</span></h3>
        <span className="flex items-center gap-1.5">
          {res !== null && linesDone(rows, s.kind) < rows.length && <Badge tone="amber">Incomplete</Badge>}
          <ResultBadge result={res} />
        </span>
      </div>
      <div className="overflow-x-auto border-y border-slate-300">
        <table className="w-full min-w-[820px] text-sm" data-testid={`sheet-${s.key}`}>
          <thead className="border-b border-slate-300 text-xs font-medium uppercase tracking-wide text-slate-500">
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
    </section>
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
