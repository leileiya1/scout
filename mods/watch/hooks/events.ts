// What happened, as it is noticed: servers that went away and came back, containers that stopped, restarted or fell ill,
// a disk or memory filling up, and what became of each error. Names and states only, never a log line. Kept for a few
// days in a file of its own, so another window and the next start see the same; said aloud only when it matters.
import type { EngineInterface } from 'claude-code'
import { sayForecast } from './disk'
import { titleOf, type Incident } from './incidents'
import { isHandled } from './restart'
import type { Machine } from './view'

export type Level = 'bad' | 'warn' | 'good' | 'info'
export type Event = Readonly<{ at: number; level: Level; host: string; box: string; text: string; incident: number | null }>

const KEEP_MS = 3 * 24 * 60 * 60_000
const MOST = 500
const QUIET_MS = 10 * 60_000
const UNIT: Record<string, number> = { second: 1, minute: 60, hour: 3600, day: 86400, week: 604800, month: 2592000, year: 31536000 }

// "Up 3 weeks (healthy)": how long it has run, roughly; Docker rounds, but never down.
export function uptimeOf(status: string): number | null {
  const m = /^Up (\d+|About an?|Less than a) (second|minute|hour|day|week|month|year)/.exec(status)
  return m ? (/^\d/.test(m[1]!) ? Number(m[1]) : m[1]!.startsWith('Less') ? 0 : 1) * UNIT[m[2]!]! : null
}
const exitOf = (status: string) => /^Exited \((\d+)\)/.exec(status)?.[1] ?? null

type Seen = { isLost: boolean; days: number | null; disk: number; memory: number; boxes: Map<string, { isRunning: boolean; isUnhealthy: boolean; uptime: number | null }> | null }

export function readEvents(text: string | null, now: number): Event[] {
  try {
    const all = (JSON.parse(text ?? '[]') as Event[]).filter(e => typeof e.at === 'number' && typeof e.text === 'string')
    return all.filter(e => now - e.at < KEEP_MS).slice(-MOST)
  } catch {
    return []
  }
}

