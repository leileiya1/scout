// 维护时段：人在面板上给一台（或全部）服务器按下“维护中”，选 30 分钟到 2 小时，到点自己结束，也可以提前结束。
// 只改变 Scout 怎么看这台服务器，不碰服务器本身。
import type { Event } from './events'
import { allHosts, type Config } from './targets'
import type { Machine } from './view'
import { t } from './i18n'

/** 一台服务器的一个维护时段，毫秒时间戳，含 from 不含 until。 */
export type Window = Readonly<{ from: number; until: number }>

const MINUTE = 60_000
// 一次最长一天：防止写错的配置让一台服务器永远不报警。
const LONGEST = 24 * 60 * MINUTE
// 结束后再留一天：断线期间积下的日志重连后才读到，要按日志里的时间判断它是不是发生在维护期间。
const KEPT = 24 * 60 * MINUTE
const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/

/** 从 config.json 读维护时段；不合规的条目直接丢掉（不让整个配置失效，因为这里只会让 Scout 少报，不会多做）。 */
export function readMaintenance(raw: unknown): Record<string, Window> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).flatMap(([host, w]) => {
    const { from, until } = (w ?? {}) as Record<string, unknown>
    const isOk = NAME.test(host) && Number.isSafeInteger(from) && Number.isSafeInteger(until) && (until as number) >= (from as number) && (until as number) - (from as number) <= LONGEST
    return isOk ? [[host, { from: from as number, until: until as number }]] : []
  }))
}

/** 这台服务器在 `at` 这个时刻是否在维护中。`at` 可以是现在，也可以是一条日志自己的时间。 */
export function inMaintenance(c: Config | null, host: string, at: number): boolean {
  const w = c?.maintenance[host]
  return !!w && at >= w.from && at < w.until
}

/** 现在在维护中的服务器，以及各自到什么时候结束。 */
export function maintaining(c: Config | null, now: number): Map<string, number> {
  return new Map(Object.entries(c?.maintenance ?? {}).filter(([host]) => inMaintenance(c, host, now)).map(([host, w]) => [host, w.until]))
}

/**
 * 进入或结束维护。`host` 为 null 指全部服务器；`minutes` 为 0 是提前结束。
 *
 * 已经在维护中再按一次时长，是从现在起延长，开始时间不变。提前结束不删条目，而是把结束时间改成现在，
 * 这样重连后才读到的、发生在维护期间的退出仍然按维护处理。早已结束一天以上的条目顺手清掉。
 */
export function maintain(host: string | null, minutes: number, now: number): (c: Config) => Config {
  return c => {
    const kept = Object.entries(c.maintenance).filter(([, w]) => now - w.until < KEPT)
    const next: Record<string, Window> = Object.fromEntries(kept)
    for (const h of host ? [host] : allHosts(c)) {
      const was = next[h]
      const isOn = !!was && now >= was.from && now < was.until
      if (minutes === 0) {
        if (isOn) next[h] = { from: was.from, until: now }
      } else {
        const from = isOn ? was.from : now
        next[h] = { from, until: Math.min(now + minutes * MINUTE, from + LONGEST) }
      }
    }
    return { ...c, maintenance: next }
  }
}

let watched = new Set<string>()

/**
 * 维护刚结束（到点或提前结束）的服务器，如果还连不上、或有被监听的容器还停着，各给一条“维护结束了还没好”的动静。
 *
 * 维护期间的动静不通知，而“连不上”“停了”只在变化的那一刻记一次；不补这一条，维护期间坏掉、结束后也没好的
 * 服务器就永远不会通知。只在负责监听的窗口里调用，换窗口监听时会漏掉正在结束的那一次，可以接受。
 */
export function leftAfter(c: Config | null, machines: readonly Machine[], now: number): Event[] {
  const active = maintaining(c, now)
  const ended = [...watched].filter(host => !active.has(host))
  watched = new Set(active.keys())
  return ended.flatMap((host): Event[] => {
    const m = machines.find(x => x.host === host)
    if (!m) return []
    if (m.isLost) return [{ at: now, level: 'bad', host, box: '', text: t('维护结束了，但还连不上', 'still unreachable after maintenance'), incident: null, kind: 'maintenance-left' }]
    return m.boxes.filter(b => !b.isUp).map(b => ({ at: now, level: 'bad', host, box: b.name, text: t('维护结束了，但还没起来', 'still down after maintenance'), incident: null, kind: 'maintenance-left' }))
  })
}
