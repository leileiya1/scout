// The record: what went wrong, where, and what came of it. Kept in one file with the read positions,
// so after a crash the two always agree.
import type { Deploy } from './autopilot'
import type { Pr } from './github'
import { judge, type Change, type Verdict } from './judge'
import type { Finding } from './log'
import { idOf, type Cursor, type Target } from './targets'
import { t } from './i18n'

export type Status = 'waiting' | 'fixing' | 'pushed' | 'analysed' | 'failed'
// One place an incident was seen: how often, when last, and which commit ran there.
export type Seen = Readonly<{ count: number; lastAt: string; commit: string | null }>
export type Incident = {
  id: number
  key: string
  repo: string
  name: string
  finding: Finding
  test: string
  places: string[]
  seen: Record<string, Seen>
  count: number
  firstAt: string
  lastAt: string
  status: Status
  attempts: number
  step: string
  // What the person would call it, in Claude's words; empty until Claude has looked.
  title: string
  // What Claude concluded, or why it stopped.
  note: string
  branch: string
  changes: readonly Change[]
  proof: 'proven' | 'not_reproduced' | 'untested' | null
  // What the second Claude thought; null when it did not get to an answer.
  review: Readonly<{ isOk: boolean; summary: string }> | null
  pr: Pr | null
  verdict: Verdict | null
  // The pull request that took the merged one back.
  undo: Pr | null
  // What the person wants changed in the open pull request, and why the last try at it came to nothing.
  opinion: string
  trouble: string
  // The person asked for this one: it does not wait for the hourly limit.
  isAsked: boolean
  // The person has dealt with it.
  isSeen: boolean
  // When it is merged without a press, unless the person says no (`isManual`).
  autoAt: number | null
  isManual: boolean
  isAutoMerged: boolean
  // Where the merged fix stands on the servers; and how often it came back after one ran there.
  deploy: Deploy | null
  regressions?: number
  // When it was seen in the last day, for how it goes; and whether the person said to leave it alone.
  hits?: number[]
  isIgnored?: boolean
  // When its pull request was seen merged, for what came after.
  mergedAt?: number | null
  // 线上跑的是旧版本，主分支里已经修好了：不用再改，重新部署就行。
  isFixedSince?: boolean
}
export type Book = {
  version: 1
  nextId: number
  cursors: Record<string, Cursor>
  // When each fix was started, for the hourly limit.
  starts: number[]
  incidents: Incident[]
}

export const MAX_PER_HOUR = 5
const HOUR_MS = 60 * 60_000
const MAX_ATTEMPTS = 2
const KEEP = 200
const KEEP_CURSOR_MS = 24 * HOUR_MS

export const emptyBook = (): Book => ({ version: 1, nextId: 1, cursors: {}, starts: [], incidents: [] })

// Null for a file that cannot be trusted. A fix the last session did not finish goes back in line.
export function openBook(text: string | null, now: number, isOnlyRead = false): Book | null {
  if (text === null) return emptyBook()
  try {
    const book = JSON.parse(text) as Book
    if (book.version !== 1 || !Number.isSafeInteger(book.nextId) || !Array.isArray(book.incidents) || !Array.isArray(book.starts)) return null
    book.incidents = book.incidents.map(i => ({ ...UNFIXED, ...i, seen: i.seen ?? (i.places.length === 1 ? { [i.places[0]!]: { count: i.count, lastAt: i.lastAt, commit: i.finding.commit } } : {}) }))
    if (isOnlyRead) return book
    for (const i of book.incidents) if (i.status === 'fixing') retry(i)
    // Never replay more than a day of logs after a long break.
    const oldest = new Date(now - KEEP_CURSOR_MS).toISOString().replace(/Z$/, '000000Z')
    for (const [id, c] of Object.entries(book.cursors)) if (c.since < oldest) book.cursors[id] = { ...c, since: oldest }
    return book
  } catch {
    return null
  }
}

