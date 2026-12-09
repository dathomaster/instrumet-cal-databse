import { memo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, CalendarCheck, MapPin } from 'lucide-react'
import { useRows } from '@/lib/useRows'
import { Badge, Button, Card, EmptyState, SearchInput, cx, td, th } from '@/components/ui'
import { fmtDate, joinNonEmpty } from '@/lib/format'
import { useAuth } from '@/lib/auth'
import { useMe } from '@/lib/hooks'
import { TechName } from '@/components/Avatar'

// Hero picture: any image saved as src/renderer/src/assets/visits-hero.* (a plain colour until one is there)
const HERO = Object.values(import.meta.glob('../assets/visits-hero.*', { eager: true, query: '?url', import: 'default' }))[0] as string | undefined

interface Row { id: string; visit_date: string; location: string | null; status: string; technician_name: string | null; technician_photo: string | null; customer_name: string; cal_count: number; draft_count: number }

export function Visits() {
  const [params, setParams] = useSearchParams()
  const status = params.get('status') ?? ''
  const [q, setQ] = useState('')
  const like = `%${q.trim()}%`
  const { user } = useAuth()
  const nav = useNavigate()
  const { me } = useMe()
  const hello = me?.full_name?.split(' ')[0]
  // Your most recent open visit: shown on its own at the top
  const { data: mine } = useRows<Row & { city: string | null; state: string | null }>(
    `SELECT v.id, v.visit_date, v.location, v.status, v.technician_name, (SELECT photo FROM org_members m WHERE m.user_id = v.technician_id) AS technician_photo, c.name AS customer_name, c.city, c.state,
       (SELECT count(*) FROM calibrations k WHERE k.visit_id = v.id) AS cal_count,
       (SELECT count(*) FROM calibrations k WHERE k.visit_id = v.id AND k.status = 'draft') AS draft_count
     FROM visits v JOIN customers c ON c.id = v.customer_id
     WHERE v.status = 'open' AND v.technician_id = ?
     ORDER BY v.visit_date DESC, v.created_at DESC LIMIT 1`,
    [user?.id ?? '']
  )
  const current = mine[0]
  const { data, isLoading } = useRows<Row>(
    `SELECT v.id, v.visit_date, v.location, v.status, v.technician_name, (SELECT photo FROM org_members m WHERE m.user_id = v.technician_id) AS technician_photo, c.name AS customer_name,
       (SELECT count(*) FROM calibrations k WHERE k.visit_id = v.id) AS cal_count,
       (SELECT count(*) FROM calibrations k WHERE k.visit_id = v.id AND k.status = 'draft') AS draft_count
     FROM visits v JOIN customers c ON c.id = v.customer_id
     WHERE (? = '' OR v.status = ?) AND (c.name LIKE ? OR v.location LIKE ? OR v.technician_name LIKE ?)
     ORDER BY v.visit_date DESC, v.created_at DESC LIMIT 500`,
    [status, status, like, like, like]
  )
  return (
    <>
      {/* Hero: big picture with the intro and your current visit on top of it */}
      <section className="relative mb-6 overflow-hidden rounded-2xl bg-sky-300 shadow-[0_12px_32px_-12px_rgba(15,23,42,0.25)]">
        {HERO && <img src={HERO} alt="" className="absolute inset-0 h-full w-full object-cover object-[center_70%]" />}
        {/* Light wash on the left so dark text reads over the sky */}
        <div className="absolute inset-0 bg-linear-to-r from-white/45 via-white/15 to-transparent" />
        <div className="relative flex min-h-[300px] flex-col justify-between gap-8 p-8">
          <div>
            <span className="inline-block rounded-full bg-white/60 px-3 py-1 text-xs font-medium text-slate-700 backdrop-blur-sm">
              {new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
            </span>
            <h1 className="mt-4 text-4xl font-semibold tracking-tight text-slate-900">{hello ? `Welcome back, ${hello}` : 'All visits'}</h1>
            <p className="mt-1 text-sm font-medium text-slate-700">All visits</p>
          </div>
          {current && (
            <div className="flex max-w-xl items-center gap-5 rounded-xl bg-white/35 px-5 py-4 ring-1 ring-white/40 backdrop-blur-xl backdrop-saturate-150">
              <div className="min-w-0 flex-1 text-slate-900">
                <div className="text-xs font-semibold text-slate-600">Current Visit</div>
                <div className="mt-1 truncate text-lg font-semibold">{current.customer_name}</div>
                <div className="mt-0.5 flex items-center gap-1.5 text-sm text-slate-700">
                  <MapPin size={13} className="text-slate-500" />
                  {joinNonEmpty([current.location || 'Test Lab', joinNonEmpty([current.city, current.state], ', '), fmtDate(current.visit_date)], ' · ')}
                </div>
                <div className="mt-0.5 text-sm text-slate-600">
                  {current.draft_count === 0 ? `${current.cal_count} calibration${current.cal_count === 1 ? '' : 's'}` : current.draft_count === current.cal_count ? `${current.cal_count} in progress` : `${current.cal_count - current.draft_count} of ${current.cal_count} done`}
                </div>
              </div>
              <Button onClick={() => nav(`/visits/${current.id}`)}>Continue<ArrowRight size={16} /></Button>
            </div>
          )}
        </div>
      </section>
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
          <SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search customer, location, technician…" className="max-w-sm" />
          <div className="ml-auto flex rounded-lg bg-slate-100 p-0.5">
            {[['', 'All'], ['open', 'Open'], ['completed', 'Completed']].map(([k, label]) => (
              <button key={k} onClick={() => setParams(k ? { status: k } : {})} className={cx('rounded-md px-3 py-1.5 text-xs font-medium', status === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900')}>{label}</button>
            ))}
          </div>
        </div>
        {!isLoading && data.length === 0 ? (
          <EmptyState icon={<CalendarCheck size={20} />} title={q || status ? 'No visits found' : 'No visits yet'}>
            Click New visit in the sidebar, pick the customer, then calibrate their equipment.
          </EmptyState>
        ) : (
          <table className="w-full">
            <thead className="bg-slate-50/60"><tr><th className={th}>Date</th><th className={th}>Customer</th><th className={th}>Location</th><th className={th}>Calibrations</th><th className={th}>Technician</th><th className={th}>Status</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{data.map((v) => <VisitRow key={v.id} v={v} current={v.id === current?.id} />)}</tbody>
          </table>
        )}
      </Card>
    </>
  )
}

/** Memoized: re-renders only when this visit's row data changes. */
const VisitRow = memo(function VisitRow({ v, current }: { v: Row; current: boolean }) {
  const nav = useNavigate()
  return (
    <tr className={cx('cursor-pointer', current ? 'bg-brand-50/60 hover:bg-brand-50' : 'hover:bg-slate-50')} onClick={() => nav(`/visits/${v.id}`)}>
      <td className={`${td} whitespace-nowrap`}><Link to={`/visits/${v.id}`} className="font-medium text-slate-800">{fmtDate(v.visit_date)}</Link></td>
      <td className={`${td} text-slate-700`}>{v.customer_name}</td>
      <td className={`${td} text-slate-600`}>{v.location || '—'}</td>
      <td className={`${td} text-slate-600`}>{v.cal_count}{v.draft_count > 0 && <span className="ml-2 text-xs text-sky-700">{v.draft_count} in progress</span>}</td>
      <td className={`${td} text-slate-600`}><TechName name={v.technician_name} photo={v.technician_photo} /></td>
      <td className={td}>{v.status === 'completed' ? <Badge tone="green">Completed</Badge> : current ? <Badge tone="blue">Current</Badge> : <Badge tone="blue">Open</Badge>}</td>
    </tr>
  )
})
