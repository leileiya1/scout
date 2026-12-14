import type { EngineInterface, Register } from 'claude-code'
import { askAll, diffOf, fetchDiff, type Kind } from './actions'
import { readText, reported, unconnected, writeText } from './around'
import { adviceOf, askClaude, dropAdvice, offer } from './ask'
import { audit, auditOf, changed } from './audit'
import { answer } from './commands'
import { createHistory, readHistory, readUse } from './disk'
import { createSeries, readSeries, type Range } from './series'
import type { Metric } from './rank'
import { MANY } from './roster'
import { createJournal, readEvents, tell, tellAloud } from './events'
import { adopt, connect, disconnect, link, type Hosts } from './hosts'
import { sendDigest } from './digest'
import { discover, foundOf } from './discover'
import { dropProbe, plan, probesOf, run as runProbe, send as sendProbe } from './probe'
import { fix } from './fix'
import { leftAfter, maintain, maintaining } from './maintenance'
import { emptyBook, ignore, keepPr, openBook, retry, sendBack, standing, takeNext, titleOf, type Book, type Incident } from './incidents'
import { signatureOf, watch, type Listening, type Server } from './listen'
import { again as againOf, busy, later as laterOf, pending, perform as performOf, said, takeBack, type Pressing } from './presses'
import { machinesOf as xmachinesOf, runningOf } from './machines'
import { autoMerges, followDeploys } from './autopilot'
import { cancelRestart, drainNotes, jobOf, restartLater } from './restart'
import { changeLogs, closeLogs, freshen, logsOf, readLogs } from './logs'
import type { Stats } from './metrics'
import { drawGlance, drawPanel } from './panel'
import { drawBand, drawPhone } from './phone'
import { describe, groups, openedOf, ROSTER, type Act, type Machine, type Tab, type View } from './view'
import { earned, toggleAuto } from './trust'
import { allHosts, idOf, parseConfig, type Config } from './targets'
import { setLang, t } from './i18n'
import { changeSearch, clearSearch, runSearch, SEARCH_RANGES, SEARCH_STEP, searchOf, type SearchRange } from './search'

const PANE = 'scout'
const TICK_MS = 15_000
const CLAIM_MS = 60_000

let home = ''
let isLeader = false
let problem = ''
let config: Config | null = null
let book: Book = emptyBook()
let startedAt = ''
// Since when this window listens, when it last asked to, and what cuts its wait for that short.
let ledFrom = 0
let claimedAt = 0
let wakeLead = () => {}
let isFixing = false
let isAsking = false
let isPanelOffered = false
// How the person has the panel: what is open, and what happens in a few seconds unless they take it back.
let tab: Tab | 'first' = 'first'
let project = ''
let chosen: number | null | 'first' = 'first'
let isWriting = false
let areTestsShown = false
let roster = ROSTER
const openMachines = new Set<string>()
const closedMachines = new Set<string>()
const openStopped = new Set<string>()
const folds = new Set<string>()
let openBox = ''
// What is being done with a server or container, or came of it, by its name.
const notes = new Map<string, string>()
let turnedAt = 0
// Each server's measures as drawn, and since when. All are brought up to date together, so the panel is drawn anew once.
const shown = new Map<string, { stats: Stats; at: number }>()
let journal = createJournal([])
let disks = createHistory({})
// CPU、内存的 7 天历史（series.ts）；画图的范围是这个窗口自己的选择。
let metrics = createSeries({})
let historyRange: Range = '24h'
let rankBy: Metric = 'cpu'
let drawn = ''
const askedAt = new Map<number, number>()
let saved = ''
let saving: Promise<void> = Promise.resolve()
const servers = new Map<string, Server>()

// One write after another, and only by the window that listens.
function save($: EngineInterface) {
  saving = saving.then(async () => {
    if (!isLeader) return
    for (const server of servers.values()) for (const [id, reader] of server.readers) book.cursors[id] = reader.cursor()
    const text = JSON.stringify(book)
    if (text === saved) return
    await writeText($, home, 'state.json', text)
    saved = text
  }).catch(() => { problem = t('记录写不进 ~/.scout，请检查磁盘', 'Cannot write to ~/.scout; check the disk') })
  return saving
}

