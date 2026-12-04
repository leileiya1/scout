// What a server runs that Scout could fix: each container and service with the GitHub project it was built from, as
// the image's label or the checkout on the server says, and where that project is on this Mac. Only names and project
// names come back; a remote with a password in it is read here and dropped.
import type { EngineInterface } from 'claude-code'
import { slugOf } from './github'
import { SHIM, sshArgv } from './targets'
import { t } from './i18n'

// `as`: the name it is watched under, which for a service is its unit without ".service".
export type Found = Readonly<{ kind: 'container' | 'service'; ref: string; as: string; slug: string; folder: string | null }>

// "=c name|image label|remote of its compose folder" and "=v unit|remote of its working folder". Git's own config file
// is read, not git: no hooks or safe-directory rules on someone else's server.
export const DISCOVER = `${SHIM}remote() { [ -n "$1" ] && [ -r "$1/.git/config" ] && git config --file "$1/.git/config" --get remote.origin.url 2>/dev/null; }
if command -v docker >/dev/null 2>&1; then
  for id in $(docker ps -aq 2>/dev/null | head -n 200); do
    docker inspect --format '{{.Name}}|{{index .Config.Labels "org.opencontainers.image.source"}}|{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$id" 2>/dev/null |
      while IFS='|' read -r n s d; do echo "=c \${n#/}|$s|$(remote "$d")"; done
  done
fi
if command -v systemctl >/dev/null 2>&1; then
  systemctl list-units --type=service --state=running --no-legend --plain 2>/dev/null | awk '{print $1}' | head -n 300 | while read -r u; do
    case $(systemctl show -p FragmentPath --value "$u" 2>/dev/null) in
      /etc/systemd/system/*) r=$(remote "$(systemctl show -p WorkingDirectory --value "$u" 2>/dev/null)"); [ -n "$r" ] && echo "=v $u|$r" ;;
    esac
  done
fi
`

const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/
const UNIT = /^[A-Za-z0-9@_.:-]{1,100}\.service$/

// What can be linked: a GitHub project, and a name that can be watched.
export function parseFound(out: string): Omit<Found, 'folder'>[] {
  return out.split('\n').flatMap((line): Omit<Found, 'folder'>[] => {
    const [name = '', label = '', remote = ''] = line.slice(3).trim().split('|')
    // The checkout on the server first: an image's label is often its base image's, which is somebody else's project.
    const slug = slugOf(remote.trim()) ?? slugOf(label.trim())
    if (!slug) return []
    if (line.startsWith('=c ') && NAME.test(name)) return [{ kind: 'container' as const, ref: name, as: name, slug }]
    if (line.startsWith('=v ') && UNIT.test(name)) return [{ kind: 'service' as const, ref: name.slice(0, -8), as: name.slice(0, -8).replace(/[^A-Za-z0-9_.-]/g, '-').replace(/^[^A-Za-z0-9]+/, ''), slug }]
    return []
  })
}

// Where code usually lives. Not Documents, Desktop or Downloads: macOS would ask the person about each.
const SKIP = ['Library', 'Documents', 'Desktop', 'Downloads', 'Pictures', 'Movies', 'Music', 'Applications', 'node_modules']
const folders = new Map<string, { at: number; folder: string | null }>()

// A clone on this Mac whose origin is that project: one already watched, else one found in the home folder.
export async function findFolder($: EngineInterface, home: string, repos: string, slug: string, known: readonly string[]): Promise<string | null> {
  const now = await $.clock.now()
  const was = folders.get(slug)
  if (was && now - was.at < 10 * 60_000) return was.folder
  const name = slug.split('/')[1]!
  const prune = SKIP.flatMap(s => ['-o', '-name', s]).slice(1)
  const got = await $.process.run(['find', home, repos, '-maxdepth', '4', '(', ...prune, '-o', '-name', '.?*', '!', '-name', '.git', ')', '-prune', '-o', '-name', '.git', '-prune', '-path', `*/${name}/.git`, '-print'], { timeoutMs: 20_000 }).catch(() => null)
  const near = (got?.stdout ?? '').split('\n').filter(Boolean).map(p => p.slice(0, -5))
  let folder: string | null = null
  for (const f of [...new Set([...known, ...near])].slice(0, 20)) {
    const origin = await $.process.run(['git', '-C', f, 'remote', 'get-url', 'origin']).catch(() => null)
    if (origin?.exitCode === 0 && slugOf(origin.stdout.trim())?.toLowerCase() === slug.toLowerCase()) {
      folder = f
      break
    }
  }
  folders.set(slug, { at: now, folder })
  return folder
}

