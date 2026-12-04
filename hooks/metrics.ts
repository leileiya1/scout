// How a server and its containers are doing: numbers and names for the panel only. None of it goes to Claude.
export type Container = Readonly<{
  name: string
  image: string
  isRunning: boolean
  isUnhealthy: boolean
  // Docker's own words: "Up 3 weeks", "Exited (137) 2 days ago".
  status: string
  // Docker's short id: a new one under the same name is a container made anew, as a release does.
  id: string
  // Docker's number: 100 is one core kept busy; null until measured.
  cpu: number | null
  // The measure before, for a bar to start from.
  was: number
  memory: string
}>
export type Stats = Readonly<{
  cores: number
  // 0 to 100 each; cpu is null until there are two readings to compare.
  cpu: number | null
  memory: number
  disk: number
  memoryText: string
  diskText: string
  memoryLeft: string
  diskLeft: string
  // KiB
  diskUsed: number
  diskTotal: number
  cpuTrend: readonly number[]
  memoryTrend: readonly number[]
  containers: readonly Container[]
}>

export const SAMPLE_SECONDS = 15
export const KEEP = 24
const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,100}$/
const MAX_CONTAINERS = 500

// Every line is written by itself, so it never lands in the middle of a log line from the same connection.
export const SAMPLER = `sample() {
  while :; do
    echo "=h $(head -n 1 /proc/stat | tr -s ' ' ',') $(nproc) $(awk '/^MemTotal|^MemAvailable/{printf "%s ",$2}' /proc/meminfo)$(df -Pk / | awk 'NR==2{print $2,$3}')"
    docker ps -a --format '{{.Names}}|{{.State}}|{{.Status}}|{{.Image}}|{{.ID}}' 2>/dev/null | sed -u 's/^/=p /'
    docker stats --no-stream --format '{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}' 2>/dev/null | sed -u 's/^/=s /'
    echo '=e'
    sleep ${SAMPLE_SECONDS}
  done
}
sample &`

const tidy = (s = '') => s.replace(/[^\x20-\x7e]/g, '').trim().slice(0, 120)
// In whole GB, from KiB: "19 / 62 GB".
const share = (part: number, whole: number) => `${Math.round(part / 1048576)} / ${Math.round(whole / 1048576)} GB`
const percent = (part: number, whole: number) => (whole > 0 ? Math.min(100, Math.max(0, (part / whole) * 100)) : 0)

// Docker says "540.1MiB / 1GiB": what is used, in the units people read.
function used(text = ''): string {
  const m = /^([\d.]+)\s*([KMGT]?)i?B/.exec(text)
  if (!m) return ''
  const [n, unit] = [Number(m[1]), m[2]!]
  return unit === 'G' || unit === 'T' ? `${n.toFixed(1)} ${unit}B` : unit === 'M' ? `${Math.round(n)} MB` : '1 MB'
}