export function retry(i: Incident) {
  i.step = ''
  if (i.pr && i.opinion) {
    if (i.attempts < MAX_ATTEMPTS) i.status = 'waiting'
    else keepPr(i, t('重改中断了两次，没有再自动重试', 'The rework was cut off twice; not tried again'))
    return
  }
  i.status = i.attempts >= MAX_ATTEMPTS ? 'failed' : 'waiting'
  if (i.status === 'failed') i.note = t('修复中断了两次，没有再自动重试', 'The fix was cut off twice; not tried again')
}

// Left alone from now on, or not any more. Not while Claude is at it, nor with a pull request open: that is closed instead.
export function ignore(i: Incident): boolean {
  if (!i.isIgnored && (i.status === 'fixing' || (i.status === 'pushed' && i.pr?.state !== 'closed'))) return false
  i.isIgnored = !i.isIgnored
  return true
}

// A change the person asked for did not work out; the pull request stays as it was.
export const keepPr = (i: Incident, trouble: string) => Object.assign(i, { status: 'pushed', opinion: '', trouble, isAsked: false, step: '' } satisfies Partial<Incident>)

export function sendBack(i: Incident, opinion: string): boolean {
  if (i.status !== 'pushed' || i.pr?.state !== 'open' || opinion.trim() === '') return false
  Object.assign(i, { status: 'waiting', attempts: 0, opinion: opinion.trim().slice(0, 1000), trouble: '', isAsked: true } satisfies Partial<Incident>)
  return true
}

const UNFIXED = { title: '', branch: '', changes: [], proof: null, review: null, pr: null, verdict: null, undo: null, opinion: '', trouble: '', isAsked: false, isSeen: false, autoAt: null, isManual: false, isAutoMerged: false, deploy: null, mergedAt: null } satisfies Partial<Incident>
// Back to the start of the line, for the person's retry.
export const startOver = (i: Incident) => Object.assign(i, UNFIXED, { status: 'waiting', attempts: 0, note: '' } satisfies Partial<Incident>)

// Where it stands for the person: theirs to act on, still being worked on, or over.
export function standing(i: Incident): 'yours' | 'working' | 'over' {
  if (i.isIgnored) return 'over'
  if (i.status === 'waiting' || i.status === 'fixing') return 'working'
  if (i.undo?.state === 'open') return 'yours'
  if (i.isSeen || (i.pr && i.pr.state !== 'open')) return 'over'
  return i.pr && !i.verdict ? 'working' : 'yours'
}

// Whether starting from the beginning makes sense: nothing came of it, or what came of it is gone again.
export const canStartOver = (i: Incident) => i.status === 'failed' || i.status === 'analysed' || (i.status === 'pushed' && (i.pr?.state === 'closed' || i.undo?.state === 'merged'))

export function updatePr(book: Book, i: Incident, pr: Pr, now: number) {
  i.pr = pr
  if (pr.state === 'merged' && !i.mergedAt) i.mergedAt = now
  // Each time main moves GitHub works out anew whether it can be merged; what was judged holds meanwhile.
  if (pr.state === 'open') i.verdict = judge(i, book.incidents, now) ?? (pr.checks === 'pending' ? null : i.verdict)
}

const DAY_MS = 24 * HOUR_MS
const hit = (i: Incident, at: string) => {
  const t = Date.parse(at)
  i.hits = [...(i.hits ?? []).filter(h => t - h < DAY_MS), t].slice(-500)
}

// Kept in the record in one language, as part of the key; said in the person's when shown.
const nameOf = (f: Finding) => (f.kind === 'crash' ? f.error : f.isOutOfMemory ? '内存超限' : `异常退出 ${f.code}`)
export const sayName = (name: string) => name === '内存超限' ? t('内存超限', 'out of memory') : name.replace(/^异常退出 (\d+)$/, (all, code: string) => t(all, `exited with ${code}`))

export const titleOf = (i: Incident) => i.title || (i.finding.kind === 'crash' ? `${i.name} ${i.finding.file}:${i.finding.line}` : `${i.places[0]!.split("/")[1]} ${sayName(i.name)}`)

