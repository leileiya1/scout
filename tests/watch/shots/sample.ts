// A made-up shop on made-up servers, for the pictures. Nothing here is anybody's.
import { ui, act } from './page'
import { drawPanel } from '../../../mods/watch/hooks/panel'
import { readUse } from '../../../mods/watch/hooks/disk'
import { judge } from '../../../mods/watch/hooks/judge'
import { t } from '../../../mods/watch/hooks/i18n'
import type { Incident } from '../../../mods/watch/hooks/incidents'
import { ROSTER, type Machine, type View } from '../../../mods/watch/hooks/view'

const MIN = 60_000
export const at = (h: number, m: number, s = 0) => new Date(2026, 11, 4, h, m, s).getTime()
const iso = (ms: number) => new Date(ms).toISOString()
const SHOP = '/Users/me/code/shop'
const SENDER = '/Users/me/code/mailer'

const box = (name: string, image: string, cpu: number, memory: string, status = 'Up 9 days', over = {}) => ({ name, image, isRunning: true, isUnhealthy: false, status, id: name, cpu, was: cpu, memory, ...over })
const wave = (base: number, swing: number, shift: number) => Array.from({ length: 24 }, (_, n) => Math.max(2, Math.round(base + swing * Math.sin((n + shift) / 2.3) + (swing / 2) * Math.sin((n * 7 + shift) / 3))))
export const machine = (host: string, cpu: number, memory: number, disk: number, days: number | null, containers: any[], boxes: any[]): Machine => ({
  host, state: t('已连接', 'connected'), isUp: true, isLost: false, boxes, checks: [], certs: [], statsAt: 0, forecast: days ? { state: 'filling', days } : { state: 'steady' },
  stats: {
    cores: 8, cpu, memory, disk, memoryText: `${Math.round(memory * 0.32)} / 32 GB`, diskText: `${Math.round(disk * 2)} / 200 GB`, memoryLeft: `${32 - Math.round(memory * 0.32)} GB`, diskLeft: `${200 - Math.round(disk * 2)} GB`,
    diskUsed: disk * 2 * 1048576, diskTotal: 200 * 1048576, cpuTrend: [...wave(cpu, cpu / 2.4, disk), cpu], memoryTrend: wave(memory, 3, 1), containers,
  },
})
export const machines = (busy = 18.4): Machine[] => [
  machine('web-1', 34, 58, 71, 23, [
    box('shop-api', 'acme/shop-api:1.8.2', busy, '412 MB', 'Up 12 minutes'), box('shop-web', 'acme/shop-web:2.4.0', 3.1, '96 MB'), box('mailer', 'acme/mailer:1.3.1', 1.2, '148 MB'), box('nginx', 'nginx:1.27', 0.6, '22 MB', 'Up 3 weeks'), box('redis', 'redis:7.4', 0.9, '64 MB', 'Up 3 weeks'),
  ], [{ name: 'shop-api', project: SHOP, state: '', isUp: true }, { name: 'mailer', project: SENDER, state: '', isUp: true }]),
  machine('web-2', 27, 51, 64, null, [box('shop-api', 'acme/shop-api:1.8.2', 15.2, '398 MB', 'Up 12 minutes'), box('nginx', 'nginx:1.27', 0.5, '21 MB', 'Up 3 weeks')], [{ name: 'shop-api', project: SHOP, state: '', isUp: true }]),
  machine('db-1', 12, 69, 78, 11, [box('postgres', 'postgres:17', 9.8, '6.1 GB', 'Up 2 months')], []),
]

const DAY = 24 * 60 * MIN
const blank = { attempts: 1, step: '', title: '', note: '', branch: '', changes: [], proof: null, review: null, pr: null, verdict: null, undo: null, opinion: '', trouble: '', isAsked: false, isSeen: false, autoAt: null, isManual: false, isAutoMerged: false, deploy: null, mergedAt: null } as const
const crash = (id: number, repo: string, error: string, file: string, line: number, places: string[], first: number, last: number, count: number, over: Partial<Incident>): Incident => ({
  ...blank, id, key: String(id), repo, name: error, finding: { kind: 'crash', error, file, line, at: iso(first), commit: '7c41f0e2b9' } as any, test: 'npm test', places, count,
  seen: Object.fromEntries(places.map((p, n) => [p, { count: n === 0 ? Math.ceil(count * 0.6) || 1 : Math.floor(count * 0.4) || 1, lastAt: iso(last - n * MIN), commit: '7c41f0e2b9' }])),
  firstAt: iso(first), lastAt: iso(last), status: 'waiting', hits: Array.from({ length: count }, (_, n) => Math.round(first + ((last - first) * Math.sqrt(n)) / Math.sqrt(Math.max(1, count - 1)))), ...over,
})
const pr = (number: number, over = {}) => ({ number, url: '', title: '', head: 'h', openedAt: 0, state: 'open' as const, checks: 'pass' as const, isMergeable: true, isChanged: false, hasCi: true, ...over })
const judged = (i: Incident, now: number): Incident => ({ ...i, verdict: judge(i, [], now) })