// Collects one sample's lines; the sample counts only once its end has come.
export function createSampler() {
  let host: { busy: number; total: number; cores: number; memory: number; memoryFree: number; disk: number; diskUsed: number } | null = null
  let last: { busy: number; total: number } | null = null
  let boxes = new Map<string, Container>()
  let before = new Map<string, Container>()
  let cpuTrend: number[] = []
  let memoryTrend: number[] = []
  let stats: Stats | null = null
  return {
    stats: () => stats,
    // True when a whole sample has come in.
    read(line: string): boolean {
      const [kind, rest] = [line.slice(0, 3), line.slice(3)]
      if (kind === '=h ') {
        if (boxes.size > 0) before = boxes
        boxes = new Map()
        host = null
        const [ticks = '', ...numbers] = rest.trim().split(/\s+/)
        const t = ticks.split(',').slice(1).map(Number)
        const [cores = 0, memory = 0, memoryFree = 0, disk = 0, diskUsed = 0] = numbers.map(Number)
        if (t.length < 8 || [...t, cores, memory, memoryFree, disk, diskUsed].some(n => !Number.isFinite(n) || n < 0) || cores < 1) return false
        // user nice system idle iowait irq softirq steal; guest time is in user already
        const total = t.slice(0, 8).reduce((a, b) => a + b, 0)
        host = { busy: total - t[3]! - t[4]!, total, cores, memory, memoryFree, disk, diskUsed }
        return false
      }
      if (kind === '=p ' && host && boxes.size < MAX_CONTAINERS) {
        const [names = '', state = '', status = '', image = '', id = ''] = rest.split('|')
        const name = names.split(',')[0]!
        if (NAME.test(name)) boxes.set(name, { name, image: tidy(image), isRunning: state === 'running', isUnhealthy: status.includes('(unhealthy)') || state === 'restarting', status: tidy(status), id: /^[0-9a-f]{12,64}$/.test(id) ? id : '', cpu: null, was: before.get(name)?.cpu ?? 0, memory: '' })
        return false
      }
      if (kind === '=s ' && host) {
        const [name = '', cpu = '', memory] = rest.split('|')
        const box = boxes.get(name)
        const n = Number.parseFloat(cpu)
        if (box) boxes.set(name, { ...box, cpu: Number.isFinite(n) ? n : null, memory: used(memory) })
        return false
      }
      if (line !== '=e' || !host) return false
      const cpu = last && host.total > last.total ? percent(host.busy - last.busy, host.total - last.total) : null
      last = host
      const memory = percent(host.memory - host.memoryFree, host.memory)
      if (cpu !== null) cpuTrend = [...cpuTrend, cpu].slice(-KEEP)
      memoryTrend = [...memoryTrend, memory].slice(-KEEP)
      stats = {
        cores: host.cores, cpu, memory, disk: percent(host.diskUsed, host.disk), cpuTrend, memoryTrend,
        memoryText: share(host.memory - host.memoryFree, host.memory), diskText: share(host.diskUsed, host.disk),
        diskUsed: host.diskUsed, diskTotal: host.disk,
        memoryLeft: `${Math.round(host.memoryFree / 1048576)} GB`, diskLeft: `${Math.round((host.disk - host.diskUsed) / 1048576)} GB`,
        // Not by what they use: the rows would change places with every measure.
        containers: [...boxes.values()].sort((a, b) => Number(b.isRunning) - Number(a.isRunning) || Number(b.isUnhealthy) - Number(a.isUnhealthy) || (a.name < b.name ? -1 : 1)),
      }
      return true
    },
  }
}

// --- the servers this Mac already knows ---

export type Known = Readonly<{ name: string; names: readonly string[]; address: string }>
const ALIAS = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/
// Places for code, not servers to watch.
const FORGE = /(^|\.)(github|gitlab|bitbucket|gitee|codeberg)\.(com|org)$|^ssh\.dev\.azure\.com$/

// Names and addresses only. One machine listed under two names is one entry, under the name written last.
export function knownServers(config: string): Known[] {
  const found = new Map<string, Known>()
  let names: string[] = []
  let address = ''
  const close = () => {
    const name = names.findLast(n => ALIAS.test(n))
    const at = address || name || ''
    if (name && !FORGE.test(at)) found.set(at, { name, names: [...(found.get(at)?.names ?? []), ...names.filter(n => ALIAS.test(n))], address: at })
    names = []
    address = ''
  }
  for (const line of config.split('\n')) {
    const m = /^\s*(\w+)(?:\s+|\s*=\s*)(.+?)\s*$/.exec(line)
    if (!m || line.trimStart().startsWith('#')) continue
    const key = m[1]!.toLowerCase()
    if (key === 'host' || key === 'match') {
      close()
      if (key === 'host') names = m[2]!.replaceAll('"', '').split(/\s+/)
    } else if (key === 'hostname' && address === '') address = m[2]!.replaceAll('"', '')
  }
  close()
  return [...found.values()]
}
