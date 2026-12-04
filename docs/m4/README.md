# M4 · 五种 Runtime Adapter 隔离验收

**结论（2026-12-02）：五个内置 Adapter 的被动读取链路通过隔离验收；不是五种真实进程的验收，也不授权生产部署。** 未连接真实 Target，未把 M3/M4 注册为模型工具，未改变 M2 SSH 入口。当前边界见 [ADR-007](../adr/007-runtime-adapters.md) 和[测试规范 AD01](../security/test-plan.md)。

## 检测依据与证据强度

不按源码文件名猜语言，不枚举进程。由管理员把一个服务的被动导出绑定到固定文件；检查器按导出名和版本匹配。下表“接受”表示实验格式兼容，不表示这些版本全部实测。每个 Adapter 固定为 1.0.0、P1、两个无符号整数指标。

| Adapter / 导出名 | 接受版本 | 指标 | 本次端到端证据 |
|---|---|---|---|
| JVM / hotspot | 17、21、25 | heapUsedBytes、liveThreads | 21.0.1 合成快照；没有启动 JVM |
| Go / go | 1.22–1.27 | goroutines、heapAllocBytes | 1.27.4：VM 中专用测试程序读取自身运行时指标 |
| Python / cpython | 3.11–3.14 | allocatedBlocks、liveThreads | 3.12.3：VM 中测试程序读取自身解释器指标 |
| Node.js / nodejs | 20、22、24 | heapUsedBytes、rssBytes | 22.1.0 合成快照；没有启动 Node 服务 |
| .NET / coreclr | 8、9、10 | gcHeapBytes、threadPoolThreads | 8.0.7 合成快照；没有启动 CLR |

[冻结声明](../../core/m4/catalog.ts) 与[五族实际返回帧](evidence/verified-linux.log)。自有测试导出器不安装到业务环境。快照代表导出时的观测；并不证明在线进程、业务来源或未受篡改，生产发布器不在本阶段。

## 动作与失败边界

- [TS 会话](../../core/m4/session.ts)接受单字段提议，如 `{capability:'go.passive'}`。受信宿主的 Target/Service、允许能力与对端注册表取交集；适配器没有 IO、执行器或外部加载入口。专属能力统一生成固定的 `runtime.inspect` Action，回包还必须匹配所请求的族。没有任意命令、路径、argv 或主动 Profile。
- [实验检查器](../../gateway/m4/passive_linux.go) 与 M3 共用冻结的入口、请求解析和并发锁，但编译为**另一份二进制**，只接受 runtime.inspect。固定读取 `/etc/aiops-m4/runtime.snapshot`；父目录由实验管理员控制，文件须为 root 所有、单硬链接、非符号链接的普通文件，组和其他用户不可写。检查器使用专用 UID 24042 而非 root；夹具初始化不属于检查器权限。
- 快照只有七个字段：schema（passive.v1）、target（fixture-m3）、service（fixture-service）、at（Unix 秒）、runtime、version（三段十进制）、metrics；拒绝多余或重复字段。最大 2048 字节，年龄须在 [0,30) 秒内；不接受自由文本指标。客户端再次验证请求关联、退出状态、零 stderr、规范帧和精确数值字段；只输出 D1，不回显原始快照。单次动作 5 秒、返回最多 1024 字节；会话 180 秒、最多 20 次、同时一个待处理请求。
- 只有合法且绑定正确的**发现**响应表示版本/族不支持时，才给出可用通用能力列表；不会自动执行。VM 中已验证：未知族 → 单独申请 CPU → M3 Registry 返回 CPU 数值。过期、权限不符、源缺失、指标不合法、身份或专属族不匹配均不能走这个回退。
- 本阶段无 P2–P5、Attach、项目插件、主动采样或源码映射。未引入 MCP、Web 后端或常驻服务。M2 SSH-02/03 仍未关闭，不能据本报告接入 SSH、生产或 Marketplace。

## 可重复验证

从项目根执行；脚本需要本机固定工具链。Linux 脚本要求已有匹配指纹的 Ubuntu ARM64 镜像，自建并销毁 Lima VM；不会选取已有 VM。下面的镜像与数据库参数是本地文件，不是服务器地址。

```sh
./scripts/verify-m4.sh
M4_LAB_IMAGE="$img" ./scripts/verify-m4-linux.sh
python3 tests/m4/scan-go.py "$vulndb_zip"
shasum -a 256 -c docs/m4/files.sha256
```

| 检查 | 实际结果与原始记录 |
|---|---|
| Go vet、重复构建对比、TS strict、禁网测试及静态依赖表 | [24 通过、0 失败、1819 次断言](evidence/verified-offline.log)。含每族 160 轮确定性参数/帧变异；5 个 TS 模块通过本阶段静态检查，不等于通用沙箱证明。 |
| 一次性 Linux ARM64 | [58 项 PASS](evidence/verified-linux.log)，含所有权、过期、大小、重复键、root 拒绝、五族穿过 TS 验证及单独授权的 Linux 回退；已清理实验 VM 和临时密钥。 |
| 前阶段回归 | [M0](evidence/m0.log)、[M1](evidence/m1.log)、[M1 审查](evidence/m1-review.jsonl)、[M2 构建/协议](evidence/m2.log)、[M3 Linux：48 项](evidence/m3-linux.log)。本轮未复验 M2 的完整 SSH 实验或 Pane 交互。 |
| 供应链 | TS Adapter 为仓库内代码，无运行时 npm 依赖。Go 二进制仅标准库，见[构建元数据](evidence/components.txt)、[Go 许可](../m2/GO-LICENSE.txt)。首次离线构建扫描器[失败记录](evidence/scanner-build-failure.log)保留；随后用临时开发工具 govulncheck v1.8.0 扫描二进制，[结果](evidence/vuln.log)未报告已知漏洞（库更新至 2026-11-24）。未审计所有系统包和业务运行时；未作人工发布签核。 |

[ARM64 实验二进制](runtime-inspect-arm64) SHA-256：`f2e39f9e2ab21787547a89eeae2ebdb937391e7781dcbb86b43fec614f806e9e`。闭环证据包括[变更前文件指纹](evidence/pre-docs.sha256)、[入口文档差异](evidence/doc-changes.diff)与[本阶段文件清单](files.sha256)。

**恢复：** M3 源码和实验二进制未替换。在单独的工作区副本根目录执行 `unzip -o docs/m4/pre-m4.zip`，还原六个已有文档，然后执行 `shasum -a 256 -c docs/m3/files.sha256`。已在额外副本上[逐项验证](evidence/recovery.log)。这会恢复 M3 基线文件，不会删除新增 M4 文件，也不会改动宿主配置。

**下一阶段（未开始）：** 如另行授权 M5，先以合成服务绑定和本地固定仓库验证 Commit / Build ID；版本不匹配时不做源码关联。未授权读取真实仓库、上传源码或接入真实服务器。
