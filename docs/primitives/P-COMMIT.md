# P-COMMIT 房间提交

- 适用：命令重试、回执、结算副作用、广播顺序。
- 不适用：D1 目录查询、纯客户端交互。
- 约束：房间 DO 在事务中提交，事务成功后才广播；重放不能重复生效。外部工作走 outbox，不把网络成功当房间提交。
- 实现：[入口](../../packages/api-worker/src/app/GameRoom.ts) → [运行时](../../packages/api-worker/src/platform/room/GameRoomRuntime.ts)；[模块接口](../../packages/api-worker/src/platform/gameModules/workerModule.ts)。
- 范例：[Spotmatch](../../packages/api-worker/src/games/spotmatch/module.ts) 绑定引擎、区分内部和公开命令并提供完成效果业务键。
- 验证：[房间事务](../../packages/api-worker/src/platform/room/__tests__/GameRoom.test.ts)、[游戏房间](../../packages/api-worker/src/games/spotmatch/__tests__/room.test.ts)。
- 决策：[ADR-001](../adr/ADR-001.md)、[ADR-002](../adr/ADR-002.md)。
