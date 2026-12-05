import { memo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Building2, Mail, MapPin, Phone, Plus, Search, User, Wrench } from 'lucide-react'
import { useRows } from '@/lib/useRows'
import { useAuth } from '@/lib/auth'
import { useMe } from '@/lib/hooks'
import { startVisit } from '@/lib/calibrationActions'
import { fmtDate, joinNonEmpty, todayISO } from '@/lib/format'
import { typeLabel } from '@/lib/sheets'
import { Button, Field, Input, Modal, PageHeader } from './ui'
import { CustomerForm } from './forms'
import { ResultBadge } from './DueBadge'

interface CustomerRow {
  id: string; name: string; city: string | null; state: string | null; contact_name: string | null
}
interface FullCustomer extends CustomerRow {
  address_line1: string | null; postal_code: string | null; location: string | null; phone: string | null; email: string | null; notes: string | null
}

/** New visit page: big search, one row per customer, preview panel on hover. Click a customer to start the visit. */
export function CustomerPicker() {
  const [q, setQ] = useState('')
  const [hover, setHover] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(null)
  const [date, setDate] = useState(todayISO())
  const { user } = useAuth()
  const { me } = useMe()
  const nav = useNavigate()
  const like = `%${q.trim()}%`
  const { data: customers } = useRows<CustomerRow>(
    `SELECT id, name, city, state, contact_name FROM customers
     WHERE name LIKE ? OR city LIKE ? OR state LIKE ? OR contact_name LIKE ?
     ORDER BY name COLLATE NOCASE`,
    [like, like, like, like]
  )

  function pick(c: { id: string; name: string }) {
    setDate(todayISO())
    setPicked(c)
  }

  async function create() {
    if (!user || !picked || busy) return
    setBusy(true)
    try {
      const id = await startVisit(picked.id, { userId: user.id, name: me?.full_name || user.email }, date || todayISO())
      nav(`/visits/${id}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader title="New visit" subtitle="Pick the customer you're visiting" />
      <div className="flex items-start gap-6">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="relative">
            <Search size={20} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search customers by company, city or contact…"
              aria-label="Search customers"
              className="w-full rounded-xl border border-slate-200 bg-white py-4 pl-12 pr-4 text-lg shadow-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
            />
          </div>
          <div className="mt-4 flex items-center justify-between text-sm text-slate-500">
            <span>{customers.length} customer{customers.length === 1 ? '' : 's'} · click one to start a visit</span>
            <Button variant="secondary" size="sm" onClick={() => setAdding(true)}><Plus size={14} />New customer</Button>
          </div>
          <ul className="mt-2 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            {customers.map((c) => <PickerRow key={c.id} c={c} active={hover === c.id} onHover={setHover} onPick={pick} />)}
            {customers.length === 0 && <li className="px-5 py-10 text-center text-sm text-slate-500">No customers match. Use “New customer” to add one.</li>}
          </ul>
        </div>
        <aside className="sticky top-6 hidden max-h-[calc(100vh-3rem)] w-[24rem] shrink-0 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-sm lg:block">
          {hover ? <Preview id={hover} /> : <div className="px-8 py-16 text-center text-sm text-slate-400">Hover a customer to preview their details, equipment and calibrations.</div>}
        </aside>
      </div>
      <CustomerForm open={adding} onClose={() => setAdding(false)} onCreated={(id) => pick({ id, name: 'new customer' })} />
      <Modal
        open={!!picked}
        onClose={() => setPicked(null)}
        title={`New visit for ${(picked && customers.find((c) => c.id === picked.id)?.name) || picked?.name || ''}`}
        footer={<><Button variant="secondary" onClick={() => setPicked(null)}>Cancel</Button><Button onClick={create} disabled={busy}>Create visit</Button></>}
      >
        <Field label="Visit date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} autoFocus /></Field>
      </Modal>
    </>
  )
}

const PickerRow = memo(function PickerRow({ c, active, onHover, onPick }: { c: CustomerRow; active: boolean; onHover: (id: string) => void; onPick: (c: CustomerRow) => void }) {
  return (
    <li
      onMouseEnter={() => onHover(c.id)}
      onClick={() => onPick(c)}
      className={`flex cursor-pointer items-center gap-4 px-5 py-3.5 ${active ? 'bg-brand-50' : 'hover:bg-slate-50'}`}
    >
      <div className="rounded-lg bg-slate-100 p-2 text-slate-500"><Building2 size={18} /></div>
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium text-slate-900">{c.name}</div>
        <div className="truncate text-sm text-slate-500">{joinNonEmpty([c.city, c.state], ', ') || 'No address'}</div>
      </div>
      <div className="hidden w-48 truncate text-right text-sm text-slate-500 md:block">{c.contact_name}</div>
    </li>
  )
})

function Preview({ id }: { id: string }) {
  const { data: rows } = useRows<FullCustomer>('SELECT * FROM customers WHERE id = ?', [id])
  const { data: equipment } = useRows<{ id: string; equipment_type: string; model: string | null; serial_number: string | null }>(
    'SELECT id, equipment_type, model, serial_number FROM equipment WHERE customer_id = ? ORDER BY equipment_type, model', [id])
  const { data: cals } = useRows<{ id: string; performed_at: string; result: string | null; status: string; equipment_type: string; model: string | null; serial_number: string | null }>(
    `SELECT k.id, k.performed_at, k.result, k.status, e.equipment_type, e.model, e.serial_number
     FROM calibrations k JOIN equipment e ON e.id = k.equipment_id
     WHERE k.customer_id = ? ORDER BY k.performed_at DESC, k.created_at DESC LIMIT 6`, [id])
  const c = rows[0]
  if (!c) return null
  return (
    <div className="space-y-5 p-5">
      <div>
        <h3 className="text-lg font-semibold text-slate-900">{c.name}</h3>
        <div className="mt-2 space-y-1 text-sm text-slate-600">
          <div className="flex items-start gap-2"><MapPin size={14} className="mt-0.5 shrink-0 text-slate-400" />
            <span>{joinNonEmpty([c.address_line1, joinNonEmpty([c.city, joinNonEmpty([c.state, c.postal_code], ' ')])], ', ') || '—'}<span className="block text-slate-400">{c.location || 'Test Lab'}</span></span></div>
          <div className="flex items-center gap-2"><User size={14} className="text-slate-400" />{c.contact_name || '—'}</div>
          {c.phone && <div className="flex items-center gap-2"><Phone size={14} className="text-slate-400" />{c.phone}</div>}
          {c.email && <div className="flex items-center gap-2"><Mail size={14} className="text-slate-400" />{c.email}</div>}
        </div>
      </div>
      <section>
        <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Equipment ({equipment.length})</h4>
        {equipment.length === 0 ? <p className="text-sm text-slate-400">None yet</p> : (
          <ul className="space-y-1.5 text-sm">
            {equipment.map((e) => (
              <li key={e.id} className="flex items-center gap-2 text-slate-700"><Wrench size={13} className="shrink-0 text-slate-400" />
                <span className="truncate">{joinNonEmpty([typeLabel(e.equipment_type), e.model, e.serial_number && `SN ${e.serial_number}`], ' · ')}</span></li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Recent calibrations</h4>
        {cals.length === 0 ? <p className="text-sm text-slate-400">None yet</p> : (
          <ul className="space-y-2 text-sm">
            {cals.map((k) => (
              <li key={k.id} className="flex items-center justify-between gap-3">
                <span className="min-w-0 truncate text-slate-700">{fmtDate(k.performed_at)} · {joinNonEmpty([typeLabel(k.equipment_type), k.model], ' ')}</span>
                {k.status === 'draft' ? <span className="text-xs font-medium text-sky-700">In progress</span> : <ResultBadge result={k.result} />}
              </li>
            ))}
          </ul>
        )}
      </section>
      {c.notes && <p className="whitespace-pre-wrap border-t border-slate-100 pt-4 text-sm text-slate-500">{c.notes}</p>}
    </div>
  )
}