function stopServer(host: string) {
  const server = servers.get(host)
  if (!server) return
  for (const [id, reader] of server.readers) book.cursors[id] = reader.cursor()
  server.isStopped = true
  server.stop()
  server.wake()
  servers.delete(host)
  shown.delete(host)
}

// What the listening needs of what this window holds (listen.ts).
const listening = ($: EngineInterface): Listening => ({
  book: () => book, config: () => config, startedAt: () => startedAt, refresh: () => refresh($),
  hasCpu: host => typeof shown.get(host)?.stats.cpu === 'number',
  found: async () => {
    await save($)
    void work($)
    $.ui.invalidate('ui.render')
  },
})

// What the presses on a pull request need of it (presses.ts).
const pressing = ($: EngineInterface): Pressing => ({
  book: () => (isLeader ? book : null), save: () => save($), work: () => void work($), stopWriting: () => { isWriting = false },
  // On to the next one that waits; this one is under 已完成 now.
  settled: kind => { if (tab !== 'done' && kind !== 'undo') chosen = 'first' },
})
const later = ($: EngineInterface, id: number, kind: Kind) => laterOf($, pressing($), id, kind)
const again = ($: EngineInterface, id: number) => againOf($, pressing($), id)

// Bring the connections in line with the file, which any window may have changed.
async function reconcile($: EngineInterface) {
  const next = parseConfig(await readText($, `${home}/config.json`))
  problem = next ? '' : t('~/.scout/config.json 格式不对，已停止监听', '~/.scout/config.json is not valid; watching stopped')
  config = next
  setLang(next?.lang)
  const wanted = new Map(next && !next.isPaused ? allHosts(next).map(host => [host, { targets: next.targets.filter(t => t.host === host), checks: next.checks.filter(c => c.host === host), sites: next.certs.filter(c => c.host === host) }]) : [])
  for (const [host, server] of [...servers]) {
    const w = wanted.get(host)
    if (!w || signatureOf(w.targets, w.checks, w.sites) !== server.signature) stopServer(host)
  }
  for (const [host, { targets, checks, sites }] of wanted) {
    if (servers.has(host)) continue
    servers.set(host, watch($, host, targets, checks, sites, listening($)))
  }
  await save($)
}

async function askGitHub($: EngineInterface) {
  if (isAsking) return
  isAsking = true
  const judged = await askAll($, book, busy, askedAt).finally(() => { isAsking = false })
  for (const i of judged) tell($, i)
  await save($)
}

// Merges what the person let go by itself, and follows merged fixes to the servers.
async function autopilot($: EngineInterface) {
  const now = await $.clock.now()
  for (const i of autoMerges(book.incidents, earned(config, book.incidents, now), now)) {
    if (busy.has(i.id) || pending.has(i.id)) continue
    // Tried once: what stops it (CI, a conflict, a new commit) is the person's to look at.
    Object.assign(i, { autoAt: null, isManual: true, isAutoMerged: true })
    void performOf($, pressing($), i.id, 'merge', 'scout')
  }
  if (await followDeploys($, book.incidents, runningOf(servers), now)) await save($)
  if (config && allHosts(config).length > 0) await sendDigest($, home, journal.events(), book.incidents, now, config.isQuiet || config.isPaused)
}

async function work($: EngineInterface) {
  if (isFixing || !config || config.isPaused) return
  const incident = takeNext(book, await $.clock.now(), config.fixesPerHour)
  if (!incident) return
  audit('claude', t(`开始修复 #${incident.id}`, `Started fixing #${incident.id}`), titleOf(incident), incident.opinion ? t(`按你的意见重改：${incident.opinion}`, `reworking as you asked: ${incident.opinion}`) : t(`${incident.places.join('、')}，模型 ${config.model}`, `${incident.places.join(', ')}, model ${config.model}`))
  isFixing = true
  try {
    await save($)
    const result = await fix($, home, config.model, incident, step => {
      incident.step = step
      $.ui.invalidate('ui.render')
    })
    if (!incident.opinion) Object.assign(incident, result, { step: '', isAsked: false })
    else if (result.status === 'pushed') Object.assign(incident, result, { step: '', isAsked: false, opinion: '', trouble: '' })
    else keepPr(incident, t(`没有按意见改成：${result.note}`, `Could not make the change you asked: ${result.note}`))
    tell($, incident)
    audit('claude', incident.pr ? t(`修好了，开了 PR #${incident.pr.number}`, `Fixed, opened PR #${incident.pr.number}`) : incident.status === 'pushed' ? t('修好了，推送了分支', 'Fixed, pushed a branch') : incident.status === 'analysed' ? incident.isFixedSince ? t('新代码里已经修好了，重新部署就行', 'Already fixed in newer code; release it') : t('分析完了，不是代码问题', 'Analysed: not a code problem') : t('没修好', 'Not fixed'), titleOf(incident), incident.trouble || incident.note)
  } catch {
    retry(incident)
  } finally {
    isFixing = false
    await save($)
  }
}

