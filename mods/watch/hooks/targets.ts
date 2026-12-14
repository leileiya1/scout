import { SAMPLER } from './metrics'
import { t, type Lang } from './i18n'
import { readMaintenance, type Window } from './maintenance'
import { probeScript, readChecks, type Check } from './health'
import { certScript, readSites, type Site } from './cert'

// What to watch. One file in the person's home, never in a project: a cloned repository cannot add a server.
// A container by default (Docker, or Podman where there is no Docker); `source` makes it a systemd service or a log file,
// and `container` is then only its name in the panel.
export type Source = Readonly<{ kind: 'service' | 'file'; ref: string }>
export type Target = Readonly<{ host: string; container: string; repo: string; root: string; test: string; source?: Source }>
// `hosts` are servers to look at, `resting` those left alone for now; a target is a container there whose errors are also fixed.
// `isQuiet`: no notifications. `fixesPerHour`: how many fixes may start in an hour. `autoMerge`: code folders whose small
// fixes are merged without a press, and since when (trust.ts). `muted`: containers ("host/name") whose news is not notified.
// `maintenance`: servers under planned work, and when (maintenance.ts). `checks`: health check addresses asked on each
// server (health.ts). `certs`: domains whose HTTPS certificate is read on each server (cert.ts).
export type Config = Readonly<{ lang: Lang; isPaused: boolean; isQuiet: boolean; model: string; fixesPerHour: number; autoMerge: readonly string[]; autoSince: Readonly<Record<string, number>>; muted: readonly string[]; maintenance: Readonly<Record<string, Window>>; checks: readonly Check[]; certs: readonly Site[]; hosts: readonly string[]; resting: readonly string[]; targets: readonly Target[] }>

export const usage = () => t('/scout add <服务器> <容器 | service:服务名 | file:/日志路径> <代码目录> [root=/app] [name=名字] [-- 测试命令]', '/scout add <server> <container | service:unit | file:/log/path> <code folder> [root=/app] [name=name] [-- test command]')

export const UNIT = /^[A-Za-z0-9@_.:-]{1,100}$/
export const LOG = /^\/[A-Za-z0-9_.@\/-]{1,300}$/
// Where there is no Docker, Podman answers the same commands.
export const SHIM = `command -v docker >/dev/null 2>&1 || { command -v podman >/dev/null 2>&1 && docker() { podman "$@"; }; }\n`

const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/
const PATH = /^\/[^\0\n]{1,400}$/
export const ROOT = /^\/[A-Za-z0-9_./-]{1,200}$/
const EMPTY: Config = { lang: 'en', isPaused: false, isQuiet: false, fixesPerHour: 5, autoMerge: [], autoSince: {}, muted: [], maintenance: {}, checks: [], certs: [], model: 'sonnet', hosts: [], resting: [], targets: [] }

export const idOf = (t: Pick<Target, 'host' | 'container'>) => `${t.host}/${t.container}`

function toTarget(x: unknown): Target | null {
  const { host, container, repo, root, test = '', source } = (x ?? {}) as Record<string, unknown>
  if (typeof host !== 'string' || !NAME.test(host) || typeof container !== 'string' || !NAME.test(container)) return null
  if (typeof repo !== 'string' || !PATH.test(repo) || typeof root !== 'string' || !ROOT.test(root)) return null
  if (typeof test !== 'string' || test.length > 300 || test.includes('\n')) return null
  const s = source as Source | undefined
  if (s !== undefined && !(s && ((s.kind === 'service' && UNIT.test(s.ref)) || (s.kind === 'file' && LOG.test(s.ref) && !s.ref.split('/').includes('..'))))) return null
  return { host, container, repo, root: root.replace(/\/+$/, ''), test, ...(s ? { source: { kind: s.kind, ref: s.ref } } : {}) }
}

