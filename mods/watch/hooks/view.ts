// What the panel shows, worked out from the record. No drawing here.
import type { Diff, Kind } from './actions'
import type { Entry } from './audit'
import type { Found } from './discover'
import type { Probe } from './probe'
import { sayForecast } from './disk'
import { standing, type Incident } from './incidents'
import type { Advice, Box as Sent } from './ask'
import type { Forecast } from './disk'
import type { Event } from './events'
import type { Logs } from './logs'
import type { Job } from './restart'
import type { Known, Stats } from './metrics'
import type { Source } from './targets'
import { USAGE } from './targets'

export type Tab = 'todo' | 'done' | 'servers' | 'events'
export type Box = Readonly<{ name: string; project: string; state: string; isUp: boolean; source?: Source }>
export type Machine = Readonly<{ host: string; state: string; isUp: boolean; isLost: boolean; boxes: readonly Box[]; stats: Stats | null; statsAt: number; forecast: Forecast | null }>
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
  openProjects: ReadonlySet<string>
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
  unfold: (repo: string) => void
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
  // Not merged by itself after all; and a project's small fixes merged without a press, or not.
  keep: (id: number) => unknown
  auto: (repo: string) => unknown
  set: (patch: Readonly<{ fixesPerHour?: number; model?: string }>) => unknown
  claim: () => unknown
}>

// Whether what came at that time may still move. Everything is drawn anew now and then; only the first time shows it.
export const isFresh = (v: Pick<View, 'now'>, at: number) => v.now - at < 700

export const nameOf = (repo: string) => repo.split('/').filter(Boolean).at(-1) ?? repo
export const hostsOf = (i: Incident) => new Set(i.places.map(p => p.split('/')[0]))

const HOUR_MS = 60 * 60_000
const two = (n: number) => String(n).padStart(2, '0')
// Just now, minutes ago, the time today, else the day.
export function clock(at: string, now: number): string {
  const d = new Date(at)
  const ago = now - d.getTime()
  if (ago >= 0 && ago < 60_000) return '刚刚'
  if (ago >= 0 && ago < HOUR_MS) return `${Math.floor(ago / 60_000)} 分钟前`
  const time = `${two(d.getHours())}:${two(d.getMinutes())}`
  return new Date(now).toDateString() === d.toDateString() ? time : `${d.getMonth() + 1}-${d.getDate()} ${time}`
}

// The one line that says what it needs, and a mark for where nothing can be drawn.
export function look(i: Incident): { mark: string; color: string; says: string } {
  if (i.isIgnored) return { mark: '–', color: 'inactive', says: '不用管，只记次数' }
  if (i.status === 'waiting') return { mark: '○', color: 'inactive', says: i.deploy?.state === 'regressed' ? '上线后又出现了，排队重修' : '排队中' }
  if (i.status === 'fixing') return { mark: '●', color: 'suggestion', says: i.step || '处理中' }
  if (i.undo?.state === 'merged') return { mark: '↩', color: 'inactive', says: `合并后已撤销 #${i.undo.number}` }
  if (i.undo?.state === 'open') return { mark: '◆', color: 'warning', says: `撤销用的 PR #${i.undo.number} 还没合并` }
  if (i.pr?.state === 'merged') {
    const said = { waiting: '等新版本上线', deployed: '已上线，观察中', verified: '上线后没再出现', regressed: '' }[i.deploy?.state ?? 'regressed']
    return { mark: '✓', color: 'success', says: `${i.isAutoMerged ? '已自动合并' : '已合并'} #${i.pr.number}${said ? `，${said}` : ''}` }
  }
  if (i.pr?.state === 'closed') return { mark: '×', color: 'inactive', says: `已关闭 #${i.pr.number}` }
  if (i.status === 'failed') return { mark: '▲', color: 'error', says: i.isSeen ? '没修好，已知道' : '没修好，需要你处理' }
  if (i.status === 'analysed') return { mark: '◇', color: 'warning', says: i.isSeen ? '分析过，已知道' : '看建议' }
  if (!i.pr) return { mark: '◆', color: 'warning', says: '分支已推送，等你合并' }
  if (i.trouble) return { mark: '▲', color: 'warning', says: `没有按意见改成，#${i.pr.number} 保持原样` }
  if (!i.verdict) return { mark: '●', color: 'suggestion', says: '等 CI' }
  if (i.verdict.size === 'small') return { mark: '✓', color: 'success', says: `改了 ${linesOf(i)} 行` }
  return { mark: '◆', color: 'warning', says: i.verdict.reasons.length > 1 ? `${i.verdict.reasons[0]}，等 ${i.verdict.reasons.length} 条` : i.verdict.reasons[0]! }
}
const linesOf = (i: Incident) => i.changes.filter(c => !c.isTest).reduce((n, c) => n + c.added + c.removed, 0)