export const CART = 12
export const cartDiff = [
  { path: 'src/cart.js', hunks: "@@ -5,5 +5,5 @@\n function cheapest(items) {\n   const sorted = [...items].sort((a, b) => a.price - b.price)\n-  return sorted[0].name\n+  return sorted[0]?.name ?? null\n }\n" },
  { path: 'test/cart.test.js', hunks: '@@ -0,0 +1 @@\n+x' },
]
export type Stage = 'fixing' | 'testing' | 'reviewing' | 'ready' | 'merged' | 'verified'
// The error of the story, as far as it has come.
export function cart(stage: Stage, now: number): Incident {
  const last = Math.min(now - 20_000, at(14, 13))
  const i = crash(CART, SHOP, 'TypeError', 'src/cart.js', 8, ['web-1/shop-api', 'web-2/shop-api'], at(14, 5), last, { fixing: 7, testing: 19, reviewing: 28 }[stage as string] ?? 38, {})
  const steps: Partial<Record<Stage, string>> = { fixing: t('找原因、改代码', 'Finding the cause, changing the code'), testing: t('验证测试', 'Running the tests'), reviewing: t('独立审查', 'Second review') }
  if (steps[stage]) return { ...i, status: 'fixing', step: steps[stage]! }
  const done = judged({
    ...i, status: 'pushed', title: t('空购物车打开时报错', 'Opening an empty cart fails'), branch: 'fix/x', proof: 'proven', pr: pr(48),
    note: t('空购物车里没有最便宜的商品，代码却直接取了它的名字；现在返回空值，页面本来就会处理。', 'An empty cart has no cheapest item, but its name was read anyway; now it gives null, which the page already handles.'),
    review: { isOk: true, summary: t('只影响空购物车，有商品时结果不变；新测试覆盖了这个情况。', 'Only an empty cart behaves differently, and the new test covers it.') },
    changes: [{ path: 'src/cart.js', added: 1, removed: 1, isTest: false, isNew: false }, { path: 'test/cart.test.js', added: 4, removed: 0, isTest: true, isNew: false }],
  }, now)
  if (stage === 'ready') return done
  const merged = { ...done, pr: pr(48, { state: 'merged', mergedAs: 'e5b93d1c' }), mergedAt: at(14, 16) }
  return { ...merged, deploy: { state: stage === 'merged' ? 'waiting' : 'verified', pr: 48, commit: 'e5b93d1c', at: at(14, 22) } }
}

const refund = (now: number) => judged(crash(11, SHOP, 'TypeError', 'src/refund.js', 21, ['web-1/shop-api'], at(11, 40), at(14, 2), 6, {
  status: 'pushed', title: t('没有手续费的订单退款时报错', 'Refund without a fee fails'), branch: 'fix/y', proof: 'proven', pr: pr(47), note: t('老订单没有手续费这一项。', 'Older orders have no fee.'),
  review: { isOk: true, summary: '' }, changes: [{ path: 'src/refund.js', added: 3, removed: 1, isTest: false, isNew: false }, { path: 'test/refund.test.js', added: 9, removed: 0, isTest: true, isNew: false }],
}), now)
const mail = (): Incident => ({ ...crash(10, SENDER, '内存超限', '', 0, ['web-1/mailer'], at(9, 12), at(9, 12), 1, { status: 'analysed', title: t('mailer 内存不够被系统停掉', 'mailer ran out of memory'), note: '' }), finding: { kind: 'exit', code: 137, isOutOfMemory: true, at: iso(at(9, 12)), commit: null } as any })
const name = (): Incident => crash(13, SENDER, 'TypeError', 'src/receipt.js', 3, ['web-1/mailer'], at(14, 11), at(14, 13), 4, { status: 'fixing', step: t('找原因、改代码', 'Finding the cause, changing the code') })
export const others = (now: number) => [refund(now), mail(), name()]

