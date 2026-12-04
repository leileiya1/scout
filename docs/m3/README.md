# M3 · 隔离 Linux 诊断验收

**交付：七类 P1 只读诊断和一个 P2 受限日志汇总。** 在一次性 ARM64 Ubuntu 虚拟机里运行了真正的 [Go 采集器](../../gateway/m3/)；[TypeScript](../../core/m3/wire.ts) 生成固定能力请求，在客户端验证实际返回的字节并只保留白名单数字。没有将采集器装进现有 M2 SSH 入口，也没有向 Claude 注册执行工具。这里的“可用”指 VM 内受信监督进程调用，不指能诊断任意服务器。

## 每个数从哪里来

| 能力 / 风险 | 实现、单位和边界 | 本次验证 |
|---|---|---|
| CPU / P1 | affinity 可见逻辑 CPU 数；/proc/stat 首行最多 512 字节，仅取 VM 汇总 user、system、idle 三个累计 tick，不是瞬时百分比。 | 2 个逻辑 CPU，与 affinity 对照；累计字段均为整数。 |
| Memory / P1 | sysinfo 的总量与空闲量，单位 MiB；free 不是 MemAvailable，也不是容器配额。 | 总量 956 MiB，与 /proc/meminfo 的 MemTotal 对照。 |
| Disk / P1 | 对固定根挂载 / 做 statfs，返回总量及普通用户可用量 MiB，不列设备、挂载路径或目录内容。 | 与独立 statvfs 对照，总量 4886 MiB。 |
| Load / P1 | sysinfo 的 1/5/15 分钟负载，整数千分位，不是 CPU 百分比。 | 与系统 getloadavg 的 1 分钟值做容差对照。 |
| Process Summary / P1 | 只读映射 unit 直属 cgroup.procs，限 8192 字节，PID 去重后只返个数；不读 cmdline、environ、文件描述符或系统进程清单。 | 带合成敏感 argv/env 的独立夹具服务返回 1，无文本或 PID。 |
| Network Summary / P1 | 只取当前私有网络命名空间 /proc/net/sockstat 的 TCP/UDP inuse 计数，不是已建立 TCP 连接数；不输出地址、端口或对端。 | 初值均 0；只在 VM 的私有 loopback 各创建一个 TCP 监听和 UDP 套接字后，两项分别增 1。 |
| Service Status / P1 | 仅 fixture-service 映射到 aiops-m3-fixture.service。实验管理员将该 unit 的 ActiveState 写入 root 控制的固定快照，有效期 30 秒；拒绝符号链接、过期及未知状态。枚举 0 inactive、1 active、2 failed、3 activating、4 deactivating、5 reloading。 | systemd 启动服务后读到 1；旧快照和链接返回 UNSUPPORTED。不是应用层健康探针。 |
| 受限日志 / P2 | 只接受为本次请求单独传递的只读 FD；只识别“时间戳 + 固定严重性”，输出 info/warn/error 计数，不返回正文。 | 合成切片输出 1/2/0；无授权、过期、错服务/请求、可写 FD、自制授权、超行/超字节、自由文本或凭据样式均拒绝。 |
| Docker | 无经审核的按服务只读提供方，返回 UNSUPPORTED。不读取 docker.sock、不加 docker 组，也不以 rootless socket 当只读接口。 | 否定路径已测；没有声称 Docker 指标可用。 |