// An error's way, one step each: found, fixed, checked (tests, review, CI), merged, running on the server, confirmed.
// `wait`: the person's turn. `off`: a step it will not take.
export type StepState = 'done' | 'now' | 'wait' | 'bad' | 'todo' | 'off'
export type Step = Readonly<{ label: string; state: StepState }>
const STEPS = ['发现', '修复', '检查', '合并', '上线', '确认']
export function stepsOf(i: Incident): Step[] {
  const s = (states: StepState[], labels: Record<number, string> = {}) => STEPS.map((label, n) => ({ label: labels[n] ?? label, state: states[n] ?? 'todo' }))
  const isBack = i.deploy?.state === 'regressed'
  const found: StepState = isBack ? 'bad' : 'done'
  const back: Record<number, string> = isBack ? { 0: '复发' } : {}
  if (i.isIgnored) return s([found, 'off', 'off', 'off', 'off', 'off'], { 1: '不用管' })
  if (i.status === 'waiting') return s([found, 'todo'], back)
  if (i.status === 'fixing') return s([found, 'now'], back)
  if (i.status === 'failed') return s([found, 'bad', 'off', 'off', 'off', 'off'], { ...back, 1: '没修好' })
  if (i.status === 'analysed') return s([found, 'wait', 'off', 'off', 'off', 'off'], { 1: '看建议' })
  if (i.undo?.state === 'merged') return s(['done', 'done', 'done', 'off', 'off', 'off'], { 3: '已撤销' })
  if (i.pr?.state === 'closed') return s(['done', 'done', 'done', 'off', 'off', 'off'], { 3: '不要了' })
  if (i.pr?.state === 'merged') {
    const d = i.deploy?.state
    return s(['done', 'done', 'done', 'done', d === 'deployed' || d === 'verified' ? 'done' : i.pr.mergedAs ? 'now' : 'todo', d === 'verified' ? 'done' : d === 'deployed' ? 'now' : 'todo'], i.isAutoMerged ? { 3: '自动合并' } : {})
  }
  if (!i.pr) return s(['done', 'done', 'wait'], { 2: '没开 PR' })
  if (!i.verdict) return s(['done', 'done', 'now'])
  if (i.autoAt !== null || i.isAutoMerged) return s(['done', 'done', 'done', 'now'], { 3: '自动合并' })
  return s(['done', 'done', i.verdict.size === 'small' && !i.trouble ? 'done' : 'wait', 'wait'])
}

