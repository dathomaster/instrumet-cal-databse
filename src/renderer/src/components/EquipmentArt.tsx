import { useId } from 'react'
import { cx } from '@/components/ui'

/** Soft, light illustrations of each kind of equipment (crosshead, load cell, extensometer). */
export function EquipmentArt({ type, size = 28, className }: { type: string | null | undefined; size?: number; className?: string }) {
  const u = useId().replace(/:/g, '')
  const metalH = `mh${u}`, metalV = `mv${u}`, ruler = `ru${u}`, dark = `dk${u}`, shadow = `sh${u}`
  const arrowV = (x: number, y1: number, y2: number) => (
    <g stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" fill="none">
      <path d={`M${x} ${y1}V${y2}M${x - 2.4} ${y1 + 2.4} ${x} ${y1}l2.4 2.4M${x - 2.4} ${y2 - 2.4} ${x} ${y2}l2.4-2.4`} />
    </g>
  )
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className={cx('shrink-0', className)}>
      <defs>
        <linearGradient id={metalH} x1="0" x2="1"><stop offset="0" stopColor="#cbd5e1" /><stop offset=".45" stopColor="#f8fafc" /><stop offset="1" stopColor="#b8c2d0" /></linearGradient>
        <linearGradient id={metalV} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f8fafc" /><stop offset="1" stopColor="#c3ccd8" /></linearGradient>
        <linearGradient id={ruler} x1="0" x2="1"><stop offset="0" stopColor="#e2e8f0" /><stop offset=".5" stopColor="#ffffff" /><stop offset="1" stopColor="#dbe2ea" /></linearGradient>
        <linearGradient id={dark} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7c8ba1" /><stop offset="1" stopColor="#55657d" /></linearGradient>
        <filter id={shadow} x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="1.2" stdDeviation="1.2" floodColor="#334155" floodOpacity=".25" /></filter>
      </defs>

      {type === 'crosshead' && (
        <>
          <rect x="13" y="6" width="7" height="52" rx="3.5" fill={`url(#${metalH})`} filter={`url(#${shadow})`} />
          <rect x="44" y="6" width="7" height="52" rx="3.5" fill={`url(#${metalH})`} filter={`url(#${shadow})`} />
          <rect x="26" y="5" width="12" height="54" rx="2" fill={`url(#${ruler})`} stroke="#d5dde7" strokeWidth=".6" filter={`url(#${shadow})`} />
          <path d="M29 10h5M29 14h3M29 18h5M29 22h3M29 42h3M29 46h5M29 50h3M29 54h5" stroke="#64748b" strokeWidth="1.1" strokeLinecap="round" />
          <rect x="10" y="25" width="44" height="14" rx="4" fill={`url(#${dark})`} filter={`url(#${shadow})`} />
          <rect x="22" y="23.5" width="20" height="17" rx="4" fill={`url(#${dark})`} filter={`url(#${shadow})`} />
          {arrowV(32, 27, 37)}
          <path d="M56 29h5M56 32h7M56 35h4" stroke="#cbd5e1" strokeWidth="1.2" strokeLinecap="round" />
        </>
      )}

      {type === 'load_cell' && (
        <>
          <path d="M14 14h32a4 4 0 0 1 4 4v6H22v4h24a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4v-6h28v-4H14a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4z" fill={`url(#${metalV})`} stroke="#cfd7e2" strokeWidth=".6" filter={`url(#${shadow})`} />
          <rect x="20" y="25.5" width="20" height="13" rx="3.5" fill={`url(#${dark})`} filter={`url(#${shadow})`} />
          <rect x="27" y="6" width="6" height="9" rx="1.5" fill={`url(#${dark})`} filter={`url(#${shadow})`} />
          <rect x="27" y="49" width="6" height="9" rx="1.5" fill={`url(#${dark})`} filter={`url(#${shadow})`} />
          <path d="M27.5 8.5h5M27.5 11h5M27.5 52h5M27.5 54.5h5" stroke="#94a3b8" strokeWidth=".8" />
          <path d="M50 38c5 0 6 4 10 4" stroke="#475569" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        </>
      )}

      {type === 'extensometer' && (
        <>
          <path d="M13 5h12v10c0 2-3 3-3 5v24c0 2 3 3 3 5v10H13V49c0-2 3-3 3-5V20c0-2-3-3-3-5z" fill={`url(#${metalH})`} stroke="#cfd7e2" strokeWidth=".6" filter={`url(#${shadow})`} />
          <path d="M21 20h20M21 44h20" stroke="#64748b" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M22.5 18.5 20 20l2.5 1.5M22.5 42.5 20 44l2.5 1.5" fill="#475569" />
          <rect x="38" y="14" width="16" height="36" rx="4" fill={`url(#${dark})`} filter={`url(#${shadow})`} />
          {arrowV(46, 24, 40)}
          <path d="M54 44c4 0 5 4 8 6" stroke="#475569" strokeWidth="2" fill="none" strokeLinecap="round" />
        </>
      )}
    </svg>
  )
}
