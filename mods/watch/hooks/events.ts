// What happened, as it is noticed: servers that went away and came back, containers that stopped, restarted or fell ill,
// a disk or memory filling up, and what became of each error. Names and states only, never a log line. Kept for a few
// days in a file of its own, so another window and the next start see the same; said aloud only when it matters.
import type { EngineInterface } from 'claude-code'
import { sayForecast } from './disk'
import { standing, titleOf, type Incident } from './incidents'
import { isHandled } from './restart'
import { fixBehind, kindOf, sayCause } from './story'
import { t } from './i18n'
import type { Stats } from './metrics'
import { sayHealth, sayTrouble } from './health'
import { labelOf, sayDate, sayDue, stageOf as certStage, type Stage } from './cert'
import type { Machine } from './view'

export type Level = 'bad' | 'warn' | 'good' | 'info'
// `kind` says what happened whatever language `text` is in; records from before it have none (story.ts: kindOf).
export type Event = Readonly<{ at: number; level: Level; host: string; box: string; text: string; incident: number | null; kind?: string }>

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
type Seen = { isLost: boolean; days: number | null; disk: number; memory: number; cpu: Usual; checks: Map<string, string>; certs: Map<string, Stage>; boxes: Map<string, { isRunning: boolean; isUnhealthy: boolean; uptime: number | null; id: string }> | null }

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
  const add = (out: Event[], at: number, level: Level, host: string, box: string, kind: string, text: string, incident: number | null = null) => out.push({ at, level, host, box, text, incident, kind })

  // Busy is no news for a server that always is: only far above its usual, for a whole minute.
  function seeCpu(out: Event[], host: string, s: Stats, u: Usual, now: number, at: number): Usual {
    const cpu = s.cpu!
    if (u.isHigh) {
      if (cpu >= u.mean + 15) return { ...u, at }
      add(out, now, 'good', host, '', 'cpu-ok', t(`CPU 回到 ${Math.round(cpu)}%`, `CPU back to ${Math.round(cpu)}%`))
      return { ...u, isHigh: false, at }
    }
    const last = s.cpuTrend.slice(-4)
    if (u.n >= LEARN && last.length === 4 && last.every(x => x >= Math.max(50, u.mean + 30))) {
      add(out, now, 'warn', host, '', 'cpu-high', t(`CPU 异常偏高 ${Math.round(cpu)}%，平时约 ${Math.round(u.mean)}%`, `CPU unusually high at ${Math.round(cpu)}%, usually about ${Math.round(u.mean)}%`))
      return { ...u, isHigh: true, at }
    }
    const n = u.n + 1
    return { mean: u.mean + (cpu - u.mean) / Math.min(n, WEIGH), n, isHigh: false, at }
  }

  // 健康检查：没有响应、变慢、恢复各说一次。“等待”（刚开始、只失败一次、服务器没连上）不算变化，沿用上次的结论，
  // 所以断线重连后同一个故障不会再报一遍。事件挂在检查的名字下（box），静音、合并通知都按它走。
  function seeChecks(out: Event[], m: Machine, was: Map<string, string> | undefined, now: number): Map<string, string> {
    const seen = new Map<string, string>()
    for (const h of m.checks) {
      const before = was?.get(h.name)
      const state = h.state === 'waiting' ? before : h.state
      if (state) seen.set(h.name, state)
      if (state === before || h.state === 'waiting') continue
      if (h.state === 'down') add(out, now, 'bad', m.host, h.name, 'check-down', sayTrouble(h))
      else if (h.state === 'slow') add(out, now, 'warn', m.host, h.name, 'check-slow', sayTrouble(h))
      else if (h.state === 'up' && (before === 'down' || before === 'slow')) add(out, now, 'good', m.host, h.name, 'check-ok', t(`恢复了，${sayHealth(h)}`, `answering again, ${sayHealth(h)}`))
    }
    return seen
  }

  // 证书：进入“两周内”“三天内”“已过期”各说一次，换了新证书说一声。还没读到的沿用上次的结论。
  // 重启 Claude 后内存里的结论没了，所以再查一遍三天内的记录：同一张证书同一个阶段说过就不再说，免得每次打开都提醒一遍。
  function seeCerts(out: Event[], m: Machine, was: Map<string, Stage> | undefined, now: number): Map<string, Stage> {
    const seen = new Map<string, Stage>()
    for (const c of m.certs) {
      const name = labelOf(c)
      const [before, stage] = [was?.get(name), certStage(c, now)]
      if (stage) seen.set(name, stage)
      else if (before) seen.set(name, before)
      if (!stage || stage === before) continue
      if (stage === 'ok') {
        if (before) add(out, now, 'good', m.host, name, 'cert-renewed', t(`换了新证书，有效到 ${sayDate(c.until!)}`, `renewed, valid until ${sayDate(c.until!)}`))
        continue
      }
      const kind = `cert-${stage}`
      if (events.some(e => e.host === m.host && e.box === name && e.kind === kind)) continue
      add(out, now, stage === 'soon' ? 'warn' : 'bad', m.host, name, kind, sayDue(c, now))
    }
    return seen
  }

  function seeMachine(out: Event[], m: Machine, now: number) {
    const was = machines.get(m.host)
    const s = m.isUp ? m.stats : null
    const boxes = s ? new Map(s.containers.map(c => [c.name, { isRunning: c.isRunning, isUnhealthy: c.isUnhealthy, uptime: uptimeOf(c.status), id: c.id }])) : null
    const days = m.forecast?.state === 'filling' ? m.forecast.days : m.forecast ? Infinity : null
    const usual = was?.cpu ?? { mean: 0, n: 0, isHigh: false, at: 0 }
    const cpu = s && s.cpu !== null && m.statsAt !== usual.at ? seeCpu(out, m.host, s, usual, now, m.statsAt) : usual
    const checks = seeChecks(out, m, was?.checks, now)
    const certs = seeCerts(out, m, was?.certs, now)
    machines.set(m.host, { isLost: m.isLost, days: days ?? was?.days ?? null, disk: s?.disk ?? was?.disk ?? 0, memory: s?.memory ?? was?.memory ?? 0, cpu, checks, certs, boxes: boxes ?? was?.boxes ?? null })
    if (!was) {
      if (m.isLost) add(out, now, 'bad', m.host, '', 'lost', t('连不上', 'cannot be reached'))
      return
    }
    if (m.isLost && !was.isLost) add(out, now, 'bad', m.host, '', 'lost', t('连不上', 'cannot be reached'))
    if (!m.isLost && was.isLost && m.isUp) add(out, now, 'good', m.host, '', 'back', t('恢复连接', 'reachable again'))
    // Each step nearer, once: a week, then a day.
    for (const [within, level] of [[1, 'bad'], [7, 'warn']] as const) {
      if (days !== null && days <= within && (was.days === null || was.days > within)) {
        add(out, now, level, m.host, '', within === 1 ? 'disk-day' : 'disk-week', t(`磁盘按现在的速度${sayForecast(m.forecast, now)}`, `disk at this pace: ${sayForecast(m.forecast, now)}`))
        break
      }
    }
    if (!s) return
    if (s.disk >= 90 && was.disk < 90) add(out, now, 'warn', m.host, '', 'disk-full', t(`磁盘用了 ${Math.round(s.disk)}%`, `disk ${Math.round(s.disk)}% full`))
    if (s.disk < 85 && was.disk >= 90) add(out, now, 'good', m.host, '', 'disk-ok', t(`磁盘降到 ${Math.round(s.disk)}%`, `disk down to ${Math.round(s.disk)}%`))
    if (s.memory >= 95 && was.memory < 95) add(out, now, 'warn', m.host, '', 'memory-full', t(`内存用了 ${Math.round(s.memory)}%`, `memory ${Math.round(s.memory)}% used`))
    if (s.memory < 90 && was.memory >= 95) add(out, now, 'good', m.host, '', 'memory-ok', t(`内存降到 ${Math.round(s.memory)}%`, `memory down to ${Math.round(s.memory)}%`))
    // Only what changed while it was watched: what was stopped before is no news.
    if (!was.boxes) return
    for (const c of s.containers) {
      const before = was.boxes.get(c.name)
      if (isHandled(`${m.host}/${c.name}`, now)) continue
      // A new one may be in trouble by the time it is first seen.
      const code = exitOf(c.status)
      const isNormal = code === null || code === '0' || code === '143'
      if (!before) add(out, now, c.isUnhealthy && c.isRunning ? 'bad' : !c.isRunning && !isNormal ? 'bad' : 'info', m.host, c.name, 'new', c.isUnhealthy && c.isRunning ? t('新出现，不健康', 'new, and unhealthy') : !c.isRunning && !isNormal ? t(`新出现，已退出，退出码 ${code}`, `new, and exited with ${code}`) : t('新出现', 'new'))
      // Removed and made again under its name, as a release does: not a crash, and its stop and start are part of it.
      else if (before.id && c.id && before.id !== c.id) add(out, now, 'info', m.host, c.name, c.isRunning ? 'redeployed' : 'recreated', c.isRunning ? t('重新部署了', 'redeployed') : t('重新创建了，还没启动', 'recreated, not started yet'))
      else if (before.isRunning && !c.isRunning) {
        add(out, now, isNormal ? 'info' : 'bad', m.host, c.name, 'stopped', code ? t(`停止了，退出码 ${code}`, `stopped with exit code ${code}`) : t('停止了', 'stopped'))
      } else if (!before.isRunning && c.isRunning) add(out, now, 'good', m.host, c.name, 'started', t('启动了', 'started'))
      else if (c.isRunning && before.uptime !== null && (uptimeOf(c.status) ?? Infinity) + 60 < before.uptime) add(out, now, 'warn', m.host, c.name, 'restarted', t('重启了', 'restarted'))
      if (c.isUnhealthy && before && !before.isUnhealthy && c.isRunning) add(out, now, 'bad', m.host, c.name, 'unhealthy', t('不健康', 'unhealthy'))
      if (!c.isUnhealthy && before?.isUnhealthy && c.isRunning) add(out, now, 'good', m.host, c.name, 'healthy', t('恢复健康', 'healthy again'))
    }
    for (const name of was.boxes.keys()) if (!s.containers.some(c => c.name === name)) add(out, now, 'info', m.host, name, 'deleted', t('被删除了', 'removed'))
  }

  // Where an error stands, in a word; a change of that word is news.
  const stageOf = (i: Incident) => i.isIgnored ? 'ignored' : i.undo?.state === 'merged' ? 'undone'
    : i.pr?.state === 'merged' ? (i.deploy?.state === 'verified' ? 'verified' : i.deploy?.state === 'deployed' ? 'deployed' : i.isAutoMerged ? 'automerged' : 'merged') : i.pr?.state === 'closed' ? 'closed'
    : i.status === 'failed' || i.status === 'analysed' ? i.status : i.autoAt !== null || (i.isAutoMerged && i.pr?.state === 'open') ? 'auto' : i.verdict ? i.verdict.size : i.pr ? 'pr' : i.status === 'pushed' ? 'pushed'
    : i.deploy?.state === 'regressed' ? 'regressed' : 'found'
  const SAYS: Record<string, () => [Level, string]> = {
    found: () => ['bad', t('出现异常', 'new error')], pushed: () => ['info', t('已修好，分支已推送', 'fixed, branch pushed')], pr: () => ['info', t('已修好，开了 PR，等 CI', 'fixed, PR opened, waiting for CI')],
    small: () => ['good', t('小问题，可以合并', 'small, ready to merge')], big: () => ['warn', t('修好了，等你看看', 'fixed, waiting for your look')],
    failed: () => ['bad', t('没修好，要你处理', 'not fixed, needs you')], analysed: () => ['warn', t('分析完了，看建议', 'analysed, see the advice')], merged: () => ['good', t('已合并', 'merged')],
    automerged: () => ['good', t('已自动合并', 'merged by itself')], auto: () => ['info', t('小问题，10 分钟后自动合并', 'small, merges by itself in 10 minutes')], deployed: () => ['info', t('新版本已上线，观察一小时', 'new version is out, watching for an hour')],
    verified: () => ['good', t('上线一小时没再出现，修好了', 'an hour out without it: fixed')], regressed: () => ['bad', t('上线后又出现了，重新修复', 'back after the release, fixing again')],
    closed: () => ['info', t('不要了，PR 已关闭', 'dropped, PR closed')], undone: () => ['info', t('合并已撤销', 'merge undone')], ignored: () => ['info', t('设为不用管', 'left alone')],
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
      const [level, says] = SAYS[stage]!()
      const fix = stage === 'found' ? fixBehind(i, all) : null
      const cause = stage === 'found' ? [sayCause(i, events), fix?.pr ? t(`可能是修复 #${fix.pr.number} 上线引起的`, `maybe caused by fix #${fix.pr.number} going out`) : ''].filter(Boolean).join(t('，', ', ')) : ''
      add(out, now, level, host, box, `incident:${stage}`, `${titleOf(i)}${t('：', ': ')}${says}${cause ? `${t('，', ', ')}${cause}` : ''}${i.pr && (stage === 'pr' || stage === 'merged' || stage === 'automerged') ? ` #${i.pr.number}` : ''}`, i.id)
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
  const says = i.trouble ? t('没有按意见改成，PR 保持原样', 'could not make the change you asked; the PR stays as it was') : i.status === 'failed' ? t('没能修好，需要你处理', 'not fixed, needs you')
    : i.status === 'analysed' ? i.isFixedSince ? t('新代码已修好，重新部署就行', 'fixed in newer code; release it') : t('分析完成，看建议', 'analysed, see the advice') : i.verdict?.size === 'small' ? t('已修好，是小问题，等你合并', 'fixed, small, waiting for your merge') : t('已修好，等你看过再合并', 'fixed, waiting for your look before merging')
  $.ui.toast(`Scout: ${titleOf(i)} ${says}`)
}

// --- said aloud ---

const told = new Map<string, { at: number; level: Level }>()

// What is worth a notification: what went wrong, and an error that waits for the person. Once in a while for each
// thing, however often it happens; and the same notification turns to good news when it mends.
// Under what name it is said, or null for nothing to say.
export function aloud(e: Event, now: number, told: Map<string, { at: number; level: Level }>): string | null {
  // A new error is news about its container: the stop that comes with it, or the next error there, is not said again.
  const kind = kindOf(e)
  const isFound = kind === 'incident:found'
  const key = e.incident !== null && !isFound ? `incident-${e.incident}` : e.box ? `${e.host}/${e.box}` : /^(disk|memory|cpu)/.test(kind) ? `${e.host}-${kind.split('-')[0]}` : e.host
  // A disk full in a week is for the daily note, not for now.
  const isLater = kind === 'disk-week' && e.level === 'warn'
  const last = told.get(key)
  const isMend = e.level === 'good' && last !== undefined && last.level !== 'good'
  const isNews = e.level === 'bad' || (e.level === 'warn' && e.incident === null) || /^incident:(small|big|failed|analysed|auto|regressed)$/.test(kind)
  if (!isMend && (!isNews || isLater || (last && last.level !== 'good' && now - last.at < QUIET_MS))) return null
  told.set(key, { at: now, level: e.level })
  return key
}

export const isMuted = (e: Event, muted: readonly string[]) => e.box !== '' && muted.includes(`${e.host}/${e.box}`)

// --- the same on several servers ---

/** 一个合并中的通知：哪些服务器、从什么时候开始、合并后用哪个 key、单台时先发的那条的 key。 */
type Same = { hosts: string[]; at: number; first: string }
type Note = Readonly<{ text: string; title: string; key: string }>
const SHOW = 5
const same = new Map<string, Same>()

/**
 * 把这一批要说的事变成要发的通知：同一个问题在多台服务器上，10 分钟内合成一条。
 *
 * “同一个问题”指去掉服务器名后完全一样：同一级别、同一个容器名（或都没有）、同样的话。
 * 只按完全相同的话合并，所以“磁盘用了 93%”和“磁盘用了 91%”各说各的，不会把一台的数字安到别台头上。
 * 代码报错的通知本来就按异常一条，不参与合并。
 *
 * 第一台照常发（文字和 key 都和以前一样）；同一窗口里来了第二台，就撤掉第一条（cancel），
 * 改发一条合并的，key 固定为 `same-…`，之后再来的服务器只更新这一条。
 */
export function gather(news: readonly Readonly<{ e: Event; key: string }>[], now: number, open: Map<string, Same>): { cancel: string[]; send: Note[] } {
  const cancel: string[] = []
  const send: Note[] = []
  const titleOf = (e: Event) => (e.level === 'good' ? t('Scout · 已恢复', 'Scout · Recovered') : 'Scout')
  const topics = new Map<string, { e: Event; key: string }[]>()
  for (const n of news) {
    if (n.e.incident !== null) {
      send.push({ text: n.e.text, title: titleOf(n.e), key: n.key })
      continue
    }
    const topic = JSON.stringify([n.e.level, n.e.box, n.e.text])
    topics.set(topic, [...(topics.get(topic) ?? []), n])
  }
  for (const [topic, all] of topics) {
    const was = open.get(topic)
    const entry: Same = was && now - was.at < QUIET_MS ? was : { hosts: [], at: now, first: '' }
    for (const n of all) if (!entry.hosts.includes(n.e.host)) entry.hosts.push(n.e.host)
    open.set(topic, entry)
    const e = all[0]!.e
    if (entry.hosts.length === 1) {
      entry.first = all[0]!.key
      send.push({ text: `${e.box ? `${e.host} · ${e.box}` : e.host} ${e.text}`, title: titleOf(e), key: all[0]!.key })
      continue
    }
    if (entry.first) cancel.push(entry.first)
    entry.first = ''
    const n = entry.hosts.length
    const names = entry.hosts.slice(0, SHOW).join(t('、', ', '))
    const what = e.box ? `${e.box} ${e.text}` : e.text
    send.push({ text: t(`${what}：${names}${n > SHOW ? ` 等 ${n} 台` : `（${n} 台）`}`, `${what}: ${names}${n > SHOW ? ` and ${n - SHOW} more` : ` (${n} servers)`}`), title: titleOf(e), key: `same-${topic}` })
  }
  return { cancel, send }
}

// `muted`: containers ("host/name") the person asked not to hear about. `resting`: servers under maintenance, whose
// news is kept on the timeline but not said aloud (maintenance.ts).
export async function tellAloud($: EngineInterface, fresh: readonly Event[], now: number, muted: readonly string[] = [], resting: ReadonlySet<string> = new Set()) {
  const news = fresh.filter(e => !isMuted(e, muted) && !resting.has(e.host)).flatMap(e => {
    const key = aloud(e, now, told)
    return key ? [{ e, key }] : []
  })
  const { cancel, send } = gather(news, now, same)
  for (const key of cancel) await $.ui.cancelNotify(key).catch(() => null)
  for (const n of send) await $.ui.notify(n.text, { title: n.title, key: n.key }).catch(() => null)
}
