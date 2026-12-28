# P-VIEW Viewer Projection

- 适用：增加手牌、观战信息、快照字段；先区分持久态和每个接收者的视图。
- 不适用：决定谁可以提交命令；按钮隐藏不是权限校验。
- 约束：按当前观察者生成允许字段；单独检查未入座房主、对手和复连。持久态严格解码，不能靠 UI 补缺。
- 实现：[快照协议](../../packages/game-engine/src/platform/protocol/roomSnapshot.ts)、[游戏 codec](../../packages/game-engine/src/games/spotmatch/state/codec.ts) 与[可见性](../../packages/game-engine/src/games/spotmatch/domain/visibility.ts)分开。
- 范例：[房间状态消费](../../packages/web/src/games/spotmatch/room/hooks/useSpotmatchRoomState.ts) 与[桌面](../../packages/web/src/games/spotmatch/room/SpotmatchPlayBoard.tsx)。
- 验证：[手牌隐私和坏状态](../../packages/game-engine/src/games/spotmatch/__tests__/engine.test.ts)、[快照契约](../../packages/game-engine/src/platform/protocol/__tests__/roomSnapshot.test.ts)。
- 决策：[ADR-004](../adr/ADR-004.md)、[ADR-005](../adr/ADR-005.md)。