// Several windows may be open; the one whose child holds this lock listens. The child's dots fail once
// this process is gone, so the lock never outlives it by more than a few seconds.
async function lead($: EngineInterface) {
  for (;;) {
    const lock = $.process.spawn({ argv: ['/usr/bin/lockf', '-k', '-s', '-t', '0', `${home}/lock`, 'sh', '-c', "while echo .; do sleep 3; done"] })
    let tick: { cancel: () => void } | undefined
    try {
      for await (const { stream } of lock) {
        if (stream !== 'stdout') continue
        if (isLeader) {
          if (await isClaimed($)) break
          continue
        }
        const now = await $.clock.now()
        const opened = openBook(await readText($, `${home}/state.json`), now)
        if (!opened) {
          problem = t('~/.scout/state.json 读不懂，请移走它再重开 Claude', 'Cannot read ~/.scout/state.json; move it away and restart Claude')
          break
        }
        book = opened
        journal = createJournal(readEvents(await readText($, `${home}/events.json`), now))
        // What the record holds now is known; anything after this is news, however soon it comes.
        journal.see([], book.incidents, now)
        disks = createHistory(readHistory(await readText($, `${home}/disk.json`)))
        metrics = createSeries(readSeries(await readText($, `${home}/metrics.json`), now))
        startedAt = new Date(now).toISOString()
        ledFrom = now
        isLeader = true
        await reconcile($)
        tick = $.clock.every(TICK_MS, async () => {
          await reconcile($)
          void work($)
          void askGitHub($)
          await autopilot($)
          void freshen($)
          await refresh($)
        })
        void work($)
      }
    } catch {
      problem = t('无法取得监听锁', 'Could not take the listening lock')
    }
    tick?.cancel()
    for (const host of [...servers.keys()]) stopServer(host)
    isLeader = false
    $.ui.invalidate('ui.render')
    const nap = new AbortController()
    wakeLead = () => nap.abort()
    await $.clock.sleep((await $.clock.now()) - claimedAt < CLAIM_MS ? 1_000 : 30_000, { signal: nap.signal }).catch(() => {})
  }
}

// Another window, where the person is now, asked to listen. Not in the middle of something.
async function isClaimed($: EngineInterface): Promise<boolean> {
  if (isFixing || busy.size > 0 || pending.size > 0) return false
  return Number((await readText($, `${home}/claim`)) ?? 0) > ledFrom
}

async function claim($: EngineInterface) {
  claimedAt = await $.clock.now()
  await writeText($, home, 'claim', String(claimedAt))
  wakeLead()
  $.ui.invalidate('ui.render')
}

let isLeading = false
async function begin($: EngineInterface) {
  if (isLeading) return
  isLeading = true
  await $.process.run(['mkdir', '-p', '-m', '700', home])
  lead($).catch(() => { problem = t('监听异常退出，请重开 Claude', 'Watching stopped unexpectedly; restart Claude') })
}

