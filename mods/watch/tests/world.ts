// What stands beneath the mod in a test: files, git, the lock, ssh and the background Claude, all from memory.
import { mock } from 'claude-code/testing'
import type { On, RenderSurface } from 'claude-code'

export const HOME = '/h/.scout'
export const target = (over: object = {}) => ({ host: 'web-1', container: 'shop-a', repo: '/code/shop', root: '/app', test: '', ...over })
// Most tests read the Chinese words; the English ones say lang: 'en'.
export const configText = (targets: object[], over: object = {}) => JSON.stringify({ lang: 'zh', isPaused: false, model: 'sonnet', targets, ...over })
export const cmd = (args: string) => ({ command: 'scout', args, origin: { kind: 'composer' as const }, presentation: { isFullscreen: false, columns: 80 } })
export const begin = { cwd: '/w', surface: null, isInteractive: true }

// Log time n nanoseconds into one second of the day the tests run in.
export const at = (n: number) => `2026-12-04T10:00:00.${String(n).padStart(9, '0')}Z`
export const NOW = Date.parse('2026-12-04T09:00:00Z')
export const hello = (c = 'shop-a', commit = 'abc1234') => `${c} @${at(0)} ${commit}\n`
export const log = (from: number, lines: string[], c = 'shop-a') => lines.map((l, i) => `${c} ${at(from + i)} ${l}\n`).join('')
export const trace = (line: number, error = 'ZeroDivisionError: integer division by zero') => [
  'Traceback (most recent call last):',
  '  File "/app/shop/service.py", line 5, in cart_page',
  '    return average_price(items)',
  `  File "/app/shop/cart.py", line ${line}, in average_price`,
  '    return total // count',
  '  File "/usr/lib/python3/site-packages/x.py", line 1, in y',
  error,
]
export const down = (code: number, oom = false, when = '2026-12-04T10:00:05', c = 'shop-a') => `${c} !exited ${code} ${oom} ${when}.123Z\n`

export const check = (conclusion: string) => ({ status: 'COMPLETED', conclusion })
export const OPEN = { state: 'OPEN', mergeable: 'MERGEABLE', headRefOid: 'feedc0de', statusCheckRollup: [check('SUCCESS')] }

type Options = {
  files?: Record<string, string>
  // Per server, what each ssh prints before it drops; after the last, ssh stays up and quiet.
  ssh?: Record<string, string[][]>
  // Per server, what the ssh that stays up prints first, before it goes quiet.
  stay?: Record<string, string>
  answer?: { outcome: string; summary: string; title?: string } | null
  // "added removed path", a leading + for a new file.
  changed?: string[]
  review?: { verdict: string; summary: string } | null
  remote?: string
  // Whether the tests pass: with the fix, then on the old code with the new tests.
  tests?: [boolean, boolean]
  // What GitHub answers, one after another; the last one stays.
  github?: object[]
  check?: string
  // What the model answers $.model.complete, or null for no answer; a list answers one call after another, the last
  // one staying.
  advice?: string | null | readonly string[]
  // What each read-only check prints, by its name, when a server is asked a question.
  probe?: Record<string, string>
  // What `docker restart` says over ssh, and how that ends; by default the name, as it does when it worked.
  restart?: readonly [string, number]
  // What `docker system df` says over ssh.
  df?: string
  // What a health check tried once over ssh prints ("=c <name> <exit> <code> <seconds>").
  health?: string
  // What `docker logs` gives over ssh, and how that ends.
  logs?: readonly [string, number]
  // What a server answers when asked whether it can be looked at, how that ends, and what ssh said.
  reach?: Record<string, readonly [string, number, string?]>
  // What a server says it runs, as the discovery script prints it; and the clones `find` finds on this Mac.
  discover?: string
  clones?: string
  // GitHub projects the person cannot push to.
  upstream?: string[]
  // Another window listens: for good, or until this one asks to.
  isLocked?: boolean | 'until asked'
  hasCi?: boolean
  // What the repository tracks, and which folders of packages the person's checkout has.
  tracked?: readonly string[]
  installed?: readonly string[]
  isUnchanged?: boolean
  surfaces?: RenderSurface[]
  env?: Record<string, string>
  fails?: (argv: readonly string[]) => boolean
  // 添加证书提醒时那次试读，服务器回什么。
  cert?: string
  // 日志搜索：每台服务器回什么（输出，退出码）。
  search?: Record<string, readonly [string, number?]>
  // `git show <提交>:<文件>` 给出的线上那一版文件。
  shown?: string
}

