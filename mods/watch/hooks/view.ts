// What the panel shows, worked out from the record. No drawing here.
import type { Diff, Kind } from './actions'
import type { Entry } from './audit'
import type { Found } from './discover'
import type { Probe } from './probe'
import { sayForecast } from './disk'
import { cpuPinned, metricName, peerSays, PINNED_MINUTES } from './peers'
import { sayName, standing, type Incident } from './incidents'
import type { Advice, Box as Sent } from './ask'
import type { Forecast } from './disk'
import { labelOf, sayDue, stageOf, type Cert, type Stage } from './cert'
import type { Range, Series } from './series'
import type { Place, Search } from './search'
import type { Metric } from './rank'
import { sayTrouble, type Health } from './health'
import type { Event } from './events'
import type { Logs } from './logs'
import type { Job } from './restart'
import type { Known, Stats } from './metrics'
import type { Source } from './targets'
import { usage } from './targets'
import { t } from './i18n'
import type { Lang } from './i18n'

export type Tab = 'todo' | 'done' | 'servers' | 'events'
/**
 * 服务器多时列表视图的看法：搜索词、排序、分组、显示多少台，以及打开详情的那一台（空为没有）。
 * 只改变怎么看，不碰服务器。
 */
export type Roster = Readonly<{ query: string; sort: 'worst' | 'name'; group: 'none' | 'project' | 'prefix'; shown: number; picked: string }>
export const ROSTER: Roster = { query: '', sort: 'worst', group: 'none', shown: 40, picked: '' }
// `commit`: what its image says it was built from, while it is watched and connected (versions.ts).
export type Box = Readonly<{ name: string; project: string; state: string; isUp: boolean; source?: Source; commit?: string | null }>
// `checks`：这台上各个健康检查此刻的结果（health.ts）；`certs`：这台上盯着的证书（cert.ts）。
export type Machine = Readonly<{ host: string; state: string; isUp: boolean; isLost: boolean; boxes: readonly Box[]; stats: Stats | null; statsAt: number; forecast: Forecast | null; checks: readonly Health[]; certs: readonly Cert[] }>
export type View = Readonly<{
  now: number
  problem: string
  // This window listens, and may act; or has asked to.
  isLeader: boolean
  isClaiming: boolean
  isPaused: boolean
  machines: readonly Machine[]
  incidents: readonly Incident[]
  // What happened lately, the oldest first; and whether it may notify.
  events: readonly Event[]
  isQuiet: boolean
  // Code folders whose small fixes merge by themselves, and since when they were let go.
  autoMerge: readonly string[]
  autoSince: Readonly<Record<string, number>>
  // What was done, by whom; read only while its page is open.
  audit: readonly Entry[]
  fixesPerHour: number
  model: string
  tab: Tab
  // When the person last turned to a page.
  turnedAt: number
  // A repository's folder, or empty for all.
  project: string
  opened: number | null
  isWriting: boolean
  areTestsShown: boolean
  roster: Roster
  openMachines: ReadonlySet<string>
  closedMachines: ReadonlySet<string>
  openStopped: ReadonlySet<string>
  // "host/container", or empty.
  openBox: string
  // About a server or a container, by its name: what is being done, or what came of it.
  notes: ReadonlyMap<string, string>
  // What the person has folded open, or shut where it starts open: drawers, long texts.
  folds: ReadonlySet<string>
  // Of the container opened, its last lines.
  logs: Logs | null
  // 日志搜索的词、范围和结果（search.ts），只在内存里。
  search: Search
  // 资源排行按哪一项排（rank.ts），这个窗口自己的选择。
  rankBy: Metric
  // What Claude made of them, once the person asked.
  advice: Advice | null
  // A restart of it the person asked for.
  restart: Job | null
  // Not connected: in the person's ssh config, or put to rest.
  known: readonly Known[]
  // On each server, what could be fixed and is not yet; and containers whose news is not notified.
  found: ReadonlyMap<string, readonly Found[]>
  // A question asked of a server, by its name, and how far it got.
  probes: ReadonlyMap<string, Probe>
  muted: readonly string[]
  // 维护中的服务器，以及到什么时候结束（maintenance.ts）。它们不进“需要你看”，也不参与同组比较。
  maintenance: ReadonlyMap<string, number>
  // 每台的 CPU、内存历史和这个窗口选的范围（series.ts）。
  history: Readonly<Record<string, Series>>
  historyRange: Range
  // What happens in a few seconds unless it is taken back.
  pending: ReadonlyMap<number, Readonly<{ kind: Kind; left: number }>>
  busy: ReadonlyMap<number, string>
  said: ReadonlyMap<number, string>
  // Of the opened incident's pull request, or in words why there is none.
  diff: Diff | string | null
}>
export type Act = Readonly<{
  tab: (tab: Tab) => void
  project: (repo: string) => void
  open: (id: number) => void
  roster: (change: Partial<Roster>) => void
  unfoldMachine: (host: string) => void
  unfoldStopped: (host: string) => void
  box: (id: string) => void
  fold: (key: string) => void
  logs: (what: 'again' | 'more' | 'trouble') => unknown
  ask: (what: 'offer' | 'send' | 'drop', box?: Sent) => unknown
  restart: (what: 'later' | 'cancel', isStart: boolean) => unknown
  connect: (host: string) => unknown
  disconnect: (host: string) => unknown
  link: (host: string, box: string, text: string) => unknown
  // What was found on a server, by the name it would be watched under, or all of it ('*').
  adopt: (host: string, as: string) => unknown
  ignore: (id: number) => unknown
  probe: (host: string, what: 'ask' | 'run' | 'send' | 'drop', question?: string) => unknown
  mute: (place: string) => unknown
  tests: () => void
  later: (id: number, kind: Kind) => unknown
  takeBack: (id: number) => void
  write: () => void
  opinion: (id: number, text: string) => unknown
  retry: (id: number) => unknown
  seen: (id: number) => unknown
  reconnect: (host: string) => void
  pause: () => unknown
  quiet: () => unknown
  // 进入或结束维护：host 为 null 是全部服务器，minutes 为 0 是提前结束。
  maintain: (host: string | null, minutes: number) => unknown
  // 加一个健康检查（text 是地址，可带 name=）或删掉一个（text 是名字）。
  health: (host: string, what: 'add' | 'remove', text: string) => unknown
  historyRange: (range: Range) => void
  cert: (host: string, what: 'add' | 'remove', text: string) => unknown
  rankBy: (metric: Metric) => void
  // 展开某台服务器和它上面的某个容器（排行里点一行）。
  reveal: (host: string, box: string) => void
  // 日志搜索：run 搜 value；range / host 换范围（已经搜过就重搜）；open 展开 value 那条；more 多显示些；clear 清掉。
  search: (what: 'run' | 'range' | 'host' | 'open' | 'more' | 'clear', value?: string, places?: readonly Place[]) => unknown
  // Not merged by itself after all; and a project's small fixes merged without a press, or not.
  keep: (id: number) => unknown
  auto: (repo: string) => unknown
  set: (patch: Readonly<{ fixesPerHour?: number; model?: string; lang?: Lang }>) => unknown
  claim: () => unknown
}>