// Draws the panel again where something to see has changed, and tells the other windows.
async function refresh($: EngineInterface) {
  const now = await $.clock.now()
  for (const [host, { sampler }] of servers) {
    const stats = sampler.stats()
    if (stats && stats !== shown.get(host)?.stats) {
      shown.set(host, { stats, at: now })
      // 每满一格（5 分钟）存一次。
      if (metrics.add(host, now, stats.cpu, stats.memory)) await writeText($, home, 'metrics.json', metrics.text())
    }
    if (stats && disks.add(host, now, stats.diskUsed, stats.diskTotal)) await writeText($, home, 'disk.json', disks.text())
  }
  const machines = machinesOf(config, now)
  const fresh = journal.see(machines, book.incidents, now, [...drainNotes(), ...leftAfter(config, machines, now)])
  if (fresh.length > 0) await writeText($, home, 'events.json', JSON.stringify(journal.events()))
  if (fresh.length > 0 && !config?.isQuiet && !config?.isPaused) void tellAloud($, fresh, now, config?.muted, new Set(maintaining(config, now).keys()))
  const next = JSON.stringify([machines, book.incidents, config, problem, journal.events().length])
  if (next !== drawn) $.ui.invalidate('ui.render')
  drawn = next
  await writeText($, home, 'live.json', JSON.stringify({ at: now, machines }))
}

// What the panel and the status text show. A window that does not listen reads what the other wrote.
async function look($: EngineInterface): Promise<View> {
  const now = await $.clock.now()
  const c = isLeader ? config : parseConfig(await readText($, `${home}/config.json`))
  setLang(c?.lang)
  const b = isLeader ? book : openBook(await readText($, `${home}/state.json`), 0, true) ?? emptyBook()
  const machines = isLeader ? machinesOf(c, now) : (await reported($, `${home}/live.json`, now).catch(() => null)) ?? machinesOf(c).map(m => ({ ...m, state: '' }))
  const g = groups({ incidents: b.incidents, project })
  const opened = openedOf({ incidents: b.incidents, project }, chosen)
  return {
    now, isLeader, isClaiming: !isLeader && now - claimedAt < CLAIM_MS, turnedAt, tab: tab !== 'first' ? tab : g.yours.length + g.working.length > 0 ? 'todo' : 'servers', project, isWriting, areTestsShown, roster, busy, said, opened, openMachines, closedMachines, openStopped, folds, openBox, notes, logs: logsOf(openBox), search: searchOf(), rankBy, advice: adviceOf(openBox), restart: jobOf(openBox),
    pending: new Map([...pending].map(([id, p]) => [id, { kind: p.kind, left: Math.max(0, p.at - now) }])),
    diff: diffOf(b.incidents.find(i => i.id === opened)?.pr),
    problem: problem || (c ? '' : t('~/.scout/config.json 格式不对', '~/.scout/config.json is not valid')),
    isPaused: c?.isPaused ?? false,
    incidents: b.incidents, isQuiet: c?.isQuiet ?? false, autoMerge: c?.autoMerge ?? [], autoSince: c?.autoSince ?? {}, fixesPerHour: c?.fixesPerHour ?? 5, model: c?.model ?? 'sonnet',
    events: isLeader ? journal.events() : readEvents(await readText($, `${home}/events.json`), now),
    machines, known: await unconnected($, machines.map(m => m.host), c?.resting ?? []), muted: c?.muted ?? [], maintenance: maintaining(c, now),
    history: isLeader ? metrics.all() : readSeries(await readText($, `${home}/metrics.json`), now), historyRange,
    audit: await auditOf($, home, folds.has('audit')), probes: probesOf(),
    found: new Map(machines.map(m => [m.host, foundOf(m.host).filter(f => !m.boxes.some(b => b.name === f.as))])),
  }
}

const machinesOf = (c: Config | null, now = 0) => xmachinesOf(c, servers, shown, host => disks.forecast(host, now))

async function change($: EngineInterface, next: (c: Config) => Config) {
  const current = parseConfig(await readText($, `${home}/config.json`))
  if (!current) return
  const after = next(current)
  for (const what of changed(current, after)) audit('you', what)
  await writeText($, home, 'config.json', JSON.stringify(after, null, 2) + '\n')
  await begin($)
  if (isLeader) await reconcile($)
  $.ui.invalidate('ui.render')
}

// What the servers list does, with this window's notes and writes.
const hostsOf = ($: EngineInterface): Hosts => ({ home, notes, openMachines, change: next => change($, next), add: args => command($, `add ${args}`) })

const setPaused = ($: EngineInterface, isPaused: boolean | null) => change($, c => ({ ...c, isPaused: isPaused ?? !c.isPaused }))

