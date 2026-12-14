# AI Ops Mod 研发记录

> Scout 是从这个项目里长出来的产品，说明见[仓库首页](../README.md)。下面是最初的只读运维诊断 Mod 的里程碑记录和安全基线，原样保留。

面向本地 Claude Code 的只读运维诊断 Mod。本仓库当前**已有 M0 宿主核验、M1 离线核心、M2 一次性 SSH Gateway 、M3 隔离 Linux 采集器、M4 被动 Runtime Adapter 、M5 本地源码定位和 M6 隔离诊断工作台**；面向实际服务器的诊断入口未开放。不要将探针安装到日常或生产环境。

- [M6 工作流、原生面板和本地加载说明](m6/README.md) · [本地实验包](m6/aiops-m6-local.zip)
- [M5 源码关联：项目绑定、版本一致性、适用边界与复现](m5/README.md) · [源码定位核心](../core/m5/)
- [M4 五种 Runtime Adapter：指标、实测与限制](m4/README.md) · [能力声明](../core/m4/catalog.ts)
- [M3 通用 Linux 指标、受限日志和实测](m3/README.md) · [采集器](../gateway/m3/) · [TS 能力与证据校验](../core/m3/wire.ts)
- [M2 Gateway：实现、Linux 实测、适用边界与复现](m2/README.md) · [Go 源码](../gateway/m2/)
- [M1 权限审查整改结果与复现](m1/remediation/README.md) · [整改前审查](security/m1-permission-review/README.md)
- [M1 实现与适用范围](m1/README.md) · [纯 TypeScript 核心](../core/m1/session.ts)
- [M0 核验报告与下一阶段门槛](m0/README.md)
- [架构及能力差异](architecture.md) · [ADR](adr/README.md) · [测试规范](security/test-plan.md)
- [本地复核、安装边界与恢复](operations/m0.md)
- [冻结基线](AI_Ops_Mod_Security_Architecture_Codex_Spec_v1.2.md) · [项目规则](../AGENTS.md)
