# P-WIRE 同步与命令

- 适用：同步、重发、旧连接遇到不兼容升级。
- 不适用：持久态迁移、普通业务拒绝。
- 约束：按[协议设计](../realtime-link-redesign.md)区分单游戏和共享不兼容。客户端本地绑定；服务端每帧独立校验，不能照抄对端版本。
- 实现：[分配](../../packages/game-engine/src/platform/realtime/roomContract.ts) → [构帧](../../packages/game-engine/src/platform/realtime/protocol.ts) → [网关](../../packages/api-worker/src/platform/realtime/RoomGateway.ts)。
- 范例：[连接](../../packages/web/src/platform/realtime/SocketChannel.ts)和[命令](../../packages/web/src/platform/realtime/commandTransport.ts)都受约束。
- 验证：[帧](../../packages/game-engine/src/platform/realtime/__tests__/protocol.test.ts)、[真实房间类型](../../packages/api-worker/src/platform/realtime/__tests__/RoomGateway.test.ts)、[重连](../../packages/web/src/platform/realtime/__tests__/RoomLink.test.ts)。
- 决策：[ADR-006](../adr/ADR-006.md)。
