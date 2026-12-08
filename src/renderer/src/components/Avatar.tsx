import { useRef, useState } from 'react'
import { Camera } from 'lucide-react'
import { useRows } from '@/lib/useRows'
import { updateRow } from '@/lib/data'
import { Button, cx } from '@/components/ui'

/** Round profile photo, or initials when there is no photo. */
export function Avatar({ photo, name, size = 40, className }: { photo?: string | null; name?: string | null; size?: number; className?: string }) {
  const initials = (name ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?'
  return photo
    ? <img src={photo} alt={name ?? 'Technician'} width={size} height={size} className={cx('shrink-0 rounded-full object-cover ring-1 ring-slate-200', className)} style={{ width: size, height: size }} />
    : <span className={cx('flex shrink-0 items-center justify-center rounded-full bg-slate-200 font-semibold text-slate-600', className)} style={{ width: size, height: size, fontSize: size * 0.38 }}>{initials}</span>
}

/** A technician's photo, looked up by their user id (for reports and certificates). */
export function TechnicianPhoto({ userId, name, size = 56 }: { userId?: string | null; name?: string | null; size?: number }) {
  const { data } = useRows<{ photo: string | null }>('SELECT photo FROM org_members WHERE user_id = ? LIMIT 1', [userId ?? ''])
  const photo = data[0]?.photo
  if (!photo) return null
  return <Avatar photo={photo} name={name} size={size} />
}

/** Small photo (or initials) looked up by user id: for the visit bar and report headers. */
export function TechnicianAvatar({ userId, name, size = 22 }: { userId?: string | null; name?: string | null; size?: number }) {
  const { data } = useRows<{ photo: string | null }>('SELECT photo FROM org_members WHERE user_id = ? LIMIT 1', [userId ?? ''])
  return <Avatar photo={data[0]?.photo} name={name} size={size} />
}

/** Photo + name, for technician columns in lists (photo comes from the list's own query). */
export function TechName({ name, photo }: { name: string | null; photo?: string | null }) {
  if (!name) return <>—</>
  return <span className="flex items-center gap-2"><Avatar photo={photo} name={name} size={22} />{name}</span>
}

/** Center-crop and shrink a picture to a small square JPEG so it syncs quickly. */
async function toSmallJpeg(file: File, px = 256): Promise<string> {
  const bmp = await createImageBitmap(file)
  const side = Math.min(bmp.width, bmp.height)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = px
  canvas.getContext('2d')!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, px, px)
  bmp.close()
  for (const q of [0.85, 0.7, 0.55]) {
    const url = canvas.toDataURL('image/jpeg', q)
    if (url.length <= 140_000) return url
  }
  throw new Error('That picture could not be made small enough.')
}

/** Settings: choose, change or remove your own photo. */
export function PhotoPicker({ memberId, photo, name }: { memberId: string; photo: string | null; name: string | null }) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string | null>(null)
  async function choose(file: File | undefined) {
    if (!file) return
    setError(null)
    try {
      await updateRow('org_members', memberId, { photo: await toSmallJpeg(file) }, { photo })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not use that picture.')
    }
  }
  return (
    <div className="flex items-center gap-4">
      <button type="button" onClick={() => input.current?.click()} title="Change photo" className="group relative rounded-full">
        <Avatar photo={photo} name={name} size={64} />
        <span className="absolute inset-0 flex items-center justify-center rounded-full bg-slate-900/40 text-white opacity-0 transition group-hover:opacity-100"><Camera size={18} /></span>
      </button>
      <div className="space-y-1">
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" type="button" onClick={() => input.current?.click()}>{photo ? 'Change photo' : 'Add photo'}</Button>
          {photo && <Button size="sm" variant="ghost" type="button" onClick={() => updateRow('org_members', memberId, { photo: null }, { photo })}>Remove</Button>}
        </div>
        <p className="text-xs text-slate-500">Shown next to your name on certificates and service reports.</p>
        {error && <p className="text-xs text-red-600">{error}</p>}
      </div>
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = '' }} />
    </div>
  )
}
