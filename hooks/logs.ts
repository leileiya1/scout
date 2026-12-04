// A container's last lines, read when the person opens it. For their eyes alone: kept in memory while it is open,
// never written to a file, never given to Claude.
import type { EngineInterface } from 'claude-code'
import { SHIM, sshArgv, type Source } from './targets'
import { t } from './i18n'

export type Level = 'error' | 'warn' | null
export type LogLine = Readonly<{ at: string; text: string; level: Level }>
export type Logs = Readonly<{ id: string; source?: Source; lines: readonly LogLine[]; problem: string; isLoading: boolean; shown: number; onlyTrouble: boolean }>

const TAIL = 300
const STEP = 40
const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,100}$/
const ERROR = /\b(error|errors|exception|traceback|fatal|panic|critical|failed|failure|refused|denied|killed)\b|[A-Z]\w*Error\b/i
const WARN = /\b(warn|warning|deprecated|timeout|timed out|retry(ing)?)\b/i

let open: Logs | null = null
let readAt = 0

// What a terminal would do with colors and cursor moves is not ours to do: they go, and so does anything unprintable.
const clean = (s: string) => s.replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '').replace(/\t/g, '  ').replace(/[\x00-\x1f\x7f]/g, '').slice(0, 400)

export function parse(out: string): LogLine[] {
  let level: Level = null
  return out.split('\n').filter(Boolean).slice(-TAIL).map(raw => {
    const space = raw.indexOf(' ')
    const stamp = /^\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:?\d\d)$/.test(raw.slice(0, space)) ? raw.slice(0, space) : ''
    const text = clean(stamp ? raw.slice(space + 1) : raw)
    // The lines of a traceback belong to the error at their end, and those after an error to it while they are indented.
    const isMore = /^\s/.test(text) || /^Traceback /.test(text)
    level = ERROR.test(text) ? 'error' : isMore && level === 'error' ? 'error' : WARN.test(text) ? 'warn' : null
    // Leading spaces as ones a page does not fold away, so a traceback keeps its shape.
    return { at: stamp, text: text.replace(/^ +/, m => '\u00a0'.repeat(m.length)), level }
  })
}

// Local time, to the second.
export const timeOf = (at: string) => new Date(at).toTimeString().slice(0, 8)

// The last lines, each with its time first where the source keeps one.
const tailOf = (name: string, source?: Source) => source?.kind === 'service'
  ? `journalctl -u '${source.ref}' -n ${TAIL} -o short-iso-precise --utc --no-pager | sed -E 's/^([^ ]+) [^ ]+ [^:]+: /\\1 /'`
  : source?.kind === 'file' ? `tail -n ${TAIL} '${source.ref}'` : `${SHIM}docker logs --tail ${TAIL} --timestamps ${name}`

export const logsOf = (id: string) => (open?.id === id ? open : null)

// `id` is "host/container"; `source` where it is a service or a file.
export async function readLogs($: EngineInterface, id: string, source?: Source) {
  const [host = '', name = ''] = id.split('/')
  if (!NAME.test(host) || !NAME.test(name)) return
  open = { id, source, lines: open?.id === id ? open.lines : [], problem: '', isLoading: true, shown: open?.id === id ? open.shown : STEP, onlyTrouble: open?.id === id && open.onlyTrouble }
  readAt = await $.clock.now()
  $.ui.invalidate('ui.render')
  const got = await $.process.run(sshArgv(host), { stdin: `${tailOf(name, source)} 2>&1 | tail -c 120000\n`, timeoutMs: 20_000 }).catch(() => null)
  if (open?.id !== id) return
  const lines = got && got.exitCode === 0 ? parse(got.stdout) : []
  const problem = !got || got.exitCode === 255 ? t('连不上服务器，没读到日志', 'Could not reach the server to read the log') : /^Error/.test(got.stdout) ? t('读不到这个容器的日志', 'Cannot read this container\'s log') : ''
  const isSame = JSON.stringify(lines) === JSON.stringify(open.lines) && problem === open.problem
  open = { ...open, lines: problem ? open.lines : lines, problem, isLoading: false }
  if (!isSame || problem) $.ui.invalidate('ui.render')
}

// While it is open it is read again now and then, with everything else.
export async function freshen($: EngineInterface) {
  if (open && !open.isLoading && (await $.clock.now()) - readAt > 14_000) {
    await readLogs($, open.id, open.source)
  }
}

export function closeLogs() {
  open = null
}

export function changeLogs(what: 'more' | 'trouble') {
  if (!open) return
  open = what === 'more' ? { ...open, shown: Math.min(TAIL, open.shown + STEP) } : { ...open, onlyTrouble: !open.onlyTrouble }
}
