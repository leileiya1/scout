// Restarting a container: the one thing that changes a server. Only from a press in the panel, on a container the panel
// lists, after five seconds in sight that can be taken back. No command and no tool reaches it, so no model can.
import type { EngineInterface } from 'claude-code'
import { audit } from './audit'
import type { Event } from './events'
import { SHIM, sshArgv } from './targets'
import { t } from './i18n'

export type Job = Readonly<{ state: 'waiting' | 'doing' | 'done' | 'failed'; at: number; says: string; isStart: boolean }>

export const RESTART_MS = 5_000
const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,100}$/
// What it does to the container is the person's doing, not news: a stop and a start, for a while after.
const HANDLED_MS = 3 * 60_000

const jobs = new Map<string, Job & { cancel: () => void }>()
const handled = new Map<string, number>()
const notes: Event[] = []

export const jobOf = (id: string): Job | null => jobs.get(id) ?? null
export const isHandled = (id: string, now: number) => (handled.get(id) ?? 0) > now
export const drainNotes = () => notes.splice(0)

// `id` is "host/container". `isStart`: it is stopped, and this starts it.
export async function restartLater($: EngineInterface, id: string, isStart: boolean) {
  const [host = '', name = ''] = id.split('/')
  const job = jobs.get(id)
  if (!NAME.test(host) || !NAME.test(name) || job?.state === 'waiting' || job?.state === 'doing') return
  const timer = $.clock.after(RESTART_MS, () => { void run($, id, isStart) })
  jobs.set(id, { state: 'waiting', at: (await $.clock.now()) + RESTART_MS, says: '', isStart, cancel: () => timer.cancel() })
  $.ui.invalidate('ui.render')
}

export function cancelRestart(id: string) {
  const job = jobs.get(id)
  if (job?.state !== 'waiting') return
  job.cancel()
  jobs.delete(id)
}

async function run($: EngineInterface, id: string, isStart: boolean) {
  const [host = '', name = ''] = id.split('/')
  const now = await $.clock.now()
  jobs.set(id, { state: 'doing', at: now, says: '', isStart, cancel: () => {} })
  handled.set(id, now + HANDLED_MS)
  $.ui.invalidate('ui.render')
  const got = await $.process.run(sshArgv(host), { stdin: `${SHIM}docker restart -t 10 ${name} 2>&1 | tail -c 300\n`, timeoutMs: 90_000 }).catch(() => null)
  const isDone = got?.exitCode === 0 && got.stdout.trim() === name
  const why = !got || got.exitCode === 255 ? t('连不上服务器', 'could not reach the server') : got.stdout.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 160) || t('没有成功', 'it did not work')
  const end = await $.clock.now()
  handled.set(id, end + HANDLED_MS)
  audit('you', isStart ? t(`启动了容器${isDone ? '' : '，没有成功'}`, `Started the container${isDone ? '' : ', which did not work'}`) : t(`重启了容器${isDone ? '' : '，没有成功'}`, `Restarted the container${isDone ? '' : ', which did not work'}`), id, isDone ? `docker restart -t 10 ${name}` : why)
  notes.push({ at: end, level: isDone ? 'info' : 'bad', host, box: name, kind: isDone ? 'you-restarted' : 'restart-failed', incident: null,
    text: isDone ? (isStart ? t('你启动了它', 'you started it') : t('你重启了它', 'you restarted it')) : isStart ? t('启动没有成功', 'starting it did not work') : t('重启没有成功', 'restarting it did not work') })
  jobs.set(id, { state: isDone ? 'done' : 'failed', at: end, says: isDone ? (isStart ? t('已启动', 'Started') : t('已重启', 'Restarted')) : why, isStart, cancel: () => {} })
  $.ui.invalidate('ui.render')
  // What came of it stays a while, then the buttons are back.
  $.clock.after(isDone ? 8_000 : 30_000, () => {
    if (jobs.get(id)?.at === end) jobs.delete(id)
    $.ui.invalidate('ui.render')
  })
}
