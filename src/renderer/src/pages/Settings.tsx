import { memo, useState } from 'react'
import { config } from '@/lib/config'
import { useStatus } from '@powersync/react'
import { useRows } from '@/lib/useRows'
import { AlertTriangle, Check, LogOut, X } from 'lucide-react'
import { Badge, Button, Card, CardHeader, Field, Modal, PageHeader, Select, td, th } from '@/components/ui'
import { AutoInput } from '@/components/AutoInput'
import { SyncIndicator } from '@/components/SyncIndicator'
import { RemoveMemberButton, ResetPasswordButton } from '@/components/MemberActions'
import { ChangePasswordButton } from '@/components/ChangePassword'
import { useAuth } from '@/lib/auth'
import { useMe, usePendingUploads } from '@/lib/hooks'
import { deleteRow, updateRow } from '@/lib/data'
import { db } from '@/powersync/db'
import { setPref, usePref } from '@/lib/prefs'
import { Segmented } from '@/components/Segmented'
import type { OrgMember, UploadError } from '@/powersync/AppSchema'
import { Avatar, PhotoPicker } from '@/components/Avatar'

export function Settings() {
  const { me } = useMe()
  const { user, signOut } = useAuth()
  const status = useStatus()
  const pending = usePendingUploads()
  const [confirmOut, setConfirmOut] = useState(false)
  const isAdmin = me?.role === 'admin'
  const { data: members } = useRows<OrgMember & { id: string }>(
    "SELECT * FROM org_members ORDER BY role = 'pending' DESC, full_name COLLATE NOCASE"
  )
  const pendingMembers = members.filter((m) => m.role === 'pending')
  const { data: errors } = useRows<UploadError & { id: string }>('SELECT * FROM upload_errors ORDER BY created_at DESC')

  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Your profile" />
          <div className="space-y-4 p-5">
            {me && <PhotoPicker memberId={me.id} photo={me.photo} name={me.full_name} />}
            {me && <Field label="Name (appears on certificates)"><AutoInput table="org_members" rowId={me.id} field="full_name" value={me.full_name} boxed /></Field>}
            <Field label="Email"><div className="px-1 text-sm text-slate-700">{user?.email}</div></Field>
            <Field label="Role"><div className="px-1 text-sm capitalize text-slate-700">{me?.role}</div></Field>
            <ChangePasswordButton />
          </div>
        </Card>

        <Card>
          <CardHeader title="Company" subtitle={isAdmin ? undefined : 'Only admins can rename the company'} />
          <div className="space-y-4 p-5">
            {me && <Field label="Company name (appears on certificates)"><AutoInput table="organizations" rowId={me.org_id!} field="name" value={me.org_name} boxed disabled={!isAdmin} required /></Field>}
          </div>
        </Card>

        <Card>
          <CardHeader title="Sync" />
          <div className="space-y-3 p-5 text-sm">
            <SyncIndicator />
            <dl className="grid grid-cols-2 gap-y-2 text-slate-600">
              <dt>Server connection</dt><dd>{status.connected ? 'Connected' : status.connecting ? 'Connecting…' : 'Offline'}</dd>
              <dt>Last synced</dt><dd>{status.lastSyncedAt ? status.lastSyncedAt.toLocaleString() : 'Never'}</dd>
              <dt>Changes waiting to upload</dt><dd data-testid="pending-count">{pending}</dd>
              <dt>App version</dt><dd>{config.appVersion}</dd>
            </dl>
            {status.dataFlowStatus.uploadError && (
              <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800" data-testid="upload-error">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                <span>
                  Uploads are being retried automatically: {status.dataFlowStatus.uploadError.message}.
                  If this stays here while you’re online, your changes are safe on this computer, but contact your admin.
                </span>
              </p>
            )}
            <p className="text-xs text-slate-500">Everything you enter is saved on this computer first. Changes upload automatically whenever you are online, and edits by other technicians appear here within seconds.</p>
          </div>
        </Card>

        <LayoutCard />

        <Card>
          <CardHeader title="Sign out" />
          <div className="space-y-3 p-5 text-sm text-slate-600">
            <p>Your data stays on this computer, so you can sign back in any time — even without internet.</p>
            <Button variant="danger" onClick={() => setConfirmOut(true)}><LogOut size={15} />Sign out</Button>
          </div>
        </Card>

        {errors.length > 0 && (
          <Card className="lg:col-span-2">
            <CardHeader title={<span className="flex items-center gap-2 text-red-700"><AlertTriangle size={16} />Changes the server rejected</span>} subtitle="These edits could not be saved (e.g. another technician deleted the record). Re-enter them if still needed." actions={<Button size="sm" variant="ghost" onClick={() => db.execute('DELETE FROM upload_errors')}>Clear all</Button>} />
            <table className="w-full">
              <thead className="bg-slate-50/60"><tr><th className={th}>When</th><th className={th}>Record</th><th className={th}>Reason</th><th className={th} /></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {errors.map((e) => (
                  <tr key={e.id}>
                    <td className={`${td} whitespace-nowrap text-slate-600`}>{new Date(e.created_at!).toLocaleString()}</td>
                    <td className={td}><Badge>{e.op}</Badge> <span className="text-slate-700">{e.table_name?.replace(/_/g, ' ')}</span><div className="max-w-md truncate font-mono text-xs text-slate-400" title={e.data ?? ''}>{e.data}</div></td>
                    <td className={`${td} text-red-700`}>{e.message}</td>
                    <td className={td}><button className="text-slate-400 hover:text-slate-700" onClick={() => db.execute('DELETE FROM upload_errors WHERE id = ?', [e.id])} aria-label="Dismiss"><X size={15} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}

        <Card className="lg:col-span-2">
          <CardHeader
            title={<span className="flex items-center gap-2">Team {pendingMembers.length > 0 && <Badge tone="amber">{pendingMembers.length} waiting for approval</Badge>}</span>}
            subtitle={isAdmin ? 'Technicians create an account in the app, then you approve them here' : undefined}
          />
          <table className="w-full">
            <thead className="bg-slate-50/60"><tr><th className={th}>Name</th><th className={th}>Email</th><th className={th}>Role</th>{isAdmin && <th className={th} />}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {members.map((m) => <MemberRow key={m.id} m={m} isAdmin={isAdmin} currentUserId={user?.id} />)}
            </tbody>
          </table>
        </Card>
      </div>

      <Modal
        open={confirmOut}
        onClose={() => setConfirmOut(false)}
        title="Sign out?"
        footer={<><Button variant="secondary" onClick={() => setConfirmOut(false)}>Cancel</Button><Button onClick={() => signOut()}>Sign out</Button></>}
      >
        <p className="text-sm text-slate-600">
          Your data{pending > 0 ? ` and ${pending} unsynced change${pending === 1 ? '' : 's'}` : ''} stay on this computer. Sign back in any time — even offline — and pick up where you left off.
        </p>
      </Modal>
    </>
  )
}

/** Memoized: re-renders only when this member's data (or your admin status) changes. */
const MemberRow = memo(function MemberRow({ m, isAdmin, currentUserId }: { m: OrgMember & { id: string }; isAdmin: boolean; currentUserId?: string }) {
  return (
    <tr>
      <td className={`${td} font-medium text-slate-800`}><span className="flex items-center gap-2.5"><Avatar photo={m.photo} name={m.full_name} size={28} />{m.full_name || '—'}{m.user_id === currentUserId && <span className="text-xs text-slate-400">(you)</span>}</span></td>
      <td className={`${td} text-slate-600`}>{m.email}</td>
      <td className={td}>
        {m.role === 'pending' ? (
          isAdmin ? (
            <div className="flex gap-2">
              <Button size="sm" onClick={() => updateRow('org_members', m.id, { role: 'technician' }, { role: m.role })}><Check size={14} />Approve</Button>
              <Button size="sm" variant="ghost" className="text-red-600" onClick={() => confirm(`Decline ${m.email}? They won't get access to any data.`) && deleteRow('org_members', m.id)}>Decline</Button>
            </div>
          ) : <Badge tone="amber">Waiting for approval</Badge>
        ) : isAdmin && m.user_id !== currentUserId ? (
          <Select value={m.role ?? 'technician'} onChange={(e) => updateRow('org_members', m.id, { role: e.target.value }, { role: m.role })} className="w-36 py-1">
            <option value="technician">Technician</option>
            <option value="admin">Admin</option>
          </Select>
        ) : <span className="text-sm capitalize text-slate-600">{m.role}</span>}
      </td>
      {isAdmin && (
        <td className={`${td} text-right`}>
          {m.user_id !== currentUserId && m.role !== 'pending' && (
            <div className="flex justify-end gap-1">
              <ResetPasswordButton member={m} />
              <RemoveMemberButton member={m} />
            </div>
          )}
        </td>
      )}
    </tr>
  )
})

/** Per-computer display choice for the calibration page. */
function LayoutCard() {
  const layout = usePref('calibrationLayout')
  return (
    <Card>
      <CardHeader title="Calibration layout" subtitle="Saved on this computer only" />
      <div className="space-y-3 p-5 text-sm text-slate-600">
        <Segmented
          label="Calibration layout"
          value={layout}
          onChange={(v) => setPref('calibrationLayout', v)}
          options={[{ value: 'page', label: 'One page' }, { value: 'steps', label: 'Step by step' }]}
        />
        <p>{layout === 'steps'
          ? 'Calibrations show one part at a time (Conditions, Data, Notes, Review) with Back and Next.'
          : 'Calibrations show every part on one scrolling page.'}</p>
      </div>
    </Card>
  )
}
