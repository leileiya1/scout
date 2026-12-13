// 日志搜索：在选中的服务器上，按字面在最近一段时间的容器、服务、日志文件里找一个词，最新的在前，每条带前后两行。
//
// 安全边界：
// - 只读。每台服务器一条 ssh，跑下面这段固定脚本；搜索词只作为单引号里的字面量交给 `grep -F -e`，
//   不会变成命令、正则或选项。换行和其他控制字符直接拒收。
// - 容器名来自服务器（不可信），先用 NAME 校验；服务名、文件路径来自本机配置，再用 UNIT / LOG 校验一遍。
// - 结果只放在内存里给面板看：不写文件、不进审计、不发给 Claude；密码、Token、私钥、Cookie（D3）显示前先挡掉。
// - 读多少有上限：每台至多 20 个来源；每个来源 15 秒，整台 20 秒后不再开始新的来源；每个来源只留最后 150 行，
//   每行至多 600 字节，整台输出至多 600 KB；全部结果至多 100 条。
import type { EngineInterface } from 'claude-code'
import { hideKeys } from './ask'
import { parse, type LogLine } from './logs'
import { LOG, sshArgv, UNIT, type Source } from './targets'
import { t } from './i18n'

export type SearchRange = '15m' | '1h' | '24h'
export const SEARCH_RANGES: readonly SearchRange[] = ['15m', '1h', '24h']
// 在哪找：一台服务器上的一个容器，或配置里的服务、日志文件。
export type Place = Readonly<{ host: string; name: string; source?: Source }>
// 一条结果：命中的那行和它前后各至多两行。
export type Hit = Readonly<{ key: string; host: string; name: string; line: LogLine; before: readonly LogLine[]; after: readonly LogLine[] }>
// `host` 为 '' 时搜全部服务器。`waiting` 还没回来的服务器；`lost` 连不上的；`unread` 读不到日志的“服务器/来源”；
// `late` 到时间没搜完的服务器；`isCut` 结果太多，只留了最近的。`opened` 展开前后几行的那条。
export type Search = Readonly<{
  query: string
  range: SearchRange
  host: string
  state: 'idle' | 'searching' | 'done'
  hits: readonly Hit[]
  shown: number
  waiting: readonly string[]
  lost: readonly string[]
  unread: readonly string[]
  late: readonly string[]
  isCut: boolean
  opened: string
  problem: string
}>

const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,100}$/
const MOST_PLACES = 20
const LINES = 150
const MOST_HITS = 100
export const SEARCH_STEP = 20
// 时间范围在 docker logs 和 journalctl 里各自的写法；日志文件没有统一的时间格式，只搜最后 2 万行。
const SINCE: Readonly<Record<SearchRange, readonly [string, string]>> = { '15m': ['15m', '-15min'], '1h': ['1h', '-1h'], '24h': ['24h', '-24h'] }

const EMPTY: Search = { query: '', range: '1h', host: '', state: 'idle', hits: [], shown: SEARCH_STEP, waiting: [], lost: [], unread: [], late: [], isCut: false, opened: '', problem: '' }
let now: Search = EMPTY
let runs = 0

export const searchOf = () => now

/** 搜索词：去掉首尾空白后 2–100 个字，不含换行和其他控制字符。 */
export const isQuery = (q: string) => q.length >= 2 && q.length <= 100 && !/[\x00-\x1f\x7f]/.test(q)

// 单引号里什么都不展开；单引号本身写成 '\''。
const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

const isPlace = (p: Place) => NAME.test(p.host) && NAME.test(p.name) && (!p.source || (p.source.kind === 'service' ? UNIT.test(p.source.ref) : LOG.test(p.source.ref) && !p.source.ref.split('/').includes('..')))

/**
 * 一台服务器上的搜索脚本。输出的行：`<来源> <grep -n -C 的一行>`（`N:` 是命中，`N-` 是前后文，`--` 是分隔）；
 * `=x <来源>` 读不到；`=l` 到时间了，后面的来源没搜。容器先用 `--tail 0` 试一下读不读得到，免得把“没权限”当成“没找到”。
 */