async function command($: EngineInterface, args: string): Promise<string> {
  const current = parseConfig(await readText($, `${home}/config.json`))
  setLang(current?.lang)
  return answer($, args, current, home.replace(/\/[^/]*$/, ''), {
    status: async () => describe(await look($)),
    write: async next => {
      for (const what of current ? changed(current, next) : []) audit('you', what)
      await writeText($, home, 'config.json', JSON.stringify(next, null, 2) + '\n')
      await begin($)
      if (isLeader) await reconcile($)
    },
    pause: isPaused => setPaused($, isPaused),
    retry: async id => isLeader && (await again($, id)),
  })
}

// Once, so a pane the person closed stays closed when the app attaches again. Small where it is set up already: there it
// only has to show its dot.
async function offerPanel($: EngineInterface) {
  if (isPanelOffered) return
  isPanelOffered = true
  const c = parseConfig(await readText($, `${home}/config.json`))
  await $.ui.open({ id: PANE, title: 'Scout', ...(c && allHosts(c).length > 0 ? { placement: 'widget' as const } : {}) }).catch(() => $.ui.toast(t('Scout 面板没能打开，可输入 /scout panel', 'The Scout panel did not open; try /scout panel')))
}

/**
 * 旧版本叫 aiops-watch，东西放在 ~/.aiops-watch。新目录还没有设置、旧目录有时，把旧目录最上层的文件（设置、记录、历史）搬过来，只做一次。
 * 只搬文件：$.fs 搬不了目录。旧目录里的子目录（下载的仓库、修复用的工作区）留在原处，设置里记的路径照样指向它们。
 * 几个窗口同时启动时，别的窗口已经搬走的文件这里会搬失败，跳过即可；搬了一半也不要紧，下次启动时新目录已有设置，不再搬。
 */
