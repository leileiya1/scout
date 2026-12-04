# ADR-003 · SSH 只是传输，不是授权（设计；M2 验证）

**背景/问题**：被盗专用 Key 不能换来普通登录或旁路通道。**备选**：客户端白名单、仅配 ForceCommand、服务端强制入口并同时封闭其他通道。选择第三种。
**决策**：一个映射到 aiops_ro 的专用身份，管理员控制密钥入口、Gateway、服务映射和本地预核 known_hosts；拒绝自报主机身份、未知/改变的指纹、密码登录。sshd 强制入口拒绝原始远程命令及子系统；同时禁 PTY、所有转发、隧道、user rc、用户环境注入。客户端使用审核过的独立配置，不执行项目提供的 SSH 配置/代理命令；专用环境密钥分离、不转发 Agent。
**安全影响**：ForceCommand 本身不关闭转发，强制入口仍经过账户登录 shell；检查实际 shell、环境、文件所有者、不可写父目录、有效配置和非特权 UID。绝不开放 root/sudo/docker socket。
**兼容性**：指令是否可放在 Match 块依发行版实际 sshd 验证，不能复制示例上生产。
**回滚**：先禁 Target，管理员经独立通道恢复配置，在隔离环境验证后再开放。无可用独立回滚通道不部署。
**证据**：[sshd_config](https://man.openbsd.org/sshd_config)、[sshd](https://man.openbsd.org/sshd)；基线 §8；[SSH 验收](../security/test-plan.md)。当前无 sshd 配置变更。
