# P-REGISTER 生成与注册

- 适用：新增或续接游戏，核对上线面。续接先看生成的报告。
- 不适用：单角色、预设、现有玩法维护；不要重跑生成器覆盖业务。
- 约束：显式完整 profile 派生能力；生成不等于可玩或公开。共享游戏事实与 Worker 路由、部署声明分开。
- 实现：[输入](../../scripts/lib/new-game/features.mjs) → [报告](../../scripts/lib/new-game/report.mjs)；[共享注册](../../packages/game-engine/src/games/registry.ts)、[Engine 目录](../../packages/game-engine/src/games/catalog.ts)、[Worker 注册](../../packages/api-worker/src/games/registry.ts)。
- 范例：[Worker 目录](../../packages/api-worker/src/games/catalog.ts) 接入 [Spotmatch 模块](../../packages/api-worker/src/games/spotmatch/module.ts)，只从 [public](../../packages/game-engine/src/games/spotmatch/public.ts) 取游戏能力。
- 验证：[生成契约](../../scripts/new-game.test.mjs)、[注册完整性](../../packages/game-engine/src/platform/__tests__/gameRegistry.contract.test.ts)、[组合生成](../../scripts/integration/new-game-combined.test.mjs)。
- 决策：[ADR-003](../adr/ADR-003.md)、[ADR-007](../adr/ADR-007.md)。
