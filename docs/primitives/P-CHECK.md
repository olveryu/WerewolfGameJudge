# P-CHECK 选测与工程工具

- 适用：确认分支检查范围、维护指令、解释本地证据。
- 不适用：替代完整 CI，或从高频信号自动发起优化。
- 约束：先看[命令](../agent-config.md#commands)；静态依赖图看不到读文件和动态加载时显式补测试路径。反馈仅限已选择加入的 clone。
- 实现：[选测](../../scripts/lib/preflight.mjs)、[预算](../../scripts/agent-budget.mjs)、[反馈](../../scripts/agent-feedback.mjs)。
- 范例：[执行器](../../scripts/preflight.mjs)的 `--plan` 解释本地改动，干净提交才执行；[校验器](../../scripts/validate-agent-files.mjs)复用预算；[手动分析](../agent-feedback.md#manual-feedback)独立授权。
- 验证：[选测](../../scripts/visual-preflight.test.mjs)、[指令](../../scripts/validate-agent-files.test.mjs)、[临时库](../../scripts/agent-feedback.test.mjs)。
- 决策：[ADR-010](../adr/ADR-010.md)、[ADR-011](../adr/ADR-011.md)。
