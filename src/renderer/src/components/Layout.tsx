import { NavLink, Outlet, matchPath, useLocation } from 'react-router-dom'
import logo from '@/assets/logo.png'
import { CalendarCheck, CalendarPlus, MapPin, Users, ClipboardCheck, Ruler, Settings, LayoutDashboard } from 'lucide-react'
import { SyncIndicator } from './SyncIndicator'
import { ResumeSyncBanner } from './ResumeSyncBanner'
import { UpdateBanner } from './UpdateBanner'
import { useMe } from '@/lib/hooks'
import { useAuth } from '@/lib/auth'
import { useRows } from '@/lib/useRows'
import { cx } from './ui'

const nav = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/visits', label: 'All visits', icon: CalendarCheck },
  { to: '/customers', label: 'Customers', icon: Users },
  { to: '/calibrations', label: 'Calibrations', icon: ClipboardCheck },
  { to: '/standards', label: 'Reference standards', icon: Ruler },
  { to: '/settings', label: 'Settings', icon: Settings }
]

export function Layout() {
  const { me } = useMe()
  const { user } = useAuth()
  const name = me?.full_name || user?.email || ''
  // Your most recent open visit, always one click away
  const { data: open } = useRows<{ id: string; customer_name: string }>(
    `SELECT v.id, c.name AS customer_name FROM visits v JOIN customers c ON c.id = v.customer_id
     WHERE v.status = 'open' AND v.technician_id = ? ORDER BY v.visit_date DESC, v.created_at DESC LIMIT 1`,
    [user?.id ?? '']
  )
  const current = open[0]
  // Inside a visit or calibration the sidebar shrinks to icons, giving the page more room
  const { pathname } = useLocation()
  const compact = !!(matchPath('/visits/:id/*', pathname) || matchPath('/calibrations/:id/*', pathname))
  return (
    <div className="flex h-full">
      <aside className={cx('no-print flex shrink-0 flex-col border-r border-slate-200 bg-white transition-[width]', compact ? 'w-16' : 'w-60')}>
        <div className={cx('flex items-center gap-2.5 py-5', compact ? 'justify-center px-2' : 'px-5')}>
          <img src={logo} alt="Instrumet" className={compact ? 'h-7 w-auto' : 'h-9 w-auto'} />
          <div className={cx('min-w-0', compact && 'hidden')}>
            <div className="text-sm font-semibold text-slate-900">Instrumet</div>
            <div className="truncate text-xs text-slate-500">{me?.org_name ?? 'Calibration'}</div>
          </div>
        </div>
        <div className={cx('pb-3', compact ? 'px-2' : 'px-3')}>
          <NavLink
            to="/new-visit"
            title="New visit"
            className={({ isActive }) => cx('flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-semibold text-white shadow-sm', compact ? 'px-0' : 'px-3', isActive ? 'bg-brand-700' : 'bg-brand-600 hover:bg-brand-700')}
          >
            <CalendarPlus size={17} />{!compact && 'New visit'}
          </NavLink>
          {current && (
            <NavLink
              to={`/visits/${current.id}`}
              title={`Current visit: ${current.customer_name}`}
              className={({ isActive }) => cx('mt-2 flex items-center gap-2.5 rounded-lg border py-2 text-sm', compact ? 'justify-center px-0' : 'px-3', isActive ? 'border-brand-100 bg-brand-50' : 'border-slate-200 hover:bg-slate-50')}
            >
              <MapPin size={16} className="shrink-0 text-brand-600" />
              <span className={cx('min-w-0', compact && 'hidden')}>
                <span className="block text-[11px] font-semibold uppercase tracking-wide text-brand-700">Current visit</span>
                <span className="block truncate font-medium text-slate-800">{current.customer_name}</span>
              </span>
            </NavLink>
          )}
        </div>
        <nav className={cx('flex-1 space-y-0.5', compact ? 'px-2' : 'px-3')}>
          {nav.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              title={label}
              className={({ isActive }) =>
                cx(
                  'flex items-center gap-2.5 rounded-lg py-2 text-sm font-medium transition-colors',
                  compact ? 'justify-center px-0' : 'px-3',
                  isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                )
              }
            >
              <Icon size={17} />
              {!compact && label}
            </NavLink>
          ))}
        </nav>
        <div className={cx('space-y-3 border-t border-slate-100', compact ? 'flex flex-col items-center px-2 py-4' : 'p-4')}>
          <SyncIndicator compact={compact} />
          <div className="flex items-center gap-2.5" title={name}>
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">
              {name.slice(0, 2).toUpperCase()}
            </div>
            <div className={cx('min-w-0', compact && 'hidden')}>
              <div className="truncate text-sm font-medium text-slate-800">{name}</div>
              <div className="text-xs capitalize text-slate-500">{me?.role ?? ''}</div>
            </div>
          </div>
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto">
        <UpdateBanner />
        <ResumeSyncBanner />
        <div className="mx-auto max-w-6xl px-8 py-8">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