// Whether what came at that time may still move. Everything is drawn anew now and then; only the first time shows it.
export const isFresh = (v: Pick<View, 'now'>, at: number) => v.now - at < 700

export const nameOf = (repo: string) => repo.split('/').filter(Boolean).at(-1) ?? repo
export const hostsOf = (i: Incident) => new Set(i.places.map(p => p.split('/')[0]))

const HOUR_MS = 60 * 60_000
const two = (n: number) => String(n).padStart(2, '0')
/** 服务器卡片和列表上的“维护中，到 15:30”。 */
export function sayMaintenance(until: number): string {
  const d = new Date(until)
  const hm = `${two(d.getHours())}:${two(d.getMinutes())}`
  return t(`维护中，到 ${hm}`, `Maintenance until ${hm}`)
}
// Just now, minutes ago, the time today, else the day.
export function clock(at: string, now: number): string {
  const d = new Date(at)
  const ago = now - d.getTime()
  if (ago >= 0 && ago < 60_000) return t('刚刚', 'just now')
  if (ago >= 0 && ago < HOUR_MS) return t(`${Math.floor(ago / 60_000)} 分钟前`, `${Math.floor(ago / 60_000)} min ago`)
  const time = `${two(d.getHours())}:${two(d.getMinutes())}`
  return new Date(now).toDateString() === d.toDateString() ? time : `${d.getMonth() + 1}-${d.getDate()} ${time}`
}

