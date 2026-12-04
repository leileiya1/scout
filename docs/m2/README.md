# M2 SSH Gateway · 隔离验收（2026-12-02）

**已用真实 SSH 会话验证 M2 的隔离边界；没有开放真实 Target。** macOS 上创建了一次性 Ubuntu 24.04 ARM64 虚拟机。测试 sshd、客户端和 Gateway 在 VM 内同一独立网络命名空间中运行，只有 loopback；虚拟机不挂载工作区、Home、Docker socket 或宿主 Agent。测试身份与主机密钥均临时生成，结束后删除整个测试 VM。未启动已有 VM、未改宿主 sshd、未注册 Claude 工具、未进入 M3。

**当前版本：** [SSH-01 修复、复测和恢复](ssh-01-fix/README.md)。下文初验的二进制指纹、日志及 39 项清单均标识修复前版本；二进制链接指向当前版本。SSH-02 与 SSH-03 不在本次修复范围。

## 可检查的交付

- [Linux ARM64 静态 Gateway](aiops-gateway-linux-arm64) · [Go 源码及服务端协议测试](../../gateway/m2/) · [TypeScript SSH 描述符](../../core/m2/ssh.ts)及[回包校验](../../core/m2/wire.ts)。
- [独立 sshd 配置](../../gateway/m2/deploy/sshd_config.lab) · [一次性账户与部署夹具](../../tests/m2/linux-lab.sh) · [真实 SSH 反向用例](../../tests/m2/transport.py) · [ADR-014](../adr/014-m2-gateway.md)。
- Go 1.27.4，标准库、CGO 关闭。相同参数两次构建逐字节一致，与 VM 中运行的二进制 SHA-256 相同：`02f6a50aa4b037d92cca0379befab2ae2b364b66f49e39ffebf9b4eccab0d550`。[构建证据](evidence/protocol.log)、[依赖及构建元数据](evidence/deps.txt)、[Go 许可](GO-LICENSE.txt)。未进行在线漏洞情报扫描或发布签名；其他架构不作已测声明。
  