// Null for a file that is there but wrong: better to stop and say so than to watch half of it.
export function parseConfig(text: string | null): Config | null {
  if (text === null) return EMPTY
  try {
    const raw = JSON.parse(text)
    const targets = (raw.targets as unknown[]).map(toTarget)
    if (targets.some(t => t === null)) return null
    if (new Set(targets.map(t => idOf(t!))).size !== targets.length) return null
    const [hosts, resting] = [raw.hosts ?? [], raw.resting ?? []] as unknown[][]
    if (![...hosts!, ...resting!].every(h => typeof h === 'string' && NAME.test(h))) return null
    const model = typeof raw.model === 'string' && /^[a-z0-9.-]{1,60}$/.test(raw.model) ? raw.model : EMPTY.model
    const fixesPerHour = Number.isInteger(raw.fixesPerHour) && raw.fixesPerHour >= 1 && raw.fixesPerHour <= 30 ? raw.fixesPerHour as number : EMPTY.fixesPerHour
    const autoMerge = (Array.isArray(raw.autoMerge) ? raw.autoMerge : []) as unknown[]
    if (!autoMerge.every(r => typeof r === 'string' && PATH.test(r))) return null
    const muted = (Array.isArray(raw.muted) ? raw.muted : []).filter((m: unknown) => typeof m === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}\/[A-Za-z0-9][A-Za-z0-9_.-]{0,100}$/.test(m)) as string[]
    return { lang: raw.lang === 'zh' ? 'zh' : 'en', isPaused: raw.isPaused === true, isQuiet: raw.isQuiet === true, fixesPerHour, autoMerge: [...new Set(autoMerge as string[])], autoSince: Object.fromEntries(Object.entries(raw.autoSince ?? {}).filter(([r, at]) => PATH.test(r) && Number.isSafeInteger(at))) as Record<string, number>, muted: [...new Set(muted)], maintenance: readMaintenance(raw.maintenance), checks: readChecks(raw.checks), certs: readSites(raw.certs), model, hosts: [...new Set(hosts as string[])], resting: [...new Set(resting as string[])], targets: targets as Target[] }
  } catch {
    return null
  }
}

// Connected whenever Claude runs, until the person puts one to rest.
export const allHosts = (c: Config) => [...new Set([...c.hosts, ...c.targets.map(t => t.host)])].filter(host => !c.resting.includes(host))

// "add <host> <container> <code folder> [root=/app] [-- test command]"; a folder with spaces goes in quotes.
export function parseAdd(args: string, home: string): Omit<Target, 'root'> & { root: string } | null {
  const [head = '', ...rest] = args.split(' -- ')
  const words = [...head.matchAll(/"([^"]*)"|(\S+)/g)].map(m => m[1] ?? m[2]!)
  const option = (key: string) => words.find(w => w.startsWith(`${key}=`))?.slice(key.length + 1) ?? ''
  const [root, called] = [option('root'), option('name')]
  const [host = '', what = '', folder = '', ...extra] = words.filter(w => !/^(root|name)=/.test(w))
  if (extra.length > 0) return null
  const repo = folder.replace(/^~(?=\/|$)/, home).replace(/(.)\/+$/, '$1')
  const [, kind, ref = ''] = /^(service|file):(.+)$/.exec(what) ?? []
  const source = kind ? { kind: kind as Source['kind'], ref } : undefined
  // A service or file is named after itself unless the person names it.
  const container = called || (source ? ref.split('/').at(-1)!.replace(/\.(service|log|txt)$/, '').replace(/[^A-Za-z0-9_.-]/g, '-').replace(/^[^A-Za-z0-9]+/, '') : what)
  if (source?.kind === 'file' && !root) return null
  const target = toTarget({ host, container, repo, root: root || '/x', test: rest.join(' -- ').trim(), ...(source ? { source } : {}) })
  return target && { ...target, root: root && target.root }
}

const SSH = ['ssh', '-T', ...['BatchMode=yes', 'StrictHostKeyChecking=yes', 'ClearAllForwardings=yes', 'Compression=yes',
  'ConnectTimeout=10', 'ServerAliveInterval=30', 'ServerAliveCountMax=3'].flatMap(o => ['-o', o])]
// The script goes in on stdin, so no login shell ever parses it.
export const sshArgv = (host: string) => [...SSH, host, 'sh -s']

const LABEL = '{{index .Config.Labels "org.opencontainers.image.revision"}}'

// One line: "ok <state> <code folder there> <commit>", or what is wrong.
export function checkScript(t: Pick<Target, 'container' | 'source'>): string {
  if (t.source?.kind === 'service') return `command -v systemctl >/dev/null || { echo no-systemd; exit; }
[ "$(systemctl show -p LoadState --value '${t.source.ref}' 2>/dev/null)" = loaded ] || { echo not-found; exit; }
echo "ok $(systemctl show -p ActiveState --value '${t.source.ref}') $(systemctl show -p WorkingDirectory --value '${t.source.ref}') "
`
  if (t.source?.kind === 'file') return `[ -r '${t.source.ref}' ] && echo 'ok readable  ' || echo no-file
`
  return `${SHIM}command -v docker >/dev/null || { echo no-docker; exit; }
docker inspect --type container --format 'ok {{.State.Status}} {{.Config.WorkingDir}} ${LABEL}' ${t.container} 2>&1 | head -c 500
`
}

