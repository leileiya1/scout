// Small or big is decided here, by rules, never by what Claude says of its own work.
// Small ones are merged without a press only in projects the person has let go (autopilot.ts).
import type { Incident } from './incidents'
import { t } from './i18n'

export type Change = Readonly<{ path: string; added: number; removed: number; isTest: boolean; isNew: boolean }>
export type Verdict = Readonly<{ size: 'small' | 'big'; reasons: readonly string[]; at: number }>

export const LIMITS = { files: 2, lines: 30, perDay: 3 }
const DAY_MS = 24 * 60 * 60_000

const TEST = /(^|\/)(tests?|__tests__|specs?)\/|(^|\/)(test_[^/]+|[^/]+[_.](test|spec)\.[a-z]+)$/i
export const isTestPath = (path: string) => TEST.test(path)

const word = (w: string) => new RegExp(`(^|[/_.-])(${w})`, 'i')
const SENSITIVE: readonly [RegExp, string, string][] = [
  [word('auth|login|session|permission|password|passwd|secret|token|credential|crypto|acl|rbac'), '登录或权限', 'login or permissions'],
  [word('pay|payment|billing|refund|invoice|order|price|wallet'), '支付或金额', 'payments or money'],
  [/migrat|schema|\.sql$/i, '数据库结构', 'the database schema'],
  [/(^|\/)(requirements[^/]*\.txt|pyproject\.toml|setup\.(py|cfg)|Pipfile|package\.json|go\.(mod|sum)|pom\.xml|build\.gradle[^/]*)$|\.lock$|-lock\.[a-z]+$/i, '依赖', 'dependencies'],
  [/(^|\/)(Dockerfile|Makefile|Procfile)|compose[^/]*\.ya?ml$|(^|\/)(deploy|k8s|helm|terraform|infra)\/|\.env|(^|\/)(conf|config|settings)[/.]/i, '部署或配置', 'deployment or configuration'],
]

// Why a small one may be merged without a long look: each thing that holds, in a few words.
export function whySmall(i: Incident): string[] {
  const code = i.changes.filter(c => !c.isTest)
  const lines = code.reduce((n, c) => n + c.added + c.removed, 0)
  return [t(`只改了 ${code.length} 个文件 ${lines} 行`, `${code.length} file${code.length === 1 ? '' : 's'}, ${lines} line${lines === 1 ? '' : 's'}`), t('没碰敏感代码', 'no sensitive code'), t('测试证明修好了', 'a test proves it'), t('审查通过', 'review passed'), t('CI 通过', 'CI passed')]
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
  if (code.length === 0) reasons.push(t('没有改业务代码', 'no application code changed'))
  if (code.length > LIMITS.files) reasons.push(t(`改了 ${code.length} 个业务文件，超过 ${LIMITS.files} 个`, `${code.length} files changed, more than ${LIMITS.files}`))
  if (lines > LIMITS.lines) reasons.push(t(`改了 ${lines} 行业务代码，超过 ${LIMITS.lines} 行`, `${lines} lines changed, more than ${LIMITS.lines}`))
  for (const [pattern, zh, en] of SENSITIVE) {
    const hit = code.find(c => pattern.test(c.path))
    if (hit) reasons.push(t(`碰到${zh}：${hit.path}`, `touches ${en}: ${hit.path}`))
  }
  if (i.changes.some(c => c.isTest && c.removed > 0)) reasons.push(t('改动或删除了已有的测试', 'changes or removes existing tests'))
  if (i.proof === 'untested') reasons.push(t('没有配置测试命令，没法验证', 'no test command set, so nothing proves it'))
  if (i.proof === 'not_reproduced') reasons.push(t('新测试在修复前也能通过，没有证明修好了这个问题', 'the new test passes without the fix too, so it proves nothing'))
  if (!i.review) reasons.push(t('没有完成独立审查', 'the second review did not finish'))
  else if (!i.review.isOk) reasons.push(t('独立审查有意见', 'the second review has concerns'))
  if (pr.checks === 'none') reasons.push(pr.hasCi ? t('CI 一直没有启动', 'CI never started') : t('仓库没有 CI', 'the repository has no CI'))
  if (pr.checks === 'fail') reasons.push(t('CI 没有通过', 'CI failed'))
  if (pr.isMergeable === false) reasons.push(t('和主分支有冲突', 'conflicts with the main branch'))
  if (pr.isChanged) reasons.push(t('PR 开出后又有人改过', 'someone changed the PR after it opened'))
  const at = i.verdict?.at ?? now
  const earlier = all.filter(x => x !== i && x.verdict?.size === 'small' && x.verdict.at <= at && at - x.verdict.at < DAY_MS).length
  if (reasons.length === 0 && earlier >= LIMITS.perDay) reasons.push(t(`今天已经有 ${LIMITS.perDay} 个小问题`, `already ${LIMITS.perDay} small fixes today`))
  return { size: reasons.length === 0 ? 'small' : 'big', reasons, at }
}
