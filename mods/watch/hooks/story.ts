// An error in a sentence: what it began after, where, how often, and whether it is getting worse.
import type { Event } from './events'
import type { Incident } from './incidents'
import { t } from './i18n'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const two = (n: number) => String(n).padStart(2, '0')
const hhmm = (at: number) => { const d = new Date(at); return `${two(d.getHours())}:${two(d.getMinutes())}` }
export function span(ms: number): string {
  if (ms < MINUTE) return t('不到 1 分钟', 'under a minute')
  const [n, zh, en] = ms < HOUR ? [Math.round(ms / MINUTE), '分钟', 'minute'] : ms < 48 * HOUR ? [Math.round(ms / HOUR), '小时', 'hour'] : [Math.round(ms / (24 * HOUR)), '天', 'day']
  return t(`${n} ${zh}`, `${n} ${en}${n === 1 ? '' : 's'}`)
}

// What an event is about; a record from before events said so is read by its Chinese words.
export function kindOf(e: Event): string {
  if (e.kind) return e.kind
  const old: readonly [RegExp, string][] = [[/^重新部署了$/, 'redeployed'], [/^重新创建了/, 'recreated'], [/^被删除了$/, 'deleted'], [/^磁盘按现在的速度/, 'disk-week'], [/：出现异常/, 'incident:found'],
    [/^CPU 异常偏高/, 'cpu-high'], [/^CPU 回到/, 'cpu-ok'], [/^磁盘用了/, 'disk-full'], [/^磁盘降到/, 'disk-ok'], [/^内存用了/, 'memory-full'], [/^内存降到/, 'memory-ok']]
  return old.find(([pattern]) => pattern.test(e.text))?.[1] ?? ''
}
const isDeploy = (e: Event) => kindOf(e) === 'redeployed' || kindOf(e) === 'recreated'

// The last release of a container it was seen in, shortly before it was first seen: the likeliest cause. A release is
// noticed with the next measure, so up to a minute after the error may still be the one.
export function causeOf(i: Pick<Incident, 'places' | 'firstAt'>, events: readonly Event[]): Event | null {
  const first = Date.parse(i.firstAt)
  return events.filter(e => isDeploy(e) && i.places.includes(`${e.host}/${e.box}`) && e.at <= first + MINUTE && first - e.at < 24 * HOUR).at(-1) ?? null
}

// "14:02 web redeployed, 3 minutes later this began": empty when no release comes before it.
export function sayCause(i: Pick<Incident, 'places' | 'firstAt' | 'finding'>, events: readonly Event[]): string {
  const d = causeOf(i, events)
  if (!d) return ''
  const commit = i.finding.commit?.slice(0, 7)
  const after = span(Math.max(0, Date.parse(i.firstAt) - d.at))
  return t(`${hhmm(d.at)} ${d.box} 重新部署${commit ? `（版本 ${commit}）` : ''}后 ${after}开始出现`, `Began ${after} after ${d.box} was redeployed at ${hhmm(d.at)}${commit ? ` (version ${commit})` : ''}`)
}

export type Trend = Readonly<{ hour: number; before: number; perHour: readonly number[]; says: string; isRising: boolean }>

// The last day by the hour, the newest last; and in words, how it goes.
export function trendOf(i: Pick<Incident, 'hits' | 'lastAt'>, now: number): Trend {
  const hits = i.hits ?? []
  const perHour = Array.from({ length: 24 }, (_, n) => hits.filter(h => now - h >= (23 - n) * HOUR && now - h < (24 - n) * HOUR).length)
  const [hour, before] = [perHour[23]!, perHour[22]!]
  const quiet = now - Date.parse(i.lastAt)
  const isRising = hour >= 3 && hour > before * 1.5
  const says = quiet >= 10 * MINUTE ? t(`已经 ${span(quiet)}没再出现`, `not seen for ${span(quiet)}`) : isRising ? t(`最近一小时 ${hour} 次，在增加`, `${hour} in the last hour, rising`)
    : hour < before / 2 ? t(`最近一小时 ${hour} 次，在减少`, `${hour} in the last hour, falling`) : t(`最近一小时 ${hour} 次`, `${hour} in the last hour`)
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
  const names = boxes.slice(0, 3).join(t('、', ', '))
  return t(`影响 ${names}${boxes.length > 3 ? ` 等 ${boxes.length} 个` : ''}${hosts > 1 ? `，${hosts} 台服务器` : ''}`, `In ${names}${boxes.length > 3 ? ` and ${boxes.length - 3} more` : ''}${hosts > 1 ? ` on ${hosts} servers` : ''}`)
}
