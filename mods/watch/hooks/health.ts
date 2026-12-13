// 服务存活探测：在服务器上定时请求人写好的健康检查地址，记下状态码和耗时，判断“没有响应”“变慢”“恢复”。
//
// 设计约束：
// - 地址只能由人写进 config.json（/scout health 命令或面板输入框），模型碰不到，也不会被拿去请求别的地方。
// - 请求从服务器本机发出（复用监听那条 ssh 连接），所以只在 127.0.0.1 上开放、外面访问不到的端口也能查。
// - 地址只允许 http/https 和一小撮安全字符（没有引号、空格、反斜杠），放进单引号里交给 curl，不会被 shell 解释。
// - 地址、状态码、耗时只给面板、动态和通知，不发给 Claude。
import { t } from './i18n'

export type Check = Readonly<{ host: string; name: string; url: string }>
// `waiting`：还没有结论（刚开始、只失败过一次、或服务器没连上）；`nocurl`：服务器上没有 curl，查不了。
export type HealthState = 'waiting' | 'up' | 'slow' | 'down' | 'nocurl'
// 一个检查此刻的样子。`since` 是进入这个状态的时间；`ms` 是最近一次成功的耗时。
export type Health = Readonly<{ name: string; url: string; state: HealthState; code: number | null; ms: number | null; why: string; since: number }>

export const CHECK_SECONDS = 30
export const MOST_CHECKS = 10
export const SLOW_MS = 2_000
const TIMEOUT_SECONDS = 10
// 连续失败 2 次（约 1 分钟）才算没有响应：一次超时可能只是网络抖了一下。
const DOWN_AFTER = 2
// 连续 3 次都超过 SLOW_MS 才算变慢。
const SLOW_AFTER = 3

const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/
const URL = /^https?:\/\/(?:[A-Za-z0-9][A-Za-z0-9-]{0,62}(?:\.[A-Za-z0-9][A-Za-z0-9-]{0,62})*|\[[0-9A-Fa-f:.]{2,45}\])(?::(\d{1,5}))?(?:\/[A-Za-z0-9._~%/?=&:@+,!*;-]*)?$/

/** 地址能不能用：只认 http/https，端口在 1–65535，总长不超过 300，字符都在白名单里。 */
export function isUrl(url: string): boolean {
  const m = URL.exec(url)
  if (!m || url.length > 300) return false
  return m[1] === undefined || (Number(m[1]) >= 1 && Number(m[1]) <= 65535)
}

/** 没给名字时从地址起一个：本机地址用端口（port-8080），否则用域名第一段。 */
export function nameFor(url: string): string {
  const [, where = '', port] = /^https?:\/\/(\[[^\]]+\]|[^/:]+)(?::(\d+))?/.exec(url) ?? []
  const isLocal = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(where)
  const name = isLocal ? (port ? `port-${port}` : 'local') : where.replace(/[[\]]/g, '').split('.')[0]!.replace(/[^A-Za-z0-9_-]/g, '-')
  return NAME.test(name) ? name : 'check'
}

const toCheck = (x: unknown): Check | null => {
  const { host, name, url } = (x ?? {}) as Record<string, unknown>
  return typeof host === 'string' && NAME.test(host) && typeof name === 'string' && NAME.test(name) && typeof url === 'string' && isUrl(url) ? { host, name, url } : null
}

/** 读配置里的 `checks`：不合格的条目直接丢掉，同一台同名的只留第一个，每台最多 MOST_CHECKS 个。 */
export function readChecks(raw: unknown): Check[] {
  const out: Check[] = []
  for (const c of (Array.isArray(raw) ? raw : []).map(toCheck)) {
    if (!c || out.some(o => o.host === c.host && o.name === c.name) || out.filter(o => o.host === c.host).length >= MOST_CHECKS) continue
    out.push(c)
  }
  return out
}

