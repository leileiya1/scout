// Asking a server, once, whether it can be watched. The keys are the ones this Mac already uses for it.
import type { EngineInterface } from 'claude-code'
import { sshTrouble } from './discover'
import { checkScript, ROOT, SHIM, sshArgv, type Target } from './targets'
import { t as tr } from './i18n'

export async function check($: EngineInterface, t: Target): Promise<{ error: string } | { root: string; note: string }> {
  const origin = await $.process.run(['git', '-C', t.repo, 'remote', 'get-url', 'origin'])
  if (origin.exitCode !== 0) return { error: tr(`${t.repo} 不是带 origin 远程的 git 仓库`, `${t.repo} is not a git repository with an origin remote`) }
  const ssh = await $.process.run(sshArgv(t.host), { stdin: checkScript(t), timeoutMs: 30_000 })
  if (ssh.exitCode === 255) return { error: sshTrouble(t.host, ssh.stderr) }
  const out = ssh.stdout.trim()
  if (out === 'no-docker') return { error: tr(`${t.host} 上没有 docker 或 podman 命令`, `There is no docker or podman on ${t.host}`) }
  if (out === 'no-systemd') return { error: tr(`${t.host} 上没有 systemd`, `There is no systemd on ${t.host}`) }
  if (out === 'not-found') return { error: tr(`${t.host} 上找不到服务 ${t.source?.ref}`, `No service ${t.source?.ref} on ${t.host}`) }
  if (out === 'no-file') return { error: tr(`${t.host} 上读不到文件 ${t.source?.ref}`, `Cannot read ${t.source?.ref} on ${t.host}`) }
  if (/permission denied/i.test(out)) return { error: tr(`${t.host} 的登录用户没有 docker 权限`, `The login user on ${t.host} may not use docker`) }
  if (!out.startsWith('ok ')) return { error: tr(`${t.host} 上找不到容器 ${t.container}`, `No container ${t.container} on ${t.host}`) }
  const [, state = '', workdir = '', commit = ''] = out.split(' ')
  const root = t.root || workdir
  if (!ROOT.test(root) || root === '/') return { error: tr('看不出代码在容器里的哪个目录，请加上 root=/app 这样的参数', 'Cannot tell where the code is inside the container: add root=/app or the like') }
  const notes = [state === 'running' || state === 'active' ? tr('运行中', 'running') : state === 'readable' ? tr('可以读', 'readable') : tr(`当前状态 ${state.replace(/[^a-z]/g, '')}`, `now ${state.replace(/[^a-z]/g, '')}`), tr(`代码目录 ${root}`, `code at ${root}`)]
  if (!t.source && !/^[0-9a-f]{7,40}$/.test(commit)) notes.push(tr('镜像没有提交号标签，线上版本会显示未知', 'the image has no commit label, so the running version shows as unknown'))
  else if (t.source) notes.push(tr('没有版本号，没法确认修复上线，从现在开始读', 'no version to confirm a fix went out; reading from now on'))
  return { root, note: notes.join(tr('，', ', ')) }
}

// Null when it answers; otherwise what to do about it, and whether it can be looked at all the same.
export async function reach($: EngineInterface, host: string): Promise<{ says: string; isUp: boolean } | null> {
  const ssh = await $.process.run(sshArgv(host), { stdin: `${SHIM}uname -s; if docker ps -q >/dev/null 2>&1; then echo docker; elif docker ps 2>&1 | grep -qi 'permission denied'; then echo denied; fi\n`, timeoutMs: 30_000 }).catch(() => null)
  if (ssh?.exitCode !== 0) return { says: sshTrouble(host, ssh?.stderr ?? ''), isUp: false }
  if (!ssh.stdout.startsWith('Linux')) return { says: tr('不是 Linux 服务器，暂时看不了', 'Not a Linux server; it cannot be watched yet'), isUp: false }
  if (ssh.stdout.includes('docker')) return null
  if (ssh.stdout.includes('denied')) return { says: tr('登录用户没有 docker 权限，只能看整机状态。要看容器，需要管理员把它加进 docker 组（这等于给了 root 权限，请自己权衡）', 'The login user may not use docker, so only the machine is shown. Containers need it in the docker group, which is as good as root: weigh that yourself'), isUp: true }
  return { says: tr('用不了 docker 或 podman，只能看整机状态；systemd 服务和日志文件可以用 /scout add 监听', 'No docker or podman, so only the machine is shown; systemd services and log files can be added with /scout add'), isUp: true }
}
