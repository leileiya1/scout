# M6 · 本地诊断工作台验收（2026-12-03）

**结论：原生工作台可在本机 Claude Code 2.1.335 用合成数据运行。** 实测 180×40 终端右侧 dock、78 列 CLI 降级、真实计时任务取消和同名插件面板。没有连接 SSH、真实服务器、业务仓库或模型，没有安装到日常配置，也没有进入 M7。

## 怎么试

首选在项目根运行 `./scripts/verify-m6.sh`：在新建临时 HOME、空工作区、禁网的 PTY 中自动完成核验并清理。也提供[可加载的本地实验包](aiops-m6-local.zip)；解压后的 **aiops-m6/** 才是传给 `claude --plugin-dir` 的目录。不要直接加载未组装的 mods/m6，不要安装到生产或发布到 Marketplace。仅在自备的隔离测试配置、空工作区内手动试用。

| 命令 | 用途 |
|---|---|
| `/aiops-m6` | 宽屏打开原生 Pane，窄屏或不能放置时显示 CLI。九页为 Overview、Targets、Services、Diagnosis、Findings、Evidence、Approvals、Security、History。 |
| `/aiops-m6 run` | 对固定的模拟生产标签目标 fixture-m6 / fixture-api 做两个窗口的 P1 样本投影。只有 composer 命令入口能启动，不接受自由动作或参数。 |
| `/aiops-m6 review` | 同样采样，然后显示 P2 审查卡。仅可点拒绝、输入 `/aiops-m6 skip` 或等 30 秒到期；都不会读取日志。 |
| `/aiops-m6 status`、`/aiops-m6 report`、`/aiops-m6 Evidence` 等 | 查状态、报告或对应页签内容，不触发新诊断。 |
| `/aiops-m6 cancel`、`/aiops-m6 kill` | 取消当前任务，或停止并锁住本模块。Pane 亦提供对应按钮。Esc 只收起 Pane，不表示任务已取消。 |

## 实际诊断及权限

- [状态机](../../core/m6/workflow.ts)覆盖规范 §15.2。从核对目标、发现可用能力、采样、可选审查、分析、验证到报告；失败/取消后不产生新的报告。每个模块实例一个目标并发任务，每次最多两次采样、不重试，任务最多 3 分钟，内存历史最多 16 次，满后拒绝再启动。无跨进程锁、持久审计或远端终止承诺。
- [策略与证据](../../core/m6/policy.ts)复用 M1 的 Registry，核验固定风险、范围、动作和参数；每个窗口只投影 `cpuCount` 的有界整数。合成观测分别为 1 和 4；第一条支持“低于 4 个”的假设，第二条是反证。报告引用本次的两个证据 ID，明确 CPU 数量不能证明饱和或根因。分析是确定性规则，不是假称 Claude 在线分析，也没有可点击的虚构源码定位。
- P2 卡绑定本次运行、项目、目标、服务、环境、模拟身份、动作、lines=10、3 秒和 256 B 等字段。旧卡、变参、拒绝、过期均不触发敏感采集。宿主按钮及外部插件命令不能证明真实人审，**不提供批准按钮或可调用的签票工具**。生产 P3–P5 无审查或执行入口。
- Security 页区分“模拟只读策略”和“未连接的 SSH、未验证的真实指纹、未连接的 Gateway”。只显示固定原因码、最近事件、待审状态与 Kill Switch。无 FS、process、network、store、独立 MCP 或 Web 后端。取消同时撤销原生计时器和旧回调资格，不是只改面板文字。

## 证据与版本差异

| 层次 | 本轮结果 |
|---|---|
| 官方与本机契约 | 旧 2.1.332 门禁[停止](evidence/first.log)；[官方发布](https://github.com/anthropics/claude-code/releases/tag/v2.1.335)与本机均为 2.1.335。对照[官方 Pane API](https://code.claude.com/docs/en/plugins/mods/interface)及[标签指纹](evidence/api.txt)，在隔离 PTY 重生本机声明，主 d.ts SHA-256 为 0473c4145bc63d184095abdbc6a1ab5513095eaa8f621f73a061073bf418e9b7。没有更改用户 CLI 版本或重写旧阶段锁定值。 |
| 静态与核心 | 生成的 tsconfig 严格类型检查、原生 validate --strict、6 个 TS 模块的调用/依赖边界均通过；核心 8 项、73 次断言。覆盖截止、取消、重复回调、投影时停止、无正文泄露、证据引用、审批绑定和留存上限。[最终运行记录](evidence/final.log)。 |
| 原生 test kit | 4 项通过。点选页签、拒绝审查、取消、紧急停止、非 composer 拒绝、错误实例/操作归属、无表面降级。最初把 mount.plugin 当成实际 Pane 所有者导致[断言失败](evidence/mount-target-not-owner.log)；生成声明表明它指定测试操作的归属方。真实所有者另以两个插件验证，而非删除门槛。 |
| 物理终端 | 两份独立插件使用同一 Pane ID，分别画出自己的 dock；M6 报告含 R2-E1、R2-E2。真实取消后等待超过两个采样窗口再查询，仍为 CANCELLED，调度没有跑完两次采样。实际缩到 78 列得到 M6-CLI。[PTY 原始记录](evidence/terminal.ansi.gz)，含终端控制序列，勿直接回放。未验收 Desktop、IDE、Windows 或远端任务取消。 |
| 回归及交付 | 本轮重跑 [M1](evidence/m1.log)、[M3 离线](evidence/m3.log)、[M4 离线](evidence/m4.log)、[M5 离线](evidence/m5.log)；未重复 M2 SSH 或 Linux VM。实验 ZIP 两次独立构建字节一致，逐成员校验见[包指纹](evidence/package.txt)。本地验证不等于目录审核或组织发布批准。 |

**复现与恢复：** `shasum -a 256 -c docs/m6/files.sha256` 验证此阶段交付。要恢复旧文档，在额外工作区副本根执行 `unzip -o docs/m6/pre-m6.zip`，再执行 `shasum -a 256 -c docs/m5/files.sha256`。已在额外副本[验证 45 项](evidence/recovery.log)。此操作不删除新增 M6 文件。原件哈希与变更见[文档指纹](evidence/pre-docs.sha256)、[文档差异](evidence/entry-docs.diff)。

**剩余门槛：** 没有可信逐次人审、真实 Target 授权或安全持久化之前，不开放真实 P2、真实数据接入或持久历史。M2 的 SSH-02/03 未由本阶段关闭。如另行授权 M7，先审查这些遗留项与供应链、验证干净安装/禁用/回退，再单独决定是否发布。

[ADR-017](../adr/017-workbench.md) · [测试规范](../security/test-plan.md) · [命令索引](evidence/commands.md)
