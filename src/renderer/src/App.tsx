import { useEffect, useState } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { PowerSyncContext, useStatus } from '@powersync/react'
import { Clock, Loader2, ShieldAlert } from 'lucide-react'
import { AuthProvider, useAuth } from '@/lib/auth'
import { useMe } from '@/lib/hooks'
import { db, dbRetry } from '@/powersync/db'
import { Layout } from '@/components/Layout'
import { Button } from '@/components/ui'
import { Login } from '@/pages/Login'
// Dashboard (pages/Dashboard.tsx) is hidden for now; '/' opens All visits
import { Customers } from '@/pages/Customers'
import { CustomerDetail } from '@/pages/CustomerDetail'
import { EquipmentList } from '@/pages/EquipmentList'
import { EquipmentDetail } from '@/pages/EquipmentDetail'
import { Calibrations } from '@/pages/Calibrations'
import { CalibrationEditor } from '@/pages/CalibrationEditor'
import { Certificate } from '@/pages/Certificate'
import { Standards } from '@/pages/Standards'
import { Settings } from '@/pages/Settings'
import { Visits } from '@/pages/Visits'
import { VisitDetail } from '@/pages/VisitDetail'
import { ServiceReport } from '@/pages/ServiceReport'
import { CustomerPicker } from '@/components/CustomerPicker'

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-slate-500">{children}</div>
}

/** Shown under the setup spinner when it takes a while: what it's waiting on, and a way out. */
function SlowSetup({ dbOpening }: { dbOpening: boolean }) {
  const status = useStatus()
  const { signOut } = useAuth()
  const [secs, setSecs] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setSecs((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
  if (secs < 12 && !dbRetry) return null
  const error = status.dataFlowStatus.downloadError
  const pct = status.downloadProgress ? Math.round(status.downloadProgress.downloadedFraction * 100) : null
  const reason = dbOpening
    ? dbRetry ? `The database on this computer is busy, trying again (try ${dbRetry.attempt})…` : 'Opening the database on this computer…'
    : !navigator.onLine
      ? 'You’re offline.'
      : error
        ? `Sync problem: ${error.message}`
        : status.connected
          ? pct !== null ? `Downloading… ${pct}%` : 'Connected, waiting for data…'
          : 'Connecting to the sync server…'
  return (
    <div className="mt-4 flex max-w-md flex-col items-center gap-3 rounded-lg border border-slate-200 bg-white px-5 py-4">
      <div className="text-xs text-slate-600">{reason} <span className="text-slate-400">({secs}s)</span></div>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => location.reload()}>Try again</Button>
        <Button size="sm" variant="secondary" onClick={() => signOut()}>Sign out</Button>
      </div>
    </div>
  )
}

/** Wait until we know which company this technician belongs to. */
function Gate() {
  const { me, isLoading } = useMe()
  const status = useStatus()
  const { signOut, user } = useAuth()
  if (me?.role === 'pending') {
    return (
      <Centered>
        <Clock className="text-brand-600" size={28} />
        <div className="text-base font-medium text-slate-800">Waiting for approval</div>
        <div className="max-w-sm">
          Your account ({user?.email}) has been created. An admin needs to approve it under Settings → Team.
          This screen unlocks by itself as soon as they do.
        </div>
        <Button variant="secondary" onClick={() => signOut()}>Sign out</Button>
      </Centered>
    )
  }
  if (!me) {
    if (isLoading || !status.hasSynced) {
      return (
        <Centered>
          <Loader2 className="animate-spin text-brand-600" size={28} />
          <div className="font-medium text-slate-700">Setting up your workspace…</div>
          <div>Downloading your company’s data so you can work offline.{!navigator.onLine && ' Connect to the internet to finish the first sync.'}</div>
          <SlowSetup dbOpening={isLoading} />
        </Centered>
      )
    }
    return (
      <Centered>
        <ShieldAlert className="text-amber-500" size={28} />
        <div className="font-medium text-slate-700">Your account isn’t part of a company yet</div>
        <div>Ask your administrator to add you, then sign in again.</div>
        <Button variant="secondary" onClick={() => signOut()}>Sign out</Button>
      </Centered>
    )
  }
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Navigate to="/visits" replace />} />
        <Route path="new-visit" element={<CustomerPicker />} />
        <Route path="visits" element={<Visits />} />
        <Route path="visits/:id" element={<VisitDetail />} />
        <Route path="visits/:id/report" element={<ServiceReport />} />
        <Route path="customers" element={<Customers />} />
        <Route path="customers/:id" element={<CustomerDetail />} />
        <Route path="equipment" element={<EquipmentList />} />
        <Route path="equipment/:id" element={<EquipmentDetail />} />
        <Route path="calibrations" element={<Calibrations />} />
        <Route path="calibrations/:id" element={<CalibrationEditor />} />
        <Route path="calibrations/:id/certificate" element={<Certificate />} />
        <Route path="standards" element={<Standards />} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

function Shell() {
  const { user } = useAuth()
  if (!user) return <Login />
  // key: remount everything if the signed-in user changes
  return <Gate key={user.id} />
}

export default function App() {
  return (
    <PowerSyncContext.Provider value={db}>
      <AuthProvider>
        <HashRouter>
          <Shell />
        </HashRouter>
      </AuthProvider>
    </PowerSyncContext.Provider>
  )
}