/**
 * 记下一次报错，返回它归到的那条异常。
 *
 * 归并规则：代码报错按“项目 + 错误名 + 文件和行”归并；容器无报错退出按“项目 + 退出原因 + 容器名”归并。
 * 两种都不看是哪台服务器，所以同一个问题出现在几台上都只算一条、只分析一次，places 里记着都在哪。
 * 旧版本的退出记录按“服务器/容器”记（legacy），同一处再停时仍归到那条，不另起一条。
 */
export function record(book: Book, target: Target, finding: Finding): { incident: Incident; isNew: boolean } {
  const name = nameOf(finding)
  const place = idOf(target)
  const key = JSON.stringify([target.repo, name, ...(finding.kind === 'crash' ? [finding.file, finding.line] : ['container', target.container])])
  const legacy = finding.kind === 'exit' ? JSON.stringify([target.repo, name, place]) : null
  const known = book.incidents.find(i => i.key === key) ?? book.incidents.find(i => legacy !== null && i.key === legacy)
  if (known) {
    known.count++
    known.test = target.test
    if (finding.at > known.lastAt) known.lastAt = finding.at
    if (!known.places.includes(place)) known.places.push(place)
    known.seen[place] = { count: (known.seen[place]?.count ?? 0) + 1, lastAt: finding.at, commit: finding.commit }
    hit(known, finding.at)
    // Counted, and nothing more.
    if (known.isIgnored) return { incident: known, isNew: false }
    // The fix ran there and the error came back with it: fixed again, once; a second time is the person's.
    const d = known.deploy
    if (d && (d.state === 'deployed' || d.state === 'verified') && finding.commit !== null && finding.commit === d.commit) {
      const times = (known.regressions ?? 0) + 1
      const title = known.title
      known.finding = finding
      startOver(known)
      Object.assign(known, { title, deploy: { ...d, state: 'regressed' }, regressions: times }, times > 1 ? { status: 'failed', note: t('修复上线后又出现了第二次，没有再自动修', 'It came back a second time after the fix went out; not fixed again') } : {})
      return { incident: known, isNew: false }
    }
    // A fix that is out waits for its deploy. Anything else is worth another look once new code is running.
    const isNewCode = finding.commit !== null && finding.commit !== known.finding.commit
    if (isNewCode && (known.status === 'analysed' || known.status === 'failed')) {
      known.finding = finding
      startOver(known)
    }
    return { incident: known, isNew: false }
  }
  const incident: Incident = {
    id: book.nextId++, key, repo: target.repo, name, finding, test: target.test, places: [place], count: 1,
    seen: { [place]: { count: 1, lastAt: finding.at, commit: finding.commit } },
    firstAt: finding.at, lastAt: finding.at, status: 'waiting', attempts: 0, step: '', note: '', ...UNFIXED, hits: [Date.parse(finding.at)],
  }
  book.incidents.push(incident)
  // Drop the oldest that are finished; never one still to do.
  while (book.incidents.length > KEEP) {
    const oldest = book.incidents.findIndex(i => i.status !== 'waiting' && i.status !== 'fixing')
    if (oldest < 0) break
    book.incidents.splice(oldest, 1)
  }
  return { incident, isNew: true }
}

// One at a time, and no more than the hourly limit; the rest keep their place.
// `perHour`: how many fixes may start in an hour; one the person asked for always may.
export function takeNext(book: Book, now: number, perHour = MAX_PER_HOUR): Incident | null {
  book.starts = book.starts.filter(t => now - t < HOUR_MS)
  if (book.incidents.some(i => i.status === 'fixing')) return null
  const waiting = book.incidents.filter(i => i.status === 'waiting' && !i.isIgnored)
  const next = waiting.find(i => i.isAsked) ?? (book.starts.length < perHour ? waiting[0] : undefined)
  if (!next) return null
  next.status = 'fixing'
  next.attempts++
  next.step = t('准备代码', 'Getting the code')
  book.starts.push(now)
  return next
}
