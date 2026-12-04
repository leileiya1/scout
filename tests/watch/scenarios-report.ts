// What came of each case in a scenarios.py run: found or not, fixed or only analysed, proven, reviewed, and how the
// rules judge it if CI passed. Usage: bun scenarios-report.ts <dir of the run>
import { judge } from '../../mods/watch/hooks/judge'

const dir = process.argv[2]!
const book = JSON.parse(await Bun.file(`${dir}/final-state.json`).text())
const events = await Bun.file(`${dir}/final-events.json`).exists() ? JSON.parse(await Bun.file(`${dir}/final-events.json`).text()) : []
const sh = (args: string[], cwd?: string) => {
  const p = Bun.spawnSync(args, { cwd, stdout: 'pipe', stderr: 'pipe' })
  return { ok: p.exitCode === 0, out: p.stdout.toString() }
}
const ci = { number: 0, url: '', title: '', head: '', openedAt: 0, state: 'open', checks: 'pass', isMergeable: true, isChanged: false, hasCi: true }
for (const i of book.incidents) {
  const where = i.finding.kind === 'crash' ? `${i.finding.file}:${i.finding.line}` : `exit ${i.finding.code}${i.finding.isOutOfMemory ? ' OOM' : ''}`
  const verdict = i.status === 'pushed' ? judge({ ...i, pr: ci, verdict: null }, [], Date.now()) : null
  let tests = ''
  if (i.branch) {
    const check = `${dir}/check-${i.id}`
    sh(['git', 'clone', '-q', '-b', i.branch, `${dir}/remote.git`, check])
    tests = sh(['python3', '-m', 'unittest', '-q'], check).ok ? '分支上测试通过' : '分支上测试失败'
  }
  console.log(`#${i.id} ${i.name} ${where} ×${i.count} [${i.places.join(', ')}]`)
  console.log(`   ${i.status}${i.title ? ` · ${i.title}` : ''} · 证明 ${i.proof ?? '-'} · 审查 ${i.review ? (i.review.isOk ? '没问题' : '有意见') : '-'} · ${tests}`)
  console.log(`   改动 ${i.changes.map((c: any) => `${c.path} +${c.added}-${c.removed}`).join('，') || '-'}`)
  if (verdict) console.log(`   假设 CI 通过：${verdict.size === 'small' ? '小问题' : `大问题（${verdict.reasons.join('；')}）`}`)
  console.log(`   说明：${(i.note || '').replace(/\s+/g, ' ').slice(0, 260)}`)
  if (i.review && !i.review.isOk) console.log(`   审查意见：${i.review.summary.replace(/\s+/g, ' ').slice(0, 200)}`)
}
console.log('\n动态：')
for (const e of events.filter((e: any) => e.box.startsWith('scn-') || e.incident !== null)) console.log(`  ${new Date(e.at).toTimeString().slice(0, 8)} ${e.level} ${e.box || e.host} ${e.text}`)
