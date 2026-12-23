# pi-statusline 会话统计 Footer 扩展

## Goal

在 `packages/pi-statusline` 中实现一个可由 pi 加载的扩展，保留内置 footer 的主要信息，并增加当前 session 的轮次、模型步骤、模型耗时、工具耗时、TTFT 和输出速度。footer 显示紧凑摘要，例如 `4轮8步 · 50.0 tok/s`；`/speed` 命令显示完整会话统计。

## Non-Goals

- 不把统计写入 session 文件或扩展 custom entry。
- 不修改 pi 核心代码和内置 footer。
- 不统计历史 session、reload 前的数据或切换到其他 session 前的数据。

## Changes

- 创建 `packages/pi-statusline/package.json` 和 `src/` 入口，导出 pi 要求的默认扩展工厂；包元数据声明 `pi.extensions` 指向 `src/index.ts`，pi 相关包放在 `peerDependencies`，与 monorepo 的扩展包约定一致。
- 增加内存中的 `SessionStats` 状态对象，字段包括：
  - 轮次：一次 `before_agent_start` 到 `agent_settled` 的用户请求生命周期计为一轮。
  - 步数：每个 `turn_start` 计为一步，因此一次请求中的多次模型请求、工具后的继续请求和重试都会增加步数。
  - 模型用时：每个 assistant 模型响应从该 turn 的开始到 `message_end` 的时长累加；工具执行时段不计入模型用时。
  - 工具调用用时：累加 `tool_execution_end.durationMs`；只累加没有 `parentToolCallId` 的顶层工具，避免 codemode 等嵌套调用与外层调用重复计算；并行工具按各工具 duration 求和。
  - TTFT：每个 assistant 响应从模型请求开始到首个非空 assistant 流事件的时长；平均值为已获得首 token 的响应总 TTFT 除以响应数。
  - TPS：使用最终 assistant message 的 `usage.output`，按所有已完成且有首 token 的响应累计输出 token 除以累计生成时长（首 token 到响应结束）；TTFT 不计入生成 TPS。没有 usage 或首 token 时间的响应不进入 TPS 分母，并在没有可用数据时显示 `—`。
- 使用 `message_start`、`message_update`、`message_end` 关联当前 turn 的 assistant 响应；以首个非空流式 assistant 更新作为首 token 时间。对没有正常结束的响应不伪造完整速度数据，避免把工具时间或失败时间算进 TPS。
- 在 `session_start` 时初始化全新的统计状态，并在 `session_shutdown` 时释放 footer 组件引用；不使用持久化 entry，因此恢复、reload、新建、切换、fork 或 `/tree` 分支变更后的统计从当前扩展实例重新开始。
- 通过 `ctx.ui.setFooter()` 实现自定义 footer，并保留内置 footer 的核心布局：
  - 第一行显示当前目录、git 分支和 session 名称。
  - 第二行保留累计输入/输出/cache token、cache 命中率、费用、上下文占用、模型名、provider 和 thinking level 等可从公开 API 获取的信息。
  - 在统计区域加入 `x轮y步 · z tok/s`；TPS 无数据时显示 `—`，上下文百分比继续按内置 footer 的颜色阈值显示。
  - 继续显示 `footerData.getExtensionStatuses()` 返回的其他扩展状态，确保现有扩展的 footer 信息不丢失。
  - 所有行都通过 `visibleWidth`、`truncateToWidth` 控制在终端宽度内；统计事件发生后请求 TUI 重绘。
- 注册 `/speed` 命令，输出完整的多行统计报告：
  - `会话统计`
  - `轮次/步骤：x轮y步`
  - `模型用时：时分秒`
  - `工具调用用时：时分秒`
  - `首 token 平均（TTFT）：x.xx 秒`
  - `输出速度（TPS）：x.xx tok/s`
  - 视需要补充累计输出 token 和工具调用次数，便于核对速度结果。
- `/speed` 读取当前内存快照，不等待正在运行的 agent；若当前没有完整响应数据，显示已完成部分并用 `—` 表示不可计算字段。TUI 中通过 pi UI 通知展示，不向 JSON/print 协议直接写终端文本。

## Verification

- 类型检查：在 `packages/pi-extensions` 根目录执行 workspace typecheck，确认扩展工厂、事件类型、footer 组件和 command context API 均符合当前 pi 版本。
- 加载检查：使用 `pi -e ./packages/pi-statusline` 启动，确认扩展能加载且不会影响普通对话、工具执行和非 TUI 模式。
- 统计场景：发送一个无工具请求和一个包含多个工具步骤的请求，确认轮次只增加一次、步骤按 `turn_start` 增加、工具耗时来自工具结束事件，footer 摘要格式正确。
- 流式指标：使用能流式返回文本的模型，确认 TTFT 在首个非空 assistant 更新后记录，TPS 使用首 token 后的生成时长；无输出、错误或中断响应不会产生虚假的 TPS。
- 命令输出：执行 `/speed`，确认完整报告中的轮次/步骤、模型用时、工具调用用时、TTFT 和 TPS 与 footer 摘要使用同一份状态。
- 宽度和兼容性：缩小终端宽度，确认 footer 每一行都被正确截断；在没有 git 分支、没有 cache usage、没有可用速度数据时仍能正常渲染。

## Assumptions

- “轮”采用用户选择的 agent 生命周期定义，“步”采用 pi 的模型请求定义。
- 统计为当前运行时内存数据；session 恢复和分支切换不重建历史耗时数据。
- 工具调用用时是顶层工具 duration 的累计值，适合表达工具工作的累计耗时；并行工具不会折算成墙钟时间。
- 输出 token 使用 pi assistant message 的 `usage.output`，生成速度采用累计加权 TPS，而不是各响应 TPS 的简单平均。