const deployed = { at: at(14, 2), level: 'info', host: 'web-1', box: 'shop-api', text: '', incident: null, kind: 'redeployed' } as const
export const base = (now: number): View => ({
  now, problem: '', isLeader: true, isClaiming: false, isPaused: false, machines: machines(), incidents: [], events: [deployed], isQuiet: false, autoMerge: [], autoSince: {}, audit: [], fixesPerHour: 5, model: 'sonnet', tab: 'todo', turnedAt: 0, project: '',
  opened: null, isWriting: false, areTestsShown: false, roster: ROSTER, openMachines: new Set(), closedMachines: new Set(), openStopped: new Set(), openBox: '', notes: new Map(), folds: new Set(), logs: null, advice: null, restart: null, known: [],
  found: new Map(), probes: new Map(), muted: [], maintenance: new Map(), history: {}, historyRange: '24h', rankBy: 'cpu', search: { query: '', range: '1h', host: '', state: 'idle', hits: [], shown: 20, waiting: [], lost: [], unread: [], late: [], isCut: false, opened: '', problem: '' }, pending: new Map(), busy: new Map(), said: new Map(), diff: null,
})

export const answered = () => new Map([['web-1', {
  state: 'answered', question: t('结账为什么变慢了？', 'Why is checkout slow?'), checks: ['cpu-top', 'io', 'memory'], why: '', outputs: [{}, {}, {}], hidden: 0, problem: '',
  answer: { cause: t('一个 node 进程占满了一个核，就是 14:02 重新部署的 shop-api。磁盘和内存都不忙。', 'One node process keeps a whole core busy: shop-api, redeployed at 14:02. Disk and memory are quiet.'), steps: [t('对比 1.8.2 和上一版在结账路径上的改动', 'Compare 1.8.2 with the version before on the checkout path'), t('先退回上一版，看 CPU 会不会降下来', 'Go back one version and see whether the CPU drops')], urgency: 'medium', isSure: true },
}]]) as any

export const panel = (v: View, columns: number) => drawPanel(ui, 'Svg' as any, v, columns, act)
// Its words are in the language of the moment, and it is asked again only after a while.
let hours = 0
export const measureDocker = () => readUse({ clock: { now: async () => ++hours * 60 * MIN }, ui: { invalidate() {} }, process: { run: async () => ({ exitCode: 0, stdout: 'Images|18.4GB|6.1GB (33%)\nContainers|310MB|0B (0%)\nLocal Volumes|9.7GB|0B (0%)\nBuild Cache|4.2GB|4.2GB\n' }) } } as any, 'web-1')

// web-1 过去一天的 CPU 和内存（每 5 分钟一格，白天高夜里低），以及 14:02 那次重新部署之后 CPU 冲上去：和“Claude 的看法”里说的一致。
export function pastDay(now: number): Pick<View, 'history' | 'events'> {
  const BUCKET = 300_000
  const end = Math.floor(now / BUCKET)
  const from = end - 288
  let seed = 7
  const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280
  const cpu: number[] = [], peak: number[] = [], memory: number[] = []
  for (let b = from; b < end; b++) {
    const h = new Date(b * BUCKET).getHours() + new Date(b * BUCKET).getMinutes() / 60
    const c = Math.min(100, 16 + 12 * Math.sin(((h - 8) / 24) * 2 * Math.PI) + rnd() * 6 + (b >= end - 2 ? 60 : 0))
    cpu.push(Math.round(c)); peak.push(Math.round(Math.min(100, c + 8 + rnd() * 18))); memory.push(Math.round(52 + ((b - from) / 288) * 6 + rnd() * 2))
  }
  const deploy = (h: number, m: number, box: string) => ({ at: at(h, m), level: 'info', host: 'web-1', box, text: t('重新部署了', 'Redeployed'), incident: null, kind: 'redeployed' })
  return {
    history: { 'web-1': { from, cpu, peak, memory } },
    events: [deploy(14, 2, 'shop-api'), { ...deploy(9, 40, 'shop-web') }, { ...deploy(9, 40, 'shop-web'), at: now - 20 * 3_600_000 }] as unknown as View['events'],
  }
}
