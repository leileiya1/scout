# ADR-014 · M2 的 Gateway 与信任边界
采纳 ADR-002–004 的一次性 Go 静态进程、OpenSSH ForceCommand 和 stdin 帧。不选通用 Shell、远程参数、项目 SSH alias、监听服务或 MCP。Go 仅是 Gateway 实现语言，不限制诊断对象语言。
  
在没有可信持久审计和独立审批验证前，选择**编译期绑定唯一合成目标、服务以及无副作用的握手动作**，而不是把 M1 的模拟审批接到 SSH。纯 TypeScript 只描述固定身份和预置主机公钥，解析与本次请求关联的响应；模型、Adapter 均无运行入口。客户端永不接受 endpoint、命令、argv、密钥路径或环境参数。客户端别名不是授权；服务端从自身白名单判定，不采用请求方信任标签。所有环境均不开放 P2–P5。
  
专用账号的登录程序就是 Gateway，而非 /bin/sh；即使 sshd 按登录 shell 语义传入 -c，也只识别固定 ForceCommand 字面值，不解释字符串。Linux 进程与环境约束、拒绝转发、实测和剩余门槛见 [M2 报告](../m2/README.md)。管理员负责账户、锁文件与所有上级目录不可被诊断身份修改；回退优先关闭通道而非放宽策略。

**SSH-01 补充决策**：仅在 CGO 关闭的 Linux Gateway 中，验证专用 UID/GID 和组后，在获取执行锁、读取 stdin 之前，用 Go 的 AllThreadsSyscall6 将不可撤回的 no_new_privs 标志设置到运行时管理的全部 OS 线程。Go 同步线程创建，之后克隆的线程继承标志。错误不回退到单线程调用。选择此方案而非增加受信 launcher 或修改整个 sshd 单元，避免扩大安装与身份切换边界。普通 SSH 回归改为取锁后逐线程检查；原独立审查断言不变。[整改记录](../m2/ssh-01-fix/README.md)。