export function searchScript(places: readonly Place[], query: string, range: SearchRange): string {
  const [docker, journal] = SINCE[range]
  const one = (p: Place) => p.source?.kind === 'service'
    ? `$T journalctl -u '${p.source.ref}' --since=${journal} -o short-iso-precise --utc --no-pager 2>&1 | sed -E 's/^([^ ]+) [^ ]+ [^:]+: /\\1 /' | look ${p.name}`
    : p.source?.kind === 'file'
      ? `if [ -r '${p.source.ref}' ]; then $T tail -n 20000 '${p.source.ref}' | look ${p.name}; else echo "=x ${p.name}"; fi`
      : `if $D logs --tail 0 ${p.name} >/dev/null 2>&1; then $T $D logs --since ${docker} --timestamps ${p.name} 2>&1 | look ${p.name}; else echo "=x ${p.name}"; fi`
  return [
    `Q=${quote(query)}`,
    't0=$(date +%s)',
    "T=; command -v timeout >/dev/null 2>&1 && T='timeout 15'",
    'D=docker; command -v docker >/dev/null 2>&1 || D=podman',
    'over() { [ $(( $(date +%s) - t0 )) -ge 20 ] && { echo "=l"; exit 0; }; }',
    `look() { grep -n -F -i -C 2 -e "$Q" | tail -n ${LINES} | cut -c1-600 | sed "s/^/$1 /"; }`,
    '{',
    ...places.map(p => `over\n${one(p)}`),
    '} | head -c 600000',
  ].join('\n') + '\n'
}

// 搜索词前后若不是这些字符，它就是独立的一段（一个请求 ID、一个订单号），而不是某段更长的字符串里的一截。
// `=` 不算：`trace=<ID>` 里的 ID 是独立的；`/`、`+` 算，它们在 base64 秘密的中间。
const WORD = /[A-Za-z0-9_+\/-]/

/** 把独立出现的搜索词换成记号 \u0001n\u0002，原文存进 kept。大小写转换改变长度时（少数 Unicode 字符）不换。 */
function mark(text: string, query: string, kept: string[]): string {
  const [lower, q] = [text.toLowerCase(), query.toLowerCase()]
  if (lower.length !== text.length) return text
  let [out, at] = ['', 0]
  for (let i = lower.indexOf(q); i >= 0; i = lower.indexOf(q, i + q.length)) {
    if (WORD.test(text[i - 1] ?? ' ') || WORD.test(text[i + q.length] ?? ' ')) continue
    out += `${text.slice(at, i)}\u0001${kept.length}\u0002`
    kept.push(text.slice(i, i + q.length))
    at = i + q.length
  }
  return out + text.slice(at)
}

/**
 * 一组相邻的行：先按日志页的规则整理（时间、去控制字符、报错着色），再挡掉秘密。
 * 搜索词若是独立的一段，先换成记号再挡、挡完换回：那是本人刚打的字，32 位的 trace ID 不该被当成秘密挡掉；
 * 它若只是一段更长的秘密里的一截就不换，整段照样挡掉，免得一个短词把秘密切碎漏出来。
 */
function show(raws: readonly string[], query: string): LogLine[] {
  const lines = raws.map(raw => parse(raw)[0] ?? { at: '', text: '', level: null })
  const kept: string[] = []
  const { lines: safe } = hideKeys(lines.map(l => mark(l.text, query, kept)))
  return lines.map((l, n) => ({ ...l, text: safe[n]!.replace(/\u0001(\d+)\u0002/g, (_, i: string) => kept[Number(i)] ?? '') }))
}

