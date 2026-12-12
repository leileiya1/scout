import type { EngineInterface, Register } from 'claude-code'
import { askAll, close, diffOf, doing, done, fetchDiff, merge, undo, type Kind } from './actions'
import { readText, reported, unconnected, writeText } from './around'
import { adviceOf, askClaude, dropAdvice, offer } from './ask'
import { audit, auditOf, changed, type Who } from './audit'
import { answer } from './commands'
import { createHistory, readHistory, readUse } from './disk'
import { createJournal, readEvents, tell, tellAloud } from './events'
import { adopt, connect, disconnect, link, type Hosts } from './hosts'
import { sendDigest } from './digest'
import { discover, foundOf } from './discover'
import { dropProbe, plan, probesOf, run as runProbe, send as sendProbe } from './probe'
import { fix } from './fix'
import { inMaintenance, leftAfter, maintain, maintaining } from './maintenance'
import { canStartOver, emptyBook, ignore, keepPr, openBook, record, retry, sendBack, standing, startOver, takeNext, sayName, titleOf, type Book, type Incident } from './incidents'
import { createReader, type Finding } from './log'
import { machinesOf as xmachinesOf, runningOf } from './machines'
import { autoMerges, followDeploys } from './autopilot'
import { cancelRestart, drainNotes, jobOf, restartLater } from './restart'
import { changeLogs, closeLogs, freshen, logsOf, readLogs } from './logs'
import { createSampler, type Stats } from './metrics'
import { drawGlance, drawPanel } from './panel'
import { drawBand, drawPhone } from './phone'
import { describe, groups, openedOf, ROSTER, type Act, type Machine, type Tab, type View } from './view'
import { earned, toggleAuto } from './trust'
import { allHosts, idOf, parseConfig, sshArgv, watchScript, type Config, type Target } from './targets'
import { setLang, t } from './i18n'

const PANE = 'aiops-watch'
const MAX_LINE = 4096
const RETRY_MS = [2_000, 5_000, 15_000, 60_000, 300_000]
const TICK_MS = 15_000
const CLAIM_MS = 60_000

type Reader = ReturnType<typeof createReader>
type Server = { signature: string; state: string; failures: number; readers: Map<string, Reader>; sampler: ReturnType<typeof createSampler>; isStopped: boolean; stop: () => void; wake: () => void }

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
let missed = 0
let isFixing = false
let isAsking = false
let isPanelOffered = false
// How the person has the panel: what is open, and what happens in a few seconds unless they take it back.
const GRACE_MS = 5_000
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
let drawn = ''
const pending = new Map<number, { kind: Kind; at: number; cancel: () => void }>()
const busy = new Map<number, string>()
const said = new Map<number, string>()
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
  }).catch(() => { problem = t('记录写不进 ~/.aiops-watch，请检查磁盘', 'Cannot write to ~/.aiops-watch; check the disk') })
  return saving
}

