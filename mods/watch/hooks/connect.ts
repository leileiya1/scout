// Asking a server, once, whether it can be watched. The keys are the ones this Mac already uses for it.
import type { EngineInterface } from 'claude-code'
import { sshTrouble } from './discover'
import { checkScript, ROOT, SHIM, sshArgv, type Target } from './targets'

export async function check($: EngineInterface, t: Target): Promise<{ error: string } | { root: string; note: string }> {
  const origin = await $.process.run(['git', '-C', t.repo, 'remote', 'get-url', 'origin'])
  if (origin.exitCode !== 0) return { error: `${t.repo} 不是带 origin 远程的 git 仓库` }
  const ssh = await $.process.run(sshArgv(t.host), { stdin: checkScript(t), timeoutMs: 30_000 })
  if (ssh.exitCode === 255) return { error: sshTrouble(t.host, ssh.stderr) }
  const out = ssh.stdout.trim()
  if (out === 'no-docker') return { error: `${t.host} 上没有 docker 或 podman 命令` }
  if (out === 'no-systemd') return { error: `${t.host} 上没有 systemd` }
  if (out === 'not-found') return { error: `${t.host} 上找不到服务 ${t.source?.ref}` }
  if (out === 'no-file') return { error: `${t.host} 上读不到文件 ${t.source?.ref}` }
  if (/permission denied/i.test(out)) return { error: `${t.host} 的登录用户没有 docker 权限` }
  if (!out.startsWith('ok ')) return { error: `${t.host} 上找不到容器 ${t.container}` }
  const what = t.source?.kind === 'service' ? '服务' : t.source?.kind === 'file' ? '日志文件' : '容器'
  const [, state = '', workdir = '', commit = ''] = out.split(' ')
  const root = t.root || workdir
  if (!ROOT.test(root) || root === '/') return { error: '看不出代码在容器里的哪个目录，请加上 root=/app 这样的参数' }
  const notes = [state === 'running' || state === 'active' ? '运行中' : state === 'readable' ? '可以读' : `当前状态 ${state.replace(/[^a-z]/g, '')}`, `代码目录 ${root}`]
  if (!t.source && !/^[0-9a-f]{7,40}$/.test(commit)) notes.push('镜像没有提交号标签，线上版本会显示未知')
  else if (t.source) notes.push(`${what}没有版本号，没法确认修复上线，从现在开始读`)
  return { root, note: notes.join('，') }
}

// Null when it answers; otherwise what to do about it, and whether it can be looked at all the same.
export async function reach($: EngineInterface, host: string): Promise<{ says: string; isUp: boolean } | null> {
  const ssh = await $.process.run(sshArgv(host), { stdin: `${SHIM}uname -s; if docker ps -q >/dev/null 2>&1; then echo docker; elif docker ps 2>&1 | grep -qi 'permission denied'; then echo denied; fi\n`, timeoutMs: 30_000 }).catch(() => null)
  if (ssh?.exitCode !== 0) return { says: sshTrouble(host, ssh?.stderr ?? ''), isUp: false }
  if (!ssh.stdout.startsWith('Linux')) return { says: '不是 Linux 服务器，暂时看不了', isUp: false }
  if (ssh.stdout.includes('docker')) return null
  if (ssh.stdout.includes('denied')) return { says: '登录用户没有 docker 权限，只能看整机状态。要看容器，需要管理员把它加进 docker 组（这等于给了 root 权限，请自己权衡）', isUp: true }
  return { says: '用不了 docker 或 podman，只能看整机状态；systemd 服务和日志文件可以用 /scout add 监听', isUp: true }
}