export type Part = 'ok' | 'now' | 'no' | 'warn' | 'none'
// Tests, review, CI.
export function partsOf(i: Incident): readonly [Part, Part, Part] {
  if (i.status === 'waiting') return ['none', 'none', 'none']
  if (i.status === 'fixing') return i.step === '独立审查' ? ['ok', 'now', 'none'] : i.step.includes('PR') ? ['ok', 'ok', 'now'] : ['now', 'none', 'none']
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

// Servers with something to look at, and why.
type Worry = Readonly<{ machine: Machine; says: string; isLost: boolean }>
const FULL = { disk: 90, memory: 95, days: 7 }
export function worries(v: Pick<View, 'machines' | 'isPaused'>): Worry[] {
  if (v.isPaused) return []
  return v.machines.flatMap((machine): Worry[] => {
    if (machine.isLost) return [{ machine, says: '连不上，会自动重试', isLost: true }]
    const { stats } = machine
    const says = [
      ...machine.boxes.filter(b => !b.isUp).map(b => `${b.name} ${b.state}`),
      ...(stats?.containers.filter(c => c.isUnhealthy).map(c => `${c.name} 不健康`) ?? []),
      ...(stats && stats.disk >= FULL.disk ? [`磁盘用了 ${Math.round(stats.disk)}%`] : machine.forecast?.state === 'filling' && machine.forecast.days <= FULL.days ? [`磁盘${sayForecast(machine.forecast, 0)}`] : []),
      ...(stats && stats.memory >= FULL.memory ? [`内存用了 ${Math.round(stats.memory)}%`] : []),
    ]
    return says.length > 0 ? [{ machine, says: says.join('，'), isLost: false }] : []
  })
}

// Docker's "Up 3 weeks (healthy)" and "Exited (137) 2 days ago", in Chinese.
const UNITS: Record<string, string> = { second: '秒', minute: '分钟', hour: '小时', day: '天', week: '周', month: '个月', year: '年' }
export function statusText(status: string): string {
  const m = /(\d+|About an?|Less than a) (second|minute|hour|day|week|month|year)s?/.exec(status)
  const span = m ? `${/^\d/.test(m[1]!) ? m[1] : m[1]!.startsWith('Less') ? '不到 1' : '1'} ${UNITS[m[2]!]}` : ''
  const exit = /^Exited \((\d+)\)/.exec(status)
  if (exit) return `退出码 ${exit[1]}${span ? `，${span}前` : ''}`
  if (status.startsWith('Restarting')) return '正在反复重启'
  if (status.startsWith('Up')) return `已运行 ${span}${status.includes('(unhealthy)') ? '，不健康' : ''}`
  return status.startsWith('Created') ? '没有启动过' : status
}

// What the small form and the mark at the top say without words: something is broken, or something waits for the person.
export const alarm = (v: View): 'no' | 'warn' | null => (v.problem || worries(v).length > 0 ? 'no' : groups({ incidents: v.incidents, project: '' }).yours.length > 0 ? 'warn' : null)

export function headline(v: View): { mark: string; color: string; text: string } {
  const { yours, working } = groups({ incidents: v.incidents, project: '' })
  const worried = worries(v)
  if (v.problem) return { mark: '▲', color: 'error', text: v.problem }
  if (v.isPaused) return { mark: '■', color: 'warning', text: '已暂停' }
  if (worried.length > 0) return { mark: '▲', color: 'error', text: worried.length > 1 ? `${worried.length} 台服务器有问题` : `${worried[0]!.machine.host} ${worried[0]!.says}` }
  if (yours.length > 0) return { mark: '◆', color: 'warning', text: `${yours.length} 个等你处理` }
  if (v.machines.length === 0) return { mark: '○', color: 'inactive', text: '还没有连接服务器' }
  if (working.length > 0) return { mark: '●', color: 'suggestion', text: `正在处理 ${working.length} 个异常` }
  if (v.isLeader && v.machines.some(m => !m.isUp)) return { mark: '○', color: 'inactive', text: '正在连接' }
  return { mark: '✓', color: 'success', text: '一切正常' }
}

// The same in words, for the command.
export function describe(v: View): string {
  if (v.problem || v.machines.length === 0) return v.problem || `还没有监听任何容器。用法：${USAGE}`
  const lines = [`${headline(v).text}（${v.isLeader ? '由这个窗口负责监听' : '由另一个 Claude 窗口负责监听'}）`]
  for (const s of v.machines) for (const c of s.boxes) lines.push(`- ${s.host}/${c.name}：${[s.state, c.state].filter(Boolean).join('，')}`)
  const recent = v.incidents.toSorted((x, y) => (x.lastAt < y.lastAt ? 1 : -1)).slice(0, 10)
  if (recent.length > 0) lines.push('', '最近异常：')
  for (const i of recent) {
    const where = i.finding.kind === 'crash' ? ` ${i.finding.file}:${i.finding.line}` : ''
    lines.push(`- #${i.id} ${i.title ? `${i.title}（${i.name}${where}）` : `${i.name}${where}`}，${i.count} 次，${i.places.join('、')}：${look(i).says}${i.pr ? ` ${i.pr.url}` : i.branch ? ` ${i.branch}` : ''}`)
    if (i.note) lines.push(`  ${i.note.replace(/\s+/g, ' ').slice(0, 200)}`)
  }
  return lines.join('\n')
}
