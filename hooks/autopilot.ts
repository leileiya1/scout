// What happens without a press, where the person has said so: a small fix is merged after a while in which it can still
// be stopped, and a merged fix is followed until it runs on the server and the error stays away. Back if it does not.
import type { EngineInterface } from 'claude-code'
import type { Incident } from './incidents'
import { brokeAfter } from './story'

// Long enough to see it come and stop it; the notification says when.
export const AUTO_MS = 10 * 60_000
// A deployed fix that an hour of running has not undone counts as done; later news still counts.
export const VERIFY_MS = 60 * 60_000

// `isAuto`: it was merged without a press, which a bad end takes away (trust.ts).
export type Deploy = Readonly<{ state: 'waiting' | 'deployed' | 'verified' | 'regressed'; pr: number; commit: string | null; at: number; isAuto?: boolean }>

const isOpenSmall = (i: Incident) => i.status === 'pushed' && i.pr?.state === 'open' && i.verdict?.size === 'small' && !i.trouble && !i.undo

// Marks what may be merged without a press, and answers what is due now.
export function autoMerges(all: Incident[], projects: readonly string[], now: number): Incident[] {
  for (const i of all) {
    if (!isOpenSmall(i) || !projects.includes(i.repo)) i.autoAt = null
    else if (i.autoAt === null && !i.isManual) i.autoAt = now + AUTO_MS
  }
  return all.filter(i => i.autoAt !== null && i.autoAt <= now)
}

// Whether the commit running on a server holds the merge: GitHub compares them. Asked once for each pair.
const known = new Map<string, boolean | number>()
async function holds($: EngineInterface, prUrl: string, merged: string, running: string, now: number): Promise<boolean> {
  if (running.startsWith(merged) || merged.startsWith(running)) return true
  const key = `${merged}...${running}`
  const was = known.get(key)
  if (typeof was === 'boolean') return was
  if (typeof was === 'number' && now - was < 10 * 60_000) return false
  const slug = /github\.com\/([\w.-]+\/[\w.-]+)\/pull\//.exec(prUrl)?.[1]
  const got = slug && /^[0-9a-f]{7,40}$/.test(running) ? await $.process.run(['gh', 'api', `repos/${slug}/compare/${merged}...${running}`, '--jq', '.status'], { timeoutMs: 30_000 }).catch(() => null) : null
  const status = got?.exitCode === 0 ? got.stdout.trim() : ''
  if (status === 'identical' || status === 'ahead') known.set(key, true)
  else if (status === 'behind' || status === 'diverged') known.set(key, false)
  else known.set(key, now)
  return known.get(key) === true
}

// `running`: the commit each place ("host/container") runs now, where its image says. True when something changed.
export async function followDeploys($: EngineInterface, all: Incident[], running: ReadonlyMap<string, string | null>, now: number): Promise<boolean> {
  let isChanged = false
  for (const i of all) {
    const pr = i.pr
    if (pr?.state !== 'merged' || i.undo?.state === 'merged') continue
    if (!i.deploy || (i.deploy.pr !== pr.number && i.deploy.state !== 'regressed') || (i.deploy.state === 'regressed' && i.deploy.pr !== pr.number)) {
      i.deploy = { state: 'waiting', pr: pr.number, commit: null, at: now, isAuto: i.isAutoMerged }
      isChanged = true
    }
    if (i.deploy.state === 'waiting' && pr.mergedAs) {
      for (const place of i.places) {
        const commit = running.get(place)
        if (commit && (await holds($, pr.url, pr.mergedAs, commit, now))) {
          i.deploy = { state: 'deployed', pr: pr.number, commit, at: now, isAuto: i.isAutoMerged }
          isChanged = true
          break
        }
      }
    }
    // A new error where it went out is not a fix that held.
    if (i.deploy.state === 'deployed' && now - i.deploy.at >= VERIFY_MS && brokeAfter(i, all).length === 0) {
      i.deploy = { ...i.deploy, state: 'verified' }
      isChanged = true
    }
  }
  return isChanged
}
