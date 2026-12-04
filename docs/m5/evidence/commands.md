# M5 命令与输入索引

从项目根执行；只在临时目录创建仓库、编译产物和 Claude 配置，不读取业务目录。

| 命令 / 输入 | 结果 |
|---|---|
| `shasum -a 256 -c docs/m4/files.sha256`；`./scripts/verify-m4.sh` | 改前 50 项 OK，[原始清单结果](pre-m4.log)；M4 [24 pass / 0 fail](pre-m4-tests.log)，退出 0。已有六份入口文档保存为 [pre-m5.zip](../pre-m5.zip)。 |
| `./scripts/verify-m5.sh` | [最终输出](verified.log)，退出 0。脚本列出禁网调用；TS 测试输入在 tests/m5/resolver.test.ts；物理目录替换、对象异常在 reader_test.py。fixture.py 只在临时目录 git init/add/commit，编译已知合成源码。live.ts 注入真实读数、替换部署副本，断言读取计数及错误结果。 |
| `./scripts/verify-m5-host.sh` | [最终输出](host.log)，退出 0。测试包只含 TS 核心、固定低敏元数据、命令夹具，没有仓库或读取器。独立完成 validate --strict、plugin test、PTY 重生声明、按生成 tsconfig 严格检查。操作系统禁网。首次 [author 警告导致严格检查失败](host-first.log)；空消息 headless [不生成声明](headless.log)，第一次 PTY [未完成临时目录首次启动](types-first.log)，均不算通过。 |
| `./scripts/verify-m0.sh test`、`./scripts/verify-m1.sh`、`./scripts/verify-m3.sh` | [M0](m0.log)、[M1](m1.log)、[M3 离线](m3.log) 均退出 0。没有连接 SSH 或 VM。 |
| 官方 releases/latest、固定 tag 声明、Mods API 页面（无仓库内容发送） | [版本/指纹及抓取限制](api.txt)；运行的是本机 2.1.332，不是远端 2.1.334。 |
| 将 M4 清单文件复制到额外临时树，从 zip 还原六份原件；`shasum -a 256 -c docs/m4/files.sha256` | [50 项恢复成功](recovery.log)，退出 0；[六份原件的哈希](pre-docs.sha256) 与[入口文档差异](entry-docs.diff)。 |
| `shasum -a 256 -c docs/m5/files.sha256` | 从项目根验证 M5 交付；清单不包含自身。 |

本机工具版本和用例耗时在日志中。源码使用两个完全合成的 Git 仓库和固定作者、时间、提交文本；相同服务名故意放在不同 target。Git SHA 为被读取 Git 对象标识而非授权。部署副本是字节码实验夹具，不声称已部署任何应用。最终按退出状态及断言判定，不以安装、没有崩溃或历史日志代替。
