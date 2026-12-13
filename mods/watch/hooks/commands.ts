// What the person types after /scout to change which containers are watched. Says what came of it, and what to write down.
import type { EngineInterface } from 'claude-code'
import { check } from './connect'
import { MOST_CHECKS, parseCheck, readProbe, sayTry, tryScript, usageOfHealth } from './health'
import { labelOf, MOST_SITES, parseSite, readCert, sayLeft, tryCertScript, usageOfCert } from './cert'
import { allHosts, idOf, parseAdd, sshArgv, usage, type Config } from './targets'
import { t } from './i18n'

type Answer = Readonly<{ text: string; next?: Config }>

// Null for a word that is none of these.
export async function edit($: EngineInterface, args: string, current: Config, userHome: string): Promise<Answer | null> {
  const [verb = '', host, container] = args.trim().split(/\s+/)
  if (verb === 'add') {
    const asked = parseAdd(args.trim().slice(3).trim(), userHome)
    if (!asked) return { text: t(`写法不对。用法：${usage()}`, `That is not how it goes. Usage: ${usage()}`) }
    const result = await check($, asked)
    if ('error' in result) return { text: t(`没有添加：${result.error}`, `Not added: ${result.error}`) }
    const target = { ...asked, root: result.root }
    return {
      text: t(`已添加 ${idOf(target)}（${result.note}），从现在开始监听`, `Added ${idOf(target)} (${result.note}). Watching from now on.`),
      next: { ...current, targets: [...current.targets.filter(t => idOf(t) !== idOf(target)), target], resting: current.resting.filter(h => h !== target.host) },
    }
  }
  if (verb === 'remove') {
    const left = current.targets.filter(t => t.host !== host || t.container !== container)
    if (left.length === current.targets.length) return { text: t('没有这个容器。用法：/scout remove <服务器> <容器>', 'No such container. Usage: /scout remove <server> <container>') }
    return { text: t(`已移除 ${host}/${container}`, `Removed ${host}/${container}`), next: { ...current, targets: left } }
  }
  if (verb === 'health') return health($, args.trim().slice(6).trim(), current)
  if (verb === 'cert') return cert($, args.trim().slice(4).trim(), current)
  if (verb === 'check') {
    if (current.targets.length === 0) return { text: t(`还没有监听任何容器。用法：${usage()}`, `Nothing is watched yet. Usage: ${usage()}`) }
    const results = await Promise.all(current.targets.map(async x => {
      const r = await check($, x)
      return `- ${idOf(x)}: ${'error' in r ? t(`有问题，${r.error}`, `problem: ${r.error}`) : t(`正常，${r.note}`, `fine, ${r.note}`)}`
    }))
    return { text: results.join('\n') }
  }
  return null
}

// 健康检查：只能加在已经连接的服务器上（没批准的服务器不碰），加之前先试一次，当场说通不通；通不通都照加。
async function health($: EngineInterface, rest: string, current: Config): Promise<Answer> {
  const [first = '', host = '', name = ''] = rest.split(/\s+/)
  if (first === 'remove') {
    const left = current.checks.filter(c => c.host !== host || c.name !== name)
    if (left.length === current.checks.length) return { text: t(`没有这个检查。${usageOfHealth()}`, `No such check. ${usageOfHealth()}`) }
    return { text: t(`已删除健康检查 ${host}/${name}`, `Removed health check ${host}/${name}`), next: { ...current, checks: left } }
  }
  const c = parseCheck(rest)
  if (!c) return { text: t(`写法不对。用法：${usageOfHealth()}`, `That is not how it goes. Usage: ${usageOfHealth()}`) }
  if (!allHosts(current).includes(c.host)) return { text: t(`${c.host} 还没连接，先在面板里连接它`, `${c.host} is not connected; connect it in the panel first`) }
  const others = current.checks.filter(x => x.host === c.host && x.name !== c.name)
  if (others.length >= MOST_CHECKS) return { text: t(`${c.host} 上已经有 ${MOST_CHECKS} 个检查了`, `${c.host} has ${MOST_CHECKS} checks already`) }
  const tried = await $.process.run(sshArgv(c.host), { stdin: tryScript(c), timeoutMs: 30_000 }).catch(() => null)
  const said = tried?.exitCode === 0 ? readProbe(tried.stdout.trim().split('\n').at(-1) ?? '') : null
  return {
    text: t(`已添加健康检查 ${c.host}/${c.name}：${sayTry(said)}。之后每 30 秒查一次`, `Added health check ${c.host}/${c.name}: ${sayTry(said)}. Asked every 30 s from now on.`),
    next: { ...current, checks: [...current.checks.filter(x => x.host !== c.host || x.name !== c.name), c] },
  }
}