// Into Scout's own folder, with the person's GitHub login.
export async function clone($: EngineInterface, repos: string, slug: string): Promise<string | { error: string }> {
  const folder = `${repos}/${slug}`
  if (await $.fs.exists(`${folder}/.git`)) return folder
  await $.process.run(['mkdir', '-p', '-m', '700', `${repos}/${slug.split('/')[0]}`])
  const got = await $.process.run(['gh', 'repo', 'clone', slug, folder, '--', '--quiet'], { timeoutMs: 300_000 }).catch(() => null)
  if (got?.exitCode !== 0) return { error: /auth|login/i.test(got?.stderr ?? '') ? t(`没能下载 ${slug}：请先在终端运行 gh auth login`, `Could not download ${slug}: run gh auth login in a terminal first`) : t(`没能下载 ${slug}：请确认你能访问这个仓库`, `Could not download ${slug}: check that you can reach this repository`) }
  folders.delete(slug)
  return folder
}

// Whether the person can push there: a fix needs that, and it tells their own code from an upstream image's.
// Null where GitHub could not be asked.
const pushable = new Map<string, boolean>()
async function canPush($: EngineInterface, slug: string): Promise<boolean | null> {
  if (pushable.has(slug)) return pushable.get(slug)!
  const got = await $.process.run(['gh', 'api', `repos/${slug}`, '--jq', '.permissions.push'], { timeoutMs: 30_000 }).catch(() => null)
  const answer = got?.exitCode === 0 ? got.stdout.trim() === 'true' : /HTTP 40[34]/.test(got?.stderr ?? '') ? false : null
  if (answer !== null) pushable.set(slug, answer)
  return answer
}

// --- per server, once in a while ---

type Look = { at: number; items: Found[] } | 'asking'
const looks = new Map<string, Look>()

export const foundOf = (host: string): readonly Found[] => {
  const l = looks.get(host)
  return l && l !== 'asking' ? l.items : []
}

// At once for a server just connected, then at most every half hour while it is open.
export async function discover($: EngineInterface, host: string, home: string, repos: string, known: readonly string[]) {
  const was = looks.get(host)
  const now = await $.clock.now()
  if (was === 'asking' || (was && now - was.at < 30 * 60_000)) return
  looks.set(host, 'asking')
  const got = await $.process.run(sshArgv(host), { stdin: DISCOVER, timeoutMs: 60_000 }).catch(() => null)
  const items: Found[] = []
  for (const f of got?.exitCode === 0 ? parseFound(got.stdout) : []) {
    const [push, folder] = [await canPush($, f.slug), await findFolder($, home, repos, f.slug, known)]
    // Without GitHub to ask, a clone here is the sign it is the person's.
    if (push === true || (push === null && folder !== null)) items.push({ ...f, folder })
  }
  looks.set(host, { at: now, items })
  if (items.length > 0) $.ui.invalidate('ui.render')
}

// For a server connected again, or a project just downloaded.
export const forget = (host: string) => void looks.delete(host)

// What the person would do in a terminal to let this Mac in, from what ssh said.
export function sshTrouble(host: string, said: string): string {
  if (/IDENTIFICATION HAS CHANGED/i.test(said)) return t(`${host} 的指纹变了：可能重装过系统，也可能有人冒充。确认没问题后，在终端运行 ssh-keygen -R ${host}，再 ssh ${host} 一次`, `The host key of ${host} changed: it may have been reinstalled, or someone may be in between. Once you are sure, run ssh-keygen -R ${host} in a terminal, then ssh ${host} once`)
  if (/Host key verification failed|No .*host key is known/i.test(said)) return t(`还没确认过 ${host} 的指纹：在终端运行一次 ssh ${host}，核对后输入 yes`, `The host key of ${host} is not trusted yet: run ssh ${host} once in a terminal, check it and answer yes`)
  if (/Could not resolve hostname/i.test(said)) return t(`找不到 ${host} 的地址：检查 ~/.ssh/config 里它的 HostName`, `Cannot find the address of ${host}: check its HostName in ~/.ssh/config`)
  if (/Permission denied/i.test(said)) return t(`${host} 没接受你的密钥：检查 ~/.ssh/config 里的用户名，或在终端运行 ssh-copy-id ${host}`, `${host} did not accept your key: check the User in ~/.ssh/config, or run ssh-copy-id ${host} in a terminal`)
  if (/Connection refused/i.test(said)) return t(`${host} 拒绝连接：SSH 服务没开，或者端口不对`, `${host} refused the connection: SSH is not running there, or the port is wrong`)
  if (/timed out|No route to host|Network is unreachable/i.test(said)) return t(`连 ${host} 超时：服务器可能没开机，或者需要先连 VPN`, `${host} timed out: it may be off, or you may need a VPN first`)
  return t(`连不上。请先在终端运行一次 ssh ${host}，确认不用输密码就能登录`, `Cannot connect. Run ssh ${host} once in a terminal and make sure it logs in without a password`)
}