/** "<服务器> <地址> [name=名字]"，写法不对时为 null。 */
export function parseCheck(args: string): Check | null {
  const words = args.trim().split(/\s+/)
  const named = words.find(w => w.startsWith('name='))?.slice(5)
  const [host = '', url = '', ...extra] = words.filter(w => !w.startsWith('name='))
  if (extra.length > 0) return null
  return toCheck({ host, url, name: named ?? nameFor(url) })
}

export const usageOfHealth = () => t('/scout health <服务器> <地址> [name=名字]，例如 /scout health web-1 http://127.0.0.1:8080/health；删除用 /scout health remove <服务器> <名字>', '/scout health <server> <url> [name=name], e.g. /scout health web-1 http://127.0.0.1:8080/health; to remove, /scout health remove <server> <name>')

// 一次请求，结果存进 $r；之后写一行 "=c <名字> <curl 退出码> <状态码> <秒数>"。失败时 curl 照样写出 "000 <秒数>"。
// `quoted` 是已经加好引号的地址：脚本里的变量用双引号，写死的地址用单引号。
const curl = (quoted: string) => `r=$(curl -sS -o /dev/null --max-time ${TIMEOUT_SECONDS} --connect-timeout 5 -w '%{http_code} %{time_total}' ${quoted} 2>/dev/null)`

/** 并进监听脚本的部分：每个检查一个后台循环，每 CHECK_SECONDS 秒请求一次。调用前地址和名字都已校验过。 */
export function probeScript(checks: readonly Check[]): string {
  if (checks.length === 0) return ''
  return `probe() {
  command -v curl >/dev/null 2>&1 || { echo "=c $1 nocurl"; return; }
  while :; do
    ${curl('"$2"')}
    echo "=c $1 $? $r"
    sleep ${CHECK_SECONDS}
  done
}
${checks.map(c => `probe ${c.name} '${c.url}' &`).join('\n')}`
}

/** 添加时先试一次，好当场告诉人现在通不通。 */
export const tryScript = (c: Check) => `command -v curl >/dev/null 2>&1 || { echo "=c ${c.name} nocurl"; exit; }
${curl(`'${c.url}'`)}
echo "=c ${c.name} $? $r"
`

type Result = Readonly<{ name: string; isNoCurl: boolean; ok: boolean; code: number | null; ms: number | null; why: string }>

// curl 的退出码换成人话。
const WHY: Record<string, () => string> = {
  6: () => t('找不到这个地址', 'address not found'),
  7: () => t('连接被拒绝', 'connection refused'),
  28: () => t(`${TIMEOUT_SECONDS} 秒没响应`, `no answer in ${TIMEOUT_SECONDS} s`),
  35: () => t('HTTPS 握手失败', 'HTTPS handshake failed'),
  51: () => t('证书不受信任', 'certificate not trusted'),
  52: () => t('没有返回任何内容', 'empty reply'),
  56: () => t('连接中途断了', 'connection broke off'),
  58: () => t('证书有问题', 'certificate problem'),
  60: () => t('证书不受信任', 'certificate not trusted'),
}

/** 解析一行探测结果；不是这种行时为 null。 */
export function readProbe(line: string): Result | null {
  const m = /^=c (\S+) (?:(nocurl)|(\d{1,3})(?: (\d{3}) ([\d.]+))?)\s*$/.exec(line)
  if (!m) return null
  const [, name = '', noCurl, exit, code, seconds] = m
  if (noCurl) return { name, isNoCurl: true, ok: false, code: null, ms: null, why: t('服务器上没有 curl，查不了', 'no curl on the server') }
  const status = code ? Number(code) : null
  const ms = seconds ? Math.round(Number(seconds) * 1000) : null
  if (exit !== '0') return { name, isNoCurl: false, ok: false, code: status, ms, why: WHY[exit!]?.() ?? t(`请求失败（curl ${exit}）`, `request failed (curl ${exit})`) }
  const ok = status !== null && status >= 200 && status < 400
  return { name, isNoCurl: false, ok, code: status, ms, why: ok ? '' : t(`返回 ${status ?? '?'}`, `answered ${status ?? '?'}`) }
}

