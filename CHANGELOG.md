# 变更记录

## 2026-12-03 · M6 隔离诊断工作台
新增原生九页 Pane、CLI、可取消的合成诊断、关联正反证据的报告和本次会话历史。P2 只能审阅、拒绝或到期，不开放真实数据或生产操作。[验收](docs/m6/README.md)。

## 2026-12-02 · M5 本地源码关联
按 Project/Target/Service 绑定提交、产物 SHA-256 和审核行号；版本不符只输出警告。分开验收真实合成 Git 读取与原生 Mod 测试夹具。[验收与限制](docs/m5/README.md)。

## 2026-12-02 · M4 被动 Runtime Adapter
新增 JVM、Go、Python、Node.js、.NET 的内置声明、被动快照读取及 TS 校验。未知运行时可另行请求已授权 M3 能力；未接入真实 Target、SSH 或模型。见 [M4 验收](docs/m4/README.md)。

## 2026-12-02 · M3 隔离 Linux 诊断
新增七类被动只读指标、受限日志计数、Docker 不支持路径及逐项 VM 验收；未改变 M2 SSH 二进制、动作注册表或 Mod 权限。见 [M3](docs/m3/README.md)。

## 2026-12-02 · M2 SSH-01
Gateway 对全部 Go OS 线程设置 no_new_privs，常规隔离回归不再只检查首线程。见 [整改和版本证据](docs/m2/ssh-01-fix/README.md)。

## 2026-12-02 · M2 SSH Gateway
新增 Go 单请求 Gateway、固定传输描述和 TS 回包验证、ForceCommand 专用入口及一次性 Linux/SSH 验证。唯一动作是无采集的协议检查，未开放真实 Target。见 [M2 验收](docs/m2/README.md)。

## 2026-12-02 · M1 权限审查整改
预发布环境不再签发或执行 P3；撤销和停止记录实际事件时间、发起方和拒绝结果。保留单会话停止，新增仅可信宿主可用的同模块多会话紧急停止；未增加模型工具或远程权限。见[原审查的前后对照和恢复方法](docs/m1/remediation/README.md)。

## 2026-12-02 · M1
新增离线 Policy/Registry、审批模拟、证据分级与投影、内存审计和停止开关；无远程执行器，无 Mod 权限扩展。详见 [M1 验收](docs/m1/README.md)。

## 2026-12-01 · M0
新增本机版本与原生 API 核验、独立测试夹具、隔离复核工具、ADR 001–005、架构及测试门槛。没有产品核心、Gateway、目标或生产权限。本次未提交、未打标签、未发布。
