# AI Ops M6 · 隔离诊断工作台
在按 scripts/stage-m6.py 生成的临时本地插件目录使用。输入 `/aiops-m6` 打开面板，`/aiops-m6 run` 开始两次合成采样，`/aiops-m6 review` 增加一次只可拒绝的 P2 审查。窄屏使用 `status`、`Evidence`、`Findings`、`Security`、`History`、`report`。取消用 `cancel`，停止本模块用 `kill`；Esc 只是关闭面板。
This local fixture uses synthetic evidence only. It cannot connect to servers, read a source repository, run shell commands, send data to a model, or approve sensitive operations. Its history lasts for the local module instance only. Do not publish it or use it for production operations.
