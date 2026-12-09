import { PowerSyncDatabase, WASQLiteVFS } from '@powersync/web'
import { AppSchema } from './AppSchema'
import { SupabaseConnector } from './connector'
import { desktop } from '@/lib/desktop'

// One database for the lifetime of the window (created at module scope so
// React Strict Mode double-mounting can't close it).
export const db = new PowerSyncDatabase({
  schema: AppSchema,
  database: {
    dbFilename: 'calibration.db',
    vfs: WASQLiteVFS.OPFSCoopSyncVFS,
    // Single desktop window: no SharedWorker needed
    enableMultiTabs: false
  }
})

export const connector = new SupabaseConnector()

// Opening can fail on Windows when the database file is still locked, e.g. by the
// previous run of the app (PowerSync gives up after 3 quick tries). Instead of
// spinning forever, reload and try again: 2s, 4s, 8s, 16s, then once a minute (retrying
// constantly can keep Chromium's OPFS error going, see docs.powersync.com/debugging/troubleshooting).
const RETRIES = 'cal.dbOpenRetries'
export let dbRetry: { attempt: number; inSeconds: number } | null = null
db.waitForReady().then(
  () => sessionStorage.removeItem(RETRIES),
  (e) => {
    const attempt = Number(sessionStorage.getItem(RETRIES) ?? 0) + 1
    sessionStorage.setItem(RETRIES, String(attempt))
    const inSeconds = attempt <= 4 ? 2 ** attempt : 60
    dbRetry = { attempt, inSeconds }
    console.warn(`Couldn't open the local database (try ${attempt}), retrying in ${inSeconds}s`, e)
    setTimeout(() => location.reload(), inSeconds * 1000)
  }
)

// Close the database cleanly when the window closes so the next launch can open it.
desktop()?.onAppClosing(() => {
  db.close().catch(() => undefined).finally(() => desktop()?.dbClosed())
})

let connected = false
/** connect() must only be called once per session. */
export function connectOnce(): void {
  if (connected) return
  connected = true
  db.connect(connector)
}

/** Stop syncing but keep all local data (and unsynced changes) on this computer. */
export async function disconnect(): Promise<void> {
  connected = false
  await db.disconnect()
}

/** Stop syncing and erase all local data. */
export async function disconnectAndClear(): Promise<void> {
  connected = false
  await db.disconnectAndClear()
}