/** 读一台服务器的输出。只认上面说的几种行，别的一概不认。 */
export function readHits(host: string, out: string, query: string): { hits: Hit[]; unread: string[]; isLate: boolean; isCut: boolean } {
  const rows = new Map<string, Map<number, { isHit: boolean; raw: string }>>()
  const counts = new Map<string, number>()
  const unread: string[] = []
  let isLate = false
  for (const row of out.split('\n')) {
    if (row === '=l') isLate = true
    const x = /^=x ([A-Za-z0-9][A-Za-z0-9_.-]{0,100})$/.exec(row)
    if (x) unread.push(x[1]!)
    const m = /^([A-Za-z0-9][A-Za-z0-9_.-]{0,100}) (?:--|(\d{1,9})([:-])(.*))$/.exec(row)
    if (!m) continue
    counts.set(m[1]!, (counts.get(m[1]!) ?? 0) + 1)
    if (!m[2]) continue
    const of = rows.get(m[1]!) ?? new Map<number, { isHit: boolean; raw: string }>()
    of.set(Number(m[2]), { isHit: m[3] === ':', raw: m[4]! })
    rows.set(m[1]!, of)
  }
  const hits: Hit[] = []
  for (const [name, of] of rows) {
    for (const [n, l] of of) {
      if (!l.isHit) continue
      const near = (ns: readonly number[]) => ns.flatMap(k => (of.has(k) ? [of.get(k)!.raw] : []))
      const [before, after] = [near([n - 2, n - 1]), near([n + 1, n + 2])]
      const lines = show([...before, l.raw, ...after], query)
      hits.push({ key: `${host}/${name}/${n}`, host, name, line: lines[before.length]!, before: lines.slice(0, before.length), after: lines.slice(before.length + 1) })
    }
  }
  return { hits, unread, isLate, isCut: [...counts.values()].some(c => c >= LINES) }
}

// 最新的在前；没有时间的（日志文件）排在最后，彼此保持原来的顺序。
const timeOf = (h: Hit) => (h.line.at ? Date.parse(h.line.at) || 0 : 0)
const newestFirst = (hits: readonly Hit[]) => [...hits].sort((a, b) => timeOf(b) - timeOf(a))

function put($: EngineInterface, next: Search) {
  now = next
  $.ui.invalidate('ui.render')
}

/** 开始一次搜索；上一次还没回来的结果作废。每台服务器回来就重画一次。 */
export async function runSearch($: EngineInterface, text: string, places: readonly Place[]) {
  const query = text.trim()
  const id = ++runs
  const quiet = { hits: [], waiting: [], lost: [], unread: [], late: [], isCut: false, opened: '', shown: SEARCH_STEP }
  if (!isQuery(query)) return put($, { ...now, ...quiet, query, state: 'idle', problem: t('搜索词要 2 到 100 个字，不能换行', 'Search for 2 to 100 characters on one line') })
  const chosen = places.filter(p => isPlace(p) && (!now.host || p.host === now.host))
  const hosts = [...new Set(chosen.map(p => p.host))]
  if (hosts.length === 0) return put($, { ...now, ...quiet, query, state: 'idle', problem: t('这里还没有能搜的容器', 'Nothing here to search yet') })
  put($, { ...now, ...quiet, query, state: 'searching', waiting: hosts, problem: '' })
  await Promise.all(hosts.map(async host => {
    const script = searchScript(chosen.filter(p => p.host === host).slice(0, MOST_PLACES), query, now.range)
    const got = await $.process.run(sshArgv(host), { stdin: script, timeoutMs: 45_000 }).catch(() => null)
    if (id !== runs) return
    const isLost = !got || got.exitCode === 255
    const r = isLost ? { hits: [], unread: [], isLate: false, isCut: false } : readHits(host, got.stdout, query)
    const all = newestFirst([...now.hits, ...r.hits])
    const waiting = now.waiting.filter(h => h !== host)
    put($, {
      ...now,
      hits: all.slice(0, MOST_HITS),
      waiting,
      state: waiting.length > 0 ? 'searching' : 'done',
      lost: isLost ? [...now.lost, host] : now.lost,
      unread: [...now.unread, ...r.unread.map(name => `${host}/${name}`)],
      late: r.isLate ? [...now.late, host] : now.late,
      isCut: now.isCut || r.isCut || all.length > MOST_HITS,
    })
  }))
}

export function changeSearch(change: Partial<Pick<Search, 'range' | 'host' | 'opened' | 'shown'>>) {
  now = { ...now, ...change }
}

/** 清掉结果和搜索词（范围、服务器的选择留着）；还在路上的结果回来也不要了。 */
export function clearSearch() {
  runs++
  now = { ...EMPTY, range: now.range, host: now.host }
}