async function follow($: EngineInterface, host: string, targets: readonly Target[], me: Server) {
  while (!me.isStopped) {
    me.readers = new Map(targets.map(t => [idOf(t), createReader(t.root, book.cursors[idOf(t)])]))
    const began = await $.clock.now()
    me.state = t('连接中', 'connecting')
    const ssh = $.process.spawn({ argv: sshArgv(host), input: watchScript(targets, book.cursors) })
    me.stop = () => void ssh.return({ code: null, signal: null })
    let beats = 0
    try {
      let buffer = ''
      for await (const { stream, text } of ssh) {
        if (me.isStopped) break
        if (stream !== 'stdout') continue
        const lines = (buffer + text).split('\n')
        buffer = (lines.pop() ?? '').slice(0, MAX_LINE)
        let hasFound = false
        const take = (target: Target, finding: Finding) => {
          // 维护中：计划内重启引起的退出不算异常；代码报错照记照修，只是不弹提示。按日志自己的时间判断。
          const isResting = inMaintenance(config, host, Date.parse(finding.at))
          if (isResting && finding.kind === 'exit') return
          hasFound = true
          const { incident, isNew } = record(book, target, finding)
          if (isNew && finding.at < startedAt) missed++
          else if (isNew && !isResting) $.ui.toast(t(`Scout：${incident.places[0]} 出现 ${sayName(incident.name)}，后台处理中`, `Scout: ${sayName(incident.name)} in ${incident.places[0]}, being handled`))
        }
        for (const line of lines) {
          if (line === '~') {
            me.state = 'up'
            for (const target of targets) {
              const finding = me.readers.get(idOf(target))!.beat()
              if (finding) take(target, finding)
            }
            // By the second one the backlog of a break has been read.
            if (++beats === 2 && missed > 0) {
              $.ui.toast(t(`Scout：你不在时出了 ${missed} 个新异常，正在处理`, `Scout: ${missed} new error${missed === 1 ? '' : 's'} while you were away, being handled`))
              missed = 0
            }
            continue
          }
          if (line.startsWith('=')) {
            // The first two at once: a share of the CPU takes two.
            if (me.sampler.read(line) && typeof shown.get(host)?.stats.cpu !== 'number') await refresh($)
            continue
          }
          const space = line.indexOf(' ')
          const target = targets.find(t => t.container === line.slice(0, space))
          const finding = target && me.readers.get(idOf(target))!.read(line.slice(space + 1, MAX_LINE))
          if (finding) take(target, finding)
        }
        // Reading positions alone are saved by the tick, not for every line of a busy log.
        if (hasFound) {
          await save($)
          void work($)
          $.ui.invalidate('ui.render')
        }
      }
    } catch {
      // could not start ssh: same as a lost connection
    }
    if (me.isStopped) return
    for (const [id, reader] of me.readers) book.cursors[id] = reader.cursor()
    if ((await $.clock.now()) - began > 60_000) me.failures = 0
    const wait = RETRY_MS[Math.min(me.failures++, RETRY_MS.length - 1)]!
    me.state = t(`断开，${wait / 1000} 秒后重连`, `disconnected, retrying in ${wait / 1000} s`)
    const nap = new AbortController()
    me.wake = () => nap.abort()
    await $.clock.sleep(wait, { signal: nap.signal }).catch(() => {})
  }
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

// Bring the connections in line with the file, which any window may have changed.
async function reconcile($: EngineInterface) {
  const next = parseConfig(await readText($, `${home}/config.json`))
  problem = next ? '' : t('~/.aiops-watch/config.json 格式不对，已停止监听', '~/.aiops-watch/config.json is not valid; watching stopped')
  config = next
  setLang(next?.lang)
  const wanted = new Map(next && !next.isPaused ? allHosts(next).map(host => [host, next.targets.filter(t => t.host === host)]) : [])
  for (const [host, server] of [...servers]) if (JSON.stringify(wanted.get(host)) !== server.signature) stopServer(host)
  for (const [host, targets] of wanted) {
    if (servers.has(host)) continue
    const me: Server = { signature: JSON.stringify(targets), state: t('连接中', 'connecting'), failures: 0, readers: new Map(), sampler: createSampler(), isStopped: false, stop: () => {}, wake: () => {} }
    servers.set(host, me)
    follow($, host, targets, me).catch(() => { me.state = t('监听出错，已停止', 'watching failed and stopped') })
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
    void perform($, i.id, 'merge', 'scout')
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
    audit('claude', incident.pr ? t(`修好了，开了 PR #${incident.pr.number}`, `Fixed, opened PR #${incident.pr.number}`) : incident.status === 'pushed' ? t('修好了，推送了分支', 'Fixed, pushed a branch') : incident.status === 'analysed' ? t('分析完了，不是代码问题', 'Analysed: not a code problem') : t('没修好', 'Not fixed'), titleOf(incident), incident.trouble || incident.note)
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
          problem = t('~/.aiops-watch/state.json 读不懂，请移走它再重开 Claude', 'Cannot read ~/.aiops-watch/state.json; move it away and restart Claude')
          break
        }
        book = opened
        journal = createJournal(readEvents(await readText($, `${home}/events.json`), now))
        // What the record holds now is known; anything after this is news, however soon it comes.
        journal.see([], book.incidents, now)
        disks = createHistory(readHistory(await readText($, `${home}/disk.json`)))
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
    if (stats && stats !== shown.get(host)?.stats) shown.set(host, { stats, at: now })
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
    now, isLeader, isClaiming: !isLeader && now - claimedAt < CLAIM_MS, turnedAt, tab: tab !== 'first' ? tab : g.yours.length + g.working.length > 0 ? 'todo' : 'servers', project, isWriting, areTestsShown, roster, busy, said, opened, openMachines, closedMachines, openStopped, folds, openBox, notes, logs: logsOf(openBox), advice: adviceOf(openBox), restart: jobOf(openBox),
    pending: new Map([...pending].map(([id, p]) => [id, { kind: p.kind, left: Math.max(0, p.at - now) }])),
    diff: diffOf(b.incidents.find(i => i.id === opened)?.pr),
    problem: problem || (c ? '' : t('~/.aiops-watch/config.json 格式不对', '~/.aiops-watch/config.json is not valid')),
    isPaused: c?.isPaused ?? false,
    incidents: b.incidents, isQuiet: c?.isQuiet ?? false, autoMerge: c?.autoMerge ?? [], autoSince: c?.autoSince ?? {}, fixesPerHour: c?.fixesPerHour ?? 5, model: c?.model ?? 'sonnet',
    events: isLeader ? journal.events() : readEvents(await readText($, `${home}/events.json`), now),
    machines, known: await unconnected($, machines.map(m => m.host), c?.resting ?? []), muted: c?.muted ?? [], maintenance: maintaining(c, now),
    audit: await auditOf($, home, folds.has('audit')), probes: probesOf(),
    found: new Map(machines.map(m => [m.host, foundOf(m.host).filter(f => !m.boxes.some(b => b.name === f.as))])),
  }
}

