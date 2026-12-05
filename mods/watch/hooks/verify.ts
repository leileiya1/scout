// The project's own tests, run by this module and not taken on trust. They include code a Claude just wrote,
// so they get no network but this machine talking to itself, as a test of a web service does, no credentials, and can
// write nowhere but in their own folder.
import type { EngineInterface } from 'claude-code'

const TIME_LIMIT_MS = 10 * 60_000

// Where tools keep what they build, in a folder of the run's own: their usual places in the home folder cannot be written.
// Maven reads what it has there already, beneath an empty repository of its own (from 3.9, which is also when it heeds
// this variable), and asks no server, as there is no network.
export const caches = (home: string, tmp: string) => ({
  GOCACHE: `${tmp}/go-build`,
  npm_config_cache: `${tmp}/npm`, npm_config_update_notifier: 'false',
  ...(/\s/.test(home + tmp) ? {} : { MAVEN_ARGS: `-o -Dmaven.repo.local=${tmp}/m2 -Dmaven.repo.local.tail=${home}/.m2/repository` }),
})

const profile = (home: string, work: string, tmp: string) => `(version 1)(deny default)
(allow process-fork)(allow process-exec)(allow signal (target same-sandbox))(allow process-info* (target same-sandbox))
(allow sysctl-read)(allow file-read*)(allow file-ioctl (literal "/dev/null") (literal "/dev/tty"))
(allow ipc-posix-sem)(allow ipc-posix-shm)
(allow network-bind (local ip "*:*"))(allow network-inbound (local ip "localhost:*"))(allow network-outbound (remote ip "localhost:*"))
(allow mach-lookup (global-name "com.apple.system.opendirectoryd.libinfo") (global-name "com.apple.system.logger"))
(allow file-write* (subpath "${work}") (subpath "${tmp}") (literal "/dev/null") (literal "/dev/zero"))
(deny file-read* ${['.ssh', '.aws', '.config', '.gnupg', '.netrc', '.git-credentials', '.docker', '.kube'].map(d => `(subpath "${home}/${d}")`).join(' ')})`

// These go into the profile as written.
const isPlain = (...paths: string[]) => !/["\\\n]/.test(paths.join(''))

// The folders of installed packages a project's clone lacks and the person's checkout of it has: one beside each
// package.json, unless the repository keeps it itself.
export async function packagesOf($: EngineInterface, repo: string, files: readonly string[]): Promise<string[]> {
  const places = files.filter(f => /(^|\/)package\.json$/.test(f)).slice(0, 200).map(f => f.replace(/package\.json$/, 'node_modules')).filter(p => !files.some(f => f.startsWith(`${p}/`)))
  const isThere = await Promise.all(places.map(async p => (await $.process.run(['test', '-d', `${repo}/${p}`])).exitCode === 0))
  return places.filter((_, n) => isThere[n])
}

// A copy of each in the clone, anew: copied and not linked, so that packages of a workspace lead to the clone's own code,
// and so that nothing is ever written in the person's. In the sandbox, as a folder in the clone may by then be a link to
// anywhere, and what is there would be removed.
export async function supply($: EngineInterface, repo: string, work: string, packages: readonly string[]) {
  const home = (await $.env.get('HOME')) ?? ''
  if (!isPlain(home, work)) return
  for (const p of packages) {
    const boxed = (...argv: string[]) => $.process.run(['/usr/bin/sandbox-exec', '-p', profile(home, work, `${work}.tmp`), ...argv], { timeoutMs: 180_000 })
    if ((await boxed('/bin/rm', '-rf', `${work}/${p}`)).exitCode === 0) await boxed('/bin/cp', '-c', '-R', `${repo}/${p}`, `${work}/${p}`)
  }
}

async function passes($: EngineInterface, work: string, test: string): Promise<boolean> {
  const home = (await $.env.get('HOME')) ?? ''
  const tmp = `${work}.tmp`
  if (!isPlain(home, work)) return false
  // Empty each time: what the Claude that wrote the code, or the run before, left in a cache could speak for the tests.
  await $.process.run(['rm', '-rf', tmp])
  await $.process.run(['mkdir', '-p', tmp])
  const path = (await $.env.get('PATH')) ?? '/usr/bin:/bin'
  try {
    const ran = await $.process.run(['/usr/bin/sandbox-exec', '-p', profile(home, work, tmp), '/usr/bin/env', '-i', `PATH=${path}`, `HOME=${home}`, `TMPDIR=${tmp}`,
      'LANG=en_US.UTF-8', 'PYTHONDONTWRITEBYTECODE=1', ...Object.entries(caches(home, tmp)).map(([name, value]) => `${name}=${value}`), 'sh', '-c', test], { cwd: work, timeoutMs: TIME_LIMIT_MS })
    return ran.exitCode === 0
  } catch {
    return false
  } finally {
    await $.process.run(['rm', '-rf', tmp])
  }
}

export type Proof = 'proven' | 'not_reproduced' | 'untested' | 'broken'

// Proven: with the new tests, the old code fails and the fixed code passes. Each time with what is committed and the
// person's own packages, and nothing else that was left lying in the clone.
export async function prove($: EngineInterface, git: readonly string[], work: string, test: string, base: string, branch: string, tests: readonly string[], repo: string, packages: readonly string[]): Promise<Proof> {
  if (test === '') return 'untested'
  const run = async (...args: string[]) => (await $.process.run([...git, ...args], { cwd: work, timeoutMs: 120_000 })).exitCode === 0
  const fresh = async () => {
    await run('clean', '-ffdxq')
    await supply($, repo, work, packages)
  }
  await fresh()
  if (!(await passes($, work, test))) return 'broken'
  if (tests.length === 0) return 'not_reproduced'
  const isOld = (await run('checkout', '-q', '-f', '--detach', base)) && (await run('checkout', '-q', branch, '--', ...tests))
  await fresh()
  const isReproduced = isOld && !(await passes($, work, test))
  if (!(await run('checkout', '-q', '-f', branch))) return 'untested'
  return isReproduced ? 'proven' : 'not_reproduced'
}