async function moveOld($: EngineInterface, old: string, to: string) {
  if ((await $.fs.exists(`${to}/config.json`)) || !(await $.fs.exists(`${old}/config.json`))) return
  const files = await $.fs.list(old).catch(() => [])
  // config.json 最后搬：它在新目录出现就表示搬完了。
  const order = [...files.filter(f => f.kind === 'file' && !f.isLink && f.name !== 'config.json'), ...files.filter(f => f.name === 'config.json')]
  for (const f of order) await $.fs.rename(`${old}/${f.name}`, `${to}/${f.name}`).catch(() => undefined)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    // The Claude that does a fix must not listen too.
    if (await $.env.get('SCOUT_CHILD')) return next(e)
    const own = await $.env.get('SCOUT_HOME')
    home = own ?? `${await $.env.get('HOME')}/.scout`
    if (own === undefined) await moveOld($, `${await $.env.get('HOME')}/.aiops-watch`, home)
    setLang(parseConfig(await readText($, `${home}/config.json`))?.lang)
    await $.command.register({ name: 'scout', description: t('服务异常监听：add / remove / check / health / cert / pause / resume / retry / panel，留空看状态', 'Watch servers and fix their errors: add / remove / check / health / cert / pause / resume / retry / panel, or nothing for the status') })
    const started = await next(e)
    // A script's `claude -p` has nobody to show anything, and would be gone in the middle of a fix.
    const isSeen = e.isInteractive || (await $.session.surfaces()).length > 0 || (await $.env.get('SCOUT_HOME')) !== undefined
    if (isSeen && (await $.fs.exists(`${home}/config.json`))) await begin($)
    // A reload finds the app attached already; a new session hears it below.
    if ((await $.session.surfaces()).includes('desktop')) await offerPanel($)
    return started
  })

  // The desktop app attaches after session.start, whose own `surface` is null there.
  on('session.attach', { surface: 'desktop' }, async ($, e, next) => {
    if (home === '') return next(e)
    if (await $.fs.exists(`${home}/config.json`)) await begin($)
    await offerPanel($)
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const Svg = e.surface === 'desktop' ? $.ui.resolve(e).Svg : undefined
    const v = await look($)
    if (e.props.placement === 'widget') return drawGlance(ui, Svg, v)
    if (v.tab !== 'servers') void fetchDiff($, v.incidents.find(i => i.id === v.opened)?.pr)
    for (const m of v.machines) if (m.isUp && (openMachines.has(m.host) || roster.picked === m.host || (v.machines.length === 1 && !closedMachines.has(m.host)))) void Promise.all([readUse($, m.host), discover($, m.host, home.replace(/\/[^/]*$/, ''), `${home}/repos`, config?.targets.map(t => t.repo) ?? [])])
    // Takes what was just changed, so a change and its drawing fit on one line.
    const redraw = (_changed?: unknown) => { $.ui.invalidate('ui.render') }
    const flip = (open: Set<string>, key: string) => redraw(open.delete(key) || open.add(key))
    const act: Act = {
      tab: async next => {
        turnedAt = await $.clock.now()
        tab = next
        // 宽屏侧栏里点标签：离开设置页和操作记录，回到那个标签。
        folds.delete('settings')
        folds.delete('audit')
        chosen = next === 'todo' ? 'first' : null
        isWriting = false
        redraw()
      },
      project: repo => redraw(([project, chosen, isWriting] = [repo, 'first', false])),
      open: id => {
        const isOver = v.incidents.some(i => i.id === id && standing(i) === 'over')
        chosen = v.opened === id && (v.tab === 'todo' || v.tab === 'done') ? null : id
        tab = v.tab === 'servers' || v.tab === 'events' ? (isOver ? 'done' : 'todo') : v.tab
        isWriting = false
        areTestsShown = false
        redraw()
      },
      roster: change => redraw(roster = { ...roster, ...change }),
      historyRange: range => redraw(historyRange = range),
      rankBy: metric => redraw(rankBy = metric),
      // 列表模式里是选中那台，卡片模式里是展开那张卡片；再展开那个容器（读它的日志），已经展开的不收起。
      reveal: (host, box) => {
        if (v.machines.length > MANY) roster = { ...roster, picked: host }
        else {
          openMachines.add(host)
          closedMachines.delete(host)
        }
        const id = `${host}/${box}`
        if (openBox !== id) {
          openBox = id
          void readLogs($, id, config?.targets.find(t => idOf(t) === id)?.source)
          dropAdvice()
        }
        redraw()
      },
      search: (what, value = '', places = []) => {
        const s = searchOf()
        if (what === 'run') return runSearch($, value, places)
        if (what === 'clear') clearSearch()
        if (what === 'open') changeSearch({ opened: s.opened === value ? '' : value })
        if (what === 'more') changeSearch({ shown: s.shown + SEARCH_STEP })
        if (what === 'range' && SEARCH_RANGES.includes(value as SearchRange)) changeSearch({ range: value as SearchRange })
        if (what === 'host') changeSearch({ host: value })
        // 已经搜过的，换了范围就按新范围再搜一次。
        if ((what === 'range' || what === 'host') && s.state !== 'idle') return runSearch($, s.query, places)
        redraw()
      },
      fold: key => flip(folds, key),
      unfoldMachine: host => {
        const isOpen = openMachines.has(host) || (v.machines.length === 1 && !closedMachines.has(host))
        openMachines[isOpen ? 'delete' : 'add'](host)
        closedMachines[isOpen ? 'add' : 'delete'](host)
        redraw()
      },
      logs: what => {
        if (what === 'again') return logsOf(openBox) && readLogs($, openBox)
        changeLogs(what)
        redraw()
      },
      // The model of the fixes, from whichever window: it only reads what the person chose to send.
      ask: (what, box) => redraw(what === 'send' ? void askClaude($, config?.model ?? 'sonnet') : what === 'offer' && box ? offer(openBox, box, logsOf(openBox)?.lines ?? []) : dropAdvice()),
      // Only the person's press, on what is open, and it can be taken back for five seconds.
      restart: async (what, isStart) => redraw(what === 'later' ? await restartLater($, openBox, isStart) : cancelRestart(openBox)),
      unfoldStopped: host => flip(openStopped, host),
      box: id => {
        openBox = openBox === id ? '' : id
        if (openBox) void readLogs($, openBox, config?.targets.find(t => idOf(t) === openBox)?.source)
        else closeLogs()
        dropAdvice()
        redraw()
      },
      connect: host => connect($, hostsOf($), host),
      disconnect: host => disconnect(hostsOf($), host),
      link: (host, box, text) => link($, hostsOf($), host, box, text),
      adopt: (host, as) => adopt($, hostsOf($), host, as),
      // Only the checks Claude named that are on the fixed list, each on a press of the person's.
      probe: (host, what, question) => what === 'ask' ? plan($, v.model, host, v.machines.find(m => m.host === host), question ?? '') : what === 'run' ? runProbe($, host) : what === 'send' ? sendProbe($, v.model, host, v.machines.find(m => m.host === host)) : redraw(dropProbe(host)),
      // Counted and left alone from now on, or taken up again.
      ignore: async id => redraw(isLeader && book.incidents.some(i => i.id === id && ignore(i) && (audit('you', i.isIgnored ? t('设为不用管', 'Left alone') : t('恢复处理', 'Taken up again'), titleOf(i)), true)) && (await save($), void work($))),
      mute: place => change($, c => ({ ...c, muted: c.muted.includes(place) ? c.muted.filter(p => p !== place) : [...c.muted, place] })),
      tests: () => redraw(areTestsShown = !areTestsShown),
      later: (id, kind) => later($, id, kind),
      takeBack: id => redraw(takeBack(id)),
      write: () => redraw(isWriting = !isWriting),
      opinion: async (id, text) => {
        const incident = isLeader && !busy.has(id) && !pending.has(id) && book.incidents.find(i => i.id === id)
        if (!incident || !sendBack(incident, text)) return
        audit('you', t('打回重改', 'Sent back'), titleOf(incident), text)
        isWriting = false
        said.delete(id)
        await save($)
        void work($)
        redraw()
      },
      retry: id => again($, id),
      seen: async id => {
        const incident = isLeader && book.incidents.find(i => i.id === id)
        if (incident) incident.isSeen = true
        await save($)
        redraw()
      },
      reconnect: host => servers.get(host)?.wake(),
      pause: () => setPaused($, null),
      keep: async id => {
        const i = isLeader && book.incidents.find(x => x.id === id)
        if (i) audit('you', t('不要自动合并', 'No auto-merge'), titleOf(Object.assign(i, { autoAt: null, isManual: true })))
        redraw(await save($))
      },
      set: patch => change($, c => ({ ...c, ...patch })),
      auto: async repo => change($, toggleAuto(repo, await $.clock.now())),
      quiet: () => change($, c => ({ ...c, isQuiet: !c.isQuiet })),
      maintain: async (host, minutes) => change($, maintain(host, minutes, await $.clock.now())),
      // 和 /scout health 走同一条路：同样的校验、同样只认已连接的服务器。添加的结果写在输入框下面。
      health: async (host, what, text) => {
        if (what === 'remove') return command($, `health remove ${host} ${text}`)
        notes.set(`health-${host}`, t('正在试这个地址…', 'Trying the address…'))
        redraw()
        notes.set(`health-${host}`, await command($, `health ${host} ${text.trim()}`))
        redraw()
      },
      // 和 /scout cert 走同一条路；添加时先读一次，结果写在输入框下面。
      cert: async (host, what, text) => {
        if (what === 'remove') return command($, `cert remove ${host} ${text}`)
        notes.set(`cert-${host}`, t('正在读这个域名的证书…', 'Reading the certificate…'))
        redraw()
        notes.set(`cert-${host}`, await command($, `cert ${host} ${text.trim()}`))
        redraw()
      },
      claim: () => claim($),
    }
    return e.surface === 'mobile' ? drawPhone(ui, v, act) : drawPanel(ui, Svg, v, e.props.bodyColumns, act)
  })

  // In any session, while something waits for the person and the panel is not in sight.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (home === '' || e.plugin !== PANE || e.props.hasSurvey || (await $.ui.panes()).some(p => p.id === PANE && p.isShown && p.isPlaced)) return next(e)
    return drawBand($.ui.resolve(e), await look($), () => $.ui.open({ id: PANE, title: 'Scout' }), () => $.ui.invalidate('ui.render')) ?? next(e)
  })

  on('command.run', { command: 'scout' }, async ($, e) => {
    if (e.args === 'panel') {
      const opened = await $.ui.open({ id: PANE, title: 'Scout' })
      return { text: opened.isPlaced ? t('已打开面板', 'Panel opened') : t(`面板没能显示：${opened.reason}`, `The panel could not show: ${opened.reason}`) }
    }
    if (e.origin.kind === 'plugin') return { text: t('只能由人操作', 'Only a person may do this') }
    return { text: await command($, e.args) }
  })
}
