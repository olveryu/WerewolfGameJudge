# P-SCENE 场景与视觉证据

- 适用：补可复现场景、评估共享组件影响和视觉交付。
- 不适用：拿离线状态证明真实多人授权、断线恢复或存储。
- 约束：遵循[测试准入](../../e2e/AGENTS.md#test-admission)。Gallery 覆盖控件，Playground 复用代表消费者，新增像素基线须说明独立风险。
- 实现：[场景](../../packages/web/preview/scenarios.ts) → [预览入口](../../packages/web/preview/previewGames.ts)；[影响计算](../../scripts/lib/visualImpact.mjs)。
- 范例：[计划消费者](../../scripts/lib/visualPlan.mjs)；按[视觉流程](../game-ui-mock-design.md#visual-preview-ci)核实同版候选与逐图结论。
- 验证：[范围与漏映射](../../scripts/visual-preflight.test.mjs)、[计划](../../scripts/visual-plan.test.mjs)；范围测试不代替图片验收。
- 决策：[ADR-013](../adr/ADR-013.md)。