export function world(on: On, o: Options = {}) {
  const ended = new Map<string, string>()
  // Each commit made gets the next name.
  const commits = () => seen.git.filter(g => g.includes('commit -q')).length
  const checkedOut = () => seen.git.some(g => g.includes('checkout -q -B'))
  const head = () => ['', 'feedc0de', 'feedc0de2', 'feedc0de3'][commits()]!
  const files = new Map(Object.entries(o.files ?? {}))
  const seen = { ssh: [] as { host: string; script: string }[], gh: [] as { argv: readonly string[]; body: string }[], sandboxed: [] as (readonly string[])[], supplied: [] as { what: string; claudes: number; runs: number }[], claude: [] as { argv: readonly string[]; input: string; cwd?: string; env?: Record<string, string> }[], git: [] as string[], toasts: [] as string[], opened: [] as string[], placed: [] as (string | undefined)[], quiet: [] as string[], redraws: 0, logs: [] as string[], restarts: [] as string[], asked: [] as { model: string; prompt: string; system: string }[], beat: () => {}, later: {} as { answer?: { outcome: string; summary: string; title?: string } }, prompts: 0 }
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('session.surfaces', () => ({ value: o.surfaces ?? [] }))
  on('session.attach', (_$, e) => ({ clientId: e.clientId }))
  on('ui.open', (_$, e) => {
    seen.opened.push(e.id)
    seen.placed.push(e.placement)
    return { value: { isPlaced: true } }
  })
  on('ui.panes', () => ({ value: [] }))
  on('command.register', (_$, e) => ({ value: { command: e.name } }))
  on('ui.toast', (_$, e) => {
    seen.toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.invalidate', (_$, e, next) => {
    seen.redraws++
    return next(e)
  })
  on('prompt.submit', (_$, e) => {
    seen.prompts++
    return { text: e.text }
  })
  on('model.complete', (_$, e) => {
    seen.asked.push({ model: e.model, prompt: e.prompt, system: String(e.system ?? '') })
    const usage = { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
    if (Array.isArray(o.advice)) return { value: { isAnswered: true as const, text: o.advice[Math.min(seen.asked.length - 1, o.advice.length - 1)]!, usage } }
    if (o.advice === null) return { value: { isAnswered: false as const, reason: 'api-error' as const, status: 529, error: 'overloaded' as const, usage } }
    return { value: { isAnswered: true as const, text: o.advice ?? '{"cause":"购物车为空时除以 0","steps":["看 shop/cart.py 第 5 行","补一个空购物车的测试"],"urgency":"high","sure":true}', usage } }
  })
  on('fs.exists', (_$, e) => ({ value: files.has(e.path) }))
  on('fs.read', (_$, e) => ({ value: files.get(e.path) ?? '' }))
  // 只列这一层：直接在这个目录下的是文件，更深的算一个子目录。
  on('fs.list', (_$, e) => {
    const at = `${e.path}/`
    const names = [...files.keys()].filter(k => k.startsWith(at)).map(k => k.slice(at.length))
    const dirs = new Set(names.filter(n => n.includes('/')).map(n => n.split('/')[0]!))
    return { value: [...names.filter(n => !n.includes('/')).map(name => ({ name, kind: 'file' as const, size: files.get(at + name)!.length, mtimeMs: 0, isLink: false })), ...[...dirs].map(name => ({ name, kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false }))] }
  })
  on('fs.rename', (_$, e) => {
    files.set(e.to, files.get(e.from)!)
    files.delete(e.from)
    return { value: undefined }
  })
  on('fs.write', (_$, e) => {
    files.set(e.path, e.text)
    return { value: undefined }
  })
  on('process.run', (_$, e) => {
    const done = (stdout = '', exitCode = 0, stderr = '') => ({ value: { exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false } })
    const a = e.argv
    if (a[0] === 'mv') {
      files.set(a[3]!, files.get(a[2]!)!)
      files.delete(a[2]!)
    }
    if (a[0] === 'find') return done(o.clones ?? '')
    if (a[0] === 'getconf') return done('/var/folders/3w/x_l7/T/\n')
    if (a[0] === 'ssh') {
      if (e.init?.stdin?.includes('org.opencontainers.image.source')) return done(o.discover ?? '')
      const mark = /^echo '(=scout-\w+) /m.exec(e.init?.stdin ?? '')?.[1]
      if (mark) return done([...e.init!.stdin!.matchAll(/^echo '=scout-\w+ ([\w-]+)'/gm)].map(m => `${mark} ${m[1]}\n${o.probe?.[m[1]!] ?? `${m[1]} 的输出，来自 10.0.0.5\n`}`).join(''))
      if (e.init?.stdin?.includes('uname')) return done(...(o.reach?.[a.at(-2)!] ?? ['Linux\ndocker\n', 0]))
      if (e.init?.stdin?.includes('docker system df')) return done(o.df ?? '')
      if (e.init?.stdin?.includes('%{http_code}')) {
        seen.ssh.push({ host: a.at(-2)!, script: e.init.stdin })
        return done(o.health ?? '')
      }
      if (e.init?.stdin?.includes('openssl s_client')) {
        seen.ssh.push({ host: a.at(-2)!, script: e.init.stdin })
        return done(o.cert ?? '')
      }
      if (e.init?.stdin?.includes('grep -n -F -i')) {
        seen.ssh.push({ host: a.at(-2)!, script: e.init.stdin })
        const [out, code = 0] = o.search?.[a.at(-2)!] ?? ['']
        return done(out, code)
      }
      if (e.init?.stdin?.includes('docker restart')) {
        seen.restarts.push(e.init.stdin)
        return done(...(o.restart ?? [`${/docker restart -t 10 (\S+)/.exec(e.init.stdin)![1]}\n`, 0]))
      }
      if (e.init?.stdin?.includes('docker logs')) {
        seen.logs.push(e.init.stdin)
        return done(...(o.logs ?? ['', 0]))
      }
      return done(o.check ?? 'ok running /app abc1234\n')
    }
    if (a[0] === 'git') {
      seen.git.push(a.slice(1).join(' '))
      if (o.fails?.(a)) return done('', 1)
      if (a.includes('get-url')) return done(`${o.remote ?? 'https://example.invalid/shop.git'}\n`)
      if (a.includes('rev-parse')) return done(`${a.at(-1) === 'HEAD' && (checkedOut() || commits() > 0) ? head() : 'abc1234fffff'}\n`)
      if (a.includes('ls-files')) return done((o.tracked ?? []).join('\0'))
      if (a.includes('ls-tree')) return done(o.hasCi === false ? '' : '.github/workflows/test.yml\n')
      if (a.includes('symbolic-ref')) return done('main\n')
      if (a.includes('show')) return done(o.shown ?? '')
      const changed = (o.changed ?? ['2 0 shop/cart.py', '+9 0 tests/test_empty.py']).map(c => ({ isNew: c[0] === '+', c: c.replace('+', '').split(' ') }))
      if (a.includes('--numstat')) return done(changed.map(x => x.c.join('\t') + '\0').join(''))
      if (a.includes('--name-only')) return done(changed.filter(x => x.isNew).map(x => x.c[2] + '\0').join(''))
      if (a.includes('merge-base')) return done('abc1234fffff\n')
      if (a.includes('--cached')) return done('', o.isUnchanged ? 0 : 1)
      if (a.includes('diff') && !a.includes('--quiet')) return done('diff --git a/shop/cart.py b/shop/cart.py\n')
    }
    if (a[0] === 'test') return done('', o.installed?.some(p => a[2]!.endsWith(`/shop/${p}`)) ? 0 : 1)
    if (a[0] === '/usr/bin/sandbox-exec' && a[3]!.startsWith('/bin/')) {
      seen.supplied.push({ what: a.slice(3).join(' '), claudes: seen.claude.length, runs: seen.sandboxed.length })
      return done()
    }
    if (a[0] === '/usr/bin/sandbox-exec') {
      seen.sandboxed.push(a)
      return done('', (o.tests ?? [true, false])[(seen.sandboxed.length - 1) % 2] ? 0 : 1)
    }
    if (a[0] === 'gh') {
      const what = a[1] === 'pr' ? a[2]! : a[1]!
      const undoing = a.some(x => x.endsWith('/pull/9'))
      const asked = seen.gh.filter(g => g.argv[2] === 'view' && g.argv[3] === a[3]).length
      seen.gh.push({ argv: a, body: e.init?.stdin ?? '' })
      if (o.fails?.(a)) return done('', 1)
      if (what === 'api' && a.includes('.permissions.push')) return done(String(!(o.upstream ?? []).includes(a[2]!.slice(6))))
      if (what === 'create') return done('https://github.com/me/shop/pull/7\n')
      if (what === 'revert') return done('https://github.com/me/shop/pull/9\n')
      if (what === 'repo') return done('SQUASH\n')
      if (what === 'diff') return done('diff --git a/shop/cart.py b/shop/cart.py\nindex 1..2 100644\n--- a/shop/cart.py\n+++ b/shop/cart.py\n@@ -1,1 +1,2 @@\n a\n+b\n')
      if (what === 'merge' || what === 'close') ended.set(a[3]!, what === 'merge' ? 'MERGED' : 'CLOSED')
      if (what === 'view') {
        if (a.includes('number,title,headRefOid')) return done(JSON.stringify({ number: 9, title: 'Revert', headRefOid: 'beef' }))
        if (a.includes('url')) return done('https://github.com/me/shop/pull/7\n')
        const answers = undoing ? [{ ...OPEN, headRefOid: 'beef' }] : o.github ?? [OPEN]
        const answer = { ...answers[Math.min(asked, answers.length - 1)]! } as Record<string, unknown>
        if (!o.github) answer.headRefOid = undoing ? 'beef' : head()
        return done(JSON.stringify({ ...answer, ...(ended.has(a[3]!) ? { state: ended.get(a[3]!), mergeCommit: { oid: 'c0ffee'.padEnd(40, '0') } } : {}) }))
      }
      return done()
    }
    return done()
  })
  on('process.spawn', async function* (_$, e) {
    const out = (text: string) => ({ stream: 'stdout' as const, text })
    if (e.argv[0] === '/usr/bin/lockf') {
      if (o.isLocked && !(o.isLocked === 'until asked' && files.has(`${HOME}/claim`))) return { value: { code: 75, signal: null } }
      for (;;) {
        yield out('.\n')
        await new Promise<void>(next => { seen.beat = next })
      }
    }
    if (e.argv[0] === 'ssh') {
      const host = e.argv.at(-2)!
      const mine = (o.ssh?.[host] ?? [])[seen.ssh.filter(s => s.host === host).length]
      seen.ssh.push({ host, script: e.input ?? '' })
      for (const text of mine ?? []) yield out(text)
      if (!mine) {
        if (o.stay?.[host]) yield out(o.stay[host])
        for (const text of seen.quiet) yield out(text)
        await new Promise(() => {})
      }
      return { value: { code: 255, signal: null } }
    }
    seen.claude.push({ argv: e.argv, input: e.input ?? '', cwd: e.cwd, env: e.env })
    const isReview = (e.input ?? '').includes('<diff>')
    const said = isReview ? (o.review === undefined ? { verdict: 'ok', summary: '改动正确' } : o.review) : seen.later.answer ?? (o.answer === undefined ? { outcome: 'fixed', summary: '购物车为空时返回 0', title: '空购物车打开页面会报错' } : o.answer)
    const text = JSON.stringify(said ? { subtype: 'success', structured_output: said } : { subtype: 'error_during_execution' })
    yield out(text.slice(0, 20))
    yield out(text.slice(20))
    return { value: { code: 0, signal: null } }
  })
  mock.env(on, { HOME: '/h', ...o.env })
  const clock = mock.clock(on, { now: NOW })
  const state = () => JSON.parse(files.get(`${HOME}/state.json`) ?? '{"incidents":[]}')
  return { files, clock, state, ...seen, seen }
}
