# M7 · 隔离用户与维护人手册

**当前允许：复验固定合成包。当前禁止：公开安装指引、提交 Marketplace、导入业务服务器或源码、开放真实审批。** 本地 Marketplace 生命周期的成功不是组织授权、目标授权或公共目录审核。

## 用户：怎样安全地看这个版本

1. 在本仓库根，先运行 `shasum -a 256 -c docs/m6/files.sha256`。不一致就停，不尝试以最新下载或重打包替换。
2. 在符合[前置条件](../m6/README.md)的 macOS ARM64 上，运行 `./scripts/verify-m6.sh`。脚本在临时 HOME、配置目录、空工作区和禁网 PTY 中加载同源实验件；不要求提供 Claude 提示、服务器地址、真实 key 或业务仓库。若版本门禁拒绝，保留错误，不为通过而自动更新/降级。
3. 命令为 `/aiops-m6`（宽屏 Pane，窄屏 CLI）、`run`（合成 CPU 两次）、`review`（仅拒绝或到期）、`status`、`report`、`cancel`、`kill`，各子命令均跟在 `/aiops-m6` 后。Esc 只是收起界面；紧急停止后查状态并退出实验会话。命令与审批截止同时发生时，终态存在[已知限制 A4](README.md)，不要依赖界面字样证明远端已停止。
4. 要核对打包件及**用户级、跨本地项目**的发现/卸载，运行 `python3 -I -B tests/m7/package_audit.py`。它从固定 [ZIP](../m6/aiops-m6-local.zip) 创建临时本地目录源，实际禁网执行 CLI。日志中的 user scope 属于临时配置，绝非默认用户。不要把测试目录登记在日常或组织配置。

## 发布负责人：哪些已演练，哪些没有

| 场景 | 本次观察 | 放行条件 |
|---|---|---|
| 干净环境、工件变更、插件装载 | 内容不符在 staging 前终止；十个成员逐字节一致；一般 strict 校验、原生测试通过。 | 另须独立签核来源、版本和最终字节。 |
| 本地 Marketplace / 使用范围 | 临时用户配置添加本地源、安装，在第二空项目查询到同一已启用插件；禁用变为 disabled，再启用；卸载后列表无此插件；同版重装、二次卸载并移除源。 | 这是跨项目**可见性**，不自动授权任何项目；不是多项目真实 Target 访问。 |
| 公共目录 | 对同一包运行 `claude plugin validate … --strict --profile directory`，**退出 1，LICENSE_MISSING**；图标仅警告。普通 strict 能通过不矛盾。[逐命令原始结果](evidence/package.log) | 由权利人选择许可，重新冻结包、复跑；本地目录预检也不替代平台的服务端安全和政策审核。 |
| 组织禁止 Mod / 更新失败 / 旧版 | 未在受管租户或专用受管 OS 上实测拒载；未在已有真实签核旧版的环境模拟升级失败，未验证版本间回退。 | 用独立隔离受管环境证明拒绝优先且不执行任何 hook；两份可核验版本、故障时保持旧版或安全禁用、重启验证、独立审批。无旧版则保持禁用。 |

**本轮回退：** 没有修改运行时或现有 0.6.0 包。临时插件的实际恢复顺序是 disable → 检查 disabled →（验证 enable）→ uninstall → 检查无条目；最终卸载并移除本地源，临时目录销毁。[原始结果](evidence/package.log)。已经加载的会话另应结束后再核查；本实验没有证实卸载能中断其他进程的在途操作。

**审计文件的恢复方式：** 若要获得不含本次新增物的审前副本，只在额外副本中将 `docs/m7/`、`tests/m7/`、`docs/adr/008-local-isolation.md`、`docs/adr/013-release-gates.md` 移到副本外，复核 M6 原清单。可执行 `python3 -I -B tests/m7/recovery.py`，脚本自行创建额外临时副本；不会覆盖当前工作区。[恢复记录](evidence/recovery.log)。这不是旧发行版降级演练。

## §19 事件响应：先隔离，不复制秘密

| 信号 | 立即处置 | 由独立责任人确认恢复 |
|---|---|---|
| 专用 key 疑似泄露 | 停止所有相关客户端、禁用 Target；管理员撤销对应公钥并处理已建立的连接；只留关联 ID 和时间 | 核查 sshd/动作记录、轮换专用 key、带外核对指纹、重新审批。仅[历史 VM 撤销新连接](../m2/ssh-01-fix/evidence/after.jsonl)有独立实证。 |
| Gateway 或映射可能被修改 | 停用 Target；保全二进制、配置哈希及受控日志 | 对照独立来源和安装记录；核对所有者、权限、有效 sshd 配置、身份、负向回归后再决定。 |
| Adapter 或候选包来源异常 | 禁用该版本及其 Action，不扩大权限、不尝试在线换包 | 复核受影响范围、权限、IO、依赖、审核者；重建安全版本并重新冻结。 |
| 疑似 D3 进入上下文 | 立即停止诊断与后续输出，隔离会话/报告缓存，只记来源、范围、时间和匿名关联 ID，不复制原文 | 由数据/凭据负责人轮换撤销、按组织流程评估已送达的数据。在本地删除不能撤回已送出的内容。 |

以上为操作方案，**不是四类事件均已在组织内演练**。当前 Kill Switch 的证据是模块/实例内；不要把它当作全组织撤权。

## 维护人复验命令（仓库根）

| 命令与输入 | 对应原始记录 |
|---|---|
| `shasum -a 256 -c docs/m6/files.sha256`，比较审前审后；`shasum -a 256 -c docs/m7/evidence/source.sha256`；`shasum -a 256 -c docs/m7/files.sha256` | [审前](evidence/subject-before.log)／[审后](evidence/subject-after.log)／[被审源码](evidence/source.sha256) |
| `for n in 1 2 3 4 5 6; do "./scripts/verify-m${n}.sh" || exit 1; done`，逐项核对脚本退出码和末尾输出 | [退出码](evidence/exit.txt)，每阶段 m1.log–m6.log |
| `./docs/security/m1-permission-review/check.sh`；`/usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network*)' "$(command -v bun)" test tests/m7/boundaries.test.ts` | [独立审查](evidence/m1-review.jsonl)／[新负向测试](evidence/boundaries.log) |
| 将 `M2_LAB_IMAGE`、`M3_LAB_IMAGE`、`M4_LAB_IMAGE` 分别指向同一原有、核验过的 ARM64 镜像，再分别执行 `./scripts/verify-m2-linux.sh`、`./scripts/verify-m3-linux.sh`、`./scripts/verify-m4-linux.sh`；禁止传入真实目标。 | 镜像 SHA-256：`7e938df669e3b1923595eeda97aa28569350c5283e05a835cc912a2486a54934`。[退出码](evidence/vm-exit.txt) |
| `python3 -I -B tests/m7/advisories.py`。仅工具和公开公告库下载需联网；下载数据库会随时间变化，比较库的日期和摘要。 | [三次扫描](evidence/advisories.log)／[退出](evidence/advisories.exit) |
| `python3 -I -B tests/m7/package_audit.py`；`python3 -I -B tests/m7/recovery.py` | [安装逐命令输出](evidence/package.log)／[恢复](evidence/recovery.log) |
 
M0 及独立 M5 原生探针保留各自 2.1.332 门禁，未冒充在 2.1.335 上重验；现行 ZIP 只通过其所需 2.1.335 契约，不保证下个宿主版本。整个流程不创建发布标签、变更组织政策、提交目录或重连目标。
