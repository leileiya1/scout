# 决策索引

[ADR-014：M2 单请求 SSH、固定账号与不可扩大授权的实验 Registry](014-m2-gateway.md)。

| 编号 | 决策 | 当前状态 |
|---|---|---|
| [017](017-workbench.md) | M6 原生工作台、审批与取消边界 | 2.1.335 本地隔离，非生产执行器 |
| [016](016-source-locator.md) | M5 项目根、构建证据与提交树定位 | 仅本地合成仓库；无线上证明或任意源码读取 |
| [007](007-runtime-adapters.md) | 内置 Runtime Adapter、安全审核与来源边界 | 隔离被动指标；未作发布签核 |
| [015](015-linux-collector.md) | M3 只读 Linux 采集及日志授权 | 一次性 Linux ARM64 VM，本地调用，SSH 不扩大 |
| [001](001-mods.md) | Mods API 与入口 | 2.1.332 本机验证 |
| [002](002-gateway.md) | 远端语言与部署 | Linux ARM64 静态构建及隔离 VM 实测 |
| [003](003-forcecommand.md) | SSH 强制入口 | 隔离 sshd + 受限登录程序已验证；不作生产模板 |
| [004](004-protocol.md) | 有界结构化协议 | 握手子集已完成 Go / TS 双端验证 |
| [005](005-policy.md) | 显式授权、双端复核 | 本地离线核心已验证；真实执行未开放 |
| [006](006-production-readonly.md) | 生产只读 | M1 离线 |
| [009](009-data.md) | 数据分级与脱敏 | M1 离线 |
| [010](010-audit.md) | 审计与保留 | M1 内存 |
| [011](011-capability.md) | Capability 模型 | M1 固定注册表 |
| [012](012-budgets.md) | 预算与取消 | M1 协作式；M2 已测握手进程的上限、断线与恢复 |

008 账户隔离、013 发布门槛仍预留。M0 原始 ADR 不覆盖，具体阶段状态见此索引。
