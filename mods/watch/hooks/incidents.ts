// The record: what went wrong, where, and what came of it. Kept in one file with the read positions,
// so after a crash the two always agree.
import type { Pr } from './github'
import { judge, type Change, type Verdict } from './judge'
import type { Finding } from './log'
import { idOf, type Cursor, type Target } from './targets'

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
    else keepPr(i, '重改中断了两次，没有再自动重试')
    return
  }
  i.status = i.attempts >= MAX_ATTEMPTS ? 'failed' : 'waiting'
  if (i.status === 'failed') i.note = '修复中断了两次，没有再自动重试'
}

// A change the person asked for did not work out; the pull request stays as it was.
export const keepPr = (i: Incident, trouble: string) => Object.assign(i, { status: 'pushed', opinion: '', trouble, isAsked: false, step: '' } satisfies Partial<Incident>)

export function sendBack(i: Incident, opinion: string): boolean {
  if (i.status !== 'pushed' || i.pr?.state !== 'open' || opinion.trim() === '') return false
  Object.assign(i, { status: 'waiting', attempts: 0, opinion: opinion.trim().slice(0, 1000), trouble: '', isAsked: true } satisfies Partial<Incident>)
  return true
}

const UNFIXED = { title: '', branch: '', changes: [], proof: null, review: null, pr: null, verdict: null, undo: null, opinion: '', trouble: '', isAsked: false, isSeen: false } satisfies Partial<Incident>
// Back to the start of the line, for the person's retry.
export const startOver = (i: Incident) => Object.assign(i, UNFIXED, { status: 'waiting', attempts: 0, note: '' } satisfies Partial<Incident>)

// Where it stands for the person: theirs to act on, still being worked on, or over.
export function standing(i: Incident): 'yours' | 'working' | 'over' {
  if (i.status === 'waiting' || i.status === 'fixing') return 'working'
  if (i.undo?.state === 'open') return 'yours'
  if (i.isSeen || (i.pr && i.pr.state !== 'open')) return 'over'
  return i.pr && !i.verdict ? 'working' : 'yours'
}

// Whether starting from the beginning makes sense: nothing came of it, or what came of it is gone again.
export const canStartOver = (i: Incident) => i.status === 'failed' || i.status === 'analysed' || (i.status === 'pushed' && (i.pr?.state === 'closed' || i.undo?.state === 'merged'))

export function updatePr(book: Book, i: Incident, pr: Pr, now: number) {
  i.pr = pr
  // Each time main moves GitHub works out anew whether it can be merged; what was judged holds meanwhile.
  if (pr.state === 'open') i.verdict = judge(i, book.incidents, now) ?? (pr.checks === 'pending' ? null : i.verdict)
}

const nameOf = (f: Finding) => (f.kind === 'crash' ? f.error : f.isOutOfMemory ? '内存超限' : `异常退出 ${f.code}`)

export const titleOf = (i: Incident) => i.title || (i.finding.kind === 'crash' ? `${i.name} ${i.finding.file}:${i.finding.line}` : `${i.places[0]!.split('/')[1]} ${i.name}`)

// One code error is one incident however many servers show it; a stopped container is its own.
export function record(book: Book, target: Target, finding: Finding): { incident: Incident; isNew: boolean } {
  const name = nameOf(finding)
  const place = idOf(target)
  const key = JSON.stringify([target.repo, name, ...(finding.kind === 'crash' ? [finding.file, finding.line] : [place])])
  const known = book.incidents.find(i => i.key === key)
  if (known) {
    known.count++
    known.test = target.test
    if (finding.at > known.lastAt) known.lastAt = finding.at
    if (!known.places.includes(place)) known.places.push(place)
    known.seen[place] = { count: (known.seen[place]?.count ?? 0) + 1, lastAt: finding.at, commit: finding.commit }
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
    firstAt: finding.at, lastAt: finding.at, status: 'waiting', attempts: 0, step: '', note: '', ...UNFIXED,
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
export function takeNext(book: Book, now: number): Incident | null {
  book.starts = book.starts.filter(t => now - t < HOUR_MS)
  if (book.incidents.some(i => i.status === 'fixing')) return null
  const waiting = book.incidents.filter(i => i.status === 'waiting')
  const next = waiting.find(i => i.isAsked) ?? (book.starts.length < MAX_PER_HOUR ? waiting[0] : undefined)
  if (!next) return null
  next.status = 'fixing'
  next.attempts++
  next.step = '准备代码'
  book.starts.push(now)
  return next
}