// The one line that says what it needs, and a mark for where nothing can be drawn.
export function look(i: Incident): { mark: string; color: string; says: string } {
  if (i.isIgnored) return { mark: '–', color: 'inactive', says: t('不用管，只记次数', 'left alone, only counted') }
  if (i.status === 'waiting') return { mark: '○', color: 'inactive', says: i.deploy?.state === 'regressed' ? t('上线后又出现了，排队重修', 'back after release, queued again') : t('排队中', 'queued') }
  if (i.status === 'fixing') return { mark: '●', color: 'suggestion', says: i.step || t('处理中', 'working') }
  if (i.undo?.state === 'merged') return { mark: '↩', color: 'inactive', says: t(`合并后已撤销 #${i.undo.number}`, `merged, then undone #${i.undo.number}`) }
  if (i.undo?.state === 'open') return { mark: '◆', color: 'warning', says: t(`撤销用的 PR #${i.undo.number} 还没合并`, `undo PR #${i.undo.number} not merged yet`) }
  if (i.pr?.state === 'merged') {
    const said = { waiting: t('等新版本上线', 'waiting for the release'), deployed: t('已上线，观察中', 'out, being watched'), verified: t('上线后没再出现', 'out and gone'), regressed: '' }[i.deploy?.state ?? 'regressed']
    return { mark: '✓', color: 'success', says: `${i.isAutoMerged ? t('已自动合并', 'merged by itself') : t('已合并', 'merged')} #${i.pr.number}${said ? `${t('，', ', ')}${said}` : ''}` }
  }
  if (i.pr?.state === 'closed') return { mark: '×', color: 'inactive', says: t(`已关闭 #${i.pr.number}`, `closed #${i.pr.number}`) }
  if (i.status === 'failed') return { mark: '▲', color: 'error', says: i.isSeen ? t('没修好，已知道', 'not fixed, seen') : t('没修好，需要你处理', 'not fixed, needs you') }
  if (i.status === 'analysed' && i.isFixedSince) return { mark: '◇', color: 'warning', says: i.isSeen ? t('新代码已修好，已知道', 'fixed in newer code, seen') : t('新代码已修好，重新部署就行', 'fixed in newer code; release it') }
  if (i.status === 'analysed') return { mark: '◇', color: 'warning', says: i.isSeen ? t('分析过，已知道', 'analysed, seen') : t('看建议', 'see the advice') }
  if (!i.pr) return { mark: '◆', color: 'warning', says: t('分支已推送，等你合并', 'branch pushed, waiting for your merge') }
  if (i.trouble) return { mark: '▲', color: 'warning', says: t(`没有按意见改成，#${i.pr.number} 保持原样`, `could not rework; #${i.pr.number} stays as it was`) }
  if (!i.verdict) return { mark: '●', color: 'suggestion', says: t('等 CI', 'waiting for CI') }
  if (i.verdict.size === 'small') return { mark: '✓', color: 'success', says: t(`改了 ${linesOf(i)} 行`, `${linesOf(i)} line${linesOf(i) === 1 ? '' : 's'} changed`) }
  return { mark: '◆', color: 'warning', says: i.verdict.reasons.length > 1 ? t(`${i.verdict.reasons[0]}，等 ${i.verdict.reasons.length} 条`, `${i.verdict.reasons[0]}, and ${i.verdict.reasons.length - 1} more`) : i.verdict.reasons[0]! }
}
const linesOf = (i: Incident) => i.changes.filter(c => !c.isTest).reduce((n, c) => n + c.added + c.removed, 0)

