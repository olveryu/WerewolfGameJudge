# 实时链路重做方案（RoomLink v3）

> 状态：已实施（PR #332，分支 `refactor/realtime-link-v3`）。本文是 RoomLink v3 的现行设计依据；
> §1 的旧系统清单与 §6–§7 的迁移记录供历史对照。现行的命令与快照路径见 §2–§3。
> 范围：删除现有重连系统及其相邻层（连接核心、传输、会话、命令恢复、音频 ACK 重试、HTTP 客户端、
> 平台环境源、Worker 命令管线、Worker WebSocket 网关、账号事件收件箱、状态条 UI、E2E、文档），
> 从零建立一套新系统。不保留兼容层，不双轨运行。
> 本文所有“现状”均核对自 2026-10-28 的源码；所有“社区做法”均注明来源。

---

## 0. 原则

1. **Fail fast。** 协议、身份、revision、存储完整性任何一项不符合契约立即抛错 / 关闭连接 / 上报，不降级成业务 reason，不静默忽略。
2. **不做防御性编程。** 不为“理论上可能”的输入写兜底；类型系统已保证的字段不加 `?.`；边界只在系统入口（HTTP body、WebSocket 帧、持久化读取）做一次严格解析。
3. **不打补丁。** 同一个关注点只有一处实现：一条重试管道、一个环境源、一个连接状态机、一个 HTTP 客户端。任何“再加一层监听以防漏掉”的方案直接否决。
4. **删除即删除。** 旧文件整树移除，旧消息类型、旧 close code、旧存储 key 不保留识别逻辑。
5. **不兼容旧房间。** 2026-10-28 用户决定：本次重做不为部署前已存在的房间提供迁移；DO SQLite / D1 表结构可以自由重设计。部署后旧房间视为不存在。
6. **服务端唯一权威。** 客户端只提交 intent、接收快照；没有本地推演。

---

## 1. 现状与处置

### 1.1 删除（整文件，含对应 `__tests__`）

| 区域             | 文件                                                                                                                                                                                                                                                                                                   | 现状问题                                                                                                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 连接核心         | `src/services/connection/ConnectionFSM.ts`（712 行）、`ConnectionManager.ts`（540 行）、`backoff.ts`、`types.ts`                                                                                                                                                                                       | 8 态 × 17 事件，环境事件在每个状态重复处理；15 次封顶进 Failed；前台恢复固定在原 socket 上等 10 秒                                                                        |
| 传输             | `src/services/cloudflare/CFRealtimeService.ts`、`src/services/types/IRealtimeTransport.ts`                                                                                                                                                                                                             | token 在 query string；只把 close 1002 当终态                                                                                                                             |
| 会话             | `src/features/room/session/`（14 文件：RoomSession、LazyRoomSession、RoomCommandRecovery、roomCommandClient、GameSessionFactory、ActiveRoomSessionOwner、types、roomCommandResult、createRoomCommandFailureMessage、roomSeatCommandClient、roomProfileCommandClient、SessionRoomAccountCapability 等） | 对外契约含 `acknowledgeRecoveredCommandRejection` 这类补丁式 API；`connect()` 15 秒硬超时与重连路径“15 次”不一致                                                          |
| 命令持久化       | `src/features/room/services/RoomCommandRecoveryStore.ts`、`storageKeys.ROOM_COMMAND_RECOVERY_KEY`                                                                                                                                                                                                      | 随会话层一起重做                                                                                                                                                          |
| 组装             | `src/app/CloudflareGameSessionFactory.ts`                                                                                                                                                                                                                                                              | 随会话层一起重做                                                                                                                                                          |
| HTTP 客户端      | `src/services/cloudflare/cfFetch.ts`（677 行）                                                                                                                                                                                                                                                         | 模块级可变单例（`tokenProvider` / `refreshHandler` / `onAuthExpired` / `refreshPromise`），`noRetry` / `skipAuthIntercept` 布尔开关而非幂等语义，三种错误类               |
| 平台环境         | `src/services/infra/appVisibility.ts`                                                                                                                                                                                                                                                                  | 只有可见性；在线状态由 `ConnectionManager` 自己监听 `window.online`，两处分裂；无时间戳                                                                                   |
| 音频 ACK 重试    | `src/features/room/audio/RoomAudioOrchestrator.ts` L405–505（check + listen + poll，“L3a”）、`ConnectionStatus.Live` 监听重试、`src/games/werewolf/runtime/__tests__/WerewolfAudioOrchestrator.reconnect.test.ts`                                                                                      | 与命令恢复平行的第二套重试系统                                                                                                                                            |
| 账号收件箱客户端 | `src/features/account/hooks/useAccountEvents.ts`                                                                                                                                                                                                                                                       | 30 秒轮询；逐条 GET/ack                                                                                                                                                   |
| 死代码           | `CFRoomDirectoryService.deleteRoom()` 与 `RoomDirectory.deleteRoom` 接口                                                                                                                                                                                                                               | `src/` 内无调用方；随 `cfFetch` 调用点迁移一并删除。服务端 `POST /room/delete` 保留给 saga / 测试                                                                         |
| UI               | `src/features/room/components/ConnectionStatusBar.tsx`、`src/features/room/model/RoomConnection.ts`、`RoomShellModel.connection`                                                                                                                                                                       | 状态枚举为字符串，无终态原因、无倒计时                                                                                                                                    |
| 共享协议         | `packages/game-engine/src/platform/protocol/roomSnapshot.ts` 中 `StateUpdateMessage` / `StateSyncRequestMessage` / `StateSyncResponseMessage` 及 create / parse；`RoomSnapshot` / `BaseGameState` / `GameStateCodec` 保留                                                                              | 同步请求不带 `knownRevision`；无共享 close code                                                                                                                           |
| Worker 网关      | `packages/api-worker/src/platform/room/webSocketRoutes.ts`；`GameRoomRuntime.ts` 中 `fetch` / `#handleWebSocketUpgrade` / `webSocketMessage` / `webSocketClose` / `webSocketError` / `#broadcast` / `#recordRealtimeTraffic` 及构造函数 `setWebSocketAutoResponse`                                     | 准入失败返回 HTTP 4xx，浏览器只能看到 1006；`room_deleted` 用 1000、`state_unavailable` 用 1011；`#broadcast` 在三处手工调用（dispatch / terminalize / dispatchInternal） |
| Worker 命令管线  | `packages/api-worker/src/platform/room/actionPipeline.ts`、`roomRepository.ts`（666 行）、`effectOutbox.ts`、`types.ts` 中 `DispatchRoomResult`                                                                                                                                                        | `DispatchRoomResult` 与 `PipelineDispatchResult` 两层包装；广播职责散落在 DO 方法里                                                                                       |
| 账号收件箱服务端 | `packages/api-worker/src/platform/userEvents/inbox.ts`、`features/account/routes.ts` 中 events 路由                                                                                                                                                                                                    | 逐条读取/确认；无批量                                                                                                                                                     |
| E2E              | `e2e/specs/resilience-reconnect.spec.ts`；`e2e/helpers/waits.ts` 中 `ensureConnected` / `waitForPageReconnect` / `DISCONNECTED_BANNER_TEXT`                                                                                                                                                            | 绑定旧文案和旧状态                                                                                                                                                        |
| 文档             | `docs/network-resilience-design.md`、`docs/room-session-lifecycle.md`                                                                                                                                                                                                                                  | §6 描述的 socket 上 `USER_EVENT_ACK` 已不存在（实际走 HTTP）；归档到 `docs/archive/`                                                                                      |

### 1.2 保留但不属于本方案

- 认证本体：`CFAuthService`、refresh token 轮换、`accessTokenClaims.ts`。新 `ApiClient` 通过接口消费它。
- 游戏引擎 `decidePublic` / `decideInternal`、各游戏 Worker module、effect handler 业务逻辑。
- `packages/api-worker/src/platform/room/roomDirectory.ts`（D1 房间目录）、`roomStub.ts`、`roomSaga.ts`。
- Analytics Engine 流量记录函数 `recordRealtimeTraffic` 本体；由新网关调用。

