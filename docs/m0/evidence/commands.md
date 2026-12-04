# M0 证据索引

2026-12-01，UTC+8。D 是本轮临时 /tmp/aiops-m0.BDXwFABk，C 为 host.txt 中的 claude。ANSI 原始记录已压缩，建议阅读[纯文本摘录](terminal.txt)，勿在真实终端直接回放控制码。原始输出中有随机的临时会话标识、测试目录路径，不含真实凭据或用户 transcript。

| 实际命令/输入（省略重复前缀） | 结果或记录 |
|---|---|
| pwd; ls -la; find docs -type f; wc -lc docs/*; shasum -a 256 docs/*; git status --short --branch; git rev-list --count --all | 无提交，只有原规范、根 .DS_Store 与 .git；正文用 sed -n 1,760p / 761,1510p / 1511,2198p 连续读完。 |
| claude --version; which -a claude; ls -l 和 shasum -a 256 对该 executable; uname -sm; sw_vers; claude --help; claude plugin {init,validate,test,install} --help | [宿主身份](host.txt)。最初 command -v -a 在 zsh 用法错误，以 which -a 修正；未执行 update。 |
| curl -fsSL 获取 /docs/en/plugins/mods/{overview,api,create,interface,events,reference,test}.md，以及 raw.githubusercontent.com/anthropics/claude-code/v{2.1.332,2.1.333}/mods/types/claude-code.d.ts；GitHub releases/latest、Anthropic npm latest | 两个 tag 与本机生成类型均独立校对。[指纹](types-and-sources.txt)。官方 URL 和发布查询结果见主报告。 |
| 首次直接提供商模式，空配置、无插件、禁止外连 | 未完成启动，rc=1，ENOTFOUND。改用支持的第三方提供商模式，只运行本地斜杠命令，无 AWS 凭据和模型请求。 |
| 无插件，--tools ""；主题/安全页、仅信任临时空目录、/exit | 2.1.332 CLI 基线可启动，退出 0。[PTY](baseline.ansi.gz) |
| 同上，另加 --plugin-dir "$D/mod" | 空工具集拒绝原生注册，session.start hook skipped；/exit 为 0，不是功能成功。[PTY](mod.ansi.gz) |
| 换 --restricted --tools Read，网络仍全禁 | 注册报 Failed to start server. Is port 0 in use?；/exit 为 0。[PTY](probe.ansi.gz) |
| 保持上述工具限制，只开放回环，加载最终夹具；/aiops-check、/aiops-m0、Esc、/aiops-cancel、Esc、Ctrl-U、/aiops-deadline、/exit | [最终 PTY](delivery.ansi.gz)，退出 0。外部 pgrep -fx '/bin/sleep 8\.873' 在 Esc 前输出 23414 (rc=0)、Esc 后无匹配 (rc=1)，不到正常 8.873 秒结束时间。 |
| claude plugin validate "$D/mod" --strict；claude plugin test "$D/mod"；bun 本机已有的 tsc -p "$D/mod" --noEmit | [最终调用面](validate.log)、[最终测试](verify-test.log)、[类型检查](tsc.log)，均 0。[早期 manifest](validate-first.log)、[tsc 负例](tsc-before.log)、[状态声明负例](types-contract-negative.log) 保留。 |
| scripts/verify-m0.sh test；scripts/verify-m0.sh marketplace | 均 0。脚本内有完整 argv。[目录初稿](marketplace-first.log) --strict 失败，补齐 description 后[逐命令复核](marketplace.log)，在最终夹具[重新运行](verify-marketplace.log)。 |
| claude plugin validate "$D/mod" --profile directory --strict | [公共目录门槛](directory.log) 退出 1，未发布。 |

## 真实终端环境

在 $D/work 的 180×40 PTY 下使用 macOS script -qeF 保存最终输出。env -i、HOME=$D/home、CLAUDE_CONFIG_DIR=$D/config、TMPDIR=$D/、固定系统 PATH、TERM=xterm-256color、LANG=en_US.UTF-8、DISABLE_AUTOUPDATER=1、CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1。实验环境设置了一个无效合成 API key 和不可达回环地址；正常初始化使用 CLAUDE_CODE_USE_BEDROCK=1、AWS_REGION=us-east-1、AWS_EC2_METADATA_DISABLED=true、CLAUDE_CODE_NO_FLICKER=1。没有真实提供商凭据。sandbox-exec 网络策略见复核脚本，先全禁，对照组之后只允许 IP 回环。最终 argv：

    claude --strict-mcp-config --restricted --setting-sources "" --tools Read --permission-mode dontAsk --plugin-dir "$D/mod"

测试目录是源码副本，没有在正常用户配置目录生成声明或安装插件。本地类型检查与模型自主调用、审核通过、宿主安全认证彼此独立。

交付前另用最终 scripts/verify-m0.sh terminal 在第二份全新临时配置复跑 /aiops-check：stdin=true exit=1 sleepRejected=true stream=true tool=true fs=true state=true store=true，/exit 返回 0。该便捷脚本因 PATH 无 tsc 明示未重跑类型检查；前述在正式 PTY 副本使用 Bun 执行 tsc 的 rc=0 是独立证据。
