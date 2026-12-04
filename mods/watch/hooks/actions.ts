// What the person decides from the panel. Each looks at GitHub first, acts on exactly the commit that was shown,
// looks again, and answers what went wrong, or null.
import type { EngineInterface } from 'claude-code'
import { adoptPr, persist, readPr, slugOf, type Pr } from './github'
import { updatePr, type Book, type Incident } from './incidents'
import { t } from './i18n'

export type Kind = 'merge' | 'close' | 'undo'
export const done = (k: Kind) => ({ merge: t('已合并', 'merged'), close: t('已关闭', 'closed'), undo: t('已撤销', 'undone') })[k]
export const doing = (k: Kind) => ({ merge: t('正在合并…', 'Merging…'), close: t('正在关闭…', 'Closing…'), undo: t('正在撤销…', 'Undoing…') })[k]

const FLAG: Record<string, string> = { MERGE: '--merge', SQUASH: '--squash', REBASE: '--rebase' }
const SETTLE_MS = [0, 4_000, 12_000]

async function mergeNow($: EngineInterface, pr: Pr): Promise<Pr> {
  const slug = slugOf(pr.url.replace(/\/pull\/\d+$/, ''))!
  const asked = await $.process.run(['gh', 'repo', 'view', slug, '--json', 'viewerDefaultMergeMethod', '--jq', '.viewerDefaultMergeMethod'], { timeoutMs: 30_000 }).catch(() => null)
  const how = FLAG[asked?.stdout.trim() ?? ''] ?? '--merge'
  let now = pr
  // Right after a push or a new PR, GitHub needs a moment before it can merge.
  for (const wait of SETTLE_MS) {
    if (wait > 0) await $.clock.sleep(wait)
    const done = await $.process.run(['gh', 'pr', 'merge', pr.url, how, '--delete-branch', '--match-head-commit', pr.head], { timeoutMs: 60_000 }).catch(() => null)
    now = (await readPr($, pr)) ?? now
    if (now.state !== 'open' || done?.exitCode === 0) break
  }
  return now
}

export async function merge($: EngineInterface, book: Book, i: Incident): Promise<string | null> {
  const pr = i.pr && (await readPr($, i.pr))
  if (!pr) return t('连不上 GitHub，没有合并', 'Could not reach GitHub; not merged')
  updatePr(book, i, pr, await $.clock.now())
  if (pr.state !== 'open') return pr.state === 'merged' ? null : t('这个 PR 已经关闭了', 'This PR is closed already')
  if (pr.isChanged) return t('PR 开出后又有人改过，不是你看到的这一版，没有合并', 'Someone changed the PR since you looked; not merged')
  if (pr.checks === 'fail') return t('CI 没有通过，没有合并', 'CI failed; not merged')
  if (pr.checks === 'pending') return t('CI 还没跑完，没有合并', 'CI is still running; not merged')
  if (pr.isMergeable === false) return t('和主分支有冲突，没有合并。可以关掉它再重新处理', 'It conflicts with the main branch; not merged. Close it and fix again')
  updatePr(book, i, await mergeNow($, pr), await $.clock.now())
  return i.pr!.state === 'merged' ? null : t('GitHub 没有合并，可能是分支保护还有要求，请到 GitHub 看', 'GitHub did not merge it; branch protection may want more. See GitHub')
}

export async function close($: EngineInterface, book: Book, i: Incident): Promise<string | null> {
  if (!i.pr) return null
  await persist($, ['gh', 'pr', 'close', i.pr.url, '--delete-branch'], { timeoutMs: 60_000 })
  const pr = await readPr($, i.pr)
  if (!pr) return t('连不上 GitHub，不确定有没有关闭', 'Could not reach GitHub; not sure it closed')
  updatePr(book, i, pr, await $.clock.now())
  return pr.state === 'open' ? t('GitHub 没有关闭这个 PR，请到 GitHub 看', 'GitHub did not close the PR; see GitHub') : null
}