### 1.3 持久化结构的处置（不兼容旧房间）

本次切换**表结构相同**，不触发下表的异形库重建。新库在建表事务中写 DO KV `room.format = 1`。
同形无标记的旧库在唤醒时先关闭旧连接，拒绝入房（4000）、快照和新命令；客户端停止重连并按实例清除待发意图。
原闹钟按不可复用的 DO ID 将目录转入删除流程；未唤醒的旧房仍由日常到期回收。房号不是实例身份。
同版本缺状态仍为 4003，损坏的状态或非法标记仍明确报错，不推测版本。效果处理见[投递恢复](outbox-recovery.md)。

| 存储                                                                                                                              | 处置                                                                                                                                                                                                                                                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DO SQLite `room_state` / `command_receipts` / `effect_outbox` / `effect_replays` / `_sql_schema_migrations`（`storageSchema.ts`） | **按新管线重新设计，删除 `_sql_schema_migrations` 迁移机制。** DO 唤醒时若存储非空且不是当前 schema → `storage.deleteAll()`，房间按未初始化处理（命令返回 `unavailable`，socket 以 4003 关闭）。D1 目录中指向这些 DO 的条目由现有 stale room 回收路径处理（实施时核对 `maintenance.ts` / `roomDirectory.ts`，不做假设） |
| D1 `user_event_inbox`                                                                                                             | 可重设计；至少补齐批量读取 / 批量确认所需索引。未确认事件在部署时间点之前的可丢弃                                                                                                                                                                                                                                       |
| 客户端 `localStorage` / MMKV 命令恢复 key                                                                                         | 旧 key 废弃不读取                                                                                                                                                                                                                                                                                                       |

---

## 2. 目标架构

```mermaid
flowchart LR
  subgraph client[Client]
    UI[房间界面]
    RL[RoomLink<br/>epoch · 快照收敛 · 终态]
    OB[CommandOutbox<br/>唯一重试管道]
    CT[commandTransport<br/>关联命令和应答]
    LR[linkReducer + LinkRuntime<br/>6 态 · 环境门控 · 无上限退避]
    SC[SocketChannel<br/>建连 · 严格解析 · 单 socket revision]
    ENV[PlatformEnvironment<br/>visible · online · 时间戳]
    API[ApiClient<br/>注入式 · 幂等语义 · 单一 ApiError]
    INBOX[AccountInbox<br/>触发式批量读取/确认]
  end
  subgraph worker[Worker]
    GW[RoomGateway<br/>准入 · 同步 · 命令 · 广播]
    CP[CommandPipeline<br/>receipt · 决策 · outbox · 提交事件]
    IB[UserInbox<br/>D1 批量]
  end
  UI --> RL
  RL --> LR --> SC
  RL --> OB --> CT --> SC
  SC -->|SYNC · COMMAND| GW
  GW -->|COMMAND| CP
  CP -->|结果与已提交状态| GW
  GW -->|SYNC_RESULT · COMMAND_RESULT · STATE_UPDATE · INBOX_HINT| SC
  SC -->|COMMAND_RESULT| CT
  SC -->|INBOX_HINT| INBOX
  ENV --> LR
  ENV --> INBOX
  INBOX --> API -->|GET/POST /api/user/events| IB
```

### 2.1 模块树

客户端的 `src/` 路径从 `packages/web/` 起算。

```
packages/game-engine/src/platform/realtime/
  protocol.ts            客户端↔服务端消息联合类型 + 严格 parser（zod v4）
  closeCodes.ts          共享关闭码枚举 + isTerminalCloseCode()

packages/api-worker/src/platform/realtime/
  RoomGateway.ts         DO 内组合对象：准入、attachment、SYNC、广播、INBOX_HINT
  gatewayRoute.ts        /ws：鉴权 + 房间目录解析 + 升级；失败 = 升级后 4xxx 关闭
packages/api-worker/src/platform/commands/
  CommandPipeline.ts     在 Runtime 事务内查重、决策、持久化，返回决定与广播指示
  CommandReceipts.ts     command_receipts 读写
  EffectOutbox.ts        effect_outbox 读写
  RoomStateStore.ts      room_state 读写
  storageSchema.ts       唤醒时核对表与列，丢弃结构不匹配的房间存储
packages/api-worker/src/platform/userInbox/
  inbox.ts               enqueue / readBatch / acknowledgeBatch
packages/api-worker/src/features/account/
  routes.ts              GET /api/user/events?limit · POST /api/user/events/ack

src/platform/env/
  PlatformEnvironment.ts 单一环境源：{ visible, online, visibleSinceMs, onlineSinceMs }
src/platform/http/
  ApiClient.ts           注入式客户端；AuthTokenSource 接口；幂等重试；单一 ApiError
  ApiError.ts
src/platform/realtime/
  RoomLink.ts            链路状态、快照与命令调度
  RoomLinkFactory.ts     组装链路及其依赖
  linkReducer.ts         纯函数 reducer
  LinkRuntime.ts         命令式外壳（计时器、环境订阅、side effect）
  SocketChannel.ts       WebSocket 封装
  CommandOutbox.ts       本地待确认命令
  commandTransport.ts    同一代 socket 上的 COMMAND 发送与 COMMAND_RESULT 配对
  outboxStorage.ts       Web 待确认命令的本地存储
  types.ts               LinkSnapshot / LinkStatus / CloseReason / DispatchOutcome / PreparedCommand
src/platform/inbox/
  AccountInbox.ts        触发式收件箱消费者
src/features/room/
  components/RoomStatusBars.tsx
  controllers/useRoomLinkSnapshot.ts
```

客户端 `platform/` 与 `packages/game-engine/src/platform/` 对应，`src/services/` 提供音频、存储、认证等基础设施。

---

## 3. 契约

### 3.1 共享协议 v3

帧的完整定义与严格解析器见 [protocol.ts](../packages/game-engine/src/platform/realtime/protocol.ts)。心跳的纯文本 `ping` 由 Durable Object 自动应答。

`SYNC` 和 `COMMAND` 只携带一个数字版本字段 `contract`。按房号加入时，Web 先通过 `/room/get` 获取房间类型，再绑定对应游戏的解码器。首次同步、重连、补同步和命令（含重发）都由共享构造器按绑定的游戏调用本地 `getRoomContract`，不向服务端索取版本号。Worker 每帧从 Durable Object 的初始化记录读取真实游戏类型，用同一函数独立求值，不信任命令内容。能通过帧结构校验的其他游戏版本也不能通用。

默认值与各游戏的覆盖值以 [roomContract.ts](../packages/game-engine/src/platform/realtime/roomContract.ts) 为准，版本分配只改该文件。分配前查阅分配表及其变更历史，不得复用已用过的标识，包括随 #739 回退的全局 `2`。单个游戏的命令语义或快照不兼容时，只给该游戏分配新标识。共享协议不兼容时，给默认值分配新标识并清空覆盖。兼容变更、新游戏和普通构建无需升版。隔离依据见 [ADR-006](adr/ADR-006.md)。

Worker 在读取同步快照或裁决命令前拒绝缺失或不匹配的版本，包括部署前已建立的连接发来的下一帧。关闭码 1002 使页面停止重连并提示刷新，其他兼容游戏无需刷新。当前协议下的业务参数错误仍走普通命令拒绝。通信版本不写入房间，不触发迁移、删除房间或清空本地待确认请求；房间状态仍由当前严格解码器校验，不兼容的存量状态不能靠刷新恢复。

| 方向            | 帧               | 用途                                                                                               |
| --------------- | ---------------- | -------------------------------------------------------------------------------------------------- |
| 客户端到 Worker | `SYNC`           | 发送 `requestId` 和已知 revision                                                                   |
| 客户端到 Worker | `COMMAND`        | 发送 `commandId`、`roomCode`、命令内容和 `controlledSeat`                                          |
| Worker 到客户端 | `SYNC_RESULT`    | 按 `requestId` 确认当前 revision 或返回快照                                                        |
| Worker 到客户端 | `COMMAND_RESULT` | 只回复发起命令的 socket，按 `commandId` 返回 `decided`（提交或拒绝）、`unavailable` 或 `throttled` |
| Worker 到客户端 | `STATE_UPDATE`   | 广播带 revision 的房间快照及触发它的命令类型                                                       |
| Worker 到客户端 | `INBOX_HINT`     | 提醒客户端用 HTTP 读取账号收件箱                                                                   |