// 证书提醒：和健康检查一样只加在已连接的服务器上；加之前先读一次，当场说还有几天。读不到也照加（可能端口还没开）。
async function cert($: EngineInterface, rest: string, current: Config): Promise<Answer> {
  const [first = '', host = '', what = ''] = rest.split(/\s+/)
  if (first === 'remove') {
    const s = parseSite(`${host} ${what}`)
    const left = current.certs.filter(c => !s || c.host !== s.host || labelOf(c) !== labelOf(s))
    if (!s || left.length === current.certs.length) return { text: t(`没有这个证书提醒。${usageOfCert()}`, `No such certificate reminder. ${usageOfCert()}`) }
    return { text: t(`已删除证书提醒 ${host}/${labelOf(s)}`, `Removed certificate reminder ${host}/${labelOf(s)}`), next: { ...current, certs: left } }
  }
  const s = parseSite(rest)
  if (!s) return { text: t(`写法不对。用法：${usageOfCert()}`, `That is not how it goes. Usage: ${usageOfCert()}`) }
  if (!allHosts(current).includes(s.host)) return { text: t(`${s.host} 还没连接，先在面板里连接它`, `${s.host} is not connected; connect it in the panel first`) }
  if (current.certs.filter(c => c.host === s.host && labelOf(c) !== labelOf(s)).length >= MOST_SITES) return { text: t(`${s.host} 上已经有 ${MOST_SITES} 个证书提醒了`, `${s.host} has ${MOST_SITES} certificate reminders already`) }
  const tried = await $.process.run(sshArgv(s.host), { stdin: tryCertScript(s), timeoutMs: 30_000 }).catch(() => null)
  const r = tried?.exitCode === 0 ? readCert(tried.stdout.trim().split('\n').at(-1) ?? '') : null
  const said = !r ? t('没读成，服务器没回话', 'could not read: the server did not answer')
    : r.isNoOpenssl ? t('服务器上没有 openssl，读不了', 'no openssl on the server')
      : r.until === null ? t('现在读不到证书：连不上，或这个端口不是 HTTPS', 'no certificate now: unreachable, or not HTTPS on this port')
        : `${sayLeft(r.until, await $.clock.now())}${r.issuer ? t(`，${r.issuer} 签发`, `, issued by ${r.issuer}`) : ''}`
  return {
    text: t(`已添加证书提醒 ${s.host}/${labelOf(s)}：${said}。之后每 6 小时读一次，剩 14 天和 3 天时提醒`, `Added certificate reminder ${s.host}/${labelOf(s)}: ${said}. Read every 6 hours; you hear at 14 and 3 days left.`),
    next: { ...current, certs: [...current.certs.filter(c => c.host !== s.host || labelOf(c) !== labelOf(s)), s] },
  }
}

type Doers = Readonly<{
  status: () => Promise<string>
  write: (next: Config) => Promise<void>
  pause: (isPaused: boolean) => Promise<unknown>
  retry: (id: number) => Promise<boolean>
}>

// Everything /scout answers. What it changes, it changes through `doers`.
export async function answer($: EngineInterface, args: string, current: Config | null, userHome: string, doers: Doers): Promise<string> {
  const [verb = '', first] = args.trim().split(/\s+/)
  if (verb === '') return doers.status()
  if (!current) return t('~/.aiops-watch/config.json 格式不对，请先改好或移走它', '~/.aiops-watch/config.json is not valid. Fix it or move it away first.')
  const edited = await edit($, args, current, userHome)
  if (edited?.next) await doers.write(edited.next)
  if (edited) return edited.text
  if (verb === 'pause' || verb === 'resume') {
    await doers.pause(verb === 'pause')
    return verb === 'pause' ? t('已暂停监听和新的修复，正在进行的修复会做完', 'Paused watching and new fixes. A fix under way finishes.') : t('已恢复，会从暂停的位置接着读', 'Resumed. Reading on from where it paused.')
  }
  if (verb === 'retry') {
    const id = Number(first?.replace('#', ''))
    return (await doers.retry(id)) ? t(`#${id} 已重新排队`, `#${id} is queued again.`) : t('只能在负责监听的窗口里重试没修好、只分析过、已关闭或已撤销的异常。用法：/scout retry <编号>', 'Only the window that listens can retry, and only an error that failed, was analysed, closed or undone. Usage: /scout retry <number>')
  }
  return t('add / remove / check / health / cert / pause / resume / retry / panel，留空看状态', 'add / remove / check / health / cert / pause / resume / retry / panel, or nothing for the status')
}
