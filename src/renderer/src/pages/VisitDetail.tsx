import { memo, useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Calendar, CheckCircle2, ClipboardCheck, FileText, MapPin, Phone, Plus, RotateCcw } from 'lucide-react'
import { useRows } from '@/lib/useRows'
import { Badge, Button, Card, CardHeader, EmptyState, PageHeader, td, th } from '@/components/ui'
import { BackLink } from '@/components/BackLink'
import { ConfirmDelete } from '@/components/ConfirmDelete'
import { AutoInput } from '@/components/AutoInput'
import { ResultBadge } from '@/components/DueBadge'
import { StartCalibrationModal } from '@/components/StartCalibration'
import { dateOnly, joinNonEmpty, todayISO } from '@/lib/format'
import { deleteVisit, setVisitStatus } from '@/lib/calibrationActions'
import { equipmentLabel } from '@/lib/sheets'
import type { Customer, Visit } from '@/powersync/AppSchema'
import { EquipmentArt } from '@/components/EquipmentArt'
import { TechName, TechnicianAvatar } from '@/components/Avatar'

interface CalRow { id: string; status: string; result: string | null; performed_at: string; certificate_number: string | null; technician_name: string | null; technician_photo: string | null; equipment_type: string; model: string | null; serial_number: string | null; description: string | null }

export function VisitDetail() {
  const { id = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const nav = useNavigate()
  const [starting, setStarting] = useState(false)
  const preselect = params.get('equipment') ?? undefined
  const { data: visits, isLoading } = useRows<Visit & { id: string }>('SELECT * FROM visits WHERE id = ?', [id])
  const v = visits[0]
  const { data: custs } = useRows<Customer & { id: string }>('SELECT * FROM customers WHERE id = ?', [v?.customer_id ?? ''])
  const c = custs[0]
  const { data: cals } = useRows<CalRow>(
    `SELECT k.id, k.status, k.result, k.performed_at, k.certificate_number, k.technician_name, (SELECT photo FROM org_members m WHERE m.user_id = k.technician_id) AS technician_photo,
            e.equipment_type, e.model, e.serial_number, e.description
     FROM calibrations k JOIN equipment e ON e.id = k.equipment_id
     WHERE k.visit_id = ? ORDER BY k.created_at`,
    [id]
  )
  // Arriving from an equipment page with ?equipment=… opens "Start calibration" for it
  useEffect(() => { if (preselect && v) setStarting(true) }, [preselect, v?.id])

  if (!v) return isLoading ? null : <EmptyState title="Visit not found">It may have been deleted by another technician.</EmptyState>
  const done = v.status === 'completed'
  const V = { table: 'visits', rowId: id } as const

  async function completeVisit() {
    const drafts = cals.filter((k) => k.status === 'draft').length
    if (drafts && !confirm(`${drafts} calibration${drafts === 1 ? ' is' : 's are'} still in progress. Mark the visit completed anyway?`)) return
    await setVisitStatus(id, 'completed')
  }

  return (
    <>
      <PageHeader
        back={<BackLink to="/visits" label="Visits" />}
        title={<span className="flex items-center gap-3">{c?.name ?? 'Visit'} {done ? <Badge tone="green"><CheckCircle2 size={12} />Completed</Badge> : <Badge tone="blue">Open</Badge>}</span>}
        subtitle={c ? joinNonEmpty([c.address_line1, c.city, c.state], ', ') : undefined}
        actions={
          <>
            <Button variant="secondary" onClick={() => nav(`/visits/${id}/report`)}><FileText size={15} />Service report</Button>
            {done
              ? <Button variant="secondary" onClick={() => setVisitStatus(id, 'open')}><RotateCcw size={15} />Reopen visit</Button>
              : <Button variant="secondary" onClick={completeVisit}><CheckCircle2 size={15} />Complete visit</Button>}
          </>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm">
        <label className="flex items-center gap-1.5" title="Visit date"><Calendar size={15} className="text-slate-400" />
          <AutoInput {...V} field="visit_date" value={dateOnly(v.visit_date) || todayISO()} type="date" required aria-label="Visit date" className="w-36" /></label>
        <label className="flex items-center gap-1.5" title="Location"><MapPin size={15} className="text-slate-400" />
          <AutoInput {...V} field="location" value={v.location} placeholder="Test Lab" aria-label="Location" className="w-36" /></label>
        <label className="flex items-center gap-1.5" title="Technician"><TechnicianAvatar userId={v.technician_id} name={v.technician_name} size={20} />
          <AutoInput {...V} field="technician_name" value={v.technician_name} aria-label="Technician" className="w-40" /></label>
        {c && (
          <Link to={`/customers/${c.id}`} className="ml-auto flex items-center gap-1.5 text-slate-500 hover:text-brand-700" title="Customer details">
            <Phone size={14} />{joinNonEmpty([c.contact_name, c.phone], ' · ') || 'Customer details'}
          </Link>
        )}
      </div>

      <Card>
        <CardHeader title="Calibrations" subtitle={`${cals.length} in this visit`} actions={<Button onClick={() => setStarting(true)}><Plus size={16} />Start new calibration</Button>} />
        {cals.length === 0 ? (
          <EmptyState icon={<ClipboardCheck size={20} />} title="No calibrations yet">
            Click Start new calibration above to pick the equipment.
          </EmptyState>
        ) : (
          <table className="w-full">
            <thead className="bg-slate-50/60"><tr><th className={th}>Equipment</th><th className={th}>Certificate</th><th className={th}>Technician</th><th className={th}>Result</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{cals.map((k) => <VisitCalRow key={k.id} k={k} />)}</tbody>
          </table>
        )}
      </Card>

      {c && (
        <StartCalibrationModal
          open={starting}
          onClose={() => { setStarting(false); if (preselect) setParams({}, { replace: true }) }}
          visitId={id}
          customerId={c.id}
          preselect={preselect}
        />
      )}
      <div className="mt-12 border-t border-slate-100 pt-4 text-center"><ConfirmDelete what="visit" detail={`This also deletes its ${cals.length} calibration record(s).`} onConfirm={async () => { await deleteVisit(id); nav('/visits') }} /></div>
    </>
  )
}

const VisitCalRow = memo(function VisitCalRow({ k }: { k: CalRow }) {
  const nav = useNavigate()
  return (
    <tr className="cursor-pointer hover:bg-slate-50" onClick={() => nav(`/calibrations/${k.id}`)}>
      <td className={td}><Link to={`/calibrations/${k.id}`} className="flex items-center gap-2.5 font-medium text-slate-800"><EquipmentArt type={k.equipment_type} />{equipmentLabel(k)}</Link></td>
      <td className={`${td} font-mono text-xs text-slate-600`}>{k.certificate_number}</td>
      <td className={`${td} text-slate-600`}><TechName name={k.technician_name} photo={k.technician_photo} /></td>
      <td className={td}>{k.status === 'draft' ? <span className="text-xs font-medium text-sky-700">In progress</span> : <ResultBadge result={k.result} />}</td>
    </tr>
  )
})
