# P-SHELL 共享房间 UI

- 适用：多游戏房间操作、菜单、任务布局。
- 不适用：游戏规则、页面外的通用控件；不要为每个游戏复制壳。
- 约束：按[壳契约](../room-shell-contract.md)和[操作区](../room-action-zone-design.md)只建一次操作，声明受众、状态和分组；按可用空间排布，不判断机型。
- 实现：[壳模型](../../packages/web/src/features/room/model/createRoomShellModel.ts)、[任务框](../../packages/web/src/features/room/components/RoomTaskFrame.tsx)。
- 范例：[Spotmatch 适配器](../../packages/web/src/games/spotmatch/room/spotmatchRoomAdapter.ts)、[Decrypto 任务](../../packages/web/src/games/decrypto/room/DecryptoTaskFrame.tsx)。
- 验证：[所有权](../../packages/web/src/features/room/model/__tests__/createRoomShellModel.test.ts)、[分栏](../../packages/web/src/features/room/components/__tests__/RoomTaskFrame.split.test.tsx)。
- 相关：沿全部消费者找[场景](P-SCENE.md)。
- 决策：[ADR-002](../adr/ADR-002.md)、[ADR-009](../adr/ADR-009.md)。
