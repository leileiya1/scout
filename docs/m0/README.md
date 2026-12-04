# M0 核验报告 · 2026-12-01（Asia/Taipei）

**结论：基线 §20 的 M0 四项门槛在本机 2.1.332 的指定终端配置达到；这不是生产安全验收、Marketplace 上架或对下一阶段的授权。** 已按 §§22–23 完成差异评估、ADR、安全目录和测试规范；原基线未改。

## 仓库与版本

开始时 main 无提交；仅 .git、根 .DS_Store、docs/AI_Ops_Mod_Security_Architecture_Codex_Spec_v1.2.md。无产品代码、配置、测试、已有插件入口或 Gateway。基线全文 1–2198 行、67493 字节；改前 SHA-256 为 b5fa3b2234285b1a2d14d32047c16f9fd72645d0989d7df8e28f7057a0a4eded。改后同值。所有新增代码是离线探针、测试或开发复核工具。

- 本机：macOS 27.2.1 arm64、原生 Claude Code 2.1.332，路径/链接/二进制 SHA 见 [host.txt](evidence/host.txt)。未升级 CLI，未改变真实用户配置。
- 最新：Anthropic [正式发布 v2.1.333](https://github.com/anthropics/claude-code/releases/tag/v2.1.333)，GitHub API published_at 为 2026-11-30T22:30:49Z，查询时 npm latest 亦为 2.1.333。对比了 [332 标签声明](https://github.com/anthropics/claude-code/blob/v2.1.332/mods/types/claude-code.d.ts) 与 [333 标签声明](https://github.com/anthropics/claude-code/blob/v2.1.333/mods/types/claude-code.d.ts)，没有把网络副本当成本机生成类型。未运行 2.1.333 二进制。
- 本机真实 --plugin-dir 启动写出的主声明 23553 行，首行为 2.1.332，SHA-256 为 6b4affdbfe1dac358012190d564fa5c29e996df96c58e658fc9667e293c77343。类型/辅助声明和滚动文档快照的[指纹清单](evidence/types-and-sources.txt)。类型大文件不作为项目自写源文件签入。

## 实际验收

| 门槛 | 输入与观察 | 结果与限制 |
|---|---|---|
| 无臆造 API | 查官方当前文档、本机生成声明、静态扫描、严格 tsc，区分定义/运行/待办 | PASS（所用 API）。测试示例与声明不一致已修正；不能把任何 SDK 版本当永久契约。 |
| 本机最小 Mod | 隔离工作区/配置，先无插件启动，再显式加载 TypeScript 副本 | PASS；依靠 hooks module，不是 MCP 配置、文本 Skill 或在 Node 中直接跑 TS。 |
| 工具与 Pane | 真实注册常量工具并经宿主调用返回；/aiops-m0 在 180×40 全屏 PTY 中同时出现主会话和右侧 M0-PANE-dock，文本自第 101 列起绘制 | PASS；未请求模型，未验证模型自主选择，未验收 Desktop/IDE、完整面板或真实人审。 |
| 本机进程和限制 | 固定 cat stdin、false、限时 sleep、流式 cat、取消 sleep；合成 hook 超时 | PASS；非零退出 1 不等于异常，限时调用拒绝。8.873s sleep 在 Esc 前存在、之后消失；11s hook 走 timeout 分支。远端/后代清理未验证。 |
| State / Store / FS | 版本条件写会话布尔值；固定合成 Store 键写读删；只读 Mod 自带 11 字节 marker | 三项实测得到 true，不证明安全持久化、可信隔离或可审计写盘。 |
| 构建与测试 | Bun 执行本机已有 TypeScript 5.9.3，使用宿主生成的严格 tsconfig；另跑原生 validate --strict、plugin test | tsc/validate 退出 0；[最终 4 pass / 0 fail](evidence/verify-test.log)。test kit 只证明注册契约、工具常量、不可放置时文本回退、两种布局树；不是物理渲染。 |
| 安装通路（附加） | 临时本地 Marketplace 清单，隔离 HOME 的 user scope 安装，在另一个空目录列出 enabled，再卸载并移除临时目录源 | [本地通路通过](evidence/verify-marketplace.log)；不是在真实账号全局安装、托管发布或测试了所有项目。 |

**实测失败及其意义**：

- 新建空配置使用直接提供商首次启动，在外连被阻止时提示无法连接 Anthropic，rc=1；改用无凭据的 Bedrock 宿主模式离线初始化，只操作本地斜杠命令，不登录、不调用 AWS/模型。首次只信任此次创建的空目录。CLI 自身启动与运维 Target 接入不同。
- --tools "" 拒绝原生工具注册；改成 --restricted + 只保留 Read（业务工具仍为常量），完全封套接字又报本地 server 启动失败；同一受限配置下仅放行回环后成功。负例中 session.start 被跳过，即使 CLI 能正常退出也不能报插件通过。未关闭管理策略或改宿主权限规则。该现象不证明具体 IPC 实现。
- 文档示例中注册 stub 只返回 undefined，test kit 可运行却不满足本机生成声明；改为对应 tool/command 对象、补全 command.run 测试事件来源与布局。自有声明加顶层空 export 时 tsc 通过、插件验证拒绝；改用宿主的纯契约语法后两个门槛都过。详见[编译负例](evidence/tsc-before.log)与[宿主负例](evidence/types-contract-negative.log)。
- 本地 Marketplace 夹具初稿缺 description，--strict rc=1；补齐后严格校验、安装与卸载重跑通过。**公共目录 --profile directory --strict 仍 rc=1**：项目未选许可证，另有图标警告。没有替项目决定授权或提交上架。[原始输出](evidence/directory.log)

## 官方材料与检索口径

以 [Mods 总览](https://code.claude.com/docs/en/plugins/mods/overview)、[真实入口与生成类型](https://code.claude.com/docs/en/plugins/mods/create)、[API](https://code.claude.com/docs/en/plugins/mods/api)、[事件与失败语义](https://code.claude.com/docs/en/plugins/mods/events)、[Pane 与渲染](https://code.claude.com/docs/en/plugins/mods/interface)、[限制与签名索引](https://code.claude.com/docs/en/plugins/mods/reference)、[测试夹具](https://code.claude.com/docs/en/plugins/mods/test) 为滚动参考；最终以本地类型和实际行为定版。分发和治理参见[创建 Marketplace](https://code.claude.com/docs/en/plugins/create-marketplace)、[安装范围](https://code.claude.com/docs/en/plugins/install)、[管理 Mod](https://code.claude.com/docs/en/plugins/mods/admin)。[ADR-001](../adr/001-mods.md) 给出逐 API 结论。

## 遗留风险与下一步

1. **宿主不能提供本项目全部安全边界**：同 UID 和共驻 Mod、环境继承、可旁观/改写事件均有风险；不能把 Bash 沙箱或“当前工具列表”当作安全认证。没有受控宿主和专用身份时禁用敏感动作。
2. **审批和安全写盘待证**：跨 Mod 可读 State、Store 不是权限库；本机 FS 没有满足强审计要求的完整原语。须验证真实人机来源、原子消费、并发/重启、私有目录和可靠审计；不通过则保持拒绝，不引入通用 Shell 弥补。
3. **SSH 与生产仍为零能力**：未接任何运维服务器、未生成 Key、未部署/安装 Gateway、未创建账户；远端权限、预算、生命周期与证据真实性尚无实验。版本升级、宿主策略变化、发布供应链均须重新验收。
4. **待授权的 M1**：先做 ADR-006/009/010/011/012 的安全核心部分；以合成 Target/Capability/Action、可信环境标签、内存审计和假时钟编写拒绝测试（注册缺失、跨 Target、生产写入、策略异常、预算、D3、重放、取消）。再实现最小纯 TS 核心，输出 allow/deny 与理由及审计事件；无 IO、无 SSH。按 [测试规范](../security/test-plan.md) 确认拒绝时 dispatch=0 后停下来复核。M2 才能考虑测试容器；M7 才能决定发布。

[架构差异全表](../architecture.md) · [ADR 索引](../adr/README.md) · [复现/恢复](../operations/m0.md) · [证据与命令清单](evidence/commands.md)
