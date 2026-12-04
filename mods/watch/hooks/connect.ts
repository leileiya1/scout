// Asking a server, once, whether it can be watched. The keys are the ones this Mac already uses for it.
import type { EngineInterface } from 'claude-code'
import { checkScript, ROOT, sshArgv, type Target } from './targets'

export async function check($: EngineInterface, t: Target): Promise<{ error: string } | { root: string; note: string }> {
  const origin = await $.process.run(['git', '-C', t.repo, 'remote', 'get-url', 'origin'])
  if (origin.exitCode !== 0) return { error: `${t.repo} 不是带 origin 远程的 git 仓库` }
  const ssh = await $.process.run(sshArgv(t.host), { stdin: checkScript(t.container), timeoutMs: 30_000 })
  if (ssh.exitCode === 255) return { error: `连不上 ${t.host}。请先在终端确认 ssh ${t.host} 能免密登录` }
  const out = ssh.stdout.trim()
  if (out === 'no-docker') return { error: `${t.host} 上没有 docker 命令` }
  if (/permission denied/i.test(out)) return { error: `${t.host} 的登录用户没有 docker 权限` }
  if (!out.startsWith('ok ')) return { error: `${t.host} 上找不到容器 ${t.container}` }
  const [, state = '', workdir = '', commit = ''] = out.split(' ')
  const root = t.root || workdir
  if (!ROOT.test(root) || root === '/') return { error: '看不出代码在容器里的哪个目录，请加上 root=/app 这样的参数' }
  const notes = [state === 'running' ? '运行中' : `当前状态 ${state.replace(/[^a-z]/g, '')}`, `代码目录 ${root}`]
  if (!/^[0-9a-f]{7,40}$/.test(commit)) notes.push('镜像没有提交号标签，线上版本会显示未知')
  return { root, note: notes.join('，') }
}

// Null when it answers; otherwise what to do about it.
export async function reach($: EngineInterface, host: string): Promise<string | null> {
  const ssh = await $.process.run(sshArgv(host), { stdin: 'uname -s; docker ps -q >/dev/null 2>&1 && echo docker || :\n', timeoutMs: 30_000 }).catch(() => null)
  if (ssh?.exitCode !== 0) return `连不上。请先在终端运行一次 ssh ${host}，确认不用输密码就能登录`
  if (!ssh.stdout.startsWith('Linux')) return '不是 Linux 服务器，暂时看不了'
  return ssh.stdout.includes('docker') ? null : '登录用户用不了 docker，只能看整机状态'
}