export function createJournal(saved: Event[]) {
  let events = saved
  const machines = new Map<string, Seen>()
  let incidents: Map<number, string> | null = null
  const add = (out: Event[], at: number, level: Level, host: string, box: string, text: string, incident: number | null = null) => out.push({ at, level, host, box, text, incident })

  function seeMachine(out: Event[], m: Machine, now: number) {
    const was = machines.get(m.host)
    const s = m.isUp ? m.stats : null
    const boxes = s ? new Map(s.containers.map(c => [c.name, { isRunning: c.isRunning, isUnhealthy: c.isUnhealthy, uptime: uptimeOf(c.status) }])) : null
    const days = m.forecast?.state === 'filling' ? m.forecast.days : m.forecast ? Infinity : null
    machines.set(m.host, { isLost: m.isLost, days: days ?? was?.days ?? null, disk: s?.disk ?? was?.disk ?? 0, memory: s?.memory ?? was?.memory ?? 0, boxes: boxes ?? was?.boxes ?? null })
    if (!was) {
      if (m.isLost) add(out, now, 'bad', m.host, '', '连不上')
      return
    }
    if (m.isLost && !was.isLost) add(out, now, 'bad', m.host, '', '连不上')
    if (!m.isLost && was.isLost && m.isUp) add(out, now, 'good', m.host, '', '恢复连接')
    // Each step nearer, once: a week, then a day.
    for (const [within, level] of [[1, 'bad'], [7, 'warn']] as const) {
      if (days !== null && days <= within && (was.days === null || was.days > within)) {
        add(out, now, level, m.host, '', `磁盘按现在的速度${sayForecast(m.forecast, now)}`)
        break
      }
    }
    if (!s) return
    if (s.disk >= 90 && was.disk < 90) add(out, now, 'warn', m.host, '', `磁盘用了 ${Math.round(s.disk)}%`)
    if (s.disk < 85 && was.disk >= 90) add(out, now, 'good', m.host, '', `磁盘降到 ${Math.round(s.disk)}%`)
    if (s.memory >= 95 && was.memory < 95) add(out, now, 'warn', m.host, '', `内存用了 ${Math.round(s.memory)}%`)
    if (s.memory < 90 && was.memory >= 95) add(out, now, 'good', m.host, '', `内存降到 ${Math.round(s.memory)}%`)
    // Only what changed while it was watched: what was stopped before is no news.
    if (!was.boxes) return
    for (const c of s.containers) {
      const before = was.boxes.get(c.name)
      if (isHandled(`${m.host}/${c.name}`, now)) continue
      // A new one may be in trouble by the time it is first seen.
      const code = exitOf(c.status)
      const isNormal = code === null || code === '0' || code === '143'
      if (!before) add(out, now, c.isUnhealthy && c.isRunning ? 'bad' : !c.isRunning && !isNormal ? 'bad' : 'info', m.host, c.name, c.isUnhealthy && c.isRunning ? '新出现，不健康' : !c.isRunning && !isNormal ? `新出现，已退出，退出码 ${code}` : '新出现')
      else if (before.isRunning && !c.isRunning) {
        add(out, now, isNormal ? 'info' : 'bad', m.host, c.name, code ? `停止了，退出码 ${code}` : '停止了')
      } else if (!before.isRunning && c.isRunning) add(out, now, 'good', m.host, c.name, '启动了')
      else if (c.isRunning && before.uptime !== null && (uptimeOf(c.status) ?? Infinity) + 60 < before.uptime) add(out, now, 'warn', m.host, c.name, '重启了')
      if (c.isUnhealthy && before && !before.isUnhealthy && c.isRunning) add(out, now, 'bad', m.host, c.name, '不健康')
      if (!c.isUnhealthy && before?.isUnhealthy && c.isRunning) add(out, now, 'good', m.host, c.name, '恢复健康')
    }
    for (const name of was.boxes.keys()) if (!s.containers.some(c => c.name === name)) add(out, now, 'info', m.host, name, '被删除了')
  }

  // Where an error stands, in a word; a change of that word is news.
  const stageOf = (i: Incident) => i.undo?.state === 'merged' ? 'undone' : i.pr?.state === 'merged' ? 'merged' : i.pr?.state === 'closed' ? 'closed'
    : i.status === 'failed' || i.status === 'analysed' ? i.status : i.verdict ? i.verdict.size : i.pr ? 'pr' : i.status === 'pushed' ? 'pushed' : 'found'
  const SAYS: Record<string, [Level, string]> = {
    found: ['bad', '出现异常'], pushed: ['info', '已修好，分支已推送'], pr: ['info', '已修好，开了 PR，等 CI'], small: ['good', '小问题，可以合并'], big: ['warn', '修好了，等你看看'],
    failed: ['bad', '没修好，要你处理'], analysed: ['warn', '分析完了，看建议'], merged: ['good', '已合并'], closed: ['info', '不要了，PR 已关闭'], undone: ['info', '合并已撤销'],
  }

  function seeIncidents(out: Event[], all: readonly Incident[], now: number) {
    const first = incidents === null
    const was = incidents ?? new Map()
    incidents = new Map(all.map(i => [i.id, stageOf(i)]))
    if (first) return
    for (const i of all) {
      const stage = incidents.get(i.id)!
      if (was.get(i.id) === stage) continue
      const [host = '', box = ''] = (i.places[0] ?? '').split('/')
      const [level, says] = SAYS[stage]!
      add(out, now, level, host, box, `${titleOf(i)}：${says}${i.pr && (stage === 'pr' || stage === 'merged') ? ` #${i.pr.number}` : ''}`, i.id)
    }
  }

  return {
    events: () => events,
    // What is new since the last look.
    // `done`: what the person did, said as it is.
    see(all: readonly Machine[], book: readonly Incident[], now: number, done: readonly Event[] = []): Event[] {
      const out: Event[] = [...done]
      for (const m of all) seeMachine(out, m, now)
      for (const host of [...machines.keys()]) if (!all.some(m => m.host === host)) machines.delete(host)
      seeIncidents(out, book, now)
      if (out.length > 0) events = [...events, ...out].filter(e => now - e.at < KEEP_MS).slice(-MOST)
      return out
    },
  }
}

// --- said aloud ---

const told = new Map<string, { at: number; level: Level }>()

// What is worth a notification: what went wrong, and an error that waits for the person. Once in a while for each
// thing, however often it happens; and the same notification turns to good news when it mends.
// Under what name it is said, or null for nothing to say.
export function aloud(e: Event, now: number, told: Map<string, { at: number; level: Level }>): string | null {
  const key = e.incident !== null ? `incident-${e.incident}` : e.box ? `${e.host}/${e.box}` : e.text.startsWith('磁盘') || e.text.startsWith('内存') ? `${e.host}-${e.text.slice(0, 2)}` : e.host
  const last = told.get(key)
  const isMend = e.level === 'good' && last !== undefined && last.level !== 'good'
  const isNews = e.level === 'bad' || (e.level === 'warn' && e.incident === null) || (e.incident !== null && /可以合并|等你看看|要你处理|看建议/.test(e.text))
  if (!isMend && (!isNews || (last && last.level !== 'good' && now - last.at < QUIET_MS))) return null
  told.set(key, { at: now, level: e.level })
  return key
}

export async function tellAloud($: EngineInterface, fresh: readonly Event[], now: number) {
  for (const e of fresh) {
    const key = aloud(e, now, told)
    if (!key) continue
    const where = e.box ? `${e.host} · ${e.box}` : e.host
    await $.ui.notify(e.incident !== null ? e.text : `${where} ${e.text}`, { title: e.level === 'good' ? 'Scout · 已恢复' : 'Scout', key }).catch(() => null)
  }
}
