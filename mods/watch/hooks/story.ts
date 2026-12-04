// An error in a sentence: what it began after, where, how often, and whether it is getting worse.
import type { Event } from './events'
import type { Incident } from './incidents'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const two = (n: number) => String(n).padStart(2, '0')
const hhmm = (at: number) => { const d = new Date(at); return `${two(d.getHours())}:${two(d.getMinutes())}` }
export const span = (ms: number) => (ms < MINUTE ? '不到 1 分钟' : ms < HOUR ? `${Math.round(ms / MINUTE)} 分钟` : ms < 48 * HOUR ? `${Math.round(ms / HOUR)} 小时` : `${Math.round(ms / (24 * HOUR))} 天`)

const isDeploy = (e: Event) => e.text === '重新部署了' || e.text.startsWith('重新创建了')

// The last release of a container it was seen in, shortly before it was first seen: the likeliest cause. A release is
// noticed with the next measure, so up to a minute after the error may still be the one.
export function causeOf(i: Pick<Incident, 'places' | 'firstAt'>, events: readonly Event[]): Event | null {
  const first = Date.parse(i.firstAt)
  return events.filter(e => isDeploy(e) && i.places.includes(`${e.host}/${e.box}`) && e.at <= first + MINUTE && first - e.at < 24 * HOUR).at(-1) ?? null
}

// "14:02 重新部署后 3 分钟开始出现": empty when no release comes before it.
export function sayCause(i: Pick<Incident, 'places' | 'firstAt' | 'finding'>, events: readonly Event[]): string {
  const d = causeOf(i, events)
  if (!d) return ''
  const version = i.finding.commit ? `（版本 ${i.finding.commit.slice(0, 7)}）` : ''
  return `${hhmm(d.at)} ${d.box} 重新部署${version}后 ${span(Math.max(0, Date.parse(i.firstAt) - d.at))}开始出现`
}

export type Trend = Readonly<{ hour: number; before: number; perHour: readonly number[]; says: string; isRising: boolean }>

// The last day by the hour, the newest last; and in words, how it goes.
export function trendOf(i: Pick<Incident, 'hits' | 'lastAt'>, now: number): Trend {
  const hits = i.hits ?? []
  const perHour = Array.from({ length: 24 }, (_, n) => hits.filter(h => now - h >= (23 - n) * HOUR && now - h < (24 - n) * HOUR).length)
  const [hour, before] = [perHour[23]!, perHour[22]!]
  const quiet = now - Date.parse(i.lastAt)
  const isRising = hour >= 3 && hour > before * 1.5
  const says = quiet >= 10 * MINUTE ? `已经 ${span(quiet)}没再出现` : isRising ? `最近一小时 ${hour} 次，在增加` : hour < before / 2 ? `最近一小时 ${hour} 次，在减少` : `最近一小时 ${hour} 次`
  return { hour, before, perHour, says, isRising }
}

// A merged fix of Scout's that went out where this error was seen, shortly before it was first seen: maybe its cause.
const AFTER_MS = 2 * HOUR
export function fixBehind(i: Incident, all: readonly Incident[]): Incident | null {
  const first = Date.parse(i.firstAt)
  return all.find(f => {
    const d = f.deploy
    return f !== i && f.pr?.state === 'merged' && f.undo?.state !== 'merged' && (d?.state === 'deployed' || d?.state === 'verified') &&
      f.places.some(p => i.places.includes(p)) && first >= d.at - MINUTE && first - d.at < AFTER_MS
  }) ?? null
}
// The other way round: new errors that came where a fix went out, soon after.
export const brokeAfter = (f: Incident, all: readonly Incident[]) => all.filter(i => fixBehind(i, all) === f)

// Where: the containers it was seen in, and on how many servers.
export function sayWhere(i: Pick<Incident, 'places'>): string {
  const boxes = [...new Set(i.places.map(p => p.split('/')[1]))]
  const hosts = new Set(i.places.map(p => p.split('/')[0])).size
  return `影响 ${boxes.slice(0, 3).join('、')}${boxes.length > 3 ? ` 等 ${boxes.length} 个` : ''}${hosts > 1 ? `，${hosts} 台服务器` : ''}`
}
