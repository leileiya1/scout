// One fix for real, without a server: the module's own fix() on a project with a remote of its own, with what its sandboxed
// runs print. Uses the model. The fix/ branch goes to the project's origin, so let that be a local one.
// Usage: bun fix-one.ts <new-dir> <project> <test command> <file of the trace> <line>
import { mkdirSync, realpathSync } from 'node:fs'
import { fix } from '../../mods/watch/hooks/fix'
import { emptyBook, record, takeNext } from '../../mods/watch/hooks/incidents'
const [dir, repo, test, file, line] = process.argv.slice(2) as string[]
const $: any = {
  clock: { now: async () => Date.now(), sleep: (ms: number) => new Promise(d => setTimeout(d, ms)), after: (ms: number, f: () => void) => { const t = setTimeout(f, ms); return { cancel: () => clearTimeout(t) } } },
  fs: { write: async (path: string, text: string) => void (await Bun.write(path, text)) },
  env: { get: async (n: string) => process.env[n] },
  process: {
    run: async (argv: string[], init: any = {}) => {
      const p = Bun.spawn(argv, { cwd: init.cwd, stdin: new Blob([init.stdin ?? '']), stdout: 'pipe', stderr: 'pipe' })
      const [stdout, stderr] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()])
      const exitCode = await p.exited
      if (argv[0]!.includes('sandbox-exec')) console.log(`== Scout's own run: exit ${exitCode}\n${(stdout + stderr).trim().slice(0, 1500)}`)
      return { exitCode, stdout, stderr }
    },
    spawn: async function* ({ argv, cwd, input, env }: any) {
      const p = Bun.spawn(argv, { cwd, stdin: new Blob([input]), stdout: 'pipe', stderr: 'inherit', env: { ...process.env, ...env } })
      yield { stream: 'stdout', text: await new Response(p.stdout).text() }
      console.log('== files beside the clone:', await new Response(Bun.spawn(['/bin/ls', '-la', cwd, `${cwd}.tmp`]).stdout).text())
      return { code: await p.exited, signal: null }
    },
  },
}
mkdirSync(dir!, { recursive: true })
const book = emptyBook()
const { incident: i } = record(book, { host: 'lab', container: 'shop', repo: repo!, root: '/src', test: test! }, { kind: 'crash', error: 'TypeError', file: file!, line: Number(line), commit: null, at: new Date().toISOString() })
takeNext(book, Date.now())
const r = await fix($, realpathSync(dir!), 'sonnet', i, s => console.log('--', s))
console.log(JSON.stringify({ status: r.status, title: r.title, note: r.note, proof: r.proof, review: r.review, changes: r.changes }, null, 1))
