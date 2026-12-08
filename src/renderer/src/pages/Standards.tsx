import { memo, useState } from 'react'
import { useRows } from '@/lib/useRows'
import { Pencil, Plus, Ruler } from 'lucide-react'
import { Button, Card, CardHeader, EmptyState, PageHeader, SearchInput, td, th } from '@/components/ui'
import { DueBadge } from '@/components/DueBadge'
import { StandardForm } from '@/components/forms'
import { fmtDate, joinNonEmpty } from '@/lib/format'
import { STANDARD_CATEGORIES } from '@/lib/sheets'
import type { ReferenceStandard } from '@/powersync/AppSchema'
import { EquipmentArt } from '@/components/EquipmentArt'

type Std = ReferenceStandard & { id: string }

export function Standards() {
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<Std | null | 'new'>(null)
  const like = `%${q.trim()}%`
  const { data, isLoading } = useRows<Std>(
    'SELECT * FROM reference_standards WHERE name LIKE ? OR serial_number LIKE ? OR model LIKE ? OR asset_tag LIKE ? ORDER BY due_at IS NULL, due_at',
    [like, like, like, like]
  )
  return (
    <>
      <PageHeader title="Reference standards" subtitle="Grouped by what they calibrate. Each calibration uses every standard in its group." actions={<Button onClick={() => setEditing('new')}><Plus size={16} />New standard</Button>} />
      <div className="mb-4"><SearchInput value={q} onChange={(e) => setQ(e.target.value)} className="max-w-sm" /></div>
      {!isLoading && data.length === 0 ? (
        <Card>
          <EmptyState icon={<Ruler size={20} />} title="No reference standards" action={!q && <Button onClick={() => setEditing('new')}><Plus size={16} />Add a standard</Button>}>
            Add the load cell, extensometer, and speed &amp; displacement standards you calibrate with.
          </EmptyState>
        </Card>
      ) : (
        [...STANDARD_CATEGORIES, { value: '', label: 'Not grouped yet' }].map((cat) => {
          const rows = data.filter((s) => (s.category ?? '') === cat.value)
          if (rows.length === 0 && (cat.value === '' || q)) return null
          return (
            <Card key={cat.value} className="mb-6">
              <CardHeader title={<span className="flex items-center gap-2.5">{cat.value && <EquipmentArt type={cat.value} size={30} />}{cat.label}</span>} subtitle={`${rows.length} standard${rows.length === 1 ? '' : 's'}`} />
              {rows.length === 0 ? <p className="px-5 py-4 text-sm text-slate-500">None yet.</p> : (
                <table className="w-full">
                  <thead className="bg-slate-50/60"><tr><th className={th}>Name</th><th className={th}>Serial</th><th className={th}>Certificate</th><th className={th}>Calibrated</th><th className={th}>Status</th><th className={th}></th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((s) => <StandardRow key={s.id} s={s} onEdit={setEditing} />)}
                  </tbody>
                </table>
              )}
            </Card>
          )
        })
      )}
      <StandardForm open={editing !== null} onClose={() => setEditing(null)} standard={editing === 'new' ? null : editing} />
    </>
  )
}

/** Memoized: re-renders only when this standard's data changes (onEdit is a stable state setter). */
const StandardRow = memo(function StandardRow({ s, onEdit }: { s: Std; onEdit: (s: Std) => void }) {
  return (
    <tr className="group hover:bg-slate-50">
      <td className={td}><div className="font-medium text-slate-800">{s.name}</div><div className="text-xs text-slate-500">{joinNonEmpty([s.manufacturer, s.model, s.asset_tag && `Tag ${s.asset_tag}`], ' · ')}</div></td>
      <td className={`${td} font-mono text-xs text-slate-600`}>{s.serial_number || '—'}</td>
      <td className={`${td} text-slate-600`}>{s.certificate_number || '—'}</td>
      <td className={`${td} text-slate-600`}>{fmtDate(s.calibrated_at)}</td>
      <td className={td}><DueBadge date={s.due_at} showDate /></td>
      <td className={`${td} text-right`}>
        <div className="flex justify-end gap-1 opacity-0 group-hover:opacity-100">
          <Button size="sm" variant="ghost" onClick={() => onEdit(s)}><Pencil size={13} />Edit</Button>
        </div>
      </td>
    </tr>
  )
})
