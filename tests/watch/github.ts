// The panel's decisions against real GitHub: open a PR, send it back, merge it, undo it. The same code the buttons run,
// on a stand-in for the host's process and clock calls. Uses the model. The repository must be used for nothing else.
// Usage: bun github.ts <new-dir> <owner/repo>
import { mkdirSync, realpathSync } from 'node:fs'
import { merge, readDiff, undo } from '../../mods/watch/hooks/actions'
import { fix } from '../../mods/watch/hooks/fix'
import { readPr } from '../../mods/watch/hooks/github'
import { emptyBook, record, sendBack, standing, takeNext, updatePr } from '../../mods/watch/hooks/incidents'

const [dir, slug] = process.argv.slice(2) as [string, string]
const sh = async (argv: string[], cwd?: string) => {
  const p = Bun.spawn(argv, { cwd, stderr: 'inherit' })
  const out = await new Response(p.stdout).text()
  if ((await p.exited) !== 0) throw new Error(argv.join(' '))
  return out.trim()
}
const sleep = (ms: number) => new Promise(done => setTimeout(done, ms))
const ran: string[] = []
const $: any = {
  clock: { now: async () => Date.now(), sleep, after: (ms: number, f: () => void) => { const t = setTimeout(f, ms); return { cancel: () => clearTimeout(t) } } },
  fs: { write: async (path: string, text: string) => void (await Bun.write(path, text)) },
  env: { get: async (name: string) => process.env[name] },
  process: {
    run: async (argv: string[], init: any = {}) => {
      if (argv[0] === 'gh') ran.push(argv.slice(1, 5).join(' '))
      const p = Bun.spawn(argv, { cwd: init.cwd, stdin: new Blob([init.stdin ?? '']), stdout: 'pipe', stderr: 'pipe' })
      const late = setTimeout(() => p.kill(), init.timeoutMs ?? 30_000)
      const [stdout, stderr] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()])
      const exitCode = await p.exited
      clearTimeout(late)
      if (exitCode !== 0 && argv[0] === 'gh') console.log('  gh said:', stderr.trim().slice(0, 300))
      return { exitCode, stdout, stderr }
    },
    spawn: async function* ({ argv, cwd, input, env }: any) {
      const p = Bun.spawn(argv, { cwd, stdin: new Blob([input]), stdout: 'pipe', stderr: 'inherit', env: { ...process.env, ...env } })
      yield { stream: 'stdout', text: await new Response(p.stdout).text() }
      return { code: await p.exited, signal: null }
    },
  },
}

mkdirSync(dir)
const root = realpathSync(dir)
const who = JSON.parse(await sh(['gh', 'api', 'user']))
for (const as of ['AUTHOR', 'COMMITTER']) {
  process.env[`GIT_${as}_NAME`] = who.login
  process.env[`GIT_${as}_EMAIL`] = `${who.id}+${who.login}@users.noreply.github.com`
}
await sh(['git', 'clone', '-q', `https://github.com/${slug}.git`, `${root}/shop`])
const main = () => sh(['git', 'ls-remote', `https://github.com/${slug}.git`, 'refs/heads/main']).then(l => l.slice(0, 40))
const fileOnMain = (path: string) => sh(['gh', 'api', `repos/${slug}/contents/${path}`, '-H', 'Accept: application/vnd.github.raw'])
const check = (what: string, isOk: unknown) => { if (!isOk) throw new Error(`FAIL ${what}`); console.log('PASS', what) }

const book = emptyBook()
const target = { host: 'lab', container: 'shop', repo: `${root}/shop`, root: '/app', test: 'python3 -m unittest' }
const { incident: i } = record(book, target, { kind: 'crash', error: 'KeyError', file: 'shop/coupon.py', line: 6, commit: (await main()).slice(0, 12), at: new Date().toISOString() })
async function work() {
  takeNext(book, Date.now())
  const result = await fix($, root, 'sonnet', i, step => console.log('  ', step))
  console.log(result.status, result.note)
  Object.assign(i, result, { opinion: '', isAsked: false })
}
async function settled() {
  const began = Date.now()
  while (!i.verdict) {
    if (Date.now() - began > 40 * 60_000) throw new Error('CI never came')
    await sleep(15_000)
    const pr = await readPr($, i.pr!)
    if (pr) updatePr(book, i, pr, Date.now())
  }
  console.log(`judged after ${Math.round((Date.now() - began) / 1000)} s:`, i.verdict.size, i.verdict.reasons.join('；'))
}

const before = await main()
const old = await fileOnMain('shop/coupon.py')
await work()
check('a PR is open', i.pr?.state === 'open')
const first = i.pr!
check('merging before CI is refused', (await merge($, book, i))?.includes('CI 还没跑完') && (await main()) === before)

check('sent back', sendBack(i, '未知优惠码不要静默按 0 处理，请在 coupon.py 里用标准库 logging 记一条 warning，再返回 0。'))
await work()
check('the same PR has a second commit', i.status === 'pushed' && i.pr!.number === first.number && i.pr!.head !== first.head)
const diff = await readDiff($, i.pr!)
check('the opinion is in the code', typeof diff === 'object' && diff.some(f => f.path === 'shop/coupon.py' && /\+.*warning/i.test(f.hunks)))
const shown = JSON.parse(await sh(['gh', 'pr', 'view', i.pr!.url, '--json', 'body,commits,headRefOid']))
check('GitHub has it too, with a description that matches', shown.headRefOid === i.pr!.head && shown.commits.length === 2 && shown.body.includes(i.note.slice(0, 20)))

await settled()
const stale = { ...i, pr: { ...i.pr!, head: first.head, openedAt: 0 } }
check('a version other than the one shown is refused', (await merge($, book, stale))?.includes('又有人改过') && (await main()) === before)
check('merge', (await merge($, book, i)) === null && i.pr!.state === 'merged')
const merged = await main()
check('main has the fix', merged !== before && /warning/i.test(await fileOnMain('shop/coupon.py')))
check('its branch is gone, and it is off the person\'s list', (await sh(['git', 'ls-remote', `https://github.com/${slug}.git`, `refs/heads/${i.branch}`])) === '' && standing(i) === 'over')
check('undo', (await undo($, book, i)) === null && i.undo?.state === 'merged')
check('main has the old code again', (await main()) !== merged && (await fileOnMain('shop/coupon.py')) === old)
console.log(`PASS all: ${i.pr!.url} and its undo ${i.undo!.url}`)
