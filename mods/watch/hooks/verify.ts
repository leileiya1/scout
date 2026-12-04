// The project's own tests, run by this module and not taken on trust. They include code a Claude just wrote,
// so they get no network, no credentials, and can write nowhere but their own folder.
import type { EngineInterface } from 'claude-code'

const TIME_LIMIT_MS = 10 * 60_000

const profile = (home: string, work: string, tmp: string) => `(version 1)(deny default)
(allow process-fork)(allow process-exec)(allow signal (target same-sandbox))(allow process-info* (target same-sandbox))
(allow sysctl-read)(allow file-read*)(allow file-ioctl (literal "/dev/null") (literal "/dev/tty"))
(allow ipc-posix-sem)(allow ipc-posix-shm)
(allow mach-lookup (global-name "com.apple.system.opendirectoryd.libinfo") (global-name "com.apple.system.logger"))
(allow file-write* (subpath "${work}") (subpath "${tmp}") (literal "/dev/null") (literal "/dev/zero"))
(deny file-read* ${['.ssh', '.aws', '.config', '.gnupg', '.netrc', '.git-credentials', '.docker', '.kube'].map(d => `(subpath "${home}/${d}")`).join(' ')})`

async function passes($: EngineInterface, work: string, test: string): Promise<boolean> {
  const home = (await $.env.get('HOME')) ?? ''
  const tmp = `${work}.tmp`
  // These go into the profile as written.
  if (/["\\\n]/.test(home + work)) return false
  await $.process.run(['mkdir', '-p', tmp])
  const path = (await $.env.get('PATH')) ?? '/usr/bin:/bin'
  try {
    const ran = await $.process.run(['/usr/bin/sandbox-exec', '-p', profile(home, work, tmp), '/usr/bin/env', '-i', `PATH=${path}`, `HOME=${home}`, `TMPDIR=${tmp}`,
      'LANG=en_US.UTF-8', 'PYTHONDONTWRITEBYTECODE=1', 'sh', '-c', test], { cwd: work, timeoutMs: TIME_LIMIT_MS })
    return ran.exitCode === 0
  } catch {
    return false
  } finally {
    await $.process.run(['rm', '-rf', tmp])
  }
}

export type Proof = 'proven' | 'not_reproduced' | 'untested' | 'broken'

// Proven: with the new tests, the old code fails and the fixed code passes.
export async function prove($: EngineInterface, git: readonly string[], work: string, test: string, base: string, branch: string, tests: readonly string[]): Promise<Proof> {
  if (test === '') return 'untested'
  if (!(await passes($, work, test))) return 'broken'
  if (tests.length === 0) return 'not_reproduced'
  const run = async (...args: string[]) => (await $.process.run([...git, ...args], { cwd: work })).exitCode === 0
  const isOld = (await run('checkout', '-q', '-f', '--detach', base)) && (await run('checkout', '-q', branch, '--', ...tests))
  const isReproduced = isOld && !(await passes($, work, test))
  if (!(await run('checkout', '-q', '-f', branch))) return 'untested'
  return isReproduced ? 'proven' : 'not_reproduced'
}