/** 一句话说出一次试探的结果，给 /scout health 添加时用。 */
export const sayTry = (r: Result | null) => !r ? t('没试成，服务器没回话', 'could not try: the server did not answer')
  : r.isNoCurl || !r.ok ? r.why : t(`现在返回 ${r.code}，${r.ms} ms`, `answering ${r.code} now, in ${r.ms} ms`)

/**
 * 一台服务器上各个检查的状态。连续失败 DOWN_AFTER 次才算没有响应，连续 SLOW_AFTER 次慢才算变慢，
 * 成功一次就算恢复（哪怕这次还是慢：先报恢复，慢的话再攒 3 次）。
 */
export function createHealth(checks: readonly Check[]) {
  type Kept = { state: HealthState; code: number | null; ms: number | null; why: string; since: number; fails: number; slows: number }
  const kept = new Map<string, Kept>(checks.map(c => [c.name, { state: 'waiting', code: null, ms: null, why: '', since: 0, fails: 0, slows: 0 }]))
  return {
    /** 读一行，认得就返回 true（不管状态变没变），不认得返回 false。 */
    read(line: string, now: number): boolean {
      const r = readProbe(line)
      const k = r && kept.get(r.name)
      if (!r || !k) return !!r
      const was = k.state
      if (r.isNoCurl) Object.assign(k, { state: 'nocurl', why: r.why })
      else if (r.ok) {
        k.fails = 0
        k.slows = r.ms !== null && r.ms >= SLOW_MS ? k.slows + 1 : 0
        Object.assign(k, { state: k.slows >= SLOW_AFTER ? 'slow' : 'up', code: r.code, ms: r.ms, why: '' })
      } else {
        k.slows = 0
        // 只失败一次时什么都不改：上次成功的状态码和耗时照旧显示，免得一次抖动就把面板刷成错误。
        if (++k.fails >= DOWN_AFTER) Object.assign(k, { state: 'down', code: r.code, why: r.why })
      }
      if (k.state !== was) k.since = now
      return true
    },
    states: (): Health[] => checks.map(c => {
      const { state, code, ms, why, since } = kept.get(c.name)!
      return { name: c.name, url: c.url, state, code, ms, why, since }
    }),
  }
}

/** 服务器没连上时，配置里的检查都显示成“等待”：不拿上次的结果冒充现在。 */
export const waitingOf = (checks: readonly Check[]): Health[] => checks.map(c => ({ name: c.name, url: c.url, state: 'waiting', code: null, ms: null, why: '', since: 0 }))

/** 面板上那一行右边的字：“200 · 85 ms”“没有响应 · 连接被拒绝”。 */
export function sayHealth(h: Health): string {
  if (h.state === 'waiting') return h.why || t('等待第一次结果', 'waiting for the first answer')
  if (h.state === 'nocurl') return h.why
  if (h.state === 'down') return t(`没有响应 · ${h.why}`, `not answering · ${h.why}`)
  return [h.state === 'slow' ? t('响应慢', 'slow') : '', h.code === null ? '' : String(h.code), sayTime(h.ms)].filter(Boolean).join(' · ')
}

/** 耗时：1 秒以下用毫秒，以上用秒。 */
export const sayTime = (ms: number | null) => (ms === null ? '' : ms >= 1000 ? t(`${(ms / 1000).toFixed(1)} 秒`, `${(ms / 1000).toFixed(1)} s`) : `${ms} ms`)

/** 卡片标题下、通知和动态里的一句：没有响应说原因，变慢说多慢，不带状态码。 */
export const sayTrouble = (h: Health) => (h.state === 'down' ? t(`没有响应（${h.why}）`, `not answering (${h.why})`) : t(`响应慢（${sayTime(h.ms)}）`, `slow (${sayTime(h.ms)})`))
