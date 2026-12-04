# M5 · 本地源码关联验收（2026-12-02）

**已验证：** 给定明确授权的 Project/Target/Service 和一条可信部署证据，可以返回**特定 Git 提交**中的文件与行号。Build ID、commit 或源文件身份不一致时，只返回警告，没有路径或行号。全程未连接运维服务器，未读取真实业务仓库。

## 关联是怎样成立的

1. [TS 项目注册表](../../core/m5/registry.ts)在仓库外接收明确绑定：项目 ID、根句柄 ID、目标、服务、预期 commit、产物 SHA-256，以及构建时审核的 site → 相对文件、blob、行号。项目可有多个部署，但一个 Target/Service 只能指向一个项目；没有“按同名服务或当前目录猜项目”的后备路径。只接受标记为 D1 的定位元数据，不接收 D2/D3 正文。
2. [TS 定位器](../../core/m5/resolver.ts)需要可信宿主授予 P0 `source.locate` 并注入观察值。请求方只给一个 evidence ID，不能给目录、路径、行号、Git 参数或新的授权。证据所属 Project/Target/Service、部署 commit 和产物摘要必须先通过；不通过不调用本地读取器。
3. [本地 POSIX 读取器](../../local/m5/git_metadata.py)接收已固定的目录描述符及设备/inode，分段以 no-follow 打开 Git 元数据，不执行 Git、不调用 Shell。校验本地 HEAD、逐级提交树、文件模式及 blob 标识，返回前复核 HEAD 和 .git 目录身份。源码 blob 和工作树均不打开；相对位置来自允许的 `src/` 单文件清单，而不是遍历仓库。二进制、证书、环境文件、隐藏目录及构建目录无读取路径。
4. 模型侧没有配置、读盘或审批接口。本阶段实验结果包括 evidence ID、绑定范围、提交、构建摘要和已审核的位置。审计只含会话、目标、服务、项目、证据、固定动作、顺序和判定，不含路径、原始异常或代码。写前审计失败不读，终态审计失败不交付；一次会话限 20 次、3 分钟、同时 1 次，实验监督器另外限制读取子进程 4 秒。没有真实审计存储、签名或长期运行的 Agent。

## 可检查的行为差异

| 输入或条件 | 实测结果 |
|---|---|
| 两个独立临时 Git 仓库、同名 `api` 服务 | 分别定位到各自 commit 的 `src/Calc.py:4`；两份源码与编译产物不同。产物是实际编译的 checked-hash Python 字节码，不执行。独立测量模拟部署副本，不从发布映射抄回 Build ID。 |
| 只改变部署副本一字节；或部署 commit 不匹配 | 分别得到 `BUILD_MISMATCH`、`COMMIT_MISMATCH`，仓库读取次数均为零。跨项目/目标或未知证据不能借用同名服务。 |
| 本地 HEAD 已变化；或发布映射的 blob 写错 | 即便服务名和相对路径都正确，也分别报告 `COMMIT_MISMATCH`、`SOURCE_MISMATCH`，没有源码位置。 |
| 工作树源文件改为指向合成环境文件的链接 | 仍只可返回原提交的定位；跟踪测试断言没有打开源码 blob、工作树或环境文件。**引用不是“当前工作树第 4 行”**。提交树中本来就是链接则拒绝。 |
| Git 元数据链接、权限不对、目录替换、读时切换 HEAD、重复/坏数据或超限压缩对象 | 读取失败，不把异常原文传给调用方。测试含在打开前替换为链接、在打开后换 .git 目录和根目录被替换的确定性交错。 |
| 原生 Mod 夹具 | 只注册一条本地命令，输入路径即拒绝。输出来自已核验并封入测试包的合成定位，不证明原生宿主拥有安全的实时仓库读取能力。 |

## 验证与复现

在项目根、原工具链上运行：

```sh
./scripts/verify-m5.sh
./scripts/verify-m5-host.sh
shasum -a 256 -c docs/m5/files.sha256
```

- [SRC01 原始记录](evidence/verified.log)：TypeScript 5.9.3 strict、四个 TS 模块依赖面检查；10 项核心测试、13 项读取器测试（含实际文件系统）、两个真实合成 Git 仓库贯通 TS。测试用临时 HOME、固定 Git 命令创建自有仓库；macOS 沙箱禁网。产物构建/测量在测试夹具，运行时定位器不读构建产物。
- [宿主记录](evidence/host.log)：本机 Claude Code 2.1.332，原生 `plugin validate --strict` 和 2 个原生 test kit 用例。另在隔离 PTY 重生本机声明，主声明 SHA-256 与 M0 锁定值相同，并用生成的 tsconfig 对临时 Mod 严格类型检查。首次因夹具清单缺 author [严格验证失败](evidence/host-first.log)，补明归属后重跑。非 Marketplace 发行测试；项目尚未指定发布许可证。
- 同日复核 [Anthropic Mods API](https://code.claude.com/docs/en/plugins/mods/api) 和 [官方最新发布 2.1.334](https://github.com/anthropics/claude-code/releases/tag/v2.1.334)。[发布元数据及标签声明指纹](evidence/api.txt)已留存；Markdown 抓取返回 403 时改从官方 HTML 核对。没有升级 CLI，也不把最新版文档或 Pane 新能力当成本机已支持。
- [变更前 M4 哈希](evidence/pre-m4.log) 与[离线回归](evidence/pre-m4-tests.log)通过；本轮另跑 [M0](evidence/m0.log)、[M1](evidence/m1.log)、[M3 离线](evidence/m3.log)。没有重复跑 M2 SSH 或 M3/M4 Linux VM；历史 VM 结果仍以各自报告为准。

## 限制、恢复与后续门槛

- 当前支持受控本地文件系统上的普通 .git 目录、SHA-1 loose objects，以及 main 的 loose ref 或 detached HEAD。不支持 packed-only 对象或 refs、linked worktree、子模块、SHA-256 Git 库、任意分支、DWARF/JS sourcemap 或运行栈自动符号化。超出范围时安全失败，不调用系统 Git 兜底。单个压缩前后元数据对象各限 64 KiB；只走指定文件的树链。
- **行号来源及信任边界：** 行号和允许外显的文件名由可信构建映射提供，不是通过源码正文推断。对象校验不等于验证发布签名、源码 blob 仍在本地、部署真伪或防得住失陷的同 UID 管理程序。不在宿主上扫描 Home；不上传仓库、开启真实项目、发布插件或将位置解释为故障根因。
- M5 不替换 M1–M4 源码/二进制。恢复文档时，在**额外工作区副本**根执行 `unzip -o docs/m5/pre-m5.zip`，再执行 `shasum -a 256 -c docs/m4/files.sha256`；[恢复记录](evidence/recovery.log)验证了 M4 清单。该操作保留新增 M5 文件，不变更宿主配置。已有文档差异见[补丁](evidence/entry-docs.diff)。
- M6 未开始。如另行授权，可把“已匹配 / 版本不符 / 来源不可用”接入诊断状态机和 Pane；拒绝状态不显示可点击的源码位置。**不应**为完成 UI 而把实验读取器接到真实项目。

[架构决策 ADR-016](../adr/016-source-locator.md) · [测试规范](../security/test-plan.md) · [命令索引](evidence/commands.md)
