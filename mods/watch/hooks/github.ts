import type { EngineInterface } from 'claude-code'

export type Pr = {
  number: number
  url: string
  title: string
  head: string
  openedAt: number
  state: 'open' | 'merged' | 'closed'
  checks: 'pending' | 'pass' | 'fail' | 'none'
  isMergeable: boolean | null
  isChanged: boolean
  // The repository has workflows, so checks are due even while none has shown up.
  hasCi: boolean
  // The commit the merge made on the base branch; absent in records from before it was asked.
  mergedAs?: string | null
}

const CATCHES_UP_MS = 60_000
const TRIES_MS = [0, 3_000, 15_000]

// The network drops now and then; a finished fix must not be lost to it.
export async function persist($: EngineInterface, argv: readonly string[], init: { cwd?: string; timeoutMs: number }): Promise<boolean> {
  for (const wait of TRIES_MS) {
    if (wait > 0) await $.clock.sleep(wait)
    try {
      if ((await $.process.run(argv, init)).exitCode === 0) return true
    } catch {
      // timed out: try again
    }
  }
  return false
}

// How long no checks at all still means "not yet". GitHub has taken 19 minutes to start a run in a new repository.
const CI_APPEARS_MS = { due: 30 * 60_000, unknown: 120_000 }

const REMOTE = /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/
export const slugOf = (url: string) => REMOTE.exec(url)?.[1] ?? null

// What a model wrote must not notify strangers once it is on GitHub.
export const publicText = (s: string) => s.replace(/@(?=[\w-])/g, '@​')

export async function openPr($: EngineInterface, slug: string, base: string, branch: string, head: string, title: string, body: string, hasCi: boolean): Promise<Pr | null> {
  for (const wait of TRIES_MS) {
    if (wait > 0) await $.clock.sleep(wait)
    // The last try may have opened it and only lost the answer.
    const asks = wait > 0 ? [['view', branch, '--repo', slug, '--json', 'url']] : []
    for (const args of [...asks, ['create', '--repo', slug, '--base', base, '--head', branch, '--title', title, '--body-file', '-']]) {
      const got = await $.process.run(['gh', 'pr', ...args], { stdin: body, timeoutMs: 60_000 }).catch(() => null)
      const url = got?.exitCode === 0 && /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/(\d+)/.exec(got.stdout)
      if (url) return { number: Number(url[1]), url: url[0], title, head, openedAt: await $.clock.now(), state: 'open', checks: 'pending', isMergeable: null, isChanged: false, hasCi }
    }
  }
  return null
}

// A pull request something else opened, as it stands now.
export async function adoptPr($: EngineInterface, url: string, hasCi: boolean): Promise<Pr | null> {
  for (const wait of TRIES_MS) {
    if (wait > 0) await $.clock.sleep(wait)
    const got = await $.process.run(['gh', 'pr', 'view', url, '--json', 'number,title,headRefOid'], { timeoutMs: 60_000 }).catch(() => null)
    if (got?.exitCode !== 0) continue
    const { number, title, headRefOid: head } = JSON.parse(got.stdout)
    return { number, url, title, head, openedAt: await $.clock.now(), state: 'open', checks: 'pending', isMergeable: null, isChanged: false, hasCi }
  }
  return null
}

export async function describePr($: EngineInterface, pr: Pr, body: string) {
  const [, slug] = /github\.com\/(.+)\/pull\//.exec(pr.url)!
  await $.process.run(['gh', 'api', '--silent', '--method', 'PATCH', `repos/${slug}/pulls/${pr.number}`, '-F', 'body=@-'], { stdin: body, timeoutMs: 60_000 }).catch(() => null)
}

const BAD = ['FAILURE', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'STALE', 'ERROR']

// The pull request as GitHub has it now; null when it cannot be asked.
export async function readPr($: EngineInterface, pr: Pr): Promise<Pr | null> {
  const got = await $.process.run(['gh', 'pr', 'view', pr.url, '--json', 'state,mergeable,statusCheckRollup,headRefOid,mergeCommit'], { timeoutMs: 60_000 }).catch(() => null)
  if (got?.exitCode !== 0) return null
  try {
    const { state, mergeable, statusCheckRollup: checks, headRefOid, mergeCommit } = JSON.parse(got.stdout)
    const isPending = checks.some((c: any) => (c.status ? c.status !== 'COMPLETED' : c.state === 'PENDING' || c.state === 'EXPECTED'))
    const age = (await $.clock.now()) - pr.openedAt
    const isYoung = age < CI_APPEARS_MS[pr.hasCi ? 'due' : 'unknown']
    // Just after a push GitHub may still answer for the commit before it.
    if (state === 'OPEN' && headRefOid !== pr.head && age < CATCHES_UP_MS) return { ...pr, checks: 'pending', isMergeable: null }
    return {
      ...pr,
      state: state === 'MERGED' ? 'merged' : state === 'CLOSED' ? 'closed' : 'open',
      checks: checks.some((c: any) => BAD.includes(c.conclusion || c.state)) ? 'fail' : isPending ? 'pending' : checks.length > 0 ? 'pass' : isYoung ? 'pending' : 'none',
      isMergeable: mergeable === 'MERGEABLE' ? true : mergeable === 'CONFLICTING' ? false : null,
      isChanged: headRefOid !== pr.head,
      mergedAs: typeof mergeCommit?.oid === 'string' && /^[0-9a-f]{40}$/.test(mergeCommit.oid) ? mergeCommit.oid : null,
    }
  } catch {
    return null
  }
}
