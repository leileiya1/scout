// Auto-merge and the follow-up to the server, against real GitHub: a live Claude fixes, CI runs, the rules judge it small,
// it is merged without a press, then followed until the commit running on the server holds it, and an hour later is done.
// At the end the merge is undone, so the repository's code is as it was. Uses the model.
// Usage: bun autopilot.ts <new-dir> <owner/repo>
import { mkdirSync, realpathSync } from 'node:fs'
import { merge, undo } from '../../mods/watch/hooks/actions'
import { autoMerges, AUTO_MS, followDeploys, VERIFY_MS } from '../../mods/watch/hooks/autopilot'
import { fix } from '../../mods/watch/hooks/fix'
import { readPr } from '../../mods/watch/hooks/github'
import { emptyBook, record, takeNext, updatePr } from '../../mods/watch/hooks/incidents'

const [dir, slug] = process.argv.slice(2) as [string, string]
const sh = async (argv: string[], cwd?: string) => {
  const p = Bun.spawn(argv, { cwd, stderr: 'inherit' })
  const out = await new Response(p.stdout).text()
  if ((await p.exited) !== 0) throw new Error(argv.join(' '))
  return out.trim()
}
const sleep = (ms: number) => new Promise(done => setTimeout(done, ms))
const $: any = {
  clock: { now: async () => Date.now(), sleep, after: (ms: number, f: () => void) => { const t = setTimeout(f, ms); return { cancel: () => clearTimeout(t) } } },
  fs: { write: async (path: string, text: string) => void (await Bun.write(path, text)) },
  env: { get: async (name: string) => process.env[name] },
  process: {
    run: async (argv: string[], init: any = {}) => {
      for (let n = 0; ; n++) {
        const p = Bun.spawn(argv, { cwd: init.cwd, stdin: new Blob([init.stdin ?? '']), stdout: 'pipe', stderr: 'pipe' })
        const late = setTimeout(() => p.kill(), init.timeoutMs ?? 30_000)
        const [stdout, stderr] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()])
        const exitCode = await p.exited
        clearTimeout(late)
        // The network here drops now and then; that is not what is tested.
        if (exitCode !== 0 && /SSL_ERROR_SYSCALL|Could not resolve|connection reset|timed out/i.test(stderr) && n < 3) { await sleep(5000); continue }
        if (exitCode !== 0 && argv[0] === 'gh') console.log('  gh said:', stderr.trim().slice(0, 300))
        return { exitCode, stdout, stderr }
      }
    },
    spawn: async function* ({ argv, cwd, input, env }: any) {
      const p = Bun.spawn(argv, { cwd, stdin: new Blob([input]), stdout: 'pipe', stderr: 'inherit', env: { ...process.env, ...env } })
      yield { stream: 'stdout', text: await new Response(p.stdout).text() }
      return { code: await p.exited, signal: null }
    },
  },
}
const check = (what: string, isOk: unknown) => { if (!isOk) throw new Error(`FAIL ${what}`); console.log('PASS', what) }

mkdirSync(dir)
const root = realpathSync(dir)
const who = JSON.parse(await sh(['gh', 'api', 'user']))
for (const as of ['AUTHOR', 'COMMITTER']) {
  process.env[`GIT_${as}_NAME`] = who.login
  process.env[`GIT_${as}_EMAIL`] = `${who.id}+${who.login}@users.noreply.github.com`
}
await sh(['git', 'clone', '-q', `https://github.com/${slug}.git`, `${root}/shop`])
const head = () => sh(['git', 'ls-remote', `https://github.com/${slug}.git`, 'refs/heads/main']).then(l => l.slice(0, 40))
const old = await head()
const book = emptyBook()
const target = { host: 'lab', container: 'shop', repo: `${root}/shop`, root: '/app', test: 'python3 -m unittest' }
const { incident: i } = record(book, target, { kind: 'crash', error: 'KeyError', file: 'shop/coupon.py', line: 6, commit: old.slice(0, 12), at: new Date().toISOString() })

takeNext(book, Date.now())
const result = await fix($, root, 'sonnet', i, step => console.log('  ', step))
Object.assign(i, result)
console.log(i.status, i.note)
check('a PR is open', i.pr?.state === 'open')

const began = Date.now()
while (!i.verdict) {
  if (Date.now() - began > 40 * 60_000) throw new Error('CI never came')
  await sleep(15_000)
  const pr = await readPr($, i.pr!)
  if (pr) updatePr(book, i, pr, Date.now())
}
console.log(`judged after ${Math.round((Date.now() - began) / 1000)} s:`, i.verdict.size, i.verdict.reasons.join('；'))
check('judged small', i.verdict.size === 'small')

const now = Date.now()
check('not let go where the project has not allowed it', autoMerges(book.incidents, [], now).length === 0 && i.autoAt === null)
check('let go where it has, ten minutes on', autoMerges(book.incidents, [target.repo], now).length === 0 && i.autoAt === now + AUTO_MS)
const due = autoMerges(book.incidents, [target.repo], now + AUTO_MS)
check('due ten minutes later', due.length === 1 && due[0] === i)
Object.assign(i, { autoAt: null, isManual: true, isAutoMerged: true })
check('merged without a press', (await merge($, book, i)) === null && i.pr!.state === 'merged' && typeof i.pr!.mergedAs === 'string')
const merged = i.pr!.mergedAs!

const t0 = Date.now()
await followDeploys($, book.incidents, new Map([['lab/shop', old]]), t0)
check('the old code still running is not the fix', i.deploy?.state === 'waiting')
await followDeploys($, book.incidents, new Map([['lab/shop', merged.slice(0, 12)]]), t0 + 60_000)
check('the merge running on the server is', i.deploy?.state === 'deployed')
await followDeploys($, book.incidents, new Map([['lab/shop', merged.slice(0, 12)]]), t0 + 60_000 + VERIFY_MS)
check('an hour later it is done', i.deploy?.state === 'verified')

check('undone, back to the old code', (await undo($, book, i)) === null && i.undo?.state === 'merged')
const after = await head()
const later = await followDeploys($, book.incidents, new Map([['lab/shop', after]]), t0 + 2 * VERIFY_MS)
check('an undone merge is not followed any more', later === false)
console.log(`PASS all: ${i.pr!.url}, undone by ${i.undo!.url}`)
