// What happened, as it is noticed: servers that went away and came back, containers that stopped, restarted or fell ill,
// a disk or memory filling up, and what became of each error. Names and states only, never a log line. Kept for a few
// days in a file of its own, so another window and the next start see the same; said aloud only when it matters.
import type { EngineInterface } from 'claude-code'
import { sayForecast } from './disk'
import { standing, titleOf, type Incident } from './incidents'
import { isHandled } from './restart'
import { fixBehind, sayCause } from './story'
import type { Stats } from './metrics'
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

// How busy a server usually is, learnt as it goes; and whether it is far above that now.
type Usual = Readonly<{ mean: number; n: number; isHigh: boolean; at: number }>
// Half an hour of measures before anything counts as unusual; after that, about the last hour weighs most.
const LEARN = 120
const WEIGH = 240
type Seen = { isLost: boolean; days: number | null; disk: number; memory: number; cpu: Usual; boxes: Map<string, { isRunning: boolean; isUnhealthy: boolean; uptime: number | null; id: string }> | null }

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

  // Busy is no news for a server that always is: only far above its usual, for a whole minute.
  function seeCpu(out: Event[], host: string, s: Stats, u: Usual, now: number, at: number): Usual {
    const cpu = s.cpu!
    if (u.isHigh) {
      if (cpu >= u.mean + 15) return { ...u, at }
      add(out, now, 'good', host, '', `CPU 回到 ${Math.round(cpu)}%`)
      return { ...u, isHigh: false, at }
    }
    const last = s.cpuTrend.slice(-4)
    if (u.n >= LEARN && last.length === 4 && last.every(x => x >= Math.max(50, u.mean + 30))) {
      add(out, now, 'warn', host, '', `CPU 异常偏高 ${Math.round(cpu)}%，平时约 ${Math.round(u.mean)}%`)
      return { ...u, isHigh: true, at }
    }
    const n = u.n + 1
    return { mean: u.mean + (cpu - u.mean) / Math.min(n, WEIGH), n, isHigh: false, at }
  }

  function seeMachine(out: Event[], m: Machine, now: number) {
    const was = machines.get(m.host)
    const s = m.isUp ? m.stats : null
    const boxes = s ? new Map(s.containers.map(c => [c.name, { isRunning: c.isRunning, isUnhealthy: c.isUnhealthy, uptime: uptimeOf(c.status), id: c.id }])) : null
    const days = m.forecast?.state === 'filling' ? m.forecast.days : m.forecast ? Infinity : null
    const usual = was?.cpu ?? { mean: 0, n: 0, isHigh: false, at: 0 }
    const cpu = s && s.cpu !== null && m.statsAt !== usual.at ? seeCpu(out, m.host, s, usual, now, m.statsAt) : usual
    machines.set(m.host, { isLost: m.isLost, days: days ?? was?.days ?? null, disk: s?.disk ?? was?.disk ?? 0, memory: s?.memory ?? was?.memory ?? 0, cpu, boxes: boxes ?? was?.boxes ?? null })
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
      // Removed and made again under its name, as a release does: not a crash, and its stop and start are part of it.
      else if (before.id && c.id && before.id !== c.id) add(out, now, 'info', m.host, c.name, c.isRunning ? '重新部署了' : '重新创建了，还没启动')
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
  const stageOf = (i: Incident) => i.isIgnored ? 'ignored' : i.undo?.state === 'merged' ? 'undone'
    : i.pr?.state === 'merged' ? (i.deploy?.state === 'verified' ? 'verified' : i.deploy?.state === 'deployed' ? 'deployed' : i.isAutoMerged ? 'automerged' : 'merged') : i.pr?.state === 'closed' ? 'closed'
    : i.status === 'failed' || i.status === 'analysed' ? i.status : i.autoAt !== null || (i.isAutoMerged && i.pr?.state === 'open') ? 'auto' : i.verdict ? i.verdict.size : i.pr ? 'pr' : i.status === 'pushed' ? 'pushed'
    : i.deploy?.state === 'regressed' ? 'regressed' : 'found'
  const SAYS: Record<string, [Level, string]> = {
    found: ['bad', '出现异常'], pushed: ['info', '已修好，分支已推送'], pr: ['info', '已修好，开了 PR，等 CI'], small: ['good', '小问题，可以合并'], big: ['warn', '修好了，等你看看'],
    failed: ['bad', '没修好，要你处理'], analysed: ['warn', '分析完了，看建议'], merged: ['good', '已合并'], automerged: ['good', '已自动合并'], auto: ['info', '小问题，10 分钟后自动合并'], deployed: ['info', '新版本已上线，观察一小时'],
    verified: ['good', '上线一小时没再出现，修好了'], regressed: ['bad', '上线后又出现了，重新修复'], closed: ['info', '不要了，PR 已关闭'], undone: ['info', '合并已撤销'], ignored: ['info', '设为不用管'],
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
      const fix = stage === 'found' ? fixBehind(i, all) : null
      const cause = stage === 'found' ? [sayCause(i, events), fix?.pr ? `可能是修复 #${fix.pr.number} 上线引起的` : ''].filter(Boolean).join('，') : ''
      add(out, now, level, host, box, `${titleOf(i)}：${says}${cause ? `，${cause}` : ''}${i.pr && (stage === 'pr' || stage === 'merged' || stage === 'automerged') ? ` #${i.pr.number}` : ''}`, i.id)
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

// Only when there is something for the person to do, and only in the window they look at.
export function tell($: EngineInterface, i: Incident) {
  if (standing(i) !== 'yours') return
  const says = i.trouble ? '没有按意见改成，PR 保持原样' : i.status === 'failed' ? '没能修好，需要你处理' : i.status === 'analysed' ? '分析完成，看建议' : i.verdict?.size === 'small' ? '已修好，是小问题，等你合并' : '已修好，等你看过再合并'
  $.ui.toast(`Scout：${titleOf(i)} ${says}`)
}

// --- said aloud ---

const told = new Map<string, { at: number; level: Level }>()

// What is worth a notification: what went wrong, and an error that waits for the person. Once in a while for each
// thing, however often it happens; and the same notification turns to good news when it mends.
// Under what name it is said, or null for nothing to say.
export function aloud(e: Event, now: number, told: Map<string, { at: number; level: Level }>): string | null {
  // A new error is news about its container: the stop that comes with it, or the next error there, is not said again.
  const isFound = e.incident !== null && e.text.includes('：出现异常')
  const key = e.incident !== null && !isFound ? `incident-${e.incident}` : e.box ? `${e.host}/${e.box}` : /^(磁盘|内存|CPU)/.test(e.text) ? `${e.host}-${e.text.slice(0, 2)}` : e.host
  // A disk full in a week is for the daily note, not for now.
  const isLater = e.level === 'warn' && e.text.startsWith('磁盘按现在的速度')
  const last = told.get(key)
  const isMend = e.level === 'good' && last !== undefined && last.level !== 'good'
  const isNews = e.level === 'bad' || (e.level === 'warn' && e.incident === null) || (e.incident !== null && /可以合并|等你看看|要你处理|看建议|自动合并|又出现了/.test(e.text))
  if (!isMend && (!isNews || isLater || (last && last.level !== 'good' && now - last.at < QUIET_MS))) return null
  told.set(key, { at: now, level: e.level })
  return key
}

export const isMuted = (e: Event, muted: readonly string[]) => e.box !== '' && muted.includes(`${e.host}/${e.box}`)

// `muted`: containers ("host/name") the person asked not to hear about.
export async function tellAloud($: EngineInterface, fresh: readonly Event[], now: number, muted: readonly string[] = []) {
  for (const e of fresh) {
    if (isMuted(e, muted)) continue
    const key = aloud(e, now, told)
    if (!key) continue
    const where = e.box ? `${e.host} · ${e.box}` : e.host
    await $.ui.notify(e.incident !== null ? e.text : `${where} ${e.text}`, { title: e.level === 'good' ? 'Scout · 已恢复' : 'Scout', key }).catch(() => null)
  }
}