// An error's way, one step each: found, fixed, checked (tests, review, CI), merged, running on the server, confirmed.
// `wait`: the person's turn. `off`: a step it will not take.
export type StepState = 'done' | 'now' | 'wait' | 'bad' | 'todo' | 'off'
export type Step = Readonly<{ label: string; state: StepState }>
const steps = () => [t('发现', 'Found'), t('修复', 'Fixed'), t('检查', 'Checked'), t('合并', 'Merged'), t('上线', 'Released'), t('确认', 'Confirmed')]
export function stepsOf(i: Incident): Step[] {
  const s = (states: StepState[], labels: Record<number, string> = {}) => steps().map((label, n) => ({ label: labels[n] ?? label, state: states[n] ?? 'todo' }))
  const isBack = i.deploy?.state === 'regressed'
  const found: StepState = isBack ? 'bad' : 'done'
  const back: Record<number, string> = isBack ? { 0: t('复发', 'Back') } : {}
  if (i.isIgnored) return s([found, 'off', 'off', 'off', 'off', 'off'], { 1: t('不用管', 'Left alone') })
  if (i.status === 'waiting') return s([found, 'todo'], back)
  if (i.status === 'fixing') return s([found, 'now'], back)
  if (i.status === 'failed') return s([found, 'bad', 'off', 'off', 'off', 'off'], { ...back, 1: t('没修好', 'Not fixed') })
  if (i.status === 'analysed') return s([found, 'wait', 'off', 'off', 'off', 'off'], { 1: i.isFixedSince ? t('已修在新版', 'Fixed later') : t('看建议', 'Advice') })
  if (i.undo?.state === 'merged') return s(['done', 'done', 'done', 'off', 'off', 'off'], { 3: t('已撤销', 'Undone') })
  if (i.pr?.state === 'closed') return s(['done', 'done', 'done', 'off', 'off', 'off'], { 3: t('不要了', 'Dropped') })
  if (i.pr?.state === 'merged') {
    const d = i.deploy?.state
    return s(['done', 'done', 'done', 'done', d === 'deployed' || d === 'verified' ? 'done' : i.pr.mergedAs ? 'now' : 'todo', d === 'verified' ? 'done' : d === 'deployed' ? 'now' : 'todo'], i.isAutoMerged ? { 3: t('自动合并', 'Auto-merged') } : {})
  }
  if (!i.pr) return s(['done', 'done', 'wait'], { 2: t('没开 PR', 'No PR') })
  if (!i.verdict) return s(['done', 'done', 'now'])
  if (i.autoAt !== null || i.isAutoMerged) return s(['done', 'done', 'done', 'now'], { 3: t('自动合并', 'Auto-merge') })
  return s(['done', 'done', i.verdict.size === 'small' && !i.trouble ? 'done' : 'wait', 'wait'])
}

export type Part = 'ok' | 'now' | 'no' | 'warn' | 'none'
// Tests, review, CI.
export function partsOf(i: Incident): readonly [Part, Part, Part] {
  if (i.status === 'waiting') return ['none', 'none', 'none']
  if (i.status === 'fixing') return /独立审查|Second review/.test(i.step) ? ['ok', 'now', 'none'] : i.step.includes('PR') ? ['ok', 'ok', 'now'] : ['now', 'none', 'none']
  if (i.status === 'failed') return ['no', 'no', 'no']
  if (i.status === 'analysed') return ['warn', 'warn', 'warn']
  const ci = { pass: 'ok', fail: 'no', pending: 'now', none: 'warn' } as const
  return [i.proof === 'proven' ? 'ok' : 'warn', i.review?.isOk ? 'ok' : 'warn', i.pr ? ci[i.pr.checks] : 'none']
}

const inProject = (v: Pick<View, 'project'>) => (i: Incident) => v.project === '' || i.repo === v.project
const latest = (a: Incident, b: Incident) => (a.lastAt < b.lastAt ? 1 : -1)

