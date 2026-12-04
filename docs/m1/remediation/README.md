# M1 权限架构整改 · 2026-12-02

**结论：已关闭[上轮独立审查](../../security/m1-permission-review/README.md)的 4 个 FAIL 和 1 个 HOLD。** 同一检查程序在整改前为 60 PASS / 4 FAIL / 1 HOLD（退出 1），整改后为 **65 PASS / 0 FAIL / 0 HOLD**（退出 0）。独立审查脚本、检查预期与历史报告的 [10 项哈希](evidence/independent-hashes.log) 均未变化。验收对象只是本地离线 TypeScript 安全核心，不是生产权限签核。

## 哪些行为变了

| 原审查项 | 整改前实际行为 | 整改后实际行为 |
|---|---|---|
| P-01：staging 申请 P3 | 签出票据，模拟派发 1 次 | 不签票，请求返回 `RISK_DENIED`，派发 0 次。不申请审批也不派发。开发/测试 P3 仍需逐次票据，生产禁令未放宽。 |
| A-01a：撤销时间 | 时钟为 350，记为此前的 100 | 记为 350 |
| A-01b：手动停止时间 | 时钟为 501，记为此前的 100 | 记为 501，发起方为 control |
| A-02：重复撤销 | 返回 false，新增 0 条记录 | 返回 false，新增 1 条控制面拒绝记录；未知、重复、过期票据均不能变回有效。 |
| A-03：超时停止归因 | TIMEOUT 错记为 control，派发 0 次 | TIMEOUT 记为 core，派发仍为 0 次；手动停止仍记为 control。 |

逐项输出：[整改前](evidence/before-review.jsonl) → [整改后](evidence/after-review.jsonl)。在 v1.2 未授予 staging 主动诊断权限的情况下，这里选择明确拒绝，而非将 staging 视为测试环境；未改写正式基线。依据见 [ADR-006](../../adr/006-production-readonly.md)。

撤销先删除票据，再读时钟和记审计；时钟抛错、倒退或无效时，不伪造时间戳，使用 `atMs: null`，会话停止。日志只保存闭集原因与内部序号（或 null），不保存 bearer 或输入文本。审计无空间时，不承诺无限记录后续拒绝；用预留的停止位置记录核心停用，不再派发。见 [ADR-010](../../adr/010-audit.md) 和[故障测试](../../../tests/m1/remediation.test.ts)。

## 停止范围

- **停止一个会话**：`s.control.stop()` 不影响另一个会话。原审查中的 `observation.stop-scope` 仍观察到另一个会话可运行；这不是“全部停止”的证据。
- **同一宿主模块内紧急停止**：`stopAllOfflineSessions()` 仅供可信宿主调用。它先关闭准入，再清空已登记会话的审批。新会话不能签票或派发；排队工作的派发数为 0；已派发一次的任务不返回 evidence。停止不可复位，重复调用不重复记停止事件。每个客户端仍只有 `run`。
- [独立进程的宿主测试](../../../tests/m1-host/stop.test.ts)覆盖两个模拟目标、已派发/排队/空闲/新会话、故障时钟、失效票据和 256 个活跃会话的登记上限。**此入口不停止其他模块副本、worker、其他进程或真实远端任务，也不跨重启保留策略**。见 [ADR-012](../../adr/012-budgets.md)。

## 复核

从仓库根目录执行。脚本使用本机已有工具、临时 HOME 和禁网测试环境，没有安装依赖、连接服务器或注册模型工具。

| 命令 | 本次结果 |
|---|---|
| `./scripts/verify-m1.sh` | Bun 1.3.14、TS 5.9.3 strict/noEmit 通过；116 个核心测试及 1 个独立宿主停止测试通过，无失败。[日志](evidence/after-suite.log) |
| `./docs/security/m1-permission-review/check.sh` | 5 个被审模块，静态检查未报问题；65 PASS。审查与单元测试是不同口径，不相加当覆盖率。[逐项记录](evidence/after-review.jsonl) |
| `./scripts/verify-m0.sh test` | 本机 Claude Code 2.1.332；本地校验及 4 个探针回归通过。[日志](evidence/m0.log)仍提示上架缺许可证，**不代表 Marketplace 验收**。未重新做交互式 Pane 或官方最新 API 核验，本次未改宿主接入。 |
| `python3 docs/m1/remediation/verify-recovery.py` | 在独立临时目录还原 13 个原件，复核初验 M1 清单 27/27 和原审查清单 10/10。[结果](evidence/recovery.log) |

[命令记录](evidence/commands.txt) · [最终退出码](evidence/exit-status.txt) · [实现、测试与文档差异](evidence/changes.diff) · [当前交付 SHA-256](files.sha256)。

## 剩余门槛

没有接入真实审批、SSH 或 Gateway，也没有添加 MCP、外部执行器或 Shell。可信人审来源、批准参数摘要及失效时间的可追溯存证、独立持久审计、跨进程停用和远端强制只读仍未验证。不能用本报告批准真实 P2/P3。若另行授权 M2，先在离线协议夹具验证独立的服务端授权和资源限制；再在一次性隔离环境验证身份、只读账户与取消，不从真实服务器开始。

## 恢复到整改前

1. 先从仓库根运行 `shasum -a 256 -c docs/m1/remediation/files.sha256`。如有后续改动，先另存，不要覆盖它们。
2. **在工作区副本**中解开[原件归档](pre-fix.zip)到副本根目录，按归档里的相对路径覆盖 13 个文件；保留脚本可执行位。将本次新增的 `tests/m1/remediation.test.ts`、`tests/m1-host/stop.test.ts` 和 `docs/m1/remediation/` 移出副本（自行保留证据）。不要删除整个 tests、docs 或未跟踪目录。
3. 在副本分别运行 `shasum -a 256 -c docs/m1/files.sha256` 与 `shasum -a 256 -c docs/security/m1-permission-review/files.sha256`。历史清单用于识别旧版本，不应拿它代替整改后清单。恢复不涉及服务器配置；回到旧版本也会重新带回这 5 项审查结果。
