// Small fixes merging by themselves is earned, project by project: a week of watching, and three fixes the person merged
// that held. One that went wrong after merging by itself stops it, until the person turns it off and on again.
import { titleOf, type Incident } from './incidents'
import { brokeAfter } from './story'
import type { Config } from './targets'

export const LEARN = { days: 7, merged: 3 }
const DAY_MS = 24 * 60 * 60_000

export type Trust = Readonly<{ state: 'off' | 'learning' | 'on' | 'paused'; says: string }>

const isUndone = (i: Incident) => i.undo?.state === 'merged'
const isBack = (i: Incident) => i.deploy?.state === 'regressed'

export function trustOf(repo: string, all: readonly Incident[], c: Pick<Config, 'autoMerge' | 'autoSince'>, now: number): Trust {
  if (!c.autoMerge.includes(repo)) return { state: 'off', says: '小问题等你点合并' }
  const mine = all.filter(i => i.repo === repo)
  const since = c.autoSince[repo] ?? 0
  // Since it was last turned on: merged by itself, then taken back, back again, or followed by a new error there.
  for (const i of mine) {
    const isMine = (i.isAutoMerged && (i.mergedAt ?? 0) >= since) || (i.deploy?.isAuto === true && i.deploy.at >= since)
    const what = !isMine ? '' : isUndone(i) ? '被撤销了' : isBack(i) ? '上线后又出现了' : brokeAfter(i, all).length > 0 ? '上线后出现了新错误' : ''
    if (what) return { state: 'paused', says: `自动合并的「${titleOf(i)}」${what}，已停下自动合并。关掉再打开就重新开始观察` }
  }
  const held = mine.filter(i => i.pr?.state === 'merged' && !i.isAutoMerged && !isUndone(i) && !isBack(i) && brokeAfter(i, all).length === 0).length
  const first = Math.min(now, ...mine.map(i => Date.parse(i.firstAt)))
  const days = Math.ceil((first + LEARN.days * DAY_MS - now) / DAY_MS)
  if (held < LEARN.merged || days > 0) {
    const left = [held < LEARN.merged ? `你再合并 ${LEARN.merged - held} 个修好的` : '', days > 0 ? `再观察 ${days} 天` : ''].filter(Boolean).join('，')
    return { state: 'learning', says: `观察期：${left}，之后小问题才会自动合并` }
  }
  return { state: 'on', says: '小问题 10 分钟后自动合并，期间可以叫停' }
}

// The projects whose small fixes may merge by themselves now.
export const earned = (c: Config | null, all: readonly Incident[], now: number) => (c ? c.autoMerge.filter(r => trustOf(r, all, c, now).state === 'on') : [])

// Turned on, it starts watching anew.
export const toggleAuto = (repo: string, now: number) => (c: Config): Config => c.autoMerge.includes(repo)
  ? { ...c, autoMerge: c.autoMerge.filter(r => r !== repo) }
  : { ...c, autoMerge: [...c.autoMerge, repo], autoSince: { ...c.autoSince, [repo]: now } }