export function groups(v: Pick<View, 'incidents' | 'project'>) {
  const all = v.incidents.filter(inProject(v)).toSorted(latest)
  const yours = all.filter(i => standing(i) === 'yours')
  const isSmall = (i: Incident) => i.pr?.state === 'open' && !i.trouble && i.verdict?.size === 'small'
  const isStuck = (i: Incident) => i.status === 'failed' || i.status === 'analysed'
  return {
    look: yours.filter(i => !isSmall(i) && !isStuck(i)),
    small: yours.filter(isSmall),
    stuck: yours.filter(isStuck),
    failed: yours.filter(i => i.status === 'failed'),
    advice: yours.filter(i => i.status === 'analysed'),
    working: all.filter(i => standing(i) === 'working'),
    over: all.filter(i => standing(i) === 'over'),
    yours,
  }
}

// Until the person has opened or closed something, the first that waits for them lies open.
export function openedOf(v: Pick<View, 'incidents' | 'project'>, chosen: number | null | 'first'): number | null {
  if (chosen !== 'first') return chosen
  const g = groups(v)
  return [...g.look, ...g.small, ...g.stuck][0]?.id ?? null
}

// Servers with something to look at, and why: what is down or full, CPU pinned, or well above the rest of its group.
/**
 * 一台服务器的一条问题。key 相同就是“同一个故障”：多台服务器同 key 时，列表和顶部状态合成一条。
 * label 是合并后那一行的标题（不带具体数字），says 是这台自己的说法（带数字）。
 */
type Reason = Readonly<{ key: string; label: string; says: string }>
type Worry = Readonly<{ machine: Machine; says: string; isLost: boolean; reasons: readonly Reason[] }>
const FULL = { disk: 90, memory: 95, days: 7 }
export function worries(v: Pick<View, 'machines' | 'isPaused'> & Partial<Pick<View, 'maintenance' | 'now'>>): Worry[] {
  if (v.isPaused) return []
  const watched = v.machines.filter(m => !v.maintenance?.has(m.host))
  return watched.flatMap((machine): Worry[] => {
    if (machine.isLost) {
      const says = t('连不上，会自动重试', 'cannot be reached, retrying')
      return [{ machine, says, isLost: true, reasons: [{ key: 'lost', label: t('连不上，会自动重试', 'Cannot be reached, retrying'), says }] }]
    }
    const { stats } = machine
    const pinned = stats && cpuPinned(stats)
    const isDiskFull = !!stats && stats.disk >= FULL.disk
    const isMemoryFull = !!stats && stats.memory >= FULL.memory
    const isFilling = !isDiskFull && machine.forecast?.state === 'filling' && machine.forecast.days <= FULL.days
    const now = v.now ?? Date.now()
    const certIn = (...stages: Stage[]) => machine.certs.filter(c => stages.includes(stageOf(c, now)!))
    const reasons: Reason[] = [
      // 证书已过期或 3 天内到期：用户马上就会看到浏览器报错，和服务没有响应一样急。
      ...certIn('expired', 'urgent').map(c => ({ key: `cert:${labelOf(c)}`, label: t(`${labelOf(c)} 证书快到期`, `${labelOf(c)} certificate expiring`), says: `${labelOf(c)} ${sayDue(c, now, true)}` })),
      // 健康检查没有响应排在最前：服务对外已经不可用了，比资源吃紧更急。变慢的跟在资源问题后面。
      ...machine.checks.filter(h => h.state === 'down').map(h => ({ key: `check:${h.name}`, label: t(`${h.name} 没有响应`, `${h.name} not answering`), says: `${h.name} ${sayTrouble(h)}` })),
      ...machine.boxes.filter(b => !b.isUp).map(b => ({ key: `down:${b.name}`, label: t(`${b.name} 停了`, `${b.name} is down`), says: `${b.name} ${b.state}` })),
      ...(stats?.containers.filter(c => c.isUnhealthy).map(c => ({ key: `unhealthy:${c.name}`, label: t(`${c.name} 不健康`, `${c.name} unhealthy`), says: t(`${c.name} 不健康`, `${c.name} unhealthy`) })) ?? []),
      ...(isDiskFull ? [{ key: 'disk', label: t('磁盘快满了', 'Disk nearly full'), says: t(`磁盘用了 ${Math.round(stats.disk)}%`, `disk ${Math.round(stats.disk)}% full`) }] : []),
      ...(isFilling && machine.forecast?.state === 'filling' ? [{ key: 'disk-soon', label: t('磁盘几天内会满', 'Disk full within days'), says: t(`磁盘${sayForecast(machine.forecast, 0)}`, `disk ${sayForecast(machine.forecast, 0)}`) }] : []),
      ...(isMemoryFull ? [{ key: 'memory', label: t('内存快满了', 'Memory nearly full'), says: t(`内存用了 ${Math.round(stats!.memory)}%`, `memory ${Math.round(stats!.memory)}% used`) }] : []),
      ...(pinned ? [{ key: 'cpu', label: t('CPU 持续满载', 'CPU pinned'), says: t(`CPU ${PINNED_MINUTES} 分钟都在 ${Math.round(pinned)}% 以上`, `CPU above ${Math.round(pinned)}% for ${PINNED_MINUTES} minutes`) }] : []),
      // 跟同组比明显偏高的，上面按绝对值说过的那项不再说。
      ...peerSays(machine, watched, new Set([...(isDiskFull ? ['disk'] as const : []), ...(isMemoryFull ? ['memory'] as const : []), ...(pinned ? ['cpu'] as const : [])]))
        .map(p => ({ key: `peer:${p.metric}`, label: t(`${metricName(p.metric)}比同组高很多`, `${metricName(p.metric)} well above its group`), says: p.says })),
      ...machine.checks.filter(h => h.state === 'slow').map(h => ({ key: `slow:${h.name}`, label: t(`${h.name} 响应慢`, `${h.name} slow`), says: `${h.name} ${sayTrouble(h)}` })),
      ...certIn('soon').map(c => ({ key: `cert-soon:${labelOf(c)}`, label: t(`${labelOf(c)} 证书两周内到期`, `${labelOf(c)} certificate expires within two weeks`), says: `${labelOf(c)} ${sayDue(c, now, true)}` })),
    ]
    return reasons.length > 0 ? [{ machine, says: reasons.map(r => r.says).join(t('，', ', ')), isLost: false, reasons }] : []
  })
}

