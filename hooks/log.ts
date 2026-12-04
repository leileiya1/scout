// Reads one container's log on this machine and keeps identifiers and numbers only:
// exception messages and log text never reach the model. Python tracebacks here; Node.js, Java and Go in stacks.ts.
import type { Cursor } from './targets'
import { createStacks } from './stacks'

export type Crash = Readonly<{ kind: 'crash'; error: string; file: string; line: number; commit: string | null; at: string }>
export type Exit = Readonly<{ kind: 'exit'; code: number; isOutOfMemory: boolean; commit: string | null; at: string }>
export type Finding = Crash | Exit

const FILE = /^[A-Za-z0-9_][A-Za-z0-9_./-]{0,200}$/
export const STAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{9}Z$/
const FRAME = /^\s+File "([^"]{1,300})", line (\d{1,7})(?:, in |$)/
// `docker logs --follow` ends when the container stops; this line then says how it stopped.
const EXIT = /^!(?:exited|restarting|dead) (\d{1,3}) (true|false) (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)/
const ASKED_TO_STOP = [0, 130, 143]
// What Python, Node.js and Java end with after an error nobody caught, and Go after a panic.
const UNCAUGHT = [1, 2]
const ERROR = /^([A-Za-z_][A-Za-z0-9_.]{0,80})(?::|$)/

// `since` only moves past a traceback once it is complete, so one cut by a disconnect is read again.
// `stoppedAt` is the last stop already dealt with, so a container that stays down is reported once.
export function createReader(root: string, from: Cursor | undefined) {
  let since = from?.since ?? ''
  let stoppedAt = from?.stoppedAt ?? ''
  let state: 'connecting' | 'running' | 'stopped' | 'gone' = 'connecting'
  let commit: string | null = null
  let last = since
  let open = false
  let isExplained = false
  let foundAt = 0
  let frame: { file: string; line: number } | null = null
  const stacks = createStacks(root)
  return {
    cursor: (): Cursor => ({ since, stoppedAt }),
    state: () => state,
    // What the container's image says it was built from, as of its last start.
    commit: () => commit,
    read(raw: string): Finding | null {
      if (raw.startsWith('@')) {
        const [stamp = '', revision = ''] = raw.slice(1).trim().split(' ')
        if (STAMP.test(stamp) && since === '') since = last = stamp
        if (stoppedAt === '') stoppedAt = since.slice(0, 19)
        commit = /^[0-9a-f]{7,40}$/.test(revision) ? revision : null
        state = 'running'
        return null
      }
      if (raw.startsWith('!')) {
        state = raw.startsWith('!gone') ? 'gone' : raw.startsWith('!running') ? 'running' : 'stopped'
        open = false
        if (stacks.isOpen()) since = last
        const broke = stacks.end()
        const exit = EXIT.exec(raw)
        const [code, isOutOfMemory, at] = [Number(exit?.[1]), exit?.[2] === 'true', exit?.[3] ?? '']
        const isOld = at <= stoppedAt
        if (!isOld) stoppedAt = at
        // The trace it was in the middle of is why it stopped.
        if (broke) return { kind: 'crash', ...broke, commit, at: last }
        if (isOld) return null
        // An error as the last words is the cause, and was reported already. Some runtimes say a little more after it, and
        // then end as they do for an error nobody caught.
        const isItsEnd = !isOutOfMemory && UNCAUGHT.includes(code) && Math.abs(Date.parse(`${at}Z`) - foundAt) < 3_000
        if (isExplained || isItsEnd || (ASKED_TO_STOP.includes(code) && !isOutOfMemory)) return null
        return { kind: 'exit', code, isOutOfMemory, commit, at: `${at}Z` }
      }
      const stamp = raw.slice(0, 30)
      if (!STAMP.test(stamp) || stamp <= last) return null
      last = stamp
      const text = raw.slice(31).trimEnd()
      let found: Finding | null = null
      if (text === 'Traceback (most recent call last):') {
        open = true
        frame = null
      } else if (!open) {
        const broke = stacks.read(text)
        if (broke) found = { kind: 'crash', ...broke, commit, at: stamp }
      } else {
        const at = FRAME.exec(text)
        if (at) {
          const file = at[1]!.startsWith(root + '/') ? at[1]!.slice(root.length + 1) : ''
          const isOurs = FILE.test(file) && !file.split('/').includes('..') && !file.includes('site-packages/')
          if (isOurs) frame = { file, line: Number(at[2]) }
        } else if (text !== '' && !/^\s/.test(text)) {
          const error = ERROR.exec(text)
          if (error && frame) found = { kind: 'crash', error: error[1]!, ...frame, commit, at: stamp }
          open = false
        }
      }
      // The last words before a stop, if they were a trace: that is the cause, already reported.
      isExplained = found !== null || (isExplained && stacks.isOpen())
      if (found) foundAt = Date.parse(stamp.slice(0, 23) + 'Z')
      if (!open && !stacks.isOpen()) since = stamp
      return found
    },
    // Now and then: a trace that is over is told from one still coming by nothing more having come.
    beat(): Finding | null {
      const broke = stacks.beat()
      if (!broke) return null
      since = last
      foundAt = Date.parse(last.slice(0, 23) + 'Z')
      return { kind: 'crash', ...broke, commit, at: last }
    },
  }
}
