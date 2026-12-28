# P-IDENTITY 身份与代操作

- 适用：设计发牌查看、补 Bot、房主切换操作席。
- 不适用：登录鉴权或以接管身份扩大可见范围。
- 约束：先按[矩阵](../../.agents/skills/new-game/references/capabilities-and-report.md#identity-and-bot-matrix)区分私密身份与 Bot 支持；实际 viewer、本人席和有效操作席不可混用。席位变化要重新校验。
- 实现：[席位裁决](../../packages/game-engine/src/platform/room/actingSeat.ts)、[座位身份](../../packages/game-engine/src/platform/room/seatIdentity.ts)、[接管控制](../../packages/web/src/features/room/controllers/useBotTakeover.ts)。
- 范例：[Spotmatch 投影](../../packages/game-engine/src/games/spotmatch/domain/visibility.ts) 使用共享席位身份，不把对手顶牌加入公共列表。
- 验证：[私密查看](../../packages/game-engine/src/games/avalon/__tests__/identityViewingProtocol.contract.test.ts)、[代操作裁决](../../packages/game-engine/src/games/avalon/__tests__/botTakeoverResolution.contract.test.ts)、[控制器](../../packages/web/src/features/room/controllers/__tests__/useBotTakeover.test.ts)。
- 决策：[ADR-008](../adr/ADR-008.md)、[ADR-004](../adr/ADR-004.md)。