/**
 * 把有问题的服务器按“同一个故障”分组：以每台的第一条问题为准，所以一台只出现在一组里，不会重复。
 * 组的顺序按传入顺序里第一次出现的位置，调用方先排好序（比如最严重的在前）即可。
 */
export function sameTrouble(worried: readonly Worry[]): { key: string; label: string; worries: Worry[] }[] {
  const groups = new Map<string, { key: string; label: string; worries: Worry[] }>()
  for (const w of worried) {
    const first = w.reasons[0]!
    const group = groups.get(first.key) ?? { key: first.key, label: first.label, worries: [] }
    group.worries.push(w)
    groups.set(first.key, group)
  }
  return [...groups.values()]
}

// Docker's "Up 3 weeks (healthy)" and "Exited (137) 2 days ago", in Chinese.
const UNITS: Record<string, readonly [string, string]> = { second: ['秒', 'second'], minute: ['分钟', 'minute'], hour: ['小时', 'hour'], day: ['天', 'day'], week: ['周', 'week'], month: ['个月', 'month'], year: ['年', 'year'] }
export function statusText(status: string): string {
  const m = /(\d+|About an?|Less than a) (second|minute|hour|day|week|month|year)s?/.exec(status)
  const n = m ? (/^\d/.test(m[1]!) ? m[1]! : '1') : ''
  const unit = m ? UNITS[m[2]!]! : ['', ''] as const
  const span = !m ? '' : m[1]!.startsWith('Less') ? t(`不到 1 ${unit[0]}`, `under a ${unit[1]}`) : t(`${n} ${unit[0]}`, `${n} ${unit[1]}${n === '1' ? '' : 's'}`)
  const exit = /^Exited \((\d+)\)/.exec(status)
  if (exit) return t(`退出码 ${exit[1]}${span ? `，${span}前` : ''}`, `exit code ${exit[1]}${span ? `, ${span} ago` : ''}`)
  if (status.startsWith('Restarting')) return t('正在反复重启', 'restarting over and over')
  if (status.startsWith('Up')) return t(`已运行 ${span}${status.includes('(unhealthy)') ? '，不健康' : ''}`, `up ${span}${status.includes('(unhealthy)') ? ', unhealthy' : ''}`)
  return status.startsWith('Created') ? t('没有启动过', 'never started') : status
}

