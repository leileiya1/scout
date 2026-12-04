# ADR-001 · 锁定原生 Mods 宿主契约

**背景/问题**：2026-12-01 官方最新发布 2.1.333，本机 CLI 2.1.332。网页、Git 标签中的 d.ts 与本地生成文件不是同一版本契约；生成文件自述可变，不存在本项目已验证的长期稳定 SDK。

**备选/决策**：弃用 MCP 核心、Shell hook、Node IO 和手写 SDK。使用 TS ES module，plugin.json 声明身份，hooks/hooks.json 的 modules 指向相对它的一个 register.ts。以互动 --plugin-dir 生成的 .claude-plugin/types 为准，和项目自有 types/index.d.ts（PluginState 契约）区分。CLI 只在隔离副本写生成物，不提交易漂移的大声明或 MCP schema。实现/运行以 2.1.332 为准；2.1.333 是文档与官方源码对照，不宣称二进制兼容。

| 能力 | 本机契约（签名摘要）与证据 |
|---|---|
| 加载、事件 | Register(on: On, options: PluginOptions)，on(event, [matcher], handler)；handler 接收 $, e, next。session.start 注册，正确模块/错误模式都见实测。 |
| Tool / Command | $.tool.register(ToolSpec) → {tool}，$.command.register(CommandSpec) → {command}。tool.call 处理全名；审计和执行不能靠前置 hook 的默认行为。工具实际回传常量，未调用模型。 |
| Pane / UI | $.ui.open({id,title?,focus?:true,closeOnEscape?:true,rows?,columns?,…}) → UiOpenResult；判 isPlaced，ui.render 匹配 Pane + requestId，$.ui.resolve(e) 产生该表面的控件；Text 实绘，Button(onPress)、Input(onSubmit)、Select(onSelect) 为声明核验，非真实审批验收。dock/inline 是渲染属性而非强制选边的开关。 |
| State | $.state.get({plugin,key}) → {value,version}；所有者 $.state.set(ref,value,{ifVersion}) → {isSet,version}。已实测。只存低敏 UI 状态，不当跨会话权限配置。 |
| Store | get(key) → unknown，set(key,JSON)、delete(key) → void 的 Promise；keys() 枚举键。固定合成键的写读删实测。无持久 CAS 或不可篡改保证。 |
| FS | $.fs.read(path,{offset?,length?,as?})、list、exists、stat(path,{resolve:true})、write(path,text)。实测只读插件自带 marker 的 11 字节；其余为类型核验。不能以路径预检代替操作系统隔离。 |
| Process.run | argv 数组无 Shell，init 有 cwd/env/stdin/timeoutMs。返回 exitCode/stdout/stderr 及截断标志。默认 30s、上限 600s；stdout/stderr 各最多 4 MiB，不是项目预算。启动失败/超时拒绝；非零退出正常返回。实测 stdin/非零退出/短超时。 |
| Process.spawn | {argv,cwd?,env?,input?} → HookStream；每段 {stream,text}，最终 {code,signal}。无任意 PID kill、无 run 的 timeoutMs；离开流、return、关联 signal、卸载是生命周期手段，普通 hook return 不保证取消。已实测 input 与 Esc 直接子进程清理；未验证后代进程、卸载和 SSH。 |
| Hook 时间、错误 | 一般自身预算 10s（不含 next 和多数宿主调用；clock.sleep 计入），catch 1s，prompt.edit 更短（文档 50ms）。next.signal 表示中断。实际 11s 合成睡眠进入 catch，kind=timeout；拒绝注册导致 session.start 后续语句不执行。无 catch 或 catch 自身失败可跳过 hook，调用 next 后抛错不撤销已有效果。 |
| 交付 | 原生 manifest/本地路径安装，非第三方 SDK；2.1.332 test kit 的 stub 返回类型及 command.run 测试入参以生成声明为准，不能原抄滚动文档示例。 |

**安全影响**：宿主工具名 mcp__aiops-m0__status 不是自建 MCP server。空内置工具集拒绝注册；完全封套接字报本地 server 启动错误，仅回环测试通过。只说明此配置的宿主依赖，不宣称监听地址/协议、不可被其他同 UID 程序触及或所有配置均如此。不得为生产解除网络限制。诊断能力的授权必须在执行器内部完成。不可将插件进程和 Bash 沙箱混为一谈。

**兼容性**：2.1.333 标签声明出现 FS 条件写入，不能移植到本机两参 write；本机 ProcessRunInit.env 是字符串覆盖，不是空环境，不能照抄其他 tag 的 null 删除语义。保留 CLI 低敏文本回退；不承诺桌面/IDE/headless 右侧栏。多人共用或全局安装不得扩大每项目授权。

**回滚**：移除本次 --plugin-dir / 卸载夹具，下次版本更新重新生成声明、重新严格检查并复跑隔离 PTY，不兼容就禁用。**证据**：[本机报告](../m0/README.md)、[类型及来源指纹](../m0/evidence/types-and-sources.txt)、[严格验证](../m0/evidence/validate.log)、[宿主运行记录](../m0/evidence/terminal.txt)。
