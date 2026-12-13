// Everything done that changes something, and by whom: the person's presses, what Scout did by itself, and what Claude
// was given to do. Kept for 90 days in ~/.aiops-watch/audit.json. What was sent to Claude is described here, not kept:
// log lines are never written to disk.
import type { EngineInterface } from 'claude-code'
import { readText, writeText } from './around'
import { nameOf } from './view'
import type { Config } from './targets'
import { labelOf } from './cert'
import { t } from './i18n'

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

const hm = (at: number) => { const d = new Date(at); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }

// A change of settings in words; nothing for a change that is not one.
export function changed(was: Config, now: Config): string[] {
  const added = <T,>(a: readonly T[], b: readonly T[]) => b.filter(x => !a.includes(x))
  const id = (t: Config['targets'][number]) => `${t.host}/${t.container}`
  return [
    ...added(was.hosts, now.hosts).map(h => t(`连接了 ${h}`, `Connected ${h}`)),
    ...added(now.hosts, was.hosts).map(h => t(`先不看 ${h}`, `Stopped watching ${h}`)),
    ...added(was.targets.map(id), now.targets.map(id)).map(x => { const repo = now.targets.find(y => id(y) === x)!.repo; return t(`开启自动修 ${x}（代码在 ${repo}）`, `Auto-fix on for ${x} (code in ${repo})`) }),
    ...added(now.targets.map(id), was.targets.map(id)).map(x => t(`不再自动修 ${x}`, `Auto-fix off for ${x}`)),
    ...added(was.autoMerge, now.autoMerge).map(r => t(`打开 ${nameOf(r)} 的小问题自动合并`, `Auto-merge on for ${nameOf(r)}`)),
    ...added(now.autoMerge, was.autoMerge).map(r => t(`关闭 ${nameOf(r)} 的小问题自动合并`, `Auto-merge off for ${nameOf(r)}`)),
    ...added(was.muted, now.muted).map(m => t(`不再通知 ${m}`, `Muted ${m}`)),
    ...added(now.muted, was.muted).map(m => t(`恢复通知 ${m}`, `Unmuted ${m}`)),
    ...added(was.checks.map(c => `${c.host}/${c.name}`), now.checks.map(c => `${c.host}/${c.name}`)).map(x => t(`加了健康检查 ${x}（${now.checks.find(c => `${c.host}/${c.name}` === x)!.url}）`, `Added health check ${x} (${now.checks.find(c => `${c.host}/${c.name}` === x)!.url})`)),
    ...added(now.checks.map(c => `${c.host}/${c.name}`), was.checks.map(c => `${c.host}/${c.name}`)).map(x => t(`删掉了健康检查 ${x}`, `Removed health check ${x}`)),
    ...added(was.certs.map(c => `${c.host}/${labelOf(c)}`), now.certs.map(c => `${c.host}/${labelOf(c)}`)).map(x => t(`加了证书提醒 ${x}`, `Added certificate reminder ${x}`)),
    ...added(now.certs.map(c => `${c.host}/${labelOf(c)}`), was.certs.map(c => `${c.host}/${labelOf(c)}`)).map(x => t(`删掉了证书提醒 ${x}`, `Removed certificate reminder ${x}`)),
    ...Object.entries(now.maintenance).filter(([h, w]) => JSON.stringify(was.maintenance[h]) !== JSON.stringify(w)).map(([h, w]) => (was.maintenance[h]?.from === w.from && w.until < was.maintenance[h]!.until ? t(`结束 ${h} 的维护`, `Ended maintenance on ${h}`) : t(`${h} 进入维护，到 ${hm(w.until)}`, `Maintenance on ${h} until ${hm(w.until)}`))),
    ...(was.isPaused !== now.isPaused ? [now.isPaused ? t('暂停全部监听', 'Paused all watching') : t('恢复监听', 'Resumed watching')] : []),
    ...(was.isQuiet !== now.isQuiet ? [now.isQuiet ? t('关闭系统通知', 'Turned notifications off') : t('打开系统通知', 'Turned notifications on')] : []),
    ...(was.fixesPerHour !== now.fixesPerHour ? [t(`每小时最多修复改成 ${now.fixesPerHour} 个`, `Fixes per hour set to ${now.fixesPerHour}`)] : []),
    ...(was.model !== now.model ? [t(`模型改成 ${now.model}`, `Model set to ${now.model}`)] : []),
    ...(was.lang !== now.lang ? [now.lang === 'zh' ? '界面语言改成中文' : 'Language set to English'] : []),
  ]
}