export type Cursor = Readonly<{ since: string; stoppedAt: string }>

// One connection per server. Each line is "<container> <what the reader takes>", "=" starts a measure,
// and "~" every 15 s says it is alive.
// When nobody reads any more, the failed "~" ends everything the script started on the server.
export function watchScript(targets: readonly Target[], cursors: Readonly<Record<string, Cursor>>, checks: readonly Check[] = [], sites: readonly Site[] = []): string {
  const followers = targets.map(t => t.source?.kind === 'service' ? `follow_unit ${t.container} '${t.source.ref}' &` : t.source?.kind === 'file' ? `follow_file ${t.container} '${t.source.ref}' &` : `follow ${t.container} '${cursors[idOf(t)]?.since ?? ''}' &`)
  return `{
trap '' PIPE
${SHIM}
# A service or a file has no time of its own on each line: each gets the time it is read. Read from now on.
stamp() { while IFS= read -r l; do printf '%s %s %s\\n' "$1" "$(date -u +%Y-%m-%dT%H:%M:%S.%NZ)" "$l"; done; }
# 服务跑的是哪个提交：从它的工作目录往上找 .git，只读 HEAD 和它指向的分支文件，不运行 git。读不到就空着。
commit_of() {
  d=$(systemctl show -p WorkingDirectory --value "$1" 2>/dev/null)
  case $d in /*) ;; *) return ;; esac
  while [ -n "$d" ] && [ ! -e "$d/.git" ]; do d=\${d%/*}; done
  g="$d/.git"
  [ -f "$g/HEAD" ] || return
  h=$(head -c 100 "$g/HEAD" 2>/dev/null)
  case $h in
    'ref: refs/heads/'*)
      r=\${h#ref: }
      case $r in *..*|*[!A-Za-z0-9._/-]*) return ;; esac
      if [ -f "$g/$r" ]; then head -c 40 "$g/$r"; else awk -v r="$r" '$2 == r { printf "%s", $1; exit }' "$g/packed-refs" 2>/dev/null; fi ;;
    *) printf '%s' "$h" | head -c 40 ;;
  esac
}
follow_unit() {
  n=$1 u=$2 was=''
  echo "$n @$(date -u +%Y-%m-%dT%H:%M:%S.%NZ) $(commit_of "$u")"
  journalctl -u "$u" -f -n 0 -o cat 2>&1 | stamp "$n" &
  while :; do
    a=$(systemctl show -p ActiveState --value "$u" 2>/dev/null)
    if [ "$a" != "$was" ]; then
      case $a in
        failed|inactive) [ -n "$was" ] && echo "$n !exited $(systemctl show -p ExecMainStatus --value "$u") false $(date -u +%Y-%m-%dT%H:%M:%S)" ;;
        active) [ -n "$was" ] && echo "$n @$(date -u +%Y-%m-%dT%H:%M:%S.%NZ) $(commit_of "$u")" ;;
      esac
      was=$a
    fi
    sleep 5
  done
}
follow_file() {
  echo "$1 @$(date -u +%Y-%m-%dT%H:%M:%S.%NZ) "
  tail -n 0 -F "$2" 2>/dev/null | stamp "$1"
}
follow() {
  n=$1 s=$2
  while :; do
    [ -n "$s" ] || s=$(date -u +%Y-%m-%dT%H:%M:%S.000000000Z)
    echo "$n @$s $(docker inspect --type container --format '${LABEL}' $n 2>/dev/null)"
    docker logs --follow --timestamps --since "$s" $n 2>&1 | sed -u "s/^/$n /"
    docker inspect --type container --format "$n !{{.State.Status}} {{.State.ExitCode}} {{.State.OOMKilled}} {{.State.FinishedAt}}" $n 2>/dev/null || echo "$n !gone"
    # Not .State.Running: that is true all through the wait before Docker restarts a container.
    until [ "$(docker inspect --type container --format '{{.State.Status}}' $n 2>/dev/null)" = running ]; do sleep 2; done
    e=$(docker inspect --type container --format '{{.State.FinishedAt}}' $n 2>/dev/null)
    case $e in 0001*|'') ;; *) s=$e ;; esac
  done
}
${followers.join('\n')}
${probeScript(checks)}
${certScript(sites)}
${SAMPLER}
while echo '~'; do sleep 15; done
kill 0
}
`
}
