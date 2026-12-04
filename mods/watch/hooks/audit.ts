// Everything done that changes something, and by whom: the person's presses, what Scout did by itself, and what Claude
// was given to do. Kept for 90 days in ~/.aiops-watch/audit.json. What was sent to Claude is described here, not kept:
// log lines are never written to disk.
import type { EngineInterface } from 'claude-code'
import { readText, writeText } from './around'
import { nameOf } from './view'
import type { Config } from './targets'

export type Who = 'you' | 'scout' | 'claude'
export type Entry = Readonly<{ at: number; who: Who; what: string; where: string; detail: string }>

const KEEP_MS = 90 * 24 * 60 * 60_000
const MOST = 2000
const queue: Omit<Entry, 'at'>[] = []
let writing: Promise<unknown> = Promise.resolve()

export function audit(who: Who, what: string, where = '', detail = '') {
  if (what) queue.push({ who, what, where, detail: detail.replace(/\s+/g, ' ').slice(0, 300) })
}

export function readAudit(text: string | null, now: number): Entry[] {
  try {
    return (JSON.parse(text ?? '[]') as Entry[]).filter(e => typeof e.at === 'number' && typeof e.what === 'string' && now - e.at < KEEP_MS).slice(-MOST)
  } catch {
    return []
  }
}

// What waits is written, one write after another and read afresh each time, so windows add to each other's.
// `isWanted`: the page is open, and wants what is there.
export async function auditOf($: EngineInterface, home: string, isWanted: boolean): Promise<Entry[]> {
  if (queue.length > 0) {
    const now = await $.clock.now()
    const fresh = queue.splice(0).map(e => ({ ...e, at: now }))
    writing = writing.then(async () => writeText($, home, 'audit.json', JSON.stringify([...readAudit(await readText($, `${home}/audit.json`), now), ...fresh]))).catch(() => {})
  }
  await writing
  return isWanted ? readAudit(await readText($, `${home}/audit.json`), await $.clock.now()) : []
}

// A change of settings in words; nothing for a change that is not one.
export function changed(was: Config, now: Config): string[] {
  const added = <T,>(a: readonly T[], b: readonly T[]) => b.filter(x => !a.includes(x))
  const id = (t: Config['targets'][number]) => `${t.host}/${t.container}`
  return [
    ...added(was.hosts, now.hosts).map(h => `连接了 ${h}`),
    ...added(now.hosts, was.hosts).map(h => `先不看 ${h}`),
    ...added(was.targets.map(id), now.targets.map(id)).map(t => `开启自动修 ${t}（代码在 ${now.targets.find(x => id(x) === t)!.repo}）`),
    ...added(now.targets.map(id), was.targets.map(id)).map(t => `不再自动修 ${t}`),
    ...added(was.autoMerge, now.autoMerge).map(r => `打开 ${nameOf(r)} 的小问题自动合并`),
    ...added(now.autoMerge, was.autoMerge).map(r => `关闭 ${nameOf(r)} 的小问题自动合并`),
    ...added(was.muted, now.muted).map(m => `不再通知 ${m}`),
    ...added(now.muted, was.muted).map(m => `恢复通知 ${m}`),
    ...(was.isPaused !== now.isPaused ? [now.isPaused ? '暂停全部监听' : '恢复监听'] : []),
    ...(was.isQuiet !== now.isQuiet ? [now.isQuiet ? '关闭系统通知' : '打开系统通知'] : []),
    ...(was.fixesPerHour !== now.fixesPerHour ? [`每小时最多修复改成 ${now.fixesPerHour} 个`] : []),
    ...(was.model !== now.model ? [`模型改成 ${now.model}`] : []),
  ]
}