## 信任边界与协议
1. **客户端不决定权限。** TS 产生32 个十六进制字符的关联 ID（随机 UUIDv4 去分隔符），只构造固定环回 SSH 身份与命令行：独立 known_hosts、专用 key、严格主机验证、无 Agent、无转发、不执行远程命令、不读取用户 SSH 配置。正例用这个描述符向真实 sshd 发送真实 stdin。它不是模型工具，不接受主机、密钥、命令、路径或任意参数。known_hosts 从实验管理员持有的 host 公钥生成，不从待连接服务扫描后接受。密钥持有人不能据此指定其他动作。
2. **服务端独立白名单。** 只认内置 `fixture-m2 / fixture-gateway / gateway.protocol.check`，只返回固定的 `ready:true`，不读业务数据。其他 Action（包括 P2、P3、P4、P5）一律拒绝；请求只能收紧预算，不能设置环境、提高服务端上限或指定审批状态。当前编译期映射不支持切换到真实主机，不能用返回值证明业务健康。单元素 Registry 是有意约束，不用语言专用后端或开放式 Adapter。
3. **一连接一帧。** stdin 为一个 UTF-8 JSON 对象，以 EOF 结束，最多 4096 字节。键精确区分大小写；重复（包括转义后同名）、多余、未知、截断和第二帧均拒绝。字段为 protocol_version（字符串 1）、request_id（32 位小写 hex）、固定 target_id/service_id/action_id、空 params、deadline_ms（1–10000 整数）、max_output_bytes（1–4096 整数）。生命周期从入口开始计时，不因收完 stdin 重新起算。
4. **响应不是可信自由文本。** 成功仅允许规范序列化的 protocol_version/request_id/action_id/status/data + LF；ready 是布尔值。客户端单次预算 512 字节，校验关联 ID、退出码、stderr 为空和精确字节，拒绝非规范结构、重复帧和其他请求的响应；相同 ID 的迟到帧仍需由调用方按生命周期丢弃。有效固定响应不能抵御受信主机本身遭替换。拒绝时不产 evidence；应用错误为非零退出 + stderr 单个稳定码；硬超时退出 124，可无错误帧。SSH 自身的诊断只用于隔离实验判定，不作为协议响应或模型输入。request_id 不提供跨连接防重放。
5. **没有普通登录 Shell。** aiops_ro 的 UID/GID 固定为 24042，不允许额外特权组。其登录程序就是 root 拥有的 Gateway，仅识别 sshd 的固定 `-c /usr/local/libexec/aiops-gateway-m2` 入口，不解释命令。独立 sshd 使用 restrict 专用公钥、ForceCommand、DisableForwarding、禁 PTY、用户 rc/env、隧道和密码登录。Gateway 不监听、不执行子进程、不写服务目录，也不调用 sudo。夹具中的提权只供**一次性 VM 的管理员**创建测试身份和启动隔离 sshd，不能从 Gateway 请求触达。依据：[OpenSSH 服务端手册](https://man.openbsd.org/sshd_config#ForceCommand)、[客户端主机验证](https://man.openbsd.org/ssh_config#StrictHostKeyChecking)。
6. **资源与终止。** 单连接独立 10 秒总时限覆盖未完成 stdin；较短请求期限在解析后据已用时间判定，无限等待不能授权工作。由不可替换的只读锁文件限制同一实验 Target 并发 1（跨进程）；CPU 2s、FD 32、禁 core、普通文件输出大小 0、no_new_privs；夹具 systemd 单元总预算 192 MiB、64 tasks（不是每进程独占 192 MiB）。客户端描述符不自动重试。SSH 断开与远端 PID 退出分别观测，不将本机 kill 当作完成证明。

## 验收与复核

| 分项 | 本次实际结果 |
|---|---|
| G01/G02 协议 | Go 单元、go vet、2 秒目标的 fuzz（本次 59,742 次执行）；TypeScript strict/noEmit、畸形帧、关联错误和非零退出拒绝。见[日志](evidence/protocol.log)。 |
| S01 身份 | 正确专用 key + 预钉扎 host key 成功；未知/改变 host key、错误用户 key 都在 SSH 层失败；换 target/service 在 Gateway 层失败。 |
| S02 权限 | 普通命令、PTY、SFTP 子系统及客户端、传统 SCP、直接/远程 TCP 转发均失败。实际请求了 Agent 和 X11 转发，两者及客户端测试环境变量均未到 Gateway；有效配置另核对 DisableForwarding 等项。账号不能写 Gateway、配置、公钥、锁文件及其父目录，无 sudo 授权、额外组、setuid/setgid 或文件 capabilities。只测所列项，不把设备隧道和所有发行版算作实测。 |
| R01/R02 资源 | 并行握手被拒、超长输入与过小输出上限被拒；未结束 stdin 的 Gateway 以 124 退出；杀掉 SSH 客户端后实际 Gateway PID 消失，下一连接可用。TS 验证了真实返回帧。上述 SSH/OS 用例共 [41 个通过断言](evidence/linux-lab.log)，含路径权限等逐项断言，不是 41 种协议。 |
| 回归 | [M1](evidence/m1.log) 116 + 1 通过，[独立权限审查](evidence/m1-review.jsonl) 65 PASS、无 FAIL/HOLD；[M0](evidence/m0.log) 本地 4 通过。未重新验证交互 Pane、Marketplace 或发布。 |

两处过程性失败没有计作通过：第一次构建比较发现发布文件与复核使用的 Go 构建参数不同，统一参数并重建；第一次转发对照未证实客户端真正发出两种请求，改用独立空 Agent 和明确 X11 请求后复测，检查了客户端请求和进程环境两个端点。原始记录见[构建差异](evidence/initial-build-mismatch.log)、[转发测试差异](evidence/initial-forwarding-observation.log)。

在项目根目录运行（不下载依赖，不需要真实密钥）：

    ./scripts/verify-m2.sh
    M2_LAB_IMAGE=/absolute/path/to/cached-ubuntu-arm64.img ./scripts/verify-m2-linux.sh

第一条需本轮 Go 1.27.4、已有 Bun 和 TS 5.9.3；脚本比较产物字节，不用新版工具链默默替换基准。第二条针对 macOS ARM64 + VZ + Lima，要求已有 SHA-256 为 `7e938df669e3b1923595eeda97aa28569350c5283e05a835cc912a2486a54934` 的 Ubuntu minimal 镜像；不匹配即退出，不从网络回退。该指纹标识本次本机缓存输入，不是发行者签名证明。脚本用自己的临时 LIMA_HOME、管理身份和本地控制通道，停止、删除虚拟机后清理密钥。不要把实验配置 Include 到现用 sshd。Mac 上的 Go 协议测试不能替代第二条 Linux 测试。

## 剩余门槛与回退

未把 M1 模拟人审或内存审计接到真实执行器；未做生产账户部署、持久审计、跨连接累计配额、实际服务采集、多架构或 Claude 会话端到端验证。当前只能探测合成协议能力。开放任何真实 Target 前须另行审核主机绑定与密钥轮换、服务映射、完整审计、总预算以及运维撤销流程。下一阶段 M3 只考虑隔离环境首个只读指标，不扩展成通用命令。

本次未修改主机账户、密钥或 sshd，无线上配置需要回滚。项目撤销应在**副本**操作：先保存后续改动，还原[七个原入口文档](pre-m2-docs.zip)，仅移走本次新增的 gateway/m2、core/m2、tests/m2、两个 verify-m2 脚本、ADR-014 和 docs/m2 目录。勿清空未跟踪工作区；再以 docs/m1/remediation/files.sha256 校验旧版。见[恢复复核](evidence/recovery.txt)、[入口文档差异](evidence/doc-changes.diff)、[交付清单](files.sha256)。