const machinesOf = (c: Config | null, now = 0) => xmachinesOf(c, servers, shown, host => disks.forecast(host, now))

// Only ever from a press in the panel; there is no command for these, so nothing that writes prompts can reach them.
// Nothing is asked twice: it waits a few seconds, in sight, and can be taken back until then.
async function later($: EngineInterface, id: number, kind: Kind) {
  const incident = isLeader && book.incidents.find(i => i.id === id)
  if (!incident || incident.status !== 'pushed' || !incident.pr || busy.has(id) || pending.has(id)) return
  said.delete(id)
  isWriting = false
  const { head } = incident.pr
  const fire = $.clock.after(GRACE_MS, () => {
    takeBack(id)
    // Only what the person was looking at when they pressed.
    if (incident.pr?.head === head) void perform($, id, kind)
    else $.ui.invalidate('ui.render')
  })
  pending.set(id, { kind, at: (await $.clock.now()) + GRACE_MS, cancel: () => fire.cancel() })
  $.ui.invalidate('ui.render')
}

function takeBack(id: number) {
  pending.get(id)?.cancel()
  pending.delete(id)
}

async function perform($: EngineInterface, id: number, kind: Kind, who: Who = 'you') {
  const incident = isLeader && book.incidents.find(i => i.id === id)
  if (!incident || incident.status !== 'pushed' || busy.has(id)) return
  busy.set(id, doing(kind))
  $.ui.invalidate('ui.render')
  try {
    const trouble = kind === 'merge' ? await merge($, book, incident) : kind === 'close' ? await close($, book, incident) : await undo($, book, incident)
    audit(who, `${{ merge: t('合并', 'Merged'), close: t('关闭', 'Closed'), undo: t('撤销合并', 'Undid') }[kind]} PR #${incident.pr?.number}${trouble ? t('，没有成功', ', which did not work') : ''}`, titleOf(incident), trouble ?? (kind === 'undo' && incident.undo ? t(`撤销用的 PR #${incident.undo.number}`, `undo PR #${incident.undo.number}`) : ''))
    if (trouble) said.set(id, trouble)
    // On to the next one that waits; this one is under 已完成 now.
    else if (tab !== 'done' && kind !== 'undo') chosen = 'first'
    $.ui.toast(`Scout: ${titleOf(incident)} ${trouble ?? done(kind)}`)
  } catch {
    said.set(id, t('没有做完，请到 GitHub 看看现在的状态', 'It did not finish; see where it stands on GitHub'))
  } finally {
    busy.delete(id)
    await save($)
    $.ui.invalidate('ui.render')
  }
}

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

async function again($: EngineInterface, id: number): Promise<boolean> {
  const incident = isLeader && book.incidents.find(i => i.id === id)
  if (!incident || busy.has(id) || !canStartOver(incident)) return false
  startOver(incident)
  audit('you', t('重新处理', 'Fix again'), titleOf(incident))
  incident.isAsked = true
  said.delete(id)
  await save($)
  void work($)
  $.ui.invalidate('ui.render')
  return true
}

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

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    // The Claude that does a fix must not listen too.
    if (await $.env.get('AIOPS_WATCH_CHILD')) return next(e)
    home = (await $.env.get('AIOPS_WATCH_HOME')) ?? `${await $.env.get('HOME')}/.aiops-watch`
    setLang(parseConfig(await readText($, `${home}/config.json`))?.lang)
    await $.command.register({ name: 'scout', description: t('服务异常监听：add / remove / check / pause / resume / retry / panel，留空看状态', 'Watch servers and fix their errors: add / remove / check / pause / resume / retry / panel, or nothing for the status') })
    const started = await next(e)
    // A script's `claude -p` has nobody to show anything, and would be gone in the middle of a fix.
    const isSeen = e.isInteractive || (await $.session.surfaces()).length > 0 || (await $.env.get('AIOPS_WATCH_HOME')) !== undefined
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
