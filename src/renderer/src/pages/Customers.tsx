import { memo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useRows } from '@/lib/useRows'
import { Plus, Search, Users } from 'lucide-react'
import { Badge, Button, Card, EmptyState, td, th } from '@/components/ui'
import { CustomerForm } from '@/components/forms'
import { addDays, DUE_SOON_DAYS, joinNonEmpty, todayISO } from '@/lib/format'

// Hero picture: any image saved as src/renderer/src/assets/customers-hero.* (a plain colour until one is there)
const HERO = Object.values(import.meta.glob('../assets/customers-hero.*', { eager: true, query: '?url', import: 'default' }))[0] as string | undefined

interface Row { id: string; name: string; contact_name: string | null; phone: string | null; email: string | null; city: string | null; state: string | null; equipment_count: number; due_count: number; overdue_count: number }

export function Customers() {
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const nav = useNavigate()
  const like = `%${q.trim()}%`
  const today = todayISO()
  const { data, isLoading } = useRows<Row>(
    `SELECT c.id, c.name, c.contact_name, c.phone, c.email, c.city, c.state,
       (SELECT count(*) FROM equipment e WHERE e.customer_id = c.id AND e.status = 'active') AS equipment_count,
       (SELECT count(*) FROM equipment e WHERE e.customer_id = c.id AND e.status = 'active' AND substr(e.next_due_at,1,10) BETWEEN ? AND ?) AS due_count,
       (SELECT count(*) FROM equipment e WHERE e.customer_id = c.id AND e.status = 'active' AND substr(e.next_due_at,1,10) < ?) AS overdue_count
     FROM customers c
     WHERE c.name LIKE ? OR c.contact_name LIKE ? OR c.city LIKE ? OR c.email LIKE ?
     ORDER BY c.name COLLATE NOCASE`,
    [today, addDays(today, DUE_SOON_DAYS), today, like, like, like, like]
  )

  return (
    <>
      {/* Hero: big picture with the page title on top of it */}
      <section className="relative mb-6 overflow-hidden rounded-2xl bg-sky-300 shadow-[0_12px_32px_-12px_rgba(15,23,42,0.25)]">
        {HERO && <img src={HERO} alt="" className="absolute inset-0 h-full w-full object-cover object-[center_70%]" />}
        {/* Light wash on the left so dark text reads over the picture */}
        <div className="absolute inset-0 bg-linear-to-r from-white/45 via-white/15 to-transparent" />
        <div className="relative flex min-h-[300px] flex-col justify-between gap-8 p-8">
          <div className="flex items-start justify-between gap-8">
          <div>
            <span className="inline-block rounded-full bg-white/60 px-3 py-1 text-xs font-medium text-slate-700 backdrop-blur-sm">
              {data.length} customer{data.length === 1 ? '' : 's'}
            </span>
            <h1 className="mt-4 text-4xl font-semibold tracking-tight text-slate-900">Customers</h1>
          </div>
          <Button onClick={() => setAdding(true)}><Plus size={16} />New customer</Button>
          </div>
          <label className="flex max-w-xl items-center gap-3 rounded-xl bg-white/35 px-4 py-3 ring-1 ring-white/40 backdrop-blur-xl backdrop-saturate-150 focus-within:bg-white/60 focus-within:ring-white/70">
            <Search size={18} className="shrink-0 text-slate-600" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search customers, contacts, cities…"
              className="min-w-0 flex-1 bg-transparent text-base text-slate-900 outline-none placeholder:text-slate-600" />
          </label>
        </div>
      </section>
      <Card>
        {!isLoading && data.length === 0 ? (
          <EmptyState icon={<Users size={20} />} title={q ? 'No matches' : 'No customers yet'} action={!q && <Button onClick={() => setAdding(true)}><Plus size={16} />Add your first customer</Button>}>
            {q ? 'Try a different search.' : 'Customers you add are saved on this computer and sync to your team automatically.'}
          </EmptyState>
        ) : (
          <table className="w-full">
            <thead className="bg-slate-50/60"><tr><th className={th}>Name</th><th className={th}>Contact</th><th className={th}>Location</th><th className={th}>Equipment</th><th className={th}></th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {data.map((c) => <CustomerRow key={c.id} c={c} />)}
            </tbody>
          </table>
        )}
      </Card>
      <CustomerForm open={adding} onClose={() => setAdding(false)} onCreated={(id) => nav(`/customers/${id}`)} />
    </>
  )
}

/** Memoized: re-renders only when this customer's row data changes. */
const CustomerRow = memo(function CustomerRow({ c }: { c: Row }) {
  const nav = useNavigate()
  return (
    <tr className="cursor-pointer hover:bg-slate-50" onClick={() => nav(`/customers/${c.id}`)}>
      <td className={td}><Link to={`/customers/${c.id}`} className="font-medium text-slate-800">{c.name}</Link></td>
      <td className={`${td} text-slate-600`}>{c.contact_name || '—'}<div className="text-xs text-slate-400">{joinNonEmpty([c.phone, c.email], ' · ')}</div></td>
      <td className={`${td} text-slate-600`}>{joinNonEmpty([c.city, c.state]) || '—'}</td>
      <td className={`${td} text-slate-600`}>{c.equipment_count}</td>
      <td className={`${td} space-x-1 text-right`}>
        {c.overdue_count > 0 && <Badge tone="red">{c.overdue_count} overdue</Badge>}
        {c.due_count > 0 && <Badge tone="amber">{c.due_count} due soon</Badge>}
      </td>
    </tr>
  )
})