`RoomSnapshot` 的 `state` 由对应游戏的 `GameStateCodec` 解码。Worker 的 HTTP `POST /room/command` 是独立入口，也使用同一命令管线。

**RD-D3：仅你画我猜启用两种不兼容的 WebSocket 变体。** 共享可读范围不变，不把本地隐藏当成网络保密。全量快照、HTTP、媒体、持久回执和命令格式不变。

- 同一 `drawing` 的 `STATE_UPDATE` 用 `roomId, gameType, baseRevision, revision, commandType, delta` 代替快照，目标必须为基线加一。游戏严格校验局次、画轮、阶段版本、原笔数及变更内容，在已验证的权威状态上演化整笔新增、撤销、清空、猜词、提示、反应或资料变化，重新按当前身份投影。跨阶段发完整快照。
- 相应 `COMMAND_RESULT` 和该游戏已提交的重放携带 `roomId, gameType, revision, commandId, outcome: committed, decision`，不含画布。只匹配当前 socket 的在途请求。已达该版本或更新版本时返回当前权威投影，回执先到时由原请求等广播，300ms 后仍缺版本则同步，不从本地笔画构造结果。重复请求不重复广播。
- 新连接强制 `knownRevision: null`。缺基线或断档触发 `RESYNC`，复用原同步屏障和超时机制；只记最高已见版本，不排队缓存增量。同步期间再超前则继续追到该版本，返回比请求时已知版本更旧的快照是协议错误。绘画中前台连续 5 秒无版本变化，`CHECK_REVISION` 用普通 `SYNC` 检查末帧：正常答 `current`，缺失则返回完整快照。探测不转为 `syncing`，不推迟心跳，超时重连；边缘 `pong` 不代表画面已同步。
- 旧客户端无法解析新变体。按[切换手册](DEPLOYMENT.md#coordinated-room-and-diagnostics-cutover)先更新 Worker，再更新 Web，刷新缓存和微信 WebView。旧房失效，不等待旧局结束。发生画面分歧、串轮、重复应用或无法恢复时，按已写入的状态格式选择配套回退或向前修复。无增量日志或存储迁移。

### 3.2 关闭码（`platform/realtime/closeCodes.ts`）

| 码                                                | 名称                     | 发起方 | 客户端行为                                                                                                                        |
| ------------------------------------------------- | ------------------------ | ------ | --------------------------------------------------------------------------------------------------------------------------------- |
| 1002                                              | `PROTOCOL_ERROR`         | 服务端 | 终态 `closed(protocol)`；客户端检测到协议错误也进入该终态并上报，但浏览器适配器在线上发送 1000，不能主动发送 1002                 |
| 4000                                              | `ROOM_DELETED`           | 服务端 | 目录已无有效房间、实例正在删除（含 24 小时到期）或旧实例格式不兼容。终态 `closed(roomDeleted)` → 提示“房间已过期关闭”，退出房间。 |
| 4001                                              | `ROOM_INSTANCE_MISMATCH` | 服务端 | 房号已复用，目录中的有效实例与请求的 `roomId` 不同。终态 `closed(instanceMismatch)` → 退出房间。                                  |
| 4002                                              | `AUTH_REJECTED`          | 服务端 | 终态 `closed(authRejected)` → 走登录过期流程                                                                                      |
| 4003                                              | `STATE_UNAVAILABLE`      | 服务端 | 终态 `closed(stateUnavailable)`，上报 Sentry                                                                                      |
| 4004                                              | `RATE_LIMITED`           | 服务端 | **可重试**：该用户的准入预算用尽，按普通退避重连；不是终态                                                                        |
| 其他（1000 / 1001 / 1005 / 1006 / 1011 / 1012 …） | —                        | —      | 可重试                                                                                                                            |

Cloudflare Agents 文档（2026-10-27）中准入失败即 `connection.close(4001, 'Unauthorized')`，即“升级后以 4xxx 关闭”的做法。

### 3.3 WebSocket 鉴权

access token 继续通过 query string 传递（Cloudflare Agents 文档示例做法）。原因：浏览器 `WebSocket` 构造函数无法设置 header；`Sec-WebSocket-Protocol` 承载 token 是变通而非标准。约束：

- 建连前用 `AuthTokenSource.ensureFresh()` 取得未过期 token（与 HTTP 401 refresh 共享 single-flight）。
- `/ws` 路由鉴权失败不返回 HTTP 401，而是升级后 `close(4002)`。
- Worker 日志不记录 query string（在 gatewayRoute 中用 `url.search = ''` 后再写日志 / 上报）。

### 3.4 客户端 `RoomLink`

```ts
interface RoomLink<TState extends BaseGameState<string>, TCommand extends object> {
  readonly snapshot: LinkSnapshot<TState>;
  subscribe(listener: () => void): () => void;
  /** 只在终态 reject；网络差不 reject，由 snapshot.status 表达。 */
  connect(identity: RoomIdentity, signal: AbortSignal): Promise<void>;
  prepare<C extends TCommand>(command: C, controlledSeat: number | null): PreparedCommand<C>;
  dispatch(command: TCommand, options: DispatchOptions): Promise<DispatchOutcome<TState>>;
  dispatchPrepared(
    prepared: PreparedCommand<TCommand>,
    label: string,
  ): Promise<DispatchOutcome<TState>>;
  /** waiting 下把 attempt 归零，在线且可见时立即重连；其他状态忽略。 */
  retryNow(): void;
  close(): void;
}

interface DispatchOptions {
  readonly controlledSeat: number | null;
  readonly label: string; // 中文，用于日志与失败提示
  readonly durable: boolean; // 投递规则对所有命令相同（§4.6）；true 还会持久化，并一直保留到服务端给出决定
}

type LinkStatus =
  | { kind: 'idle' }
  | { kind: 'connecting'; attempt: number }
  | { kind: 'syncing' }
  | { kind: 'live' }
  | {
      kind: 'waiting';
      cause: 'offline' | 'hidden' | 'backoff';
      attempt: number;
      nextRetryAtMs: number | null;
    }
  | { kind: 'closed'; reason: CloseReason };

type CloseReason =
  | 'roomDeleted'
  | 'instanceMismatch'
  | 'authRejected'
  | 'stateUnavailable'
  | 'protocol'
  | 'released';

interface LinkSnapshot<TState> {
  readonly epoch: number;
  readonly identity: RoomIdentity | null;
  readonly status: LinkStatus;
  readonly room: RoomSnapshot<TState> | null;
  readonly lastCommand: { readonly revision: number; readonly type: string } | null;
  readonly pendingDurableCount: number;
}

type DispatchOutcome<TState> =
  | {
      kind: 'committed';
      commandId: string;
      snapshot: RoomSnapshot<TState>;
      outcome: CommittedOutcome;
    }
  | { kind: 'rejected'; commandId: string; reason: string }
  | { kind: 'unavailable'; commandId: string } // no_state；durable 保留意图
  | {
      kind: 'undelivered';
      commandId: string;
      cause: 'network' | 'timeout' | 'server' | 'throttled';
    } // 没有拿到决定；durable 保留意图
  | { kind: 'cancelled'; commandId: string }; // 会话结束 / signal abort
```

与旧契约的差异（方案 X）：

- `RoomSessionSnapshot.connection: string` → 结构化 `LinkStatus`；`phase` 由 `status` + `room !== null` 推导，不再单独存。
- `acknowledgeRecoveredCommandRejection` / `lastRecoveredCommandRejection` 删除。durable 命令在重放时被拒绝，通过 `DispatchOutcome` 回到最初的 `dispatch()` promise（promise 在整个 durable 生命周期内保持 pending，直到决定或会话结束），调用方自己决定提示。
- `RoomCommandDispatchOutcome` 的 `decided / notDecided / deliveryUnknown` 三层 → 扁平五种。
- `isRecoverable` → `durable`。

### 3.5 `ApiClient`

```ts
interface AuthTokenSource {
  current(): string | null;
  ensureFresh(): Promise<string | null>; // single-flight refresh；过期返回 null 并触发登出流程
  session(): AuthSession | null; // 请求绑定身份，身份变化 → AbortError
}

interface ApiClient {
  request<T>(spec: RequestSpec<T>): Promise<T>;
}

interface RequestSpec<T> {
  readonly method: 'GET' | 'POST' | 'PUT';
  readonly path: string;
  readonly body?: Record<string, unknown> | Blob | FormData;
  readonly decode: (value: unknown) => T; // zod schema.parse 或自定义
  readonly idempotent: boolean; // 只有 true 才允许网络层重试
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

class ApiError extends Error {
  readonly kind: 'http' | 'network' | 'timeout' | 'aborted' | 'contract';
  readonly status: number | null;
  readonly reason: string | null; // 服务端 { reason } 或 { error }
}
```

- 无模块级可变状态；`ApiClient` 实例由 `ServiceContext` 注入，测试直接构造。
- 401 处理：一次 `ensureFresh()` 后重发一次；仍 401 → `ApiError(kind:'http', status:401, reason:'AUTH_EXPIRED')`。
- 非 JSON 的 2xx、JSON 不符合 `decode` → `kind:'contract'`（fail fast，不是业务错误）。
- HTTP 请求按各端点的幂等语义选择网络层重试。Web 房间命令的重放由 `CommandOutbox` 负责。

### 3.6 `PlatformEnvironment`

```ts
interface EnvironmentSnapshot {
  readonly visible: boolean;
  readonly online: boolean;
  readonly visibleSinceMs: number; // 最近一次进入当前 visible 值的时刻
  readonly onlineSinceMs: number;
}
```

- Web：`document.visibilitychange` + `window.pageshow` + `window.focus` + `window.online/offline`；初值 `document.visibilityState` / `navigator.onLine`。
- Native：`AppState`；在线状态无 NetInfo 依赖（package.json 未安装），`online` 恒为 `true`，由 socket 失败驱动重连。本方案不引入 NetInfo。
- 唯一订阅源；`LinkRuntime` 与 `AccountInbox` 都订阅它。

### 3.7 账号收件箱 HTTP 契约

```
GET  /api/user/events?limit=20        → { events: [{ eventId, message }], hasMore: boolean }
POST /api/user/events/ack             { eventIds: string[] } → { acknowledged: number }
```

- 服务端按 `(created_at, event_id)` 排序；`acknowledgeBatch` 只删除认证用户自己的行。
- 客户端 `AccountInbox` 触发时机：登录后、`visible` 变为 true、`RoomLink` 进入 `live`、收到 `INBOX_HINT`。不再有 30 秒轮询。
- 无法解码的事件：上报 Sentry 后确认（dead-letter），与现状一致；这是收件箱消费者的标准处置，不是吞错。

---

## 4. 客户端行为规范

### 4.1 reducer

上下文：`status, online, visible, hiddenSinceMs, attempt, liveSinceMs, knownRevision, socketGeneration, pendingSync`。`knownRevision` 跟随已应用快照，`pendingSync` 仅在同步时保存发出请求时的 `{ requestId, knownRevision }`，其他状态为 `null`。

事件：`CONNECT, SOCKET_OPEN, SOCKET_CLOSED(code), SYNC_RESULT, STATE_UPDATE, INBOUND_FRAME, PONG, ENV(online, visible), TIMER(kind), REVISION, RETRY_NOW, PROTOCOL_ERROR, CLOSE`。`TIMER` 的 `kind` 为 `open | sync | retry | ping | pong`。

side effect：`OPEN_SOCKET(generation) | CLOSE_SOCKET(generation, code) | SEND_SYNC(generation, requestId, knownRevision) | SEND_PING(generation) | ARM_TIMER(kind, atMs) | DISARM_TIMER(kind)`。快照和收件箱提示由 `LinkRuntime` 交给 `RoomLink`，不是 reducer 的 effect。

| 当前                                  | 事件                                    | 下一状态                                         | 效果                                                    |
| ------------------------------------- | --------------------------------------- | ------------------------------------------------ | ------------------------------------------------------- |
| idle                                  | CONNECT                                 | connecting(attempt 0) 或 waiting(offline/hidden) | OPEN_SOCKET 或无                                        |
| connecting                            | SOCKET_OPEN                             | syncing                                          | SEND_SYNC(knownRevision)、ARM(sync, +5s)                |
| connecting                            | SOCKET_CLOSED(可重试) / TIMER(open, 8s) | waiting(backoff)                                 | 超时关连接、ARM(retry, nextRetryAt)                     |
| syncing                               | SYNC_RESULT(匹配 requestId)             | live                                             | DISARM(sync)、可见时同 TIMER(ping)、`liveSinceMs = now` |
| 任意持有连接的状态                    | 未请求或不匹配的 SYNC_RESULT / 未知帧   | closed(protocol)                                 | 应用快照前拒绝、上报、关闭并释放资源                    |
| syncing                               | STATE_UPDATE                            | syncing                                          | 按 revision 规则应用快照，不越过同步屏障                |
| syncing                               | TIMER(sync) / SOCKET_CLOSED(可重试)     | waiting(backoff)                                 | 超时关连接、ARM(retry)                                  |
| live                                  | TIMER(ping)                             | live                                             | SEND_PING、ARM(pong, +10s)、ARM(ping, +25s)             |
| live                                  | STATE_UPDATE / PONG / INBOUND_FRAME     | live                                             | DISARM(pong)（不改动 ping 的节奏，见 §4.4）             |
| live                                  | TIMER(pong) / SOCKET_CLOSED(可重试)     | waiting(backoff)                                 | 超时关连接、ARM(retry)                                  |
| live                                  | ENV(visible=false)                      | live                                             | DISARM(ping, pong)                                      |
| live                                  | ENV(visible=true)                       | syncing 或 connecting                            | 见 4.3                                                  |
| live / syncing / connecting           | ENV(online=false)                       | waiting(offline)                                 | CLOSE_SOCKET(1000)、DISARM(all)；计一次失败尝试         |
| live / syncing / connecting / waiting | SOCKET_CLOSED(终态码)                   | closed(reason)                                   | DISARM(all)                                             |
| waiting                               | TIMER(retry) / ENV / RETRY_NOW          | connecting 或 waiting                            | `canAttempt = online && visible` 决定                   |
| 非 waiting                            | RETRY_NOW                               | 不变                                             | 无（按钮与 retry 计时器的竞态，不是编程错误）           |
| 任意非 closed                         | CLOSE                                   | closed(released)                                 | CLOSE_SOCKET(1000)、DISARM(all)                         |

- 自动失败计数：`live` 持续 ≥ 5 秒（`MIN_UPTIME_MS`）后发生的失败按第 1 次算，否则累加。手动重试和长时间隐藏后重开连接从第 0 次开始。
- 没有最大次数。来源：PartySocket `maxRetries: Infinity`。

### 4.2 退避

第 0 次（`attempt === 0`）立即连接。`attempt ≥ 1` 时，`delay = floor(random() * min(CAP, BASE * 2 ** (attempt - 1)))`，`BASE = 1_000`，`CAP = 10_000`，首次失败后等待 0–999 毫秒。full jitter 来源：AWS Architecture Blog “Exponential Backoff And Jitter”。

### 4.3 前台恢复

`ENV(visible: true)` 且当前 `live`：

- `now - hiddenSinceMs(上一次 hidden 起点) < FAST_RESUME_MAX_HIDDEN_MS (20_000)` → `syncing`，原 socket `SEND_SYNC(knownRevision)`，截止 5 秒；若已无法发送，按连接丢失处理。
- 否则 → `CLOSE_SOCKET(1000)`，`connecting(attempt 0)`，直接新建 socket。

阈值取错的代价被 5 秒同步截止限定，不影响正确性。

两条路径都会让链路暂时离开 `live`（一次同步往返，或新建连接再同步），而房间页面在这期间照常可点。
这段时间里发出的命令、以及恢复开始时还在途的命令都不会因此失败，见 §4.6 的投递规则。

### 4.4 心跳（2026-12-01 重做）

心跳回答两个互相独立的问题，证据不同，不能互相替代：

| 问题                     | 谁关心 | 证据                                                           |
| ------------------------ | ------ | -------------------------------------------------------------- |
| 我到服务器的连接还通吗？ | 客户端 | 任何入站帧：`STATE_UPDATE`、`pong`                             |
| 这个客户端还在吗？       | 服务端 | 只有客户端发来的 `ping`（最近一次 auto-response 的时间，§5.2） |

约定只声明一次，在 `packages/game-engine/src/platform/realtime/keepalive.ts`，客户端和 Worker 都从它取值：

- `KEEPALIVE_REQUEST = 'ping'`、`KEEPALIVE_RESPONSE = 'pong'`。`ping` 由 DO auto-response 应答，不唤醒 DO。
- `KEEPALIVE_INTERVAL_MS = 25_000`：可见的客户端在连接进入 `live` 时**立刻**发一次 `ping`，之后按**自己的时钟**
  每 25 秒发一次，不管这条连接上还有什么别的流量。入站帧只取消「等 pong」的截止（它已经证明连接是通的），
  不推迟下一次 `ping`。短暂切到后台再回来会重新走 `SYNC`（§4.3），所以每次回来都会立刻刷新一次；
  一条仍在使用的连接，两次 `ping` 最多相隔 25 秒可见 + 20 秒后台 + 5 秒同步超时 = 50 秒，小于失效阈值。
- `KEEPALIVE_RESPONSE_TIMEOUT_MS = 10_000`：发出 `ping` 后 10 秒内没有任何入站帧，客户端判定连接已断并重连。
- `KEEPALIVE_STALE_AFTER_MS = 2 × 间隔 + 应答超时 = 60_000`：最近一次 `ping`（从未发过则取连接建立时间）
  早于这个时长，服务端可以关闭连接。判断是纯函数 `isKeepaliveStale`。容许丢一次 `ping`，连丢两次才失效。
- 页面在后台时不发心跳（定时器在后台不可靠），服务端按上面的规则回收；回到前台走 §4.3。

缺陷记录：2026-12-01 之前，`STATE_UPDATE` 和 `pong` 都会把下一次 `ping` 推迟 25 秒，于是持续有状态更新的房间里
客户端永远不发 `ping`，服务端在 60–90 秒后把所有连接当作半开连接关掉；重连的约 1 秒空档里发出的非持久命令
直接失败。间隔和阈值分别写在客户端和 Worker 里，没有任何检查把两半拼起来。证据：PR #537 的 CI run
`46682178769`，`avalon.spec.ts` 三次重试都在开局后约 97 秒同一时刻全员重连。
同一次修复里还补了第二个漏洞：进入 `live` 后要等满 25 秒才发第一次 `ping`，而切到后台会取消这个定时器，
所以每次看页面不到 25 秒就切走的玩家同样永远不发 `ping`。
`packages/web/src/platform/realtime/__tests__/keepalive.contract.test.ts` 用真实的 reducer 跑时间线、用
`isKeepaliveStale` 逐秒检查，把两半拼起来验证。

### 4.5 快照收敛（`RoomLink`）

- `SYNC_RESULT` 必须对应本代正在等待的 `requestId`；`current` 只能确认发出该请求时的 `knownRevision`，全量模式还必须与目前持有的版本一致。增量模式允许确认期间已有更新到达，不回退到探测版本。屏障内的广播可以更新快照，但不能改变请求或代替应答。
- 任何来源（`SYNC_RESULT.snapshot` / `STATE_UPDATE` / 命令 `committed`）的快照先校验 `gameType === identity.gameType`、`state.roomCode === identity.roomCode`、`state.hostUserId === identity.hostUserId`，不符即 `closed(protocol)`。
- `revision < current` 忽略；`revision === current` 要求 canonical JSON 相同，否则 `closed(protocol)`；`revision > current` 替换。
- 全量模式单 socket 内 `STATE_UPDATE.revision` 必须严格递增，否则 `CLOSE_SOCKET(1002)`；`SYNC_RESULT` 不受此约束。增量模式按上面的房间、连接代际和版本规则去重，忽略迟到版本，当前版本冲突为协议错误。

### 4.6 `CommandOutbox`

- 意图键：`canonicalJson({ controlledSeat, command })`；同键共享一个 `commandId` 与一个 in-flight promise。**推论：字节相同的命令在 pending 期间被视为同一意图，因此任何“连续两次语义不同但 payload 相同”的命令必须在 payload 里携带区分字段（见音频 ACK）。**
- **投递规则**：只在 `status.kind === 'live'` 时发送，同一意图不会并发发送。连接丢失（`undelivered: network`）不触发同代重发；仍待投递的意图在新一代进入 `live` 时用原 `commandId` 重发，已有决定由服务端 receipt 应答。只有 durable 意图遇到下述非决定结果时才会在同代阶梯重放。
- **命令属于它发出时的那一代 socket**：`commandTransport.send(prepared, generation)` 由发件箱指定代次；只有链路不再持有那一代 socket 时，在途命令才被判为 `undelivered: network`（`retainGeneration`，代次来自 `heldSocketGeneration`）。前台恢复在原 socket 上重新同步（§4.3）不换代，在途命令继续等它的应答。
- `durable: false` 的意图只在内存里，从 `dispatch()` 起 `COMMAND_SEND_WINDOW_MS`（开连接 8 秒 + 同步 5 秒，即一次完整的连接尝试）内可以发送；窗口内链路没有回到 `live` → `undelivered: network`。已发出的命令等到应答或 `API_TIMEOUT_MS` 超时。不是决定的应答（`timeout` / `throttled` / `unavailable`）立即作为结果返回，不重发。
- `durable: true` 的意图在首次发送前写入 `outboxStorage`，写失败直接抛错，不登记、不发送。v3 键后缀是 `encodeURIComponent(commandId)`，`roomId`、`userId` 是记录内的过滤字段。没有发送窗口：跨换代、跨刷新保留。超时、`throttled` 或 `unavailable` 后等待者保持 pending，同代按 `[1s, 3s, 10s, 30s]` 递进重放（末档重复），到期且 `live` 时复用原 `commandId`；换代无需等待旧代阶梯到期。
- `committed / rejected` 按原决定结算全部等待者，契约错误按原异常拒绝；结束内存意图后只尝试一次删除。清理异常由 Realtime 日志与 Sentry 独立报告（含无等待者的恢复），不改写结果、不触发本轮重发。残留记录可能在下次进房按原 `commandId` 重放；已有决定由服务端 receipt 应答，不重复执行效果。
- 命令的线上形状只在引擎 `protocol.ts` 定义一次（`command` 是带非空 `type` 的对象、`controlledSeat` 为 null 或非负整数、`commandId` ≤200 字符）：`dispatch()` 在持久化前校验，`createCommandFrame` 发送前校验，Worker 网关用同一份 `parseClientFrame`，`outboxStorage` 读取记录时也用它。原因：服务端对不合规命令 `close(1002)`，而 1002 是终态；若不合规记录留在本地，之后每次进房都会重放并再次被关。
- 同一设备的两个标签页可能各自为同一意图写入一条记录（`commandId` 不同）。`restore()` 保留最早的一条（同毫秒按 ID 的 UTF-16 码元升序），删除其余。服务端只按 ID 查回执：若只忽略重复项 B 的删除异常，A 获决定或先过期后，新页面可能用 B 再执行一次。
- R05 的清理只影响后续读取，不会撤销另一页已恢复到内存、等待 `live` 的 B。不同意图同毫秒也按 ID 排序，不保证点击顺序。以 Drawbluff 选词为例，首个获权威接受的选择生效；同席再选、迟到的旧阶段或旧局选择不能再次改变版本或产生记词效果。原 ID 重放返回原回执，不表示服务端回到旧版本；客户端也不以较旧回执覆盖较新快照。
- 仅当重复项删除失败时上报并复读其原键。消失则不重建；仍为同一记录则在原 v3 结构内将 `createdAtMs` 写成 0，按已有过期规则排除，后续扫描再尝试物理删除。若复读失败、内容改变或覆盖失败，独立报告第二个错误，启动失败并释放租约，不开 socket。复读不是 CAS，不约束其他页面已发出的命令，也不能补救未成功退休前 A 已过期的情况。
- `outboxStorage` 每条持久命令一个条目（`@room_command_outbox_v3:<commandId>`），不共用一份 JSON 文档。原因：同源的所有标签页和小程序 web-view 共享同一个 `localStorage`，它没有事务；共享文档的读—改—写在两个标签页交错时会丢掉先写入的那条持久命令（`outboxStorage.test.ts` 用交错读写复现过）。现在每个上下文只写自己命令的条目。上限 50 条是设备级（跨房间、跨用户），并发下可能超出几条。旧的单文档 key `@room_command_outbox_v2` 在创建存储时直接删除，不做迁移。
- 旧键删除失败只报告，不读取旧值。`outboxStorage` 扫描时排除单条解析失败（字段非法 / 非 JSON / key 与 `commandId` 不符）和超过 24 小时的记录（恰好 24 小时仍有效），不发送、不占容量。逐条尝试删除，失败不阻塞其他记录；解析与清理分别经 Realtime 日志和 Sentry 报告，不附原文。相同残留在同一存储实例中连续扫描只报告一次，不设重试定时器。枚举、读取、首次保存和恢复身份校验失败仍显式失败。
- 终态关闭先取消等待者、计时器和在途发送，清空内存计数与 held 提示。仅 4000（`roomDeleted`）与 4001（`instanceMismatch`）说明房间实例已永久消失：`CommandOutbox.abandon()` 再逐项尝试删除该 `(roomId, userId)` 的持久命令，单项失败独立上报并继续，`warn` 只计成功数。4002（认证被拒）、4003（权威状态不可用）等其他终态保留记录。
- 每次发送由 `commandTransport` 在当前 socket 上写入 `COMMAND`，并按 `commandId` 等待其 `COMMAND_RESULT`。重试归 `CommandOutbox`。
- **等待中的意图（held）**：只有下一条 `live` 的 socket 能推进的意图。`#advance` 一处判定（链路不是 `live`；或已在当前这代 socket 上发过、又没有重放阶梯可等），并在列表变化时通过 `onHeldCommands` 发布。`RoomLinkFactory` 把它交给应用服务里的 `HeldCommandsStore`，`HeldCommandNoticeHost`（`AppRoot` 里唯一一处）在等待超过 1 秒后用 toast 告诉用户“「操作名」会在连上后自动提交”，列表清空时收起。提示规则见 `docs/DESIGN.md`「浮层」。
- 日志（`Realtime` 模块，按 `commandId` 和中文 `label` 查）：`command held until the link is live`（开始等待；`attempts` 为 0 表示还没发过，大于 0 表示发出后连接没了）、`held command sent`（`heldMs` 为等待时长）、`command given up: the link was not live within its send window`（放弃，`warn`）；`RoomScreen` 模块的 `held command notice shown` 表示用户看到了等待提示。
- 命令结果到达时若 `epoch` 已变 → `cancelled`，不应用快照。
- **音频 ACK 是一条 `durable: true` 的普通命令**，没有任何独立重试逻辑；重连后若快照里仍有 `pendingAudioEffects`，房主点“继续游戏”后游戏层把重放闭包交给 `RoomAudioOrchestrator.resumeInterrupted(replay, audioBatchId)`：重放、ACK、链式续播全部在核心的同一个重入守卫里，`wasAudioInterrupted` 也在守卫内清除，所以重放期间同一 epoch 的快照重发不会触发同一批的第二次播放。receipt 保证同 ID 幂等。
- **ACK 指名批次**：共享音频切片（`platform/audio`）持有单调 `audioBatchId`，每次入队 +1；`<game>.audio.ack` 携带 `audioBatchId`。引擎：等于当前批次 → 清队开闸；小于 → 幂等空转（重放 / 被合并的旧 ACK）；大于 → 拒绝 `unknown_audio_batch`。没有这个字段，意图键会把“第二批的 ACK”合并进还在飞的第一批 ACK，第二批永远不被确认。狼人杀 v14 / 阿瓦隆 v9 迁移：旧快照 `audioBatchId = 0`。

#### 哪些命令用 `durable: true`

四条同时成立才用 durable，否则保持普通命令：

1. **只生效一次**：同一座位重发会被拒（已提交）或是幂等空转（已记录）。
2. **带作用域**：命令携带它回答的那一局 / 那一轮的标识（`gameSequence`、`round`、`roundId`、`stepIndex` 等），处理函数先比对，不符就拒绝。持久化的意图可能在刷新、重开局之后才重放，没有作用域就会把上一局的确认记到新一局上。
3. **流程在等它**：所有人提交前不推进，没有截止时间兜底，房主也不能跳过。
4. **玩家以为已经做完**：确认类（「知道了」）或打字内容；丢了要靠玩家自己发现再做一次。

当前清单：

| 游戏               | durable 命令                                                                                                    | 作用域                                      |
| ------------------ | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| 狼人杀             | `role.viewed`、`lastNightInfo.confirm`、不可修改的夜间 `step.submit`、`mvp.select`、`audio.ack`                 | `gameSequence`；step / audio 另带步骤与批次 |
| 阿瓦隆、秘密希特勒 | `role.viewed`、夜间 `step.submit`、`audio.ack`                                                                  | `gameSequence`                              |
| 瞎掰王             | `role.viewed`                                                                                                   | `roundId`                                   |
| 谁是卧底           | `role.viewed`                                                                                                   | `roundId`                                   |
| 解码战             | `clues.submit`、`guess.submit`（`gameSequence + round`）、`tiebreak.submit`（`gameSequence`，一局只有一次加赛） | 见左                                        |
| 画里有话           | `word.choose`                                                                                                   | `gameSequence + round`                      |
| 画画接龙           | 阶段重试与画廊命令                                                                                              | `roundId`、`phaseRevision`                  |

不用 durable 的几类，以及原因：

- **可以改主意的选择**：狼人杀狼刀和警长投票、阿瓦隆 `team.vote` / `quest.play`、秘密希特勒 `castVote`、画里有话的作画、假答案和投票、两款接龙的作答。服务端允许覆盖；存下来的旧选择在重放时会覆盖玩家后来改的新选择。
- **开关**：上警 / 撤回 / 退水、入座 / 离座 / 踢人、解码战换队、聚会工具加入 / 离开、`preselect`。按下去的意图会过期，重放可能和当前状态相反。
- **对话框里的单人决定**：阿瓦隆组队 / 湖中仙女 / 刺杀，秘密希特勒提名 / 弃牌 / 否决 / 权力。失败时对话框留着重试，玩家看得到。
- **房主流程与配置命令**、**实时动作**（笔画、互动表情、你画我猜猜词、一眼成对抢答、骰子）、`drawguess.drawing.reserve` 与 `drawbluff.drawing.reserve`（普通命令，不跨刷新重放）。

接龙和画里有话不依赖到期后客户端在线补交。画作预留不等于交稿，只有上传并经服务端确认后才计入进度。继续编辑不撤销旧稿；重连以权威快照为准。截止时间一到，即使定时任务尚未执行，服务端也拒绝替换。

加新命令时按上面四条判断；选了 durable 就必须在引擎处理函数里加作用域比对，并补一条「上一局 / 上一轮重放被拒」的测试。

缺陷记录：2026-12-12 之前，`commandTransport` 按链路状态而不是按 socket 判定命令的死活：链路一离开 `live`，
在途命令就被判为未送达，随后在同一条 socket 上到达的应答被当作未知命令丢弃；非 durable 命令在非 `live` 时
`dispatch()` 直接返回未送达。回到前台是设计上每次都会离开 `live` 的路径（§4.3），所以玩家看完身份锁屏、
点亮屏幕后马上点「知道了」，`role.viewed` 没有发出，座位不打勾，只能再点一次。§4.4 记录的「重连空档里发出的
非持久命令直接失败」是同一个机制，那次只去掉了一个触发条件。用例在
`packages/web/src/platform/realtime/__tests__/RoomLink.test.ts` 的 `RoomLink commands`。

### 4.7 在线状态（已删除，2026-11-07）

在线/离线状态已全部删除：服务端不再广播 `PRESENCE`，协议里无此帧，座位盘不显示任何离线标记
（座位号徽标、名字旁图标均已删）。玩家只能看到自己的连接状态（`ConnectionStatusBar`）。

静默断网（飞行模式、进程被杀、WiFi 断开）不会产生 Close 帧，ping/pong 又由运行时 auto-response
回答、不唤醒 DO，所以服务端仍靠周期性扫描发现半开 socket：对
`getWebSocketAutoResponseTimestamp(ws)` 距今 > 60 秒且 `connectedAtMs` 距今 > 60 秒的 socket 调用
`close(1001)`。扫描只关连接、不广播、不影响任何 UI。

---

## 5. Worker 行为规范

### 5.1 `compatibility_date → 2026-10-01`

三份 wrangler 配置同步。关注的默认开启 flag：

| flag                                       | 默认       | 影响                                                                                                                                                                                                               |
| ------------------------------------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `web_socket_auto_reply_to_close`           | 2026-04-07 | 服务端收到 Close 自动回应，`getWebSockets()` 不再长期返回 CLOSING 的 socket；hibernatable socket 的 `webSocketClose` 里仍须回 `ws.close()`（Cloudflare 文档：开了该 flag 也必须）                                  |
| `durable_object_io_tasks_prevent_eviction` | 2026-10-01 | 待完成 I/O 保活 DO ≤ 15 分钟；outbox alarm 中的外部 fetch 不会被驱逐打断                                                                                                                                           |
| `enable_nodejs_global_timers`              | 2026-02-10 | `setTimeout` 返回 Node `Timeout` 对象；Worker 代码里需检查 `ReturnType<typeof setTimeout>` 的用法（当前 grep 无命中）                                                                                              |
| `enable_fast_jsg_struct`                   | 2025-12-03 | 运行时 API 结构体的可选字段显式为 `undefined`；`'x' in obj` 判断需复查（当前命中 `callDurableObject.ts` 三处、`mediaRoutes.ts` 两处、`GameRoomRuntime.ts` 一处，均是对自有对象的判断，不受影响，但实施时逐个确认） |
| `nodejs_compat` 默认                       | 2026-08-04 | 现有 `compatibility_flags = ["nodejs_compat"]` 可保留                                                                                                                                                              |

升级单独成一个提交，Worker 测试全量通过后再进入网关改动。

### 5.2 `RoomGateway`

- 准入：`gatewayRoute` 鉴权失败、实例不符或房间已删除分别升级后 `close(4002 / 4001 / 4000)`；预算用尽 `close(4004)`（可重试）。目录解析成功后，`GameRoomRuntime.fetch` 在删除中仍返回 4000；确认无权威行时由 `GameRoom` 记录一次准入异常（`phase: admission`、`roomCode`、`roomId`）并经 logger 上报 Sentry，升级后 `close(4003, 'state_unavailable')`。这与已接入连接的 `SYNC` 缺快照分开处理，内部身份校验异常不转为 4003。
- **授权模型（capability）**：知道房间码就是观看该房间的授权——旁观是平台功能（`host | seated | spectator`，`audience: 'anyone'`），`room_participants` 只在入座时写入，所以**准入不校验参与者**（会砍掉旁观、打断"先看板再选座"的入座流程）。这个模型成立的唯一前提是房间码不可枚举：4 位码只有 9000 个，因此 `POST /room/get` 必须鉴权（客户端 `RoomResolverScreen` 无 session 时先渲染 `RoomAuthGate`，登录后才查房间）且按 `userId` 限速，WS 升级共用同一预算，`POST /auth/anonymous` 按客户端 IP 限速（免费账号不能放大预算）。三处限速都走 Cloudflare Rate Limiting binding（`[[ratelimits]]`，`platform/http/rateLimit.ts`），阈值只在 wrangler 配置里。
- `ctx.acceptWebSocket(ws, [\`user:${userId}\`])`+`ws.serializeAttachment({ userId, connectedAtMs })`（≤ 16 KB）。
- `webSocketMessage`：只接受文本帧；解析失败（含不合规的 `COMMAND` 形状）→ `close(1002)`；`SYNC`：`knownRevision === room.revision` → `current`，否则 `snapshot`；房间无快照 → `close(4003)` + Sentry。
- 命令：`COMMAND` 经同一命令管线处理，携带原 `commandId` 的 `COMMAND_RESULT` 只回给发送方。单连接已有 16 条命令在途时，新命令不进管线，返回 `throttled`（客户端 `undelivered: throttled`），不关闭连接。区别于升级限流 4004。
- 广播：提交后由 `RoomGateway.broadcastState()` 广播共享快照或 §3.1 的已提交变化。用户投影在客户端严格解码、合并后按本次连接身份派生，不由 Worker 逐人编码。
- 投递：仅捕获单个 OPEN 连接的 `send()` 异常，记录错误并上报，关闭该连接（1011，重连同步），不计入成功投递，不中断其他接收方或改变已提交的决定。投影和编码的不变量错误仍然抛出。
- 网关通过 `log.error` 单次上报。发送和分发异常保留原始堆栈，结构化日志使用 `errorMessage` 和已有的投递上下文，不为日志重新解码房间状态。非法帧只报错误类别，避免解析器把原文带入日志。
- 半开清理：对 `isKeepaliveStale`（§4.4；最近一次 `getWebSocketAutoResponseTimestamp(ws)`，从未有过则取 `connectedAtMs`，距今超过 `KEEPALIVE_STALE_AFTER_MS`）为真的 socket 调用 `close(1001)`。有 OPEN socket 期间每 30 秒由 DO alarm 执行一次 `sweep()`（只关半开连接，不广播）；无 OPEN socket 时不续约。DO 的单一 alarm 由 `GameRoomRuntime.#scheduleAlarm()` 取 outbox 下一到期时间与下一次扫描时间的最小值。服务端发起的 `close()` 在对端应答前仍会出现在 `getWebSockets()` 中，所有遍历只看 `readyState === OPEN` 的 socket。
- `INBOX_HINT`：`publishUserEvent` 写入 D1 成功后，对 `getWebSockets(\`user:${userId}\`)` 发送一帧。无 socket 时静默（客户端其他触发时机覆盖）。
- 流量记录：所有出入帧经 `recordRealtimeTraffic`。

### 5.3 `CommandPipeline`

- `GameRoomRuntime` 持有事务，调用 `dispatchInTransaction(room, request, nowMs)`。对外分派结果：

```ts
type CommandDispatch =
  | {
      kind: 'decided';
      result: RoomCommandResult;
      isReplay: boolean;
      shouldBroadcast: boolean;
      commandType: string | null;
    }
  | { kind: 'unavailable'; reason: typeof REASON_NO_STATE }; // 房间未初始化 / 删除中
```

- receipt 语义不变：同 ID 同 canonical 请求 → 原决定；同 ID 不同身份 / body → `command_id_conflict`。
- 在 `storage.transaction` 回调内读取权威行并核验实例。WS 和外部 RPC（包括系统身份）在删除中不可提交；排空中的本地 effect 可以继续，定时任务按同一行核验业务条件，失效不写回执。
- 同一事务内查回执、决定、保存拒绝或以 revision 条件更新状态、写回执与效果并安排 alarm。终态命令复用终态事务；仅在事务成功后按返回值广播新提交。

---

## 6. 方案 X 迁移清单

旧契约引用共 93 个文件（2026-10-28 grep）。按组迁移：

| 组                | 文件                                                                                                                                                                                                                    | 改动                                                                                              |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 游戏 session 包装 | `src/games/{avalon,drawguess,fibking,pictionary,storyrelay,undercover}/model/*RoomSession.ts`、`src/games/werewolf/runtime/WerewolfGameClient*.ts`                                                                      | `RoomSessionClient` → `RoomLink`；`isRecoverable` → `durable`                                     |
| 房间 controllers  | `src/features/room/controllers/useRoom{Entry,Seat,Profile,Host,Command,Config}*.ts`、`useRoomSessionSnapshot.ts`、`useStandardSeatCommands.ts`                                                                          | 读 `LinkStatus`；`manualReconnect` → `retryNow`；删除 `acknowledgeRecoveredCommandRejection` 用法 |
| 结果判定          | 所有 `isSuccessfulRoomCommand` / `getRoomCommandFailureReason` 调用（executors、`useActionOrchestrator`、`useInteractionDispatcher`、`useRoomModals`、`BoardNominationList`、`SettingsScreen`、`useAppearanceSave` 等） | 改用 `DispatchOutcome` 五种 kind 的判别                                                           |
| 失败文案          | 8 个 `*RoomCommandFailureMessage.ts`                                                                                                                                                                                    | 输入类型改为 `DispatchOutcome`                                                                    |
| 自动提交          | `usePictionaryAutoSubmission.ts`（当前还 import 了旧 `calculateBackoff`）、`useStoryRelayAutoSubmission.ts`、`useDrawGuessRoomState.ts`、`useAvalonRoomState.ts`                                                        | 读 `pendingDurableCount` 与 `status.kind === 'live'`                                              |
| 音频              | `RoomAudioOrchestrator.ts`、`WerewolfAudioOrchestrator.ts`、`useAvalonAudioOrchestration.ts`                                                                                                                            | ACK 走 `dispatch({ durable: true })`；删除重试段                                                  |
| Shell / UI        | `RoomShell.tsx`、`RoomShellModel.ts`、`createRoomShellModel.ts`、`RoomEntryBoundary.tsx`、`WerewolfAppOverlay`、`AIChatBubble`                                                                                          | `connection` 字段 → `link: LinkStatus & { pendingDurableCount }`                                  |
| 模块注册          | `ClientGamePlugin.ts`、`defineClientGameModule.ts`、`werewolf/module.ts`、`CloudflareGameSessionFactory.ts`                                                                                                             | `GameSessionFactory` → `RoomLinkFactory`                                                          |
| 测试工具          | `src/test-utils/roomCommand.ts` 及所有测试 fixture                                                                                                                                                                      | 新 shape                                                                                          |

---

## 7. 实施顺序

以下是当时的迁移计划（单分支、单 PR，最终合入前要求 `pnpm run quality` 全绿），不是现行门禁。指令文件不再生成同步副本，维护与校验见[工程指引](agent-config.md#editing-checklist)，当前提交和推送要求见[根规则](../AGENTS.md#verify-and-report)。

| 步  | 内容                                                                                                                                                                  | 门禁                                                                        |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| 1   | Worker `compatibility_date` 升级                                                                                                                                      | Worker vitest 全量                                                          |
| 2   | 共享协议 v2 + 关闭码；删除旧消息类型                                                                                                                                  | game-engine 测试                                                            |
| 3   | Worker：`CommandPipeline` 重做（新 schema）、`RoomGateway` + `gatewayRoute`、`userInbox` 批量接口；删除旧 ws 代码、`actionPipeline.ts`、`_sql_schema_migrations` 机制 | Worker vitest 全量；非当前 schema 存储 → `deleteAll` + `unavailable` 的测试 |
| 4   | 客户端 `PlatformEnvironment`、`ApiClient` / `ApiError`；删除 `cfFetch.ts`、`appVisibility.ts`，迁移全部 `cfGet/cfPost/cfPut/cfUpload/cfPutBinary/cfGetBinary` 调用点  | 客户端 Jest 全量                                                            |
| 5   | 客户端 `src/platform/realtime/` 全新实现 + 测试（reducer 表驱动穷举、Outbox、SocketChannel 假 socket）                                                                | 新测试全绿                                                                  |
| 6   | 删除 §1.1 客户端旧文件；按 §6 迁移 93 个引用点                                                                                                                        | tsc + Jest 全量                                                             |
| 7   | 音频 ACK 改 durable 命令，删除补丁                                                                                                                                    | 狼人杀 / 阿瓦隆音频测试                                                     |
| 8   | `AccountInbox` 触发式消费；删除 `useAccountEvents.ts`                                                                                                                 | 账号测试                                                                    |
| 9   | `LinkStatusBar`（倒计时 + 立即重连 + 终态文案）、座位在线点                                                                                                           | Board UI 契约测试                                                           |
| 10  | E2E 重写：断网 5s / 30s / 抖动 5 次 / 房主断网；新增房间解散、后台 30s 回前台、服务端关闭全体 socket（模拟部署）、在线点                                              | `pnpm run e2e`                                                              |
| 11  | 文档：本文件转正为设计文档，旧两份归档；`services.instructions.md` 音频 ACK 段落重写；同步当时的指令副本                                                              | 当时的指令同步检查（已退役）                                                |

部署顺序：Worker 先、Pages 后。旧页面收到未知帧以 1002 进终态并提示“版本已更新，请刷新”。

---

## 8. 测试矩阵

| 层              | 覆盖                                                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| reducer         | 每个 (状态, 事件) 组合的输出；退避区间；`MIN_UPTIME` 归零规则；前台双路径；终态码集合                                          |
| SocketChannel   | 代次失效；单 socket revision 单调；非文本帧 / 非法 JSON / 多余字段 → 1002                                                      |
| CommandOutbox   | 同意图合并；`live` 才发送；断线换代重发；非 durable 发送窗口；durable 持久化与删除、非决定同代阶梯重放；epoch 变更 → cancelled |
| RoomLink        | 身份校验；revision 收敛三分支；`connect` 只在终态 reject；`retryNow` 仅在 `waiting` 触发重试，其他状态无操作、不抛错           |
| ApiClient       | 401 一次 refresh；`idempotent:false` 不重试；contract 错误不是业务错误                                                         |
| Worker Gateway  | 升级后 4xxx；SYNC current / snapshot；半开清理（30 秒扫轮关 60 秒无心跳 socket）；INBOX_HINT 定向                              |
| 心跳约定        | 真实 reducer + `isKeepaliveStale`：房间持续活跃或完全安静、页面常驻前台或前后台来回切，仍在使用的连接始终不失效                |
| Worker Pipeline | receipt 重放 / 冲突；三类调用点广播由返回值驱动；事务回滚                                                                      |
| E2E             | §7 第 10 步                                                                                                                    |

---

## 9. 决策记录

| 项                                   | 决定                                                                                                                                                                                                                                                                                           |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 对外契约                             | 方案 X：内部与契约都重做，93 个引用点迁移                                                                                                                                                                                                                                                      |
| 命令管线 / cfFetch / 环境源 / 收件箱 | 纳入重做；DO SQLite 与 D1 表结构按新设计重建                                                                                                                                                                                                                                                   |
| 旧房间                               | 不兼容（2026-10-28 用户决定）；部署后旧房间视为不存在，覆盖 2026-09-19 的要求                                                                                                                                                                                                                  |
| 重连上限                             | 无上限；只有终态停止                                                                                                                                                                                                                                                                           |
| 进房超时                             | 取消 15 秒硬失败；`connect()` 只在终态 reject                                                                                                                                                                                                                                                  |
| WS 鉴权                              | query string（Cloudflare Agents 文档做法）+ 升级后 4002                                                                                                                                                                                                                                        |
| compat date                          | 2026-10-01                                                                                                                                                                                                                                                                                     |
| 在线状态 PRESENCE                    | 已删除（2026-11-07）：不广播、不渲染，只留服务端半开清理                                                                                                                                                                                                                                       |
| 心跳（2026-12-01）                   | 用户确认：按设计缺陷修，允许重构，独立分支。客户端固定节奏发 `ping`；约定集中到引擎的 `keepalive.ts`；加拼合测试（结构由助手提出，用户看过未否决）。进入 `live` 立刻发第一次 `ping` 是实现中助手补的，尚待用户确认。用户同意这次不改：后台不发心跳、断网时非持久命令立即提示未送达、不新增 E2E |
| 账号收件箱                           | 批量 + 触发式，删除轮询                                                                                                                                                                                                                                                                        |
