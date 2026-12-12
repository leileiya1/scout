# 真实环境里的测试

这些脚本会调用模型，不属于插件，也不随插件发布。`<服务器>` 是 `~/.ssh/config` 里的名字；目录必须不存在，记录写在这个目录里，不动 `~/.aiops-watch`。

```bash
claude plugin test mods/watch
python3 tests/watch/e2e.py /tmp/aiops-demo
# 在服务器上创建并删除 aiops-demo-a、aiops-demo-b 两个容器，需要已有 python:3.12-slim 镜像
python3 tests/watch/e2e.py /tmp/aiops-real <服务器> <服务器>
# 在一个专用的 GitHub 测试仓库里开两个 PR，不合并
python3 tests/watch/e2e.py /tmp/aiops-github --github <owner>/<test-repo>
# 各种故障各来一遍：在服务器上建 6 个 scn-* 临时容器，代码推到本地仓库，不开 PR；跑完删掉，再出报告
python3 tests/watch/scenarios.py /tmp/aiops-scn <服务器>
bun tests/watch/scenarios-report.ts /tmp/aiops-scn
# Node.js、Java、Go 的 HTTP 服务真的报错，再真的修好；加 --logs 只抓日志、不调用模型。镜像见脚本开头，只用服务器上已有的
python3 tests/watch/langs.py /tmp/aiops-langs <服务器>
# 不经过服务器，直接真修一个问题。langs/npm（Express + Vitest）和 langs/pnpm（monorepo）就是给它用的：
# 先复制出来、装好依赖、建一个本地裸仓库当 origin
bun tests/watch/fix-one.ts /tmp/aiops-one <项目目录> 'npm test' src/cart.js 8
# 自动合并和上线确认：会真的合并再撤销
bun tests/watch/autopilot.ts /tmp/aiops-auto <owner>/<test-repo>
# 在你正在用的 Scout 上演示：建 3 个 scn-* 临时容器、开自动合并、重新部署、再让同一行复发；结束后删容器、还原配置
python3 tests/watch/demo_live.py <服务器> <owner>/<test-repo>
# 打回重改、合并和撤销：会真的合并再撤销，主分支会多几个提交
bun tests/watch/github.ts /tmp/aiops-actions <owner>/<test-repo>
# README 里的图和动图：不连服务器、不调用模型，数据是编的。需要 playwright 的 Chromium 和 ffmpeg
bun --jsx-runtime=classic --jsx-factory=h tests/watch/shots/make.ts
```