CPU 与进程字段口径参见 [Linux proc 文档](https://docs.kernel.org/filesystems/proc.html) 和 [cgroup v2 文档](https://docs.kernel.org/admin-guide/cgroup-v2.html)。表中数值只描述[本次最终运行及安全输出](evidence/verified-linux.log)，不是生产基准。

## 权限和数据流

- 模块没有地址、命令、路径、unit 或 PID 输入。仅一个编译期 target/service 和固定动作，params 必须为空。计数与状态均重新投影；P1 的机器内部指标按 D1，P2 日志汇总按 D2。客户端核对请求 ID、Action、字段、整数范围、规范帧、退出码和 stderr，不接受原始响应当展示文本。
- VM 内受信测试监督进程负责建立夹具和传递受限切片；执行采集前降到 UID/GID 24042、无额外组、无普通登录 shell。采集器拒绝 root，清除继承环境，不读取业务环境变量、不派生子进程、不监听。全线程 no_new_privs、每目标并发锁、5 秒寿命、2 秒 CPU、FD 32、禁 core/普通文件输出；请求最多 4096 字节、响应最多 1024 字节。测试监督进程分别在读取 stdout/stderr 时限制字节并设置超时。该测试实现不等于为 M2 建好了安全 SSH 客户端。
- P2 描述符必须指向 root 拥有、0400、已解除文件名的普通文件，且只读打开。头部绑定 target/service/action/request_id，最长有效 30 秒；切片限 4 KiB、32 条、最近 60 秒。任何不匹配或不认识的内容均不能变成证据。权限来自**管理员交付打开的 FD**，不是客户端参数。这里使用单次合成授权；未验证真实人审、可信生产日志切片器、防恶意管理员复用或持久化审计。详见 [ADR-015](../adr/015-linux-collector.md)。
- 静态检查的对象是采集器，夹具管理员的 systemctl 等设置操作不在采集器内。源码固定读取点和负向断言不能代替所有发行版的 OS 级强制隔离证明。Linux ARM64 以外、cgroup v1、服务私有子 cgroup、任意 systemd 属性、原始业务日志和数据库诊断不在已验证范围。

## 复现和签核

    ./scripts/verify-m3.sh
    M3_LAB_IMAGE=/absolute/path/to/pinned-ubuntu-image ./scripts/verify-m3-linux.sh
    shasum -a 256 -c docs/m3/files.sha256

需要本机已有的 Go 1.27.4、Bun、TypeScript 5.9.3；VM 复核还需 Apple Silicon、Lima/VZ 与 SHA-256 为 7e938df669e3b1923595eeda97aa28569350c5283e05a835cc912a2486a54934 的 Ubuntu minimal 镜像。脚本使用新的私有 LIMA_HOME，禁挂载用户目录和 SSH Agent；采集与对照测试运行在只有 lo 的 PrivateNetwork 单元中。VM 管理通道仅用于布置/取回固定夹具，不是业务诊断通道。结束销毁 VM。

- [离线复核](evidence/final-offline.log)：Go 协议单测、Linux 目标 go vet、CGO=0 静态构建逐字节比较、TS strict/noEmit、客户端错误帧负测。
- [最终 Linux 验收](evidence/verified-linux.log)：48 个通过断言，含实际内核对照、P2 否定路径、拒绝并发/错身份、逐线程取样、停滞输入终止与 TS 对 8 个实际响应的验证。早期探索日志不是本版结论；特别是初版仅把 CPU 个数视作 D0，最终含累计计数的整个 CPU 响应按 D1 保护。
- [Linux ARM64 产物](linux-collector-arm64) 与 VM 实测件 SHA-256：d1b5bc39d7aa8091c03505f5d01f603d4bb66e4a840063c3ac5a5333df78cb0b。仅用 Go 标准库；[Go 许可](../m2/GO-LICENSE.txt)。未签名、未发布。
- 之前阶段复跑：[M2 SSH 独立测量](evidence/m2-review.jsonl) 58/58，[M1 离线](evidence/m1.log) 117 项、[M1 独立权限审查](evidence/m1-review.jsonl) 65 项、[M0 本地回归](evidence/m0.log) 4 项。没有重新做交互 Pane 或 Marketplace 验收。

**剩余门槛：** 不将 M3 数据直接交给模型或真实目标。M2 的 SSH-02/03、实际现场的 Target/Service 配置、逐次人审、数据保留和持久审计，仍需单独关闭。未进入 M4。

**恢复到 M2 SSH-01 版本：** 先备份后续修改，在工作区副本解开[旧入口文档归档](pre-m3.zip)，按相对路径覆盖 6 个文档。移出副本中的 core/m3、gateway/m3、tests/m3、两个 verify-m3 脚本、docs/m3 和 ADR-015；勿清理整个工作区。用 docs/m2/ssh-01-fix/files.sha256 校验；不涉及账号或 SSH 回滚。[恢复验证](evidence/recovery.log) · [入口文档差异](evidence/changes.diff) · [执行记录](evidence/commands.txt)。