// What the small form and the mark at the top say without words: something is broken, or something waits for the person.
export const alarm = (v: View): 'no' | 'warn' | null => (v.problem || worries(v).length > 0 ? 'no' : groups({ incidents: v.incidents, project: '' }).yours.length > 0 ? 'warn' : null)

export function headline(v: View): { mark: string; color: string; text: string } {
  const { yours, working } = groups({ incidents: v.incidents, project: '' })
  const worried = worries(v)
  if (v.problem) return { mark: '▲', color: 'error', text: v.problem }
  if (v.isPaused) return { mark: '■', color: 'warning', text: t('已暂停', 'Paused') }
  // 多台是同一个故障时直接说是什么（“连不上，会自动重试：12 台”），比“12 台服务器有问题”有用。
  const same = sameTrouble(worried)
  if (worried.length > 0) return { mark: '▲', color: 'error', text: worried.length === 1 ? `${worried[0]!.machine.host} ${worried[0]!.says}` : same.length === 1 ? t(`${same[0]!.label}：${worried.length} 台`, `${same[0]!.label}: ${worried.length} servers`) : t(`${worried.length} 台服务器有问题`, `${worried.length} servers need a look`) }
  if (yours.length > 0) return { mark: '◆', color: 'warning', text: t(`${yours.length} 个等你处理`, `${yours.length} waiting for you`) }
  if (v.machines.length === 0) return { mark: '○', color: 'inactive', text: t('还没有连接服务器', 'No server connected yet') }
  if (working.length > 0) return { mark: '●', color: 'suggestion', text: t(`正在处理 ${working.length} 个异常`, `Handling ${working.length} error${working.length === 1 ? '' : 's'}`) }
  if (v.isLeader && v.machines.some(m => !m.isUp)) return { mark: '○', color: 'inactive', text: t('正在连接', 'Connecting') }
  return { mark: '✓', color: 'success', text: t('一切正常', 'All good') }
}

// The same in words, for the command.
export function describe(v: View): string {
  if (v.problem || v.machines.length === 0) return v.problem || t(`还没有监听任何容器。用法：${usage()}`, `Nothing is watched yet. Usage: ${usage()}`)
  const lines = [`${headline(v).text} (${v.isLeader ? t('由这个窗口负责监听', 'this window listens') : t('由另一个 Claude 窗口负责监听', 'another Claude window listens')})`]
  for (const s of v.machines) for (const c of s.boxes) lines.push(`- ${s.host}/${c.name}${t('：', ': ')}${[s.state, c.state].filter(Boolean).join(t('，', ', '))}`)
  const recent = v.incidents.toSorted((x, y) => (x.lastAt < y.lastAt ? 1 : -1)).slice(0, 10)
  if (recent.length > 0) lines.push('', t('最近异常：', 'Recent errors:'))
  for (const i of recent) {
    const where = i.finding.kind === 'crash' ? ` ${i.finding.file}:${i.finding.line}` : ''
    lines.push(`- #${i.id} ${i.title ? `${i.title} (${sayName(i.name)}${where})` : `${sayName(i.name)}${where}`}, ${t(`${i.count} 次`, `${i.count}×`)}, ${i.places.join(', ')}: ${look(i).says}${i.pr ? ` ${i.pr.url}` : i.branch ? ` ${i.branch}` : ''}`)
    if (i.note) lines.push(`  ${i.note.replace(/\s+/g, ' ').slice(0, 200)}`)
  }
  return lines.join('\n')
}
