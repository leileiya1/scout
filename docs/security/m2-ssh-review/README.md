# M2 SSH 安全审查 · 2026-12-02

**判定：合成握手的认证、命令隔离和只读边界在本轮测试中成立；安全审查仍有未关闭项，不签核生产接入。** 没有观察到任意命令、root、生产写入或私钥泄露。本次仅增加审查件；没有修复或放宽当前实现。

**最终计数：原验收 41/41；独立测量 58 项，57 PASS、1 FAIL（脚本退出 1）。** 唯一实测失败为 SSH-01；SSH-02、03 属于人工审查结论，不混入自动计数。全新 VM 中三次线程快照均为 4 个线程中 1 个已设置、3 个未设置。原件 39/39 在审前、审后均一致。

## 审查发现与关闭条件

| 编号 / 判定 | 依据、影响 | 关闭条件 / 建议责任方 |
|---|---|---|
| SSH-01 **实测失败**：不能把 NoNewPrivs 声明为整个 Gateway 的属性 | [Gateway 第 46–49 行](../../../gateway/m2/main_linux.go#L46)在 Go 运行时已启动后调用一次 prctl。[旧检查第 114 行](../../../tests/m2/transport.py#L114)只读进程首线程状态。新检查等到目标 PID 持有指定锁，再逐线程连续取样；见 [runtime.all-threads-nnp](evidence/review.jsonl)。[Linux 内核文档](https://docs.kernel.org/userspace-api/no_new_privs.html)说明此标志由任务设置、后代继承；不能追溯设置其他已存在的线程。现有动作只返回常量，不启动其他进程，实测所查线程均为 24042、有效及允许能力为零。**这是加固缺口，不是已证明提权**。 | Gateway 维护人应在**降权之后、Go 多线程程序启动之前**建立并继承此约束，保留 sshd 身份切换能力；或选用等效、可验证的启动机制。独立验证全部 task 都为 1、正常握手与取消仍可用。仅重复调用一次 prctl、只固定当前线程或放宽测试都不能关闭。 |
| SSH-02 **协议范围待裁决**：SSH 连接、channel 和 Gateway 进程不是同一边界 | [规范 §9.1、§9.6](../../AI_Ops_Mod_Security_Architecture_Codex_Spec_v1.2.md#91-协议原则)分别使用“连接”和“会话”。代码明确保证**每个 Gateway 进程一帧**，原测试也拒绝了同帧尾随第二个对象。服务端有效值 MaxSessions=1，客户端不用 ControlMaster。[OpenSSH 手册](https://man.openbsd.org/sshd_config#MaxSessions)定义的是每个网络连接同时打开的会话数，不是连接全生命周期的累计请求计数。未验证任意持钥客户端的连接级总数，不把未测写成越权已发生。 | 协议负责人明确正式单位；若要求 TCP/SSH 连接生命周期最多一次，须有服务端独立约束和相应验收，不能只改客户端或以并发锁代替。若采用每 channel 一次，须经基线评审后修改声明，仍须独立累计预算。 |
| SSH-03 **宿主接入前阻断项**：客户端接收预算只在帧已缓冲后检查 | [wire.ts](../../../core/m2/wire.ts#L12)对已收到的 Uint8Array 限 512 字节、校验 ID/退出码/stderr；[实验执行器](../../../tests/m2/transport.py#L20)以 capture_output 接收，[本地校验夹具](../../../tests/m2/frames.ts)读取完整 stdin。无法以此证明面对异常远端时，**接收过程中**已有上限或取消后的同 ID 不被采信。服务端 4096 字节限额、固定响应和 10 秒终止不是客户端边界。可信固定二进制下没有观察到资源耗尽或泄密。 | 在任何真实宿主执行入口实现前，由本地传输维护人独立限制 stdout、stderr 和总时长，超限终止并丢弃原始数据，在受信会话内消费关联 ID；用受控数据流分别验证限额、取消、终态和内存上界，不接业务目标。 |

SSH-01 按本轮防御纵深缺口跟踪，不判 Critical/High；SSH-02 是合同/证据缺口，SSH-03 对应 §5.4 的资源消耗风险（Medium，接入前须关闭）。当前唯一允许项仍是无业务数据的实验握手，没有人代签风险接受。

## 已确认的边界

- **版本与原样回归**：[清单及工具版本](evidence/subject.log)固定了 39 个被审文件，二进制 SHA-256 为 `02f6a50aa4b037d92cca0379befab2ae2b364b66f49e39ffebf9b4eccab0d550`。Go、fuzz、strict TS、两次构建与交付件一致，[协议脚本](evidence/protocol.log)退出 0。原 M2 [真实 SSH 套件](evidence/original-ssh.log)在独立 Linux ARM64 VM 中 41 项通过，退出 0。
- **主机和身份**：正例走实际 TS 描述符；原套件验证错误用户 key、未知或变更的 host key 均被拒。独立检查在客体上读取 OpenSSH 实际解析的 `ssh -G` 和 `sshd -T -C`：固定环回端点、单一身份、严格主机校验、无 Agent/代理/复用路径；服务端只允许 aiops_ro 公钥认证。私钥 root:root 0600、目录 0700；不读取或保留密钥内容。额外验证**撤下实验公钥后新连接退出 255、stdout 为 0；恢复后成功**。不宣称公钥撤销会结束已经认证的连接。
- **服务端权限**：ForceCommand 与非普通登录程序相互独立于客户端；原测试对普通命令、PTY、SFTP/SCP、TCP 转发、Agent/X11 转发做实际检查。有效策略同时禁 user rc/env、设备隧道及 StreamLocal 转发；最后两项是**配置证据**，没有实际建立设备隧道或 Unix 域转发测试。管理员持有 Gateway 与配置，普通账号不能改；本轮另由 VM 管理员查询 sudo 授权。在此环境中，管理员策略查询本身退出 0，但策略明确拒绝具名 aiops_ro，不能将返回码 0 单独解释为有授权。最初两次审查分别错误假设必须退出 1、或显式拒绝文本必须整段精确匹配，造成测量误报。保留[初测](evidence/first-observations.jsonl)与[第二次测量](evidence/second-observations.jsonl)；最终判定要求具名的明确拒绝、没有允许规则，未改服务端策略。
- **协议与资源**：人工从 `main → serve → response` 核对唯一动作；不取客户端路径、环境或执行器。[构建输入](evidence/surface.txt)只有两个生产 Go 文件，未见网络或子进程执行路径。有效线程身份、RLIMIT 的软硬值（CPU 2s、FD 32、core/普通文件输出 0）、cgroup 控制器（192 MiB、64 tasks）与设计核对；cgroup 属于整个测试单元，并非单次进程独享。并发拒绝、超时后恢复及断线 PID 消失见原套件。限额读数不等于已进行负载或拒绝服务测试。
- **适用范围**：仅 Ubuntu 实验镜像与一个静态 Linux ARM64 Gateway；握手客户端在 VM 的管理员测试进程中运行，而非日常用户身份下的 Claude Mod。没有真实 Target、持久审计、跨连接累计配额或真实 key 轮换；不评价其他发行版、最新 CVE、恶意管理员、真实业务数据与发布资格。

## 复核及撤销

从项目根运行（本机已有、哈希固定的镜像；不下载、不采用已有 VM）：

    shasum -a 256 -c docs/m2/files.sha256
    ./scripts/verify-m2.sh
    M2_LAB_IMAGE=/absolute/path/to/pinned-image ./scripts/verify-m2-linux.sh
    M2_LAB_IMAGE=/absolute/path/to/pinned-image ./docs/security/m2-ssh-review/check.sh

独立脚本只在临时工作副本向测试驱动追加[观察程序](observe.py)；不改变被审配置或二进制。撤销实验只在一次性 guest 内短暂移走**合成公钥授权文件**，并在 finally 中还原；原套件和独立检查分别销毁自己的 VM、临时管理身份和密钥。独立脚本 0 表示已执行的测量无 FAIL，不代表所有人工门槛解决；1 表示观测不符合；2 表示未取得完整测量（不算 PASS）。

[输入与命令](evidence/commands.txt) · [退出码](evidence/exits.txt) · [最终逐项结果](evidence/review.jsonl) · [审前](evidence/before.sha-check) / [审后](evidence/after.sha-check) · [审查件哈希](files.sha256)。不依赖 Git 提交标识。撤销本次交付只须移出本审查目录，重新校验原 M2 清单；无需恢复生产配置或任何 SSH 密钥。复核修复版时应先独立冻结新版本，并在新的审查副本明确更新版本指纹；不要放松观测条件或覆盖本次证据。
