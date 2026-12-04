import { SAMPLER } from './metrics'

// What to watch. One file in the person's home, never in a project: a cloned repository cannot add a server.
export type Target = Readonly<{ host: string; container: string; repo: string; root: string; test: string }>
// `hosts` are servers to look at, `resting` those left alone for now; a target is a container there whose errors are also fixed.
// `isQuiet`: no notifications.
export type Config = Readonly<{ isPaused: boolean; isQuiet: boolean; model: string; hosts: readonly string[]; resting: readonly string[]; targets: readonly Target[] }>

export const USAGE = '/scout add <服务器> <容器> <代码目录> [root=/app] [-- 测试命令]'

const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/
const PATH = /^\/[^\0\n]{1,400}$/
export const ROOT = /^\/[A-Za-z0-9_./-]{1,200}$/
const EMPTY: Config = { isPaused: false, isQuiet: false, model: 'sonnet', hosts: [], resting: [], targets: [] }

export const idOf = (t: Pick<Target, 'host' | 'container'>) => `${t.host}/${t.container}`

function toTarget(x: unknown): Target | null {
  const { host, container, repo, root, test = '' } = (x ?? {}) as Record<string, unknown>
  if (typeof host !== 'string' || !NAME.test(host) || typeof container !== 'string' || !NAME.test(container)) return null
  if (typeof repo !== 'string' || !PATH.test(repo) || typeof root !== 'string' || !ROOT.test(root)) return null
  if (typeof test !== 'string' || test.length > 300 || test.includes('\n')) return null
  return { host, container, repo, root: root.replace(/\/+$/, ''), test }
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
    return { isPaused: raw.isPaused === true, isQuiet: raw.isQuiet === true, model, hosts: [...new Set(hosts as string[])], resting: [...new Set(resting as string[])], targets: targets as Target[] }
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
  const root = words.find(w => w.startsWith('root='))?.slice(5) ?? ''
  const [host = '', container = '', folder = '', ...extra] = words.filter(w => !w.startsWith('root='))
  if (extra.length > 0) return null
  const repo = folder.replace(/^~(?=\/|$)/, home).replace(/(.)\/+$/, '$1')
  const target = toTarget({ host, container, repo, root: root || '/x', test: rest.join(' -- ').trim() })
  return target && { ...target, root: root && target.root }
}

const SSH = ['ssh', '-T', ...['BatchMode=yes', 'StrictHostKeyChecking=yes', 'ClearAllForwardings=yes', 'Compression=yes',
  'ConnectTimeout=10', 'ServerAliveInterval=30', 'ServerAliveCountMax=3'].flatMap(o => ['-o', o])]
// The script goes in on stdin, so no login shell ever parses it.
export const sshArgv = (host: string) => [...SSH, host, 'sh -s']

const LABEL = '{{index .Config.Labels "org.opencontainers.image.revision"}}'

export const checkScript = (container: string) => `command -v docker >/dev/null || { echo no-docker; exit; }
docker inspect --type container --format 'ok {{.State.Status}} {{.Config.WorkingDir}} ${LABEL}' ${container} 2>&1 | head -c 500
`

export type Cursor = Readonly<{ since: string; stoppedAt: string }>

// One connection per server. Each line is "<container> <what the reader takes>", "=" starts a measure,
// and "~" every 15 s says it is alive.
// When nobody reads any more, the failed "~" ends everything the script started on the server.
export function watchScript(targets: readonly Target[], cursors: Readonly<Record<string, Cursor>>): string {
  const followers = targets.map(t => `follow ${t.container} '${cursors[idOf(t)]?.since ?? ''}' &`)
  return `{
trap '' PIPE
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
${SAMPLER}
while echo '~'; do sleep 15; done
kill 0
}
`
}