// A pull request that takes the merged one back, merged at once: CI may be slow, and this returns to code that ran before.
export async function undo($: EngineInterface, _book: Book, i: Incident): Promise<string | null> {
  if (i.pr?.state !== 'merged') return t('还没有合并，不用撤销', 'Not merged, nothing to undo')
  if (i.undo?.state !== 'open') {
    const made = await $.process.run(['gh', 'pr', 'revert', i.pr.url], { timeoutMs: 60_000 }).catch(() => null)
    const url = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/.exec(made?.stdout ?? '')?.[0]
    if (made?.exitCode !== 0 || !url) return t('没能自动撤销，可能后来的改动和它有冲突，请到 GitHub 手动处理', 'Could not undo it; later changes may conflict. Undo it on GitHub')
    const pr = await adoptPr($, url, i.pr.hasCi)
    if (!pr) return t(`撤销用的 PR 已经开了，但读不到它的状态：${url}`, `The undo PR is open, but its state cannot be read: ${url}`)
    i.undo = pr
  }
  i.undo = await mergeNow($, i.undo)
  return i.undo.state === 'merged' ? null : t(`撤销用的 PR #${i.undo.number} 已经开了，但还不能合并，可能是分支保护还有要求`, `Undo PR #${i.undo.number} is open but cannot merge yet; branch protection may want more`)
}

const MAX_DIFF = 40_000
export type Diff = readonly Readonly<{ path: string; hunks: string }>[]

export async function readDiff($: EngineInterface, pr: Pr): Promise<Diff | string> {
  const got = await $.process.run(['gh', 'pr', 'diff', pr.url, '--color', 'never'], { timeoutMs: 60_000 }).catch(() => null)
  if (got?.exitCode !== 0) return t('读不到改动，请到 GitHub 看', 'Cannot read the change; see GitHub')
  if (got.stdout.length > MAX_DIFF) return t('改动太长，请到 GitHub 看', 'The change is too long; see GitHub')
  return got.stdout.split(/^(?=diff --git )/m).filter(Boolean).map(file => {
    const path = /^\+\+\+ b\/(.*)$/m.exec(file)?.[1] ?? /^diff --git a\/(.*) b\//.exec(file)?.[1] ?? ''
    const at = file.search(/^@@ /m)
    return { path, hunks: at < 0 ? '' : file.slice(at) }
  })
}

// GitHub is asked often while CI runs, seldom once only the person is awaited.
const PR_MS = { pending: 30_000, settled: 300_000 }

// Brings each open pull request, and each undo still open, in line with GitHub. Answers the ones judged just now.
export async function askAll($: EngineInterface, book: Book, busy: ReadonlyMap<number, string>, askedAt: Map<number, number>): Promise<Incident[]> {
  const judged: Incident[] = []
  for (const i of book.incidents) {
    // A rework is about to change it, or an action is looking already.
    if (i.status !== 'pushed' || busy.has(i.id)) continue
    const isUndo = i.undo?.state === 'open'
    if (!isUndo && i.pr?.state !== 'open') continue
    const now = await $.clock.now()
    if (now - (askedAt.get(i.id) ?? 0) < PR_MS[i.verdict ? 'settled' : 'pending']) continue
    askedAt.set(i.id, now)
    const pr = await readPr($, (isUndo ? i.undo : i.pr)!)
    if (!pr || i.status !== 'pushed' || busy.has(i.id)) continue
    if (isUndo) {
      i.undo = pr
      continue
    }
    const wasJudged = i.verdict !== null
    updatePr(book, i, pr, now)
    if (!wasJudged && i.verdict) judged.push(i)
  }
  return judged
}

// The opened incident's change, fetched once per commit. One that failed is not kept: a later look tries again.
const diffs = new Map<string, Diff | string>()
export const diffOf = (pr: Pr | null | undefined) => (pr ? diffs.get(pr.head) ?? null : null)
export async function fetchDiff($: EngineInterface, pr: Pr | null | undefined) {
  if (!pr || diffs.has(pr.head)) return
  diffs.set(pr.head, t('正在读取改动…', 'Reading the change…'))
  const diff = await readDiff($, pr)
  diffs.set(pr.head, diff)
  if (typeof diff === 'string') $.clock.after(60_000, () => { diffs.delete(pr.head) })
  $.ui.invalidate('ui.render')
}
