# M6 核验索引

- 改前在项目根执行 `shasum -a 256 -c docs/m5/files.sha256`、`./scripts/verify-m5.sh`：[原始 45 项结果](pre-m5.log)、[基线测试](pre-tests.log)，退出 0。六份已有入口文件另存 pre-m6.zip；AGENTS.md 未改。
- `./scripts/verify-m6.sh` 最初在版本检查退出 1；本机已换为 2.1.335。[记录](first.log)。通过官方 release/标签声明核验和临时 PTY 重生后，M6 独立锁定新版本。
- 首轮新宿主[两项 UI 测试失败](native-first.log)，测试挂载时可选 owner 字段缺失；按官方默认插件匹配、实例 ID 及存在时的 owner 检查处理。[后续误判](mount-target-not-owner.log)区分测试句柄与真实绘制；最终由独立 peer 插件打开同名 Pane。
- `M6_PTY_CAPTURE="$PWD/docs/m6/evidence/terminal.ansi.gz" ./scripts/verify-m6.sh` 最终退出 0，见 [final.log](final.log)。脚本含实际命令和隔离环境，test kit 只证明控件语义；[物理 PTY](terminal.ansi.gz)由 tests/m6/terminal.py 记录，使用固定斜杠命令，不请求模型。首次 PTY 等待旧版快捷键文案而超时，改为本机实际就绪标记后重跑；不计初次失败为通过。
- `./scripts/verify-m1.sh`、`./scripts/verify-m3.sh`、`./scripts/verify-m4.sh`、`./scripts/verify-m5.sh` 离线回归退出状态逐项检查。当前 CLI 下不声称已重跑旧版 M0/M5 的专属宿主契约。
- `python3 scripts/stage-m6.py <不存在的临时目录>` 生成可加载插件；在两个独立临时树逐个比较 ZIP 成员与定版源文件，再比对包散列。[package.txt](package.txt)。未写 Marketplace 配置。
- 在额外临时树恢复 pre-m6.zip、验证 M5 清单（退出 0）；在当前工作区验证 M6 清单，不修改历史清单。
