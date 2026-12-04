# M2 SSH-01 整改 · 2026-12-02

**SSH-01 已关闭（仅 Linux ARM64、Go 1.27.4、CGO=0 的隔离夹具）。** 整改前后把同一套 58 项独立测量分别作用于旧版和新版。没有改动原审查目录、放松断言或批准接入生产。

| 取锁后读取 /proc 中所有 Gateway 线程，连续三次 | 修复前 | 修复后 |
|---|---|---|
| NoNewPrivs=1 的线程 / 观测到的线程数 | 1/4、1/4、1/4 | **4/4、4/4、4/4** |
| 整套独立审查 | 57 PASS / 1 FAIL，退出 1 | **58 PASS / 0 FAIL，退出 0** |
| 逐项记录 | [旧版实测](evidence/before.jsonl) | [新版实测](evidence/after.jsonl) |

**原因与修复。** 旧实现只从一个 Go OS 线程调用 prctl；no_new_privs 是线程属性。在已确认专用账号和组之后、执行锁和 stdin 之前，[Gateway](../../../gateway/m2/main_linux.go) 现在用 Go 的 AllThreadsSyscall6 同步设置当前全部运行时线程。纯 Go 运行时协调线程创建；后续克隆的线程继承标志。返回错误即拒绝，没有只设置当前线程的兼容路径；不需要更改 sshd、登录账号、权限或加载另一个特权程序。[Go 接口契约](https://pkg.go.dev/syscall?GOOS=linux#AllThreadsSyscall) · [Linux 继承语义](https://docs.kernel.org/userspace-api/no_new_privs.html)。这里验证的是固定构建和实际采样到的线程，不把快照当作所有工具链的证明。

**防回归。** [常规 SSH 测试](../../../tests/m2/transport.py)先确认观察到的 Gateway PID 持有实验锁，再对全部 task 取三次快照；任一次有线程缺少标志就失败。正常握手、超时、断线、并发拒绝与其余 SSH/OS 检查仍 [41/41 通过](evidence/after-ssh.log)。[协议、编译及两次可复现构建](evidence/protocol.log)通过，重建的[可执行文件](../aiops-gateway-linux-arm64)与 VM 实测件的 SHA-256 均为 `c5e1b4341267fce479fe126ac1c6cae2a89be48185ed92cede13659fe84b9e71`。另复跑 [M1](evidence/m1.log)、[M1 权限审查](evidence/m1-review.jsonl)、[M0](evidence/m0.log)，均退出 0。各次 VM 使用临时密钥及固定合成目标，并已清理。

**复核步骤**（仓库根；M2_LAB_IMAGE 指向[原 M2 说明](../README.md)要求的本机缓存镜像）：

    shasum -a 256 -c docs/m2/ssh-01-fix/files.sha256
    ./scripts/verify-m2.sh
    M2_LAB_IMAGE="$img" ./scripts/verify-m2-linux.sh
    M2_LAB_IMAGE="$img" python3 docs/m2/ssh-01-fix/recheck.py

旧版的 [39 项清单](../files.sha256) 和旧审查脚本保留原状，直接用旧脚本指向新工作区应拒绝版本不符。[新版复核入口](recheck.py)验证[新版 39 项指纹](subject.sha256)和原观察器/脚本指纹，在临时副本中仅替换被审版本的哈希，然后运行相同的审查。失败不算通过。[改动差异](evidence/changes.diff) · [命令与退出码索引](evidence/commands.txt)。

**剩余边界。** 本次不处理 SSH-02（每条连接与每个会话的请求计数语义）和 SSH-03（客户端读取中的流式预算和取消）。未改变动作列表、未接入真实目标或 M3。

**回退。** 在工作区副本中先保存后续改动，再将[改前原件](pre-fix.zip)中 6 个相对路径恢复到副本根目录，保留可执行位，移出副本中的 docs/m2/ssh-01-fix；对 docs/m2/files.sha256 和 docs/security/m2-ssh-review/files.sha256 分别运行 shasum -a 256 -c。已在额外副本验证[原件恢复结果](evidence/recovery.log)；回退会重新带回 SSH-01，不应用作生产降级方案。
