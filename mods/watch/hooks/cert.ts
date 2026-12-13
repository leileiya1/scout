// 证书到期提醒：在服务器上定时读人写好的域名的 HTTPS 证书，记下到期时间和签发方，快到期时提醒。
//
// 设计约束：
// - 域名只能由人写进 config.json（/scout cert 命令或面板输入框），模型碰不到。
// - 从服务器本机连（复用监听那条 ssh 连接）：读到的是这台服务器自己对外给的那张证书，换证书也是在这台上换；
//   内网才能访问的域名也能查。用 `openssl s_client` 只握手、不发请求，再用 `openssl x509` 只读到期日和签发方。
// - 域名只允许字母、数字、点、连字符，端口 1–65535，放进单引号；不会被 shell 解释。
// - 证书过期、快过期照样读得到（握手不要求证书有效）；读不到（连不上、不是 HTTPS）十分钟后再试，读到了六小时后再读。
// - 域名、到期日、签发方只给面板、动态和通知，不发给 Claude。
import { t } from './i18n'

// 一个要盯的证书：哪台服务器上连、连哪个域名的哪个端口。
export type Site = Readonly<{ host: string; name: string; port: number }>
// 读的情况：`waiting` 还没结果；`read` 读到过（之后某次没读到也保留上次的结果，到期日不会因为网络抖一下就消失）；
// `failed` 从没读到过；`noopenssl` 服务器上没有 openssl。
export type CertState = 'waiting' | 'read' | 'failed' | 'noopenssl'
export type Cert = Readonly<{ name: string; port: number; state: CertState; until: number | null; issuer: string }>
// 离到期还有多久：14 天内提醒一次（Let's Encrypt 在剩 30 天时就会自动续，到这时还没续说明续期坏了），3 天内再提醒，过期再提醒。
export type Stage = 'ok' | 'soon' | 'urgent' | 'expired'

export const MOST_SITES = 10
export const SOON_DAYS = 14
export const URGENT_DAYS = 3
const DAY = 86_400_000
const READ_SECONDS = 6 * 3600
const RETRY_SECONDS = 600

