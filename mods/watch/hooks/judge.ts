// Small or big is decided here, by rules, never by what Claude says of its own work.
// Small ones are merged without a press only in projects the person has let go (autopilot.ts).
import type { Incident } from './incidents'

export type Change = Readonly<{ path: string; added: number; removed: number; isTest: boolean; isNew: boolean }>
export type Verdict = Readonly<{ size: 'small' | 'big'; reasons: readonly string[]; at: number }>

export const LIMITS = { files: 2, lines: 30, perDay: 3 }
const DAY_MS = 24 * 60 * 60_000

const TEST = /(^|\/)(tests?|__tests__|specs?)\/|(^|\/)(test_[^/]+|[^/]+[_.](test|spec)\.[a-z]+)$/i
export const isTestPath = (path: string) => TEST.test(path)

const word = (w: string) => new RegExp(`(^|[/_.-])(${w})`, 'i')
const SENSITIVE: readonly [RegExp, string][] = [
  [word('auth|login|session|permission|password|passwd|secret|token|credential|crypto|acl|rbac'), '登录或权限'],
  [word('pay|payment|billing|refund|invoice|order|price|wallet'), '支付或金额'],
  [/migrat|schema|\.sql$/i, '数据库结构'],
  [/(^|\/)(requirements[^/]*\.txt|pyproject\.toml|setup\.(py|cfg)|Pipfile|package\.json|go\.(mod|sum)|pom\.xml|build\.gradle[^/]*)$|\.lock$|-lock\.[a-z]+$/i, '依赖'],
  [/(^|\/)(Dockerfile|Makefile|Procfile)|compose[^/]*\.ya?ml$|(^|\/)(deploy|k8s|helm|terraform|infra)\/|\.env|(^|\/)(conf|config|settings)[/.]/i, '部署或配置'],
]

// Why a small one may be merged without a long look: each thing that holds, in a few words.
export function whySmall(i: Incident): string[] {
  const code = i.changes.filter(c => !c.isTest)
  const lines = code.reduce((n, c) => n + c.added + c.removed, 0)
  return [`只改了 ${code.length} 个文件 ${lines} 行`, '没碰登录、支付、数据库、依赖和配置', '新测试修复前失败、修复后通过', '第二个 Claude 审查没意见', 'CI 通过']
}

// How sure the checks make it, in a word: all of them held and it is tiny, all held, or something did not.
export function sureOf(i: Incident): 'high' | 'medium' | 'low' {
  const code = i.changes.filter(c => !c.isTest)
  const lines = code.reduce((n, c) => n + c.added + c.removed, 0)
  if (i.proof !== 'proven' || !i.review?.isOk || i.pr?.checks !== 'pass' || code.length === 0) return 'low'
  return code.length === 1 && lines <= 10 ? 'high' : 'medium'
}

// Null while GitHub is still deciding. Anything missing or unsure counts as big.
export function judge(i: Incident, all: readonly Incident[], now: number): Verdict | null {
  const { pr } = i
  if (!pr || pr.checks === 'pending' || (pr.isMergeable === null && pr.state === 'open')) return null
  const code = i.changes.filter(c => !c.isTest)
  const lines = code.reduce((n, c) => n + c.added + c.removed, 0)
  const reasons: string[] = []
  if (code.length === 0) reasons.push('没有改业务代码')
  if (code.length > LIMITS.files) reasons.push(`改了 ${code.length} 个业务文件，超过 ${LIMITS.files} 个`)
  if (lines > LIMITS.lines) reasons.push(`改了 ${lines} 行业务代码，超过 ${LIMITS.lines} 行`)
  for (const [pattern, label] of SENSITIVE) {
    const hit = code.find(c => pattern.test(c.path))
    if (hit) reasons.push(`碰到${label}：${hit.path}`)
  }
  if (i.changes.some(c => c.isTest && c.removed > 0)) reasons.push('改动或删除了已有的测试')
  if (i.proof === 'untested') reasons.push('没有配置测试命令，没法验证')
  if (i.proof === 'not_reproduced') reasons.push('新测试在修复前也能通过，没有证明修好了这个问题')
  if (!i.review) reasons.push('没有完成独立审查')
  else if (!i.review.isOk) reasons.push('独立审查有意见')
  if (pr.checks === 'none') reasons.push(pr.hasCi ? 'CI 一直没有启动' : '仓库没有 CI')
  if (pr.checks === 'fail') reasons.push('CI 没有通过')
  if (pr.isMergeable === false) reasons.push('和主分支有冲突')
  if (pr.isChanged) reasons.push('PR 开出后又有人改过')
  const at = i.verdict?.at ?? now
  const earlier = all.filter(x => x !== i && x.verdict?.size === 'small' && x.verdict.at <= at && at - x.verdict.at < DAY_MS).length
  if (reasons.length === 0 && earlier >= LIMITS.perDay) reasons.push(`今天已经有 ${LIMITS.perDay} 个小问题`)
  return { size: reasons.length === 0 ? 'small' : 'big', reasons, at }
}
