// When a server's disk will be full at the pace it fills now, and what Docker keeps on it. Numbers only.
import type { EngineInterface } from 'claude-code'
import { SHIM, sshArgv } from './targets'
import { t } from './i18n'

const STEP_MS = 10 * 60_000
const KEEP_MS = 7 * 24 * 60 * 60_000
const LOOK_MS = 3 * 24 * 60 * 60_000
export const LEARN_MS = 3 * 60 * 60_000
const DAY_MS = 24 * 60 * 60_000

type Point = readonly [at: number, used: number, total: number]
// `learning` until there are some hours to go by; `steady` where it does not fill up within a year.
export type Forecast = Readonly<{ state: 'learning'; readyAt: number } | { state: 'steady' } | { state: 'filling'; days: number }>

export function readHistory(text: string | null): Record<string, Point[]> {
  try {
    const raw = JSON.parse(text ?? '{}') as Record<string, unknown>
    return Object.fromEntries(Object.entries(raw).map(([host, points]) => [host, (Array.isArray(points) ? points : []).filter((p): p is Point => Array.isArray(p) && p.length === 3 && p.every(n => typeof n === 'number' && Number.isFinite(n)))]))
  } catch {
    return {}
  }
}

// Least squares over the last days: what it grows by in a day.
export function forecastOf(points: readonly Point[], now: number): Forecast {
  const recent = points.filter(([at]) => now - at < LOOK_MS)
  const first = recent[0]
  if (!first || now - first[0] < LEARN_MS || recent.length < 6) return { state: 'learning', readyAt: (first?.[0] ?? now) + LEARN_MS }
  const n = recent.length
  const [mx, my] = [recent.reduce((s, p) => s + p[0], 0) / n, recent.reduce((s, p) => s + p[1], 0) / n]
  const slope = recent.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / recent.reduce((s, p) => s + (p[0] - mx) ** 2, 0)
  const [, used, total] = recent.at(-1)!
  const perDay = slope * DAY_MS
  // Less than a thousandth of the disk a day is no trend worth a number.
  if (!(perDay > total / 1000)) return { state: 'steady' }
  const days = (total - used) / perDay
  return days > 365 ? { state: 'steady' } : { state: 'filling', days }
}

export function createHistory(saved: Record<string, Point[]>) {
  const all = saved
  return {
    // True when it was written down: one point in each ten minutes is enough.
    add(host: string, at: number, used: number, total: number): boolean {
      const mine = all[host] ?? []
      const last = mine.at(-1)
      if (last && at - last[0] < STEP_MS) return false
      // Another disk, or one made bigger: what was before says nothing about it.
      const kept = last && Math.abs(last[2] - total) > total * 0.05 ? [] : mine
      all[host] = [...kept.filter(([t]) => at - t < KEEP_MS), [at, used, total]]
      return true
    },
    forecast: (host: string, now: number) => forecastOf(all[host] ?? [], now),
    text: () => JSON.stringify(all),
  }
}

export function sayForecast(f: Forecast | null, now: number): string {
  if (!f) return ''
  if (f.state === 'learning') { const h = Math.max(1, Math.ceil((f.readyAt - now) / 3_600_000)); return t(`约 ${h} 小时后能估算写满时间`, `can tell when it fills in about ${h} h`) }
  if (f.state === 'steady') return t('近几天没在变满', 'not filling up lately')
  if (f.days < 1) { const h = Math.max(1, Math.round(f.days * 24)); return t(`约 ${h} 小时后写满`, `full in about ${h} h`) }
  const d = Math.round(f.days)
  return t(`约 ${d} 天后写满`, `full in about ${d} day${d === 1 ? '' : 's'}`)
}

// --- what Docker keeps there ---

export type Part = Readonly<{ kind: string; size: number; free: number }>
export type DockerUse = Readonly<{ parts: readonly Part[]; at: number }>

const KINDS: Record<string, readonly [string, string]> = { Images: ['镜像', 'images'], Containers: ['容器', 'containers'], 'Local Volumes': ['卷', 'volumes'], 'Build Cache': ['构建缓存', 'build cache'] }
const UNITS: Record<string, number> = { B: 1, kB: 1e3, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12 }
const bytes = (s = '') => {
  const m = /^([\d.]+)\s*([kKMGT]?B)/.exec(s.trim())
  return m ? Math.round(Number(m[1]) * (UNITS[m[2]!] ?? 1)) : 0
}

// "Images|104.4GB|16.6GB (15%)", one line for each kind.
export function parseUse(out: string): Part[] {
  return out.split('\n').flatMap(line => {
    const [kind = '', size, free] = line.split('|')
    return KINDS[kind] ? [{ kind: t(...KINDS[kind]!), size: bytes(size), free: bytes(free) }] : []
  })
}

const uses = new Map<string, DockerUse | 'asking'>()
export const useOf = (host: string) => {
  const u = uses.get(host)
  return u && u !== 'asking' && u.parts.length > 0 ? u : null
}

// Once in half an hour at most, and only for a server the person has open.
export async function readUse($: EngineInterface, host: string) {
  const known = uses.get(host)
  const now = await $.clock.now()
  if (known === 'asking' || (known && now - known.at < 30 * 60_000)) return
  uses.set(host, 'asking')
  const got = await $.process.run(sshArgv(host), { stdin: `${SHIM}docker system df --format '{{.Type}}|{{.Size}}|{{.Reclaimable}}' 2>/dev/null\n`, timeoutMs: 30_000 }).catch(() => null)
  const parts = got?.exitCode === 0 ? parseUse(got.stdout) : []
  // Not asked again for a while either way: a server without Docker would be asked at every drawing.
  uses.set(host, { parts, at: now })
  if (parts.length > 0) $.ui.invalidate('ui.render')
}

export const gb = (n: number) => (n >= 1e9 ? `${n >= 1e11 ? Math.round(n / 1e9) : (n / 1e9).toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`)
