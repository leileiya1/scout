// Small fixes merging by themselves is earned, project by project: a week of watching, and three fixes the person merged
// that held. One that went wrong after merging by itself stops it, until the person turns it off and on again.
import { titleOf, type Incident } from './incidents'
import { brokeAfter } from './story'
import type { Config } from './targets'
import { t } from './i18n'

export const LEARN = { days: 7, merged: 3 }
const DAY_MS = 24 * 60 * 60_000

export type Trust = Readonly<{ state: 'off' | 'learning' | 'on' | 'paused'; says: string }>

const isUndone = (i: Incident) => i.undo?.state === 'merged'
const isBack = (i: Incident) => i.deploy?.state === 'regressed'

export function trustOf(repo: string, all: readonly Incident[], c: Pick<Config, 'autoMerge' | 'autoSince'>, now: number): Trust {
  if (!c.autoMerge.includes(repo)) return { state: 'off', says: t('小问题等你点合并', 'Small fixes wait for your merge') }
  const mine = all.filter(i => i.repo === repo)
  const since = c.autoSince[repo] ?? 0
  // Since it was last turned on: merged by itself, then taken back, back again, or followed by a new error there.
  for (const i of mine) {
    const isMine = (i.isAutoMerged && (i.mergedAt ?? 0) >= since) || (i.deploy?.isAuto === true && i.deploy.at >= since)
    const what = !isMine ? null : isUndone(i) ? t('被撤销了', 'was undone') : isBack(i) ? t('上线后又出现了', 'came back after release') : brokeAfter(i, all).length > 0 ? t('上线后出现了新错误', 'was followed by a new error') : null
    if (what) return { state: 'paused', says: t(`自动合并的「${titleOf(i)}」${what}，已停下自动合并。关掉再打开就重新开始观察`, `"${titleOf(i)}", merged by itself, ${what}, so merging by itself stopped. Turn it off and on to start watching anew`) }
  }
  const held = mine.filter(i => i.pr?.state === 'merged' && !i.isAutoMerged && !isUndone(i) && !isBack(i) && brokeAfter(i, all).length === 0).length
  const first = Math.min(now, ...mine.map(i => Date.parse(i.firstAt)))
  const days = Math.ceil((first + LEARN.days * DAY_MS - now) / DAY_MS)
  if (held < LEARN.merged || days > 0) {
    const n = LEARN.merged - held
    const left = [held < LEARN.merged ? t(`你再合并 ${n} 个修好的`, `merge ${n} more good fix${n === 1 ? '' : 'es'} yourself`) : '', days > 0 ? t(`再观察 ${days} 天`, `watch ${days} more day${days === 1 ? '' : 's'}`) : ''].filter(Boolean).join(t('，', ', '))
    return { state: 'learning', says: t(`观察期：${left}，之后小问题才会自动合并`, `Trial: ${left}, then small fixes merge by themselves`) }
  }
  return { state: 'on', says: t('小问题 10 分钟后自动合并，期间可以叫停', 'Small fixes merge 10 minutes after they are judged; you can stop each') }
}

// The projects whose small fixes may merge by themselves now.
export const earned = (c: Config | null, all: readonly Incident[], now: number) => (c ? c.autoMerge.filter(r => trustOf(r, all, c, now).state === 'on') : [])

// Turned on, it starts watching anew.
export const toggleAuto = (repo: string, now: number) => (c: Config): Config => c.autoMerge.includes(repo)
  ? { ...c, autoMerge: c.autoMerge.filter(r => r !== repo) }
  : { ...c, autoMerge: [...c.autoMerge, repo], autoSince: { ...c.autoSince, [repo]: now } }
