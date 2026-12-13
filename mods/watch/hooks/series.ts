// 指标历史：每台服务器每 5 分钟一格，记 CPU 平均、CPU 最高、内存平均（整数百分比），保留 7 天，
// 存在 ~/.aiops-watch/metrics.json。只有负责监听的窗口写；别的窗口读文件画图。只给面板用，不发给 Claude。
//
// 格子按绝对时间对齐（第几个 5 分钟），Claude 没开、Mac 休眠的那段是空格（null），画出来是断开的，不会连成假曲线。
// 正在进行的那一格只在内存里累计，满了才落盘、才出现在图上：图只在整 5 分钟时变一次，中间的重绘都是同一张图，不闪。

export const BUCKET_MS = 5 * 60_000
export const KEEP_BUCKETS = 7 * 24 * 12

// `from`：第一格是第几个 5 分钟（时间 / BUCKET_MS）。三个数组一样长，空格是 null。
export type Series = Readonly<{ from: number; cpu: readonly (number | null)[]; peak: readonly (number | null)[]; memory: readonly (number | null)[] }>
type Open = { at: number; cpuSum: number; cpuN: number; peak: number | null; memorySum: number; memoryN: number }

const isCell = (x: unknown) => x === null || (typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 100)
const lastOf = (s: Series) => s.from + s.cpu.length - 1

/** 读 metrics.json：格式不对的那台丢掉，超过 7 天没新数据的那台也丢掉（服务器早就不看了）。 */
export function readSeries(text: string | null, now: number): Record<string, Series> {
  try {
    const raw = JSON.parse(text ?? '{}') as Record<string, Partial<Series>>
    const out: Record<string, Series> = {}
    for (const [host, s] of Object.entries(raw)) {
      const { from, cpu, peak, memory } = s ?? {}
      if (!Number.isSafeInteger(from) || ![cpu, peak, memory].every(a => Array.isArray(a) && a.length === cpu!.length && a.length <= KEEP_BUCKETS && a.every(isCell))) continue
      const series = { from: from!, cpu: cpu!, peak: peak!, memory: memory! }
      if (Math.floor(now / BUCKET_MS) - lastOf(series) < KEEP_BUCKETS) out[host] = series
    }
    return out
  } catch {
    return {}
  }
}

/**
 * 历史本身。`add` 每来一次采样调用一次；返回 true 表示刚满了一格，该存盘了。
 * 时间倒退（换了时钟、读到旧采样）的那次直接忽略，不会把格子写乱。
 */
export function createSeries(saved: Record<string, Series>) {
  const all: Record<string, Series> = { ...saved }
  const open = new Map<string, Open>()

  function close(host: string, o: Open) {
    const at = Math.floor(o.at / BUCKET_MS)
    const was = all[host]
    if (was && at <= lastOf(was)) return
    // 和上次隔了 7 天以上：以前的全都过期了，从这一格重新开始。
    const s = was && at - lastOf(was) < KEEP_BUCKETS ? was : { from: at, cpu: [], peak: [], memory: [] }
    const gap = Array<null>(Math.max(0, at - (s.from + s.cpu.length))).fill(null)
    const cpu = o.cpuN > 0 ? Math.round(o.cpuSum / o.cpuN) : null
    const memory = o.memoryN > 0 ? Math.round(o.memorySum / o.memoryN) : null
    const cut = (a: readonly (number | null)[], x: number | null) => [...a, ...gap, x].slice(-KEEP_BUCKETS)
    const length = s.cpu.length + gap.length + 1
    all[host] = { from: s.from + Math.max(0, length - KEEP_BUCKETS), cpu: cut(s.cpu, cpu), peak: cut(s.peak, o.peak === null ? null : Math.round(o.peak)), memory: cut(s.memory, memory) }
  }

  return {
    add(host: string, at: number, cpu: number | null, memory: number): boolean {
      const o = open.get(host)
      if (o && at < o.at) return false
      const isNew = !o || Math.floor(at / BUCKET_MS) !== Math.floor(o.at / BUCKET_MS)
      if (o && isNew) close(host, o)
      const now = isNew ? { at, cpuSum: 0, cpuN: 0, peak: null, memorySum: 0, memoryN: 0 } : o!
      now.at = at
      if (cpu !== null) Object.assign(now, { cpuSum: now.cpuSum + cpu, cpuN: now.cpuN + 1, peak: Math.max(now.peak ?? 0, cpu) })
      Object.assign(now, { memorySum: now.memorySum + memory, memoryN: now.memoryN + 1 })
      open.set(host, now)
      return !!o && isNew
    },
    all: (): Readonly<Record<string, Series>> => all,
    text: () => JSON.stringify(all),
  }
}

export type Range = '6h' | '24h' | '7d'
// 每个范围多少格，以及几格并成图上的一个点（7 天并成半小时一个点，免得一张小图里挤 2000 个点）。
export const RANGES: Readonly<Record<Range, { buckets: number; group: number }>> = { '6h': { buckets: 72, group: 1 }, '24h': { buckets: 288, group: 1 }, '7d': { buckets: KEEP_BUCKETS, group: 6 } }

export type Slot = Readonly<{ at: number; cpu: number | null; peak: number | null; memory: number | null }>

/**
 * 画图用的一段：截止到上一个整 5 分钟（正在进行的那格不算），按范围取格、按 group 合并。
 * 合并时平均值取平均、最高值取最高；一格数据都没有就是 null。
 */
export function windowOf(s: Series | undefined, range: Range, now: number): { from: number; to: number; slots: Slot[] } {
  const { buckets, group } = RANGES[range]
  const end = Math.floor(now / BUCKET_MS)
  const start = end - buckets
  const cell = (a: readonly (number | null)[] | undefined, b: number) => (s && a && b >= s.from && b - s.from < a.length ? a[b - s.from]! : null)
  const slots = Array.from({ length: buckets / group }, (_, n) => {
    const at = start + n * group
    const pick = (a: readonly (number | null)[] | undefined) => Array.from({ length: group }, (_, k) => cell(a, at + k)).filter((x): x is number => x !== null)
    const mean = (xs: number[]) => (xs.length > 0 ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null)
    const peaks = pick(s?.peak)
    return { at: at * BUCKET_MS, cpu: mean(pick(s?.cpu)), peak: peaks.length > 0 ? Math.max(...peaks) : null, memory: mean(pick(s?.memory)) }
  })
  return { from: start * BUCKET_MS, to: end * BUCKET_MS, slots }
}