const HOST = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/
// 至少两段的域名，每段 1–63 个字母、数字、连字符，不以连字符开头或结尾。
const DOMAIN = /^(?=.{1,253}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/

/** 卡片、命令、事件里用来称呼它的字：默认 443 端口时只写域名。 */
export const labelOf = (s: Pick<Site, 'name' | 'port'>) => (s.port === 443 ? s.name : `${s.name}:${s.port}`)

const toSite = (x: unknown): Site | null => {
  const { host, name, port } = (x ?? {}) as Record<string, unknown>
  return typeof host === 'string' && HOST.test(host) && typeof name === 'string' && DOMAIN.test(name) && Number.isInteger(port) && (port as number) >= 1 && (port as number) <= 65535
    ? { host, name: name.toLowerCase(), port: port as number }
    : null
}

/** 读配置里的 `certs`：不合格的丢掉，同一台同域名同端口的只留第一个，每台最多 MOST_SITES 个。 */
export function readSites(raw: unknown): Site[] {
  const out: Site[] = []
  for (const s of (Array.isArray(raw) ? raw : []).map(toSite)) {
    if (!s || out.some(o => o.host === s.host && labelOf(o) === labelOf(s)) || out.filter(o => o.host === s.host).length >= MOST_SITES) continue
    out.push(s)
  }
  return out
}

/** "<服务器> <域名[:端口] 或 https://地址>"：贴整个网址也行，只取域名和端口。写法不对时为 null。 */
export function parseSite(args: string): Site | null {
  const [host = '', what = '', ...extra] = args.trim().split(/\s+/)
  if (extra.length > 0) return null
  const m = /^(?:https:\/\/)?([^/:?#]+)(?::(\d{1,5}))?(?:[/?#].*)?$/i.exec(what)
  return m ? toSite({ host, name: m[1], port: m[2] ? Number(m[2]) : 443 }) : null
}

export const usageOfCert = () => t('/scout cert <服务器> <域名[:端口]>，例如 /scout cert web-1 shop.example.com；删除用 /scout cert remove <服务器> <域名[:端口]>', '/scout cert <server> <domain[:port]>, e.g. /scout cert web-1 shop.example.com; to remove, /scout cert remove <server> <domain[:port]>')

// 读一次，写一行 "=t <域名> <端口> notAfter=... issuer=..."；没读到时 notAfter 那段是空的。
// `where`、`sni` 是已经加好引号的“域名:端口”和域名，`tag` 是输出行里的“域名 端口”。
// `-servername` 让共用一个 IP 的多个站点给出各自的证书。有 timeout 时最多等 15 秒。
const readOnce = (where: string, sni: string, tag: string) =>
  `e=$(echo | $T openssl s_client -connect ${where} -servername ${sni} 2>/dev/null | openssl x509 -noout -enddate -issuer 2>/dev/null | tr '\\n' ' ')
echo "=t ${tag} $e"`
const PREFACE = "T=; command -v timeout >/dev/null 2>&1 && T='timeout 15'"

/** 并进监听脚本的部分：每个证书一个后台循环。调用前域名和端口都已校验过。 */
export function certScript(sites: readonly Site[]): string {
  if (sites.length === 0) return ''
  return `${PREFACE}
seal() {
  command -v openssl >/dev/null 2>&1 || { echo "=t $1 $2 noopenssl"; return; }
  while :; do
    ${readOnce('"$1:$2"', '"$1"', '$1 $2')}
    if [ -n "$e" ]; then sleep ${READ_SECONDS}; else sleep ${RETRY_SECONDS}; fi
  done
}
${sites.map(s => `seal '${s.name}' ${s.port} &`).join('\n')}`
}

/** 添加时先读一次，好当场说还有几天。 */
export const tryCertScript = (s: Site) => `${PREFACE}
command -v openssl >/dev/null 2>&1 || { echo "=t ${s.name} ${s.port} noopenssl"; exit; }
${readOnce(`'${s.name}:${s.port}'`, `'${s.name}'`, `${s.name} ${s.port}`)}
`

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** 解析一行；不是这种行时为 null。`until` 为 null 表示这次没读到。签发方取 O（组织），没有就取 CN，只留可打印字符、至多 60 个。 */
export function readCert(line: string): { name: string; port: number; isNoOpenssl: boolean; until: number | null; issuer: string } | null {
  const m = /^=t (\S+) (\d{1,5})(?: (.*))?$/.exec(line.trimEnd())
  if (!m) return null
  const [, name = '', port = '', rest = ''] = m
  if (rest.trim() === 'noopenssl') return { name, port: Number(port), isNoOpenssl: true, until: null, issuer: '' }
  const d = /notAfter=([A-Z][a-z]{2}) +(\d{1,2}) (\d\d):(\d\d):(\d\d) (\d{4}) GMT/.exec(rest)
  const month = d ? MONTHS.indexOf(d[1]!) : -1
  const until = d && month >= 0 ? Date.UTC(Number(d[6]), month, Number(d[2]), Number(d[3]), Number(d[4]), Number(d[5])) : null
  const by = /issuer=.*?(?:\bO ?= ?|\/O=)([^,/]+)/.exec(rest) ?? /issuer=.*?(?:\bCN ?= ?|\/CN=)([^,/]+)/.exec(rest)
  const issuer = (by?.[1] ?? '').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 60)
  return { name, port: Number(port), isNoOpenssl: false, until: until !== null && Number.isFinite(until) ? until : null, issuer }
}

/** 一台服务器上各个证书此刻的样子。 */
export function createCerts(sites: readonly Site[]) {
  const kept = new Map<string, { state: CertState; until: number | null; issuer: string }>(sites.map(s => [labelOf(s), { state: 'waiting', until: null, issuer: '' }]))
  return {
    /** 读一行，认得就返回 true。 */
    read(line: string): boolean {
      const r = readCert(line)
      const k = r && kept.get(labelOf(r))
      if (!r || !k) return !!r
      if (r.isNoOpenssl) k.state = 'noopenssl'
      else if (r.until !== null) Object.assign(k, { state: 'read', until: r.until, issuer: r.issuer })
      else if (k.state !== 'read') k.state = 'failed'
      return true
    },
    states: (): Cert[] => sites.map(s => ({ name: s.name, port: s.port, ...kept.get(labelOf(s))! })),
  }
}

/** 服务器还没连上过时，配置里的证书都显示成“等待”。 */
export const waitingCerts = (sites: readonly Site[]): Cert[] => sites.map(s => ({ name: s.name, port: s.port, state: 'waiting', until: null, issuer: '' }))

/** 还剩几天，向上取整：“还有 14 天”和“14 天内提醒”说的是同一件事。过期了是过期几天（同样向上取整）的负数。 */
export const daysLeft = (until: number, now: number) => (until > now ? Math.ceil((until - now) / DAY) : -Math.max(1, Math.ceil((now - until) / DAY)))

export function stageOf(c: Cert, now: number): Stage | null {
  if (c.until === null) return null
  const days = (c.until - now) / DAY
  return days <= 0 ? 'expired' : days <= URGENT_DAYS ? 'urgent' : days <= SOON_DAYS ? 'soon' : 'ok'
}

/** 到期那天，本地时间的年-月-日。 */
export const sayDate = (at: number) => {
  const d = new Date(at)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** “还有 63 天（2027-02-14）”“不到 1 天就到期（…）”“已过期 2 天（…）”。 */
export function sayLeft(until: number, now: number): string {
  const days = daysLeft(until, now)
  if (days < 0) return t(`已过期 ${-days} 天（${sayDate(until)}）`, `expired ${-days} day${days < -1 ? 's' : ''} ago (${sayDate(until)})`)
  if (until - now < DAY) return t(`不到 1 天就到期（${sayDate(until)}）`, `expires within a day (${sayDate(until)})`)
  return t(`还有 ${days} 天（${sayDate(until)}）`, `${days} day${days === 1 ? '' : 's'} left (${sayDate(until)})`)
}

/** 卡片那一行右边的字。 */
export function sayCert(c: Cert, now: number): string {
  if (c.state === 'waiting') return t('等待第一次读取', 'waiting for the first read')
  if (c.state === 'noopenssl') return t('服务器上没有 openssl，读不了', 'no openssl on the server')
  if (c.state === 'failed' || c.until === null) return t('读不到：连不上或不是 HTTPS', 'unreadable: unreachable or not HTTPS')
  return sayLeft(c.until, now)
}

/**
 * 动态和提醒里跟在域名后面的一句：“证书 12 天后到期（2027-01-01）”“证书已过期 2 天（…）”。
 * `isShort`：卡片标题下那句不带日期，几件事并列时放得下；日期在展开的卡片里有。
 */
export function sayDue(c: Cert, now: number, isShort = false): string {
  const until = c.until ?? now
  const days = daysLeft(until, now)
  const date = isShort ? '' : t(`（${sayDate(until)}）`, ` (${sayDate(until)})`)
  if (days < 0) return t(`证书已过期 ${-days} 天${date}`, `certificate expired ${-days} day${days < -1 ? 's' : ''} ago${date}`)
  if (until - now < DAY) return t(`证书不到 1 天就到期${date}`, `certificate expires within a day${date}`)
  return t(`证书 ${days} 天后到期${date}`, `certificate expires in ${days} day${days === 1 ? '' : 's'}${date}`)
}
