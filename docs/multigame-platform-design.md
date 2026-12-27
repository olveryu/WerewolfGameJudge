# 多游戏平台架构设计

> 状态：现行平台架构参考（多游戏重构已于 2026-10 完成）
> 范围：game-engine、API Worker、Durable Object、客户端服务、导航、共享房间 UI 及所有游戏模块

> 阅读边界：§1–3 的"基线"与 branch 结论是 2026-09 的历史起点，不代表当前代码；§4–28 描述的目标架构已落地，
> 是当前边界与不变量的权威来源。新游戏接入采用第 25 节清单；跨游戏 UI 契约见
> [room-shell-contract.md](room-shell-contract.md)，视觉基准见 [DESIGN.md](DESIGN.md)。
> 迁移阶段、删除清单、决策汇总、DoD 与逐提交实施记录已拆到
> [archive/multigame-migration-record.md](archive/multigame-migration-record.md)。
> 文中示例与当前实现冲突时，先核对所属模块源码，不复制旧路径或旧 API。

## 1. 文档目的

这个仓库最初只服务狼人杀。因此在 `main` 中，很多狼人杀实现使用了看似通用的名字，例如 `GameState`、`GameStore`、`GameFacadeContext`、`GameRoom` 和 `engine/`。加入瞎掰王后可以确认：这些名字大多不是多游戏抽象，而是狼人杀业务实现。

本文定义把仓库改造成多游戏平台的最终目标。目标不是为每个游戏复制一套房间、连接、座位和 UI，而是明确区分：

1. 所有游戏真正共用的平台能力。
2. 每个游戏独立拥有的规则和界面。
3. 在 Worker、客户端和 engine 三个运行环境中如何完成类型安全的组合。

本文是后续重构的权威设计文档，描述的是目标状态，不表示 `main` 已经实现这些结构。

目标必须支持：

- 狼人杀现有行为零回归。
- 瞎掰王默认 8 人，支持 4–20 人。
- 以后加入你画我猜时，不再复制房间连接、座位、分享、用户卡片、header 或机器人接管代码。
- 只有一条服务端权威的命令执行路径。
- 所有游戏的房间第一眼都保持狼人杀现有房间的布局、位置和交互语言。

## 2. 最终决策

目标架构分成三层：

1. **Platform 层**：拥有游戏无关的执行管线、房间持久化、连接、通用座位协议和共享房间 UI。
2. **Game module 层**：每个游戏拥有自己的状态、命令、事件、规则、effect、UI adapter 和特殊页面。
3. **Composition catalog 层**：在每个运行环境中把游戏 module 组合起来。每个运行环境只有一个穷尽式 catalog，不再分别维护 create registry、engine registry、effect registry、navigation registry 和 display registry。

实现应从 `main` 新建分支开始。`feat/fibking-engine-registry` 只作为需求和实验参考，不应整批 merge 或按 commit 直接 cherry-pick。原因是这个 branch 的部分 commit 同时混合了目录移动、engine contract、UI 重写、E2E 修改和兼容决策，无法独立证明行为安全。

可以迁移 branch 中经过验证的代码，但迁移文件不等于保留它现在的 API 和目录位置。

## 3. 当前基线与 branch 结论

### 3.1 `main` 当前事实

基线 commit 中：

- `packages/game-engine/src/engine/`、`models/`、`resolvers/` 和 `protocol/types.ts` 实际上都是狼人杀业务代码。
- `packages/api-worker/src/durableObjects/GameRoom.ts` 直接 import 狼人杀 handler，并暴露狼人杀专用 RPC。
- `packages/api-worker/src/durableObjects/gameProcessor.ts` 固定依赖 `GameState`、`gameReducer` 和 `normalizeState`。
- `src/contexts/GameFacadeContext.tsx` 只注入一个狼人杀 facade。
- `src/screens/RoomScreen/` 同时负责房间基础壳和狼人杀交互规则。
- Home 的建房流程和房间 deep link 默认全是狼人杀。

这套结构在单游戏时期是自洽的。它应该作为狼人杀行为基线，而不是直接当作多游戏抽象。

### 3.2 branch 中应该保留的方向

以下方向正确，目标实现应重新落地：

- 使用显式、稳定的游戏 ID：`werewolf`、`fibking`。
- 每个游戏有独立的纯 engine strategy。
- 狼人杀和瞎掰王拥有独立 state machine。
- 座位不变量由纯共享 seating kernel 处理。
- 初始游戏状态由服务端创建。
- 共享房间视觉组件：header actions、seat tile/board、player profile、QR 分享、bot control banner、seat confirmation、bottom action panel（主持台 + 底部进度行）。
- 游戏 adapter 只负责本游戏的摘要、身份、规则、配置和特殊操作。
- 从用户卡片移出座位先弹一次确认（「将N号移出座位？」，确认键「移出座位」）。
- 入座和换座使用确认弹窗；本人从 profile 离座直接提交，不增加第二个确认窗。

### 3.3 branch 中必须废弃的方向

目标架构不得保留：

- 对外暴露 `Record<string, GameEngine<unknown, unknown, unknown>>`。
- engine、建房、effect 三套可以互相漏注册的 registry。
- `initState(gameType: string, blob: unknown)` 这种 RPC。
- SQL state 之外再单独存一个 KV `game_type`。
- shared room 反向 import 狼人杀 `GameStatus`。
- 先把瞎掰王 phase 映射成狼人杀 status，再让 shared UI 工作。
- 一个接收大量 callback、copy、selector 的巨大通用 hook，同时仍泄漏狼人杀类型。
- 瞎掰王叫 `sit`、狼人杀叫 `takeSeat` 之类的平行 API。
- 名义上使用虚拟列表，但渲染前先 `Array.from({ length: N })` 生成全部座位 view model。
- 瞎掰王按总人数存全部 bot 和全部 role map。
- `BEGIN_DRAW -> 外部 LLM -> START_ROUND` 的两段请求，使 Worker 中断后房间永久卡在 `Starting`。
- game type 缺失或未知时默认进入狼人杀。
- 以 compatibility、legacy、adapter 名义无限期保留旧架构。

## 4. 设计目标

### 4.1 架构目标

- 新增游戏时不修改 Durable Object action pipeline。
- 新增游戏时不修改 `HomeScreen`、`RoomShell` 或共享房间 controller。
- 漏注册游戏应尽量在编译期失败。
- 持久化损坏、未知游戏 ID、schema 不一致、game state shape 不一致必须 fail fast。
- `unknown` 只允许存在于外部输入解析边界，不得穿过 engine 或 UI API。
- 相同基础行为只实现一次，不同游戏规则保持独立。
- 目录按所有权划分，不按历史形成过程划分。

### 4.2 产品目标

- 首页点击创建房间后，使用现有 centered modal 视觉选择游戏模式。
- 狼人杀和瞎掰王使用同一套 header 几何、seat board、profile、分享和 bottom panel（主持台 + 底部进度行）。
- 房间配置只在本游戏允许配置的阶段出现。
- 基础房间操作位置和文案一致。
- 瞎掰王可以手动填充机器人，房主可以接管 bot 进行手动测试。
- 大聪明能看见词，但看不见真释义。
- 重新开始保留座位。

### 4.3 质量目标

- 狼人杀现有 unit、integration 和 E2E 是迁移基线。
- 文件或 hook 移动时，测试随行为迁移，不能因为重构就删除覆盖。
- E2E helper 必须表达真实 UI 操作，不能通过自动关 alert、forced click 或泛化 retry 绕过产品回归。
- 每个迁移阶段都能单独验证、单独 review。

## 5. 非目标

- 不引入防作弊私有状态架构，继续采用同桌面杀的信任模型。
- 不加入 P2P 消息。
- 不扩展狼人杀跨夜规则。
- 不建立包含所有游戏 phase 和 action 的共享基类。
- 不从远程动态加载游戏代码，游戏在 build 时静态注册。
- 保留 Web 游戏工厂静态导入；按需创建会话不等于按需下载。E01 再测各游戏首页体积贡献、JS 解析与执行、微信 WebView 冷启动、预加载对比和扩容预算，见[加载策略](web-client-rewrite.md#510-构建部署与缓存)。
- 不尝试用任意 JSON 自动生成所有游戏 UI。
- 不无限期兼容旧 route、context、package export 或旧房间 state。

## 6. 不可违反的不变量

1. Worker 和 Durable Object 是游戏状态转换的唯一权威。
2. 房主仍是玩家，只多操作权限，不是另一套权威。
3. 一个房间只有一个持久化游戏状态作为事实来源。
4. 房间初始化后，`gameType` 永远不变。
5. 命令只能交给持久化 `gameType` 对应的 module 解释。
6. 被拒绝的命令不修改状态。
7. 每次提交成功的状态变化只增加一次 revision。
8. 先持久化，再广播。
9. post-commit effect 失败不能让已经提交的命令对调用方表现成“没有提交”。
10. shared platform 不 import 具体游戏 module。
11. 游戏 module 之间不能互相 import。
12. 客户端遇到未知游戏类型时不得默认狼人杀。
13. 必填状态直接读取；只有类型确实允许缺失时才使用 optional access。

## 7. 目标目录树

物理目录继续使用 `packages/game-engine` 和 `packages/api-worker`。workspace package scope 统一使用中性名称
`@game-judge/*`；旧的具体游戏 scope 已原子删除，不保留 alias。

```text
packages/
├── game-engine/
│   └── src/
│       ├── platform/
│       │   ├── engine/
│       │   │   ├── types.ts
│       │   │   ├── decision.ts
│       │   │   └── catalog.ts
│       │   ├── protocol/
│       │   │   ├── gameTypes.ts
│       │   │   ├── roomSnapshot.ts
│       │   │   ├── commands.ts
│       │   │   └── reasons.ts
│       │   ├── room/
│       │   │   ├── lifecycle.ts
│       │   │   ├── roster.ts
│       │   │   └── seating/
│       │   │       ├── kernel.ts
│       │   │       └── types.ts
│       │   ├── identifiers/
│       │   │   └── index.ts
│       │   └── random/
│       │       ├── random.ts
│       │       └── shuffle.ts
│       ├── games/
│       │   ├── werewolf/
│       │   │   ├── commands/
│       │   │   ├── state/
│       │   │   │   ├── codec.ts
│       │   │   │   └── version.ts
│       │   │   ├── domain/
│       │   │   │   ├── handlers/
│       │   │   │   ├── models/
│       │   │   │   ├── reducer/
│       │   │   │   ├── resolvers/
│       │   │   │   └── state/
│       │   │   ├── engine.ts
│       │   │   └── public.ts
│       │   └── fibking/
│       │       ├── commands/
│       │       ├── domain/
│       │       │   ├── roles.ts
│       │       │   ├── reducer.ts
│       │       │   ├── state.ts
│       │       │   └── wordHistory.ts
│       │       ├── engine.ts
│       │       └── public.ts
│       ├── product/
│       │   ├── growth/
│       │   │   └── level.ts
│       │   └── rewards/
│       │       ├── catalog.ts
│       │       ├── earnings.ts
│       │       ├── gacha.ts
│       │       ├── randomPet.ts
│       │       └── unlocks.ts
│       └── index.ts
│
├── api-worker/
│   ├── src/
│   │   ├── app/
│   │   │   ├── GameRoom.ts
│   │   │   └── scheduled.ts
│   │   ├── db/
│   │   │   └── index.ts
│   │   ├── e2e/
│   │   │   ├── GameRoom.ts
│   │   │   ├── fibRecoveryModule.ts
│   │   │   └── index.ts
│   │   ├── features/
│   │   │   ├── account/
│   │   │   │   ├── authRoutes.ts
│   │   │   │   ├── avatarRoutes.ts
│   │   │   │   ├── dbSchema.ts
│   │   │   │   ├── maintenance.ts
│   │   │   │   ├── profile.ts
│   │   │   │   ├── routes.ts
│   │   │   │   └── schemas.ts
│   │   │   ├── admin/
│   │   │   │   └── routes.ts
│   │   │   ├── auth/
│   │   │   │   ├── dbSchema.ts
│   │   │   │   ├── maintenance.ts
│   │   │   │   ├── passwordHash.ts
│   │   │   │   ├── passwordResetEmail.ts
│   │   │   │   ├── routes.ts
│   │   │   │   ├── schemas.ts
│   │   │   │   ├── tokenAuth.ts
│   │   │   │   └── wechat/
│   │   │   │       ├── WeChatAuthProxy.ts
│   │   │   │       └── weChatAuthStub.ts
│   │   │   ├── feedback/
│   │   │   │   ├── dbSchema.ts
│   │   │   │   ├── routes.ts
│   │   │   │   └── schemas.ts
│   │   │   ├── gacha/
│   │   │   │   ├── dbSchema.ts
│   │   │   │   ├── maintenance.ts
│   │   │   │   ├── routes.ts
│   │   │   │   └── schemas.ts
│   │   │   └── sharing/
│   │   │       ├── routes.ts
│   │   │       └── schemas.ts
│   │   ├── games/
│   │   │   ├── werewolf/
│   │   │   │   ├── module.ts
│   │   │   │   ├── schemas.ts
│   │   │   │   ├── effects.ts
│   │   │   │   ├── dbSchema.ts
│   │   │   │   ├── aiChat/
│   │   │   │   └── settlement/
│   │   │   ├── fibking/
│   │   │   │   ├── module.ts
│   │   │   │   ├── schemas.ts
│   │   │   │   ├── effects.ts
│   │   │   │   ├── dbSchema.ts
│   │   │   │   └── wordProviders/
│   │   │   ├── catalog.ts
│   │   │   └── publicStatsRoutes.ts
│   │   ├── platform/
│   │   │   ├── crypto/
│   │   │   ├── gameModules/
│   │   │   │   ├── effectCommandId.ts
│   │   │   │   ├── runtimeGameModule.ts
│   │   │   │   └── workerModule.ts
│   │   │   ├── http/
│   │   │   │   ├── callDurableObject.ts
│   │   │   │   ├── jsonBody.ts
│   │   │   │   └── requestMetadata.ts
│   │   │   ├── observability/
│   │   │   │   └── logger.ts
│   │   │   ├── room/
│   │   │   │   ├── GameRoomRuntime.ts
│   │   │   │   ├── IGameRoomRPC.ts
│   │   │   │   ├── actionPipeline.ts
│   │   │   │   ├── dbSchema.ts
│   │   │   │   ├── effectOutbox.ts
│   │   │   │   ├── roomRepository.ts
│   │   │   │   ├── roomSaga.ts
│   │   │   │   ├── routes.ts
│   │   │   │   └── webSocketRoutes.ts
│   │   │   ├── telemetry/
│   │   │   │   ├── routes.ts
│   │   │   │   └── schemas.ts
│   │   │   └── userEvents/
│   │   │       ├── dbSchema.ts
│   │   │       └── inbox.ts
│   │   ├── env.ts
│   │   ├── index.ts
│   │   └── worker-globals.d.ts
│   └── test/
│       ├── applyMigrations.ts
│       ├── bindings.d.ts
│       ├── clearRoomAlarms.ts
│       └── uploadTestSupport.ts
│
src/
├── features/
│   ├── account/
│   │   ├── controllers/
│   │   ├── queries/
│   │   └── services/
│   ├── auth/
│   │   ├── controllers/
│   │   └── queries/
│   ├── feedback/
│   │   └── services/
│   ├── gacha/
│   │   ├── queries/
│   │   └── services/
│   ├── home/
│   │   ├── controllers/
│   │   └── model/
│   │       └── GameHomeContribution.ts
│   ├── navigation/
│   │   └── model/
│   │       └── GameNavigationContribution.ts
│   ├── product/
│   │   ├── hooks/
│   │   └── model/
│   │       ├── AudioClip.ts
│   │       ├── BgmCatalog.ts
│   │       ├── GameProductUi.ts
│   │       └── GameAudioPreview.ts
│   ├── settings/
│   │   └── services/
│   └── room/
│       ├── components/
│       │   ├── RoomShell.tsx
│       │   ├── RoomHeaderActions.tsx
│       │   ├── RoomHostManagementPanel.tsx
│       │   ├── RoomProgressIndicator.tsx
│       │   ├── RoomSeatBoard.tsx
│       │   ├── RoomSeatTile.tsx
│       │   ├── RoomBottomActionPanel.tsx
│       │   ├── PlayerProfileCard.tsx
│       │   ├── RoomSeatConfirmModal.tsx
│       │   ├── ControlledSeatBanner.tsx
│       │   └── QRCodeModal.tsx
│       ├── controllers/
│       │   ├── useReadyRoomSession.ts
│       │   ├── useBotTakeover.ts
│       │   ├── useRoleViewing.ts
│       │   ├── useRoomAudioResume.ts
│       │   ├── useRoomSetupController.ts
│       │   ├── useRoomRosterController.ts
│       │   ├── useRoomSeatController.ts
│       │   ├── useRoomProfileController.ts
│       │   ├── useRoomShareController.ts
│       │   └── createRoomSeatPressHandler.ts
│       ├── model/
│       │   ├── RoomUiAdapter.ts
│       │   ├── RoomCapabilities.ts
│       │   ├── RoomSeatDataSource.ts
│       │   └── RoomShellModel.ts
│       ├── review/                      # 本局复盘：文档契约、渲染器、导出链路、useRoomReview
│       ├── services/
│       ├── link/
│       │   ├── roomCommandResult.ts
│       │   └── LinkRoomAccountCapability.ts
│       └── screens/
│           └── RoomResolverScreen.tsx
├── games/
│   ├── catalog.ts
│   ├── home.ts
│   ├── navigation.ts
│   ├── model/
│   │   └── ClientGameCatalog.ts
│   ├── ClientGameCatalogContext.tsx
│   ├── werewolf/
│   │   ├── assets/
│   │   ├── audio/
│   │   ├── components/
│   │   ├── home/
│   │   ├── hooks/
│   │   ├── navigation/
│   │   │   ├── WerewolfConfigFlowScreen.tsx
│   │   │   ├── types.ts
│   │   │   └── werewolfConfigFlow.ts
│   │   ├── profile/
│   │   ├── realtime/
│   │   ├── room/
│   │   │   ├── components/
│   │   │   ├── day/
│   │   │   ├── hooks/
│   │   │   ├── night/
│   │   │   ├── werewolfRoomAdapter.ts
│   │   │   └── WerewolfRoomScreen.tsx
│   │   ├── screens/
│   │   ├── services/
│   │   ├── state/
│   │   └── module.ts
│   ├── fibking/
│   │   ├── home/
│   │   ├── navigation/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── room/
│   │   ├── screens/
│   │   ├── services/
│   │   ├── state/
│   │   ├── fibRoomAdapter.ts
│   │   └── module.ts
├── screens/                 # 只放非游戏页面
├── services/                # Cloudflare adapter、audio、业务存储适配、transport port
├── components/              # 产品级组件，不放 room/game 业务
└── navigation/
    ├── AppNavigator.tsx
    ├── GameHostRoutes.tsx
    └── types.ts
```

### 7.1 所有权规则

- `platform/` 不得 import `games/`。
- Web `platform/` 不依赖 `features/` 或 `services/`，包括类型导入。实时连接只要求 `LinkRoom`
  （`roomCode`、`roomId`、`gameType`、`hostUserId`）；房间目录的 `RoomRecord` 扩展它并持有 `createdAt`。
  `platform/auth` 定义 `AuthSession`，认证服务、HTTP 和收件箱共享同一个会话对象，用引用变化识别重新登录。
  `platform/storage/localStorage.ts` 只提供带前缀的同步读写，业务记录的校验和恢复留在各自的服务。
- Worker 的 `features/assistant/assistantRoute.ts` 组合认证、按用户限流和助手请求处理，静态引用
  `platform/ai` 的模型调用。`platform/room` 和 `platform/userInbox` 的 `dbSchema.ts` 可引用
  `features/account/dbSchema.ts` 的 `users` 声明外键，不重复定义账号表。
- `games/werewolf/` 和 `games/fibking/` 可以 import `platform/`，但不能互相 import。
- Worker game module 只 import 对应游戏的 game-engine public API。
- 所有已上线游戏（含聚会工具）均注册助手。除狼人杀、阿瓦隆和秘密希特勒原有的专属投影外，
  规则助手上下文只允许该游戏公开阶段标签和提问账号本人的座位号，未入座或无编号座位时为 `null`。
  聚会工具按本人参与状态隔离会话，不用名单次序模拟座位。代操座位、题目、答案、画布、身份、
  骰盅及完整状态都不进入自动上下文。Worker 校验阶段白名单和座位范围，按游戏提供规则和操作说明。
- `src/features/room/` 不得 import `src/games/*` 或 game-engine 的具体游戏路径。
- `src/features/home/` 和 `src/features/navigation/` 只定义 contribution contract，不注册具体游戏。
- 非游戏产品 API、query 和 controller 放在对应 `src/features/<feature>/`；screen/component 不直接 runtime import
  `src/services/`。`src/services/` 只保留基础设施 adapter 与 port。
- `src/navigation/GameHostRoutes.tsx` 只能按 canonical `gameType` 查询 client catalog，不能出现具体游戏 ID、
  config mode 或具体 screen import。
- `src/games/*` 可以 compose room feature 和产品级组件。
- growth/rewards 属于产品能力，不属于某个游戏规则。狼人杀通过自己的 Worker effect module 选择使用它们。
- 角色翻牌动画是客户端 cosmetic。如果服务端规则不依赖它，就不应放进 generic engine protocol。狼人杀专用 reveal 组件放在 `src/games/werewolf/components/`。

## 8. 唯一游戏身份

协议层只有一个有效游戏 ID 来源：

```ts
export const GAME_TYPES = ['werewolf', 'fibking'] as const;
export type GameType = (typeof GAME_TYPES)[number];
```

规则：

- 生产运行时、持久化、路由和 catalog 内部的 `gameType` 必须是 `GameType`，不能退化成裸 `string`。
- module authoring contract 使用 `TGameType extends string` 保留未注册 literal 的完整类型；这只是编译期扩展面，
  不能直接进入生产 resolver、storage 或 routing。
- engine、Worker、client 各自只有一个 production registration boundary。只有 `TGameType extends GameType`
  且 engine/catalog identity 完全匹配的 module 才能在该边界擦除为生产 runtime shape。
- 外部 string 只解析一次，成功后才成为 `GameType`。
- 从 D1 和 DO 读取的值也要验证。
- 新增游戏时，`GAME_TYPES`、state codec、engine 和各运行环境 catalog 必须在同一个
  vertical-slice change 中原子注册。开发中的编译错误用来提示漏项，但主干不允许出现只有 ID、
  没有实现的占位游戏类型。
- Compile-only 第三游戏 fixture 只能调用开放的 authoring helper；把它赋给 `GameType`、注册到生产
  Worker/client catalog 或按未知 key 读取生产 catalog 都必须编译失败。
- create、join、deep link、state parse 和 command dispatch 都没有默认游戏类型。

## 9. 纯 Game Engine contract

### 9.1 Contract

每个游戏定义自己的 state、config、command union 和 event union：

```ts
interface BaseGameState<TGameType extends string> {
  readonly gameType: TGameType;
  readonly roomCode: string;
  readonly hostUserId: string;
}

type CommandContext =
  | {
      readonly actor: { readonly kind: 'user'; readonly userId: string };
      readonly controlledSeat: number | null;
      readonly nowMs: number;
      readonly commandId: string;
      readonly randomSeed: string;
    }
  | {
      readonly actor: { readonly kind: 'system'; readonly effectId: string };
      readonly controlledSeat: null;
      readonly nowMs: number;
      readonly commandId: string;
      readonly randomSeed: string;
    };

type Decision<TEvent, TEffect> =
  | {
      readonly kind: 'commit';
      readonly events: readonly TEvent[];
      readonly effects: readonly TEffect[];
      readonly broadcast: 'state' | 'none';
      readonly outcome:
        | { readonly kind: 'success'; readonly reason?: string }
        | { readonly kind: 'domainRejected'; readonly reason: string };
    }
  | {
      readonly kind: 'reject';
      readonly reason: string;
    };

interface GameEngineDefinition<
  TGameType extends string,
  TState extends BaseGameState<TGameType>,
  TConfig,
  TCommand,
  TEvent,
  TEffect,
> {
  readonly gameType: TGameType;
  createInitialState(config: TConfig, context: CreateGameContext): TState;
  decide(state: TState, command: TCommand, context: CommandContext): Decision<TEvent, TEffect>;
  evolve(state: TState, event: TEvent): TState;
  normalize(state: TState): TState;
  getLifecycle(state: TState): CommonGameLifecycle;
}
```

`decide` 和 `evolve` 用来明确责任，不表示要引入 event sourcing。这里的 event 就是现有 reducer action 的类型安全内部状态转换，不新增 append-only event log。

### 9.2 Engine 规则

- `createInitialState`、`decide`、`evolve`、`normalize`、`getLifecycle` 都是纯函数。
- Engine 不 import Cloudflare binding、Zod、React、navigation、logger、Sentry 或 HTTP client。
- Engine 不接收 `unknown` payload。
- Engine 使用权威 state 和 `CommandContext` 校验 host 及 actor 权限。
- Engine 不信任客户端传入的 actor seat。
- `randomSeed` 由 Worker 在首次执行 command 时用安全随机源生成，不接受客户端值；纯 engine 从该 seed
  派生确定性 RNG。`commandId` 只负责幂等，不能兼任随机源。
- `commit` 表示命令已被权威 engine 接受并进入 command receipt/effect transaction；幂等 no-op 可以是
  零 event，只有 state event 时才增加 state revision。
- Worker runtime 必须显式保留 `hasStateEvents`，并校验它和 `broadcast === 'state'` 完全一致。revision
  按已提交 state event 递增，不能通过比较序列化 JSON 猜测；同值 profile update 仍是一条已接受的
  state event，必须产生新 revision，避免客户端收到旧 revision 后关闭 socket。
- `commit + domainRejected` 是明确的 domain transition：例如写入只对目标玩家可见的
  `actionRejected` event。它会提交 event，但 command response 仍携带稳定的业务拒绝 reason。
- `reject` 表示权限、phase 或参数前置条件失败；它没有 event/effect，不增加 revision，但 platform 会写
  绑定 actor/request 的 terminal rejection receipt，保证 retry 不会在新 state 上重新解释同一命令。
- 不允许用 `reject` 表示已经修改状态的命令，也不允许 Worker 在 engine 返回后补写 rejection state。
- 所有 event evolve 完成后统一执行 `normalize`，发现损坏直接抛错。
- State shape 由当前游戏的严格 parser 唯一确定；不兼容的 persisted state 直接失败，不提供迁移或默认值。

### 9.3 Runtime state codec

网络 JSON 和 SQLite JSON 都是 `unknown`，不能通过类型断言直接变成游戏 state。每个游戏必须提供
一个严格 codec：

```ts
interface GameStateCodec<TState extends BaseGameState<string>> {
  readonly gameType: TState['gameType'];
  parse(value: unknown): TState;
}
```

规则：

- codec 属于对应游戏模块，狼人杀和瞎掰王各自理解自己的 state shape。
- 所有游戏（含新游戏）采用同桌信任模型：同一房间同一版本只生成一份共享游戏快照。DO SQLite、HTTP 命令回执、画作 PUT 回执和 WebSocket 完整快照都用同一个严格的 state codec。命令结果和广播默认携带完整快照，仅[你画我猜实时画布](realtime-link-redesign.md#31-共享协议-v3)使用已提交变化和版本回执，断档恢复仍用完整快照。广播只序列化一次，按实际接收连接数计算流量。
- 共享只适用于房间游戏数据。身份、答案、暗牌、未公开选择和骰点可以在网络中读到，不承诺协议级防偷看。账号凭据、未提交草稿、后台记录不纳入游戏状态；服务端继续校验身份、席位、操作、阶段、期限、结算及媒体访问权限。日志、助手、分享和账号历史不直接消费全量快照。
- Web 以本次连接的 `userId` 派生展示模型，复用 Engine 纯函数，组件不得自行猜测规则或仅用 CSS 隐藏内容。投影不能修改共享输入或跨账号复用；同版本换人仍须重建。校验失败走协议错误处理，不回退显示原始数据。验证不同玩家收到相同状态，并分别检查参与者、房主和旁观界面。
- shared protocol parser 只校验 envelope、revision 和 discriminator，然后调用 codec。
- codec 拒绝未知字段、缺失 required field、非法 enum 和错误 game type。
- codec 可以调用该游戏的 normalize，但 normalize 只接收已经解码的 typed state；不能用
  `as GameState` 把 `unknown` 塞进去。
- `GameEngineDefinition.decide/evolve/normalize` 仍不接收 `unknown`。codec 是进入纯 engine 前的
  protocol boundary，不把 runtime parsing 混进规则函数。

### 9.4 跨游戏 lifecycle

平台为了 analytics 和通用退出行为，可以使用一个粗粒度 lifecycle：

```ts
type CommonGameLifecycle = 'setup' | 'ongoing' | 'ended';
```

它由 `getLifecycle` 派生，不和 game phase 一起重复存储。游戏自己的 phase 仍是权威。

| 游戏   | Domain phase/status                                    | 派生 lifecycle |
| ------ | ------------------------------------------------------ | -------------- |
| 狼人杀 | `Unseated`、`Seated`、`Assigned`、`Ready`              | `setup`        |
| 狼人杀 | `Ongoing`                                              | `ongoing`      |
| 狼人杀 | `Ended`                                                | `ended`        |
| 瞎掰王 | `lobby`                                                | `setup`        |
| 瞎掰王 | `preparing`、`preparationFailed`、`viewing`、`ongoing` | `ongoing`      |
| 瞎掰王 | `ended`                                                | `ended`        |

Shared UI 不通过这个 lifecycle 猜全部操作权限，而是直接消费 game UI adapter 给出的 capabilities。

## 10. 统一基础房间命令

含义相同的命令在所有游戏中使用同一个协议名字：

```ts
type RoomSeatCommand<TProfile> =
  | { type: 'room.seat.take'; seat: number; profile: TProfile }
  | { type: 'room.seat.leave' }
  | { type: 'room.seat.kick'; seat: number }
  | { type: 'room.seat.clear' }
  | { type: 'room.seat.fillBots' };
```

协议边界不再出现：

- `sit` 对 `takeSeat`
- `kick` 对 `kickPlayer`
- `clearSeats` 对 `clearAllSeats`
- `fillBots` 对 `fillWithBots`

每个 engine 的 command union 包含这组共享命令，并把座位不变量委托给 seating kernel。游戏仍需要一个很薄的 adapter，原因是：

- 狼人杀和瞎掰王 state shape 不同。
- 允许操作的 phase 不同。
- bot representation 可以不同。
- reducer event 不同。
- 用户文案属于 game/client 层。

这个 adapter 不是平行实现。各游戏重新实现找座位、换座、座位占用检查、actor 检查才是平行实现，必须禁止。

## 11. Runtime catalogs

### 11.1 为什么仍然需要多个 catalog

game-engine、Worker 和客户端依赖不同。Zod 和 Cloudflare effect 不应进入纯 engine；React component 也不应进入 Worker。因此目标是每个运行环境一个穷尽式 catalog，而不是整个 monorepo 强行放一个包含所有依赖的对象。

它们不是多套事实来源：

- `GAME_TYPES` 是合法 ID 的唯一来源。
- `GAME_REGISTRY` 只记录共享业务事实：游戏身份、投产状态、助手能力与奖励策略。引擎公开导出和 Web 静态工厂路径按游戏 ID 约定，由契约核对实际入口，不在引擎登记路径。
- Worker 的 `games/registry.ts` 按同一 ID 集合声明 HTTP 路由和 Workflow 部署信息；路由在启动时与模块双向核对，根契约核对助手、词库能力和 Wrangler 配置，Worker 类型检查核对绑定和结算入口。
- Worker 账户层的 `matchPolicy.ts` 只依赖产品奖励参数与协议 ID，不导入游戏组合层。跨层契约逐游戏核对奖励策略及参数。无奖励游戏不参与对局结算。狼人杀按座位统计、记录结算时间并延迟两小时可见；常规完局按事实写统计，更新账户时不覆盖上次结算时间。
- engine catalog 提供纯 engine definition。
- Worker catalog 为每个 engine 补充 runtime schema 和 effect handler。
- client catalog 为每个游戏补充 UI 和 navigation metadata。首页、公告、战绩选择器、试听和卡包封面仅展示投产游戏；房间号加入、按 ID 查名称及既有历史查询仍面向完整目录。战绩按 ID 解析所有支持统计的游戏；未投产游戏房内的玩家战绩固定显示当前游戏，累计统计和历史对局均不切换到默认游戏。静态工厂只登记一次，页面按 ID 首次请求时初始化，成功和失败都共享同一个 Promise。
- state codec 由游戏模块提供，Worker persistence、HTTP client 和 realtime client 引用同一个实例。

同一个运行环境内部不再分别维护 create、dispatch、effect 和 display registry。

`new-game` 按 TypeScript 声明定位两份注册表、三层目录及客户端工厂，缺失、歧义或重复时在写入前失败。引擎契约从实际目录展开，仅覆盖待测键；新增游戏不再改写五份测试对象或手写缓存加载器。投产名单、能力期望和负向类型用例仍独立核对。

### 11.2 Engine catalog

```ts
export const GAME_ENGINE_CATALOG = defineGameEngineCatalog({
  werewolf: werewolfEngine,
  fibking: fibEngine,
} satisfies Record<GameType, AnyGameEngineDefinition>);
```

`GameEngineDefinition<TGameType extends string, ...>` 是开放的 authoring contract；
`defineGameEngineCatalog` 是生产闭集边界，只接受 `GameType` 的精确键集和 identity 一致的 engine。具体 module
始终保持完整类型，不能把 `GameEngine<unknown, unknown, unknown>` 当成应用层常规 contract 对外暴露。

### 11.3 Worker module

```ts
interface WorkerGameModule<TEngine extends AnyGameEngineDefinition, TPublicUserStats> {
  readonly gameType: TEngine['gameType'];
  readonly engine: TEngine;
  readonly stateCodec: GameStateCodec<StateOf<TEngine>>;
  readonly createConfigSchema: ZodType<ConfigOf<TEngine>>;
  readonly commandSchema: ZodType<CommandOf<TEngine>>;
  readonly effectHandlers: EffectHandlerMap<EffectOf<TEngine>>;
  readonly httpRoutes: readonly WorkerGameHttpRoute<TEngine['gameType']>[];
  readonly parsePublicUserStats: (value: unknown) => TPublicUserStats;
  readonly getPublicUserStats: (
    userId: string,
    bindings: WorkerBindings,
  ) => Promise<TPublicUserStats>;
}
```

`defineWorkerGameModule` 是开放的 authoring helper，在编译期绑定 literal game ID、schema output、codec 和 engine
input，避免 command schema 产出的 shape 与 engine command union 静默分叉。它返回具体 state/effect/stats 的
typed runtime module，不能直接交给 `GameRoom`。
游戏专属 HTTP 能力也必须由 module 显式贡献；路径只能位于 `/api/games/<gameType>/*`。Worker catalog
按 canonical `GAME_TYPES` 投影全部 route，并在启动时拒绝重复路径。Worker entry 只遍历投影结果，不 import
狼人杀或瞎掰王 route。

```ts
export const WORKER_GAME_CATALOG = defineWorkerGameCatalog({
  werewolf: registerWorkerGameModule(werewolfWorkerModule),
  fibking: registerWorkerGameModule(fibWorkerModule),
});
```

`registerWorkerGameModule` 只接受 canonical `GameType` 且 engine 必须等于对应 engine catalog entry。它验证
effect context state，并用同一个 module codec 解析 internal dispatch result，然后才擦除成
`RuntimeWorkerGameModule`。`GameRoom`、persistence 和 routing 始终只看到这个生产闭集接口，不接受开放字符串。

### 11.4 Client module

```ts
interface ClientGamePluginDefinition<TGameType extends string> {
  readonly gameType: TGameType;
  readonly navigation: GameNavigationDefinition<TGameType>;
  createModule(dependencies: ClientGameModuleDependencies): ClientGameModule<TGameType>;
}
```

client session/transport、navigation definition、`RoomRecord<TGameType>`、room account capability 和具体 room screen
都保留同一个 literal ID。`registerClientGameModule` 只接受 `GameType`；它先核对 resolved room identity，再重建
精确 `RoomRecord<TGameType>` 并调用具体 screen，不用 component cast 绕过 React props 方差。首页 mode option、
generic host screen 和 room resolver 都从同一个 `CLIENT_GAME_PLUGIN_CATALOG` 投影。未知 ID 显示明确错误并上报
telemetry，绝不导航到狼人杀。
`GET /api/games/:gameType/users/:userId/stats` 只负责认证、解析 canonical game type 和 catalog dispatch；
统计查询、响应类型与严格 parser 由对应 Worker/game-engine module 所有。`/api/user/stats` 与
`/api/user/:userId/profile` 不携带任何具体游戏字段。

## 12. Durable Object 持久化

### 12.1 一个原子 room row

DO 在同一个 SQLite row 存 routing 和 state：

```sql
CREATE TABLE room_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  creation_id TEXT NOT NULL UNIQUE,
  initialization_json TEXT NOT NULL,
  game_type TEXT NOT NULL,
  game_state TEXT NOT NULL,
  revision INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
```

不再使用 `storage.put('game_type', ...)`。engine selection、state 和 revision 来自同一次读取、同一个 transaction。
`initialization_json` 保存经过 game module schema 解析后的 canonical initialization command，用于
`creationId` replay 校验；它不是第二份 game state。`roomCode` 和 `hostUserId` 只以 typed state 为权威，
不在同一 row 再复制一份可能漂移的列。

### 12.2 初始化

公开 RPC 接收 initialization command，不接收已经构造好的 blob：

```ts
interface InitializeRoomCommand {
  readonly roomCode: string;
  readonly gameType: GameType;
  readonly hostUserId: string;
  readonly config: unknown;
  readonly creationId: string;
}
```

`config` 在这里仍属于外部数据。DO 的流程是：

1. 从 Worker game catalog 解析 module。
2. 使用该 module 的 schema 解析 config。
3. 调用 typed engine 创建初始 state。
4. 执行 normalize。
5. 验证 `state.gameType` 与命令完全一致。
6. 写入完整 SQL row。

初始化规则：

- 使用 `INSERT`，禁止 `INSERT OR REPLACE`。
- 相同 `creationId` 的重复调用是 idempotent，返回同一结果。
- 已初始化的 DO 收到不同 room metadata 或 game type 时直接 conflict。
- 未知 game type 在任何写入前失败。
- state 和 game type 不能分开写入。

### 12.3 State read

每次读取 state 都验证：

- SQL row shape。
- `game_type` 是合法 `GameType`。
- JSON state 内的 `gameType` 和 SQL column 一致。
- JSON state 必须符合当前游戏 codec；不兼容状态直接 fail fast，不做读时迁移。
- engine `normalize` 接受该 state。

这些检查位于权威边界，发现损坏就报错，不用 optional field 或默认值掩盖。

## 13. 通用 Command pipeline

### 13.1 命令入口

Web 客户端在房间的 WebSocket 上发送 `COMMAND`，用 `commandId` 关联 `COMMAND_RESULT`。Worker 仍提供独立的 HTTP `POST /room/command` 入口，该请求还需要 `roomId` 来核对房间实例。两条入口共用命令管线。WebSocket 消息与重试行为见[实时链路设计](realtime-link-redesign.md)。

命令不携带 `gameType`。DO 从持久化的房间记录读取游戏类型，再选择对应的校验器与引擎。

### 13.2 Pipeline 顺序

1. 认证请求，获得真实 `actorUserId`。
2. 解析通用 command envelope。
3. 按 room code 获取 DO。
4. 读取原子 room row。
5. 按持久化 `game_type` 解析 Worker game module。
6. 使用 module 的 runtime schema 解析 command。
7. 检查 `commandId` 是否已经完成，并验证 receipt 绑定的 actor、controlled seat 和 request JSON。
   已完成默认返回原版本的回执。声明 `replaysCurrentState` 的游戏保留原裁决和 outcome，成功提交的快照使用当前 state 与 revision。两者均不重跑命令、不改写已存回执、不重复广播。客户端忽略迟到的旧版快照。
8. 首次执行时生成并持久化 server `randomSeed`，调用 typed engine `decide`，传入 actor context。
9. `reject` decision 不写 state/event/effect，但写入绑定请求的 terminal rejection receipt；否则相同
   `commandId` 在 state 改变后重试可能变成一条新动作。
10. 在内存中 evolve 全部 event。
11. normalize 新 state。
12. 在一个 Durable Object storage transaction 中更新 state/revision、保存 command receipt、写入
    effect outbox，并通过 `setAlarm()` 安装最早调度；任一步失败则全部回滚。
13. decision 要求广播时，广播已提交 state。
14. 返回 committed revision 和 domain result。
15. effect 独立 drain，不能改变已提交命令的返回语义。

### 13.3 Idempotency

HTTP retry 和连接恢复可能重复发送 command。`commandId` 是结构性方案，不是客户端用时间戳 debounce 的补丁。

```sql
CREATE TABLE command_receipts (
  command_id TEXT PRIMARY KEY,
  game_type TEXT NOT NULL,
  actor_kind TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  controlled_seat INTEGER,
  command_type TEXT NOT NULL,
  request_json TEXT NOT NULL,
  decision_kind TEXT NOT NULL,
  revision INTEGER NOT NULL,
  random_seed TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
```

相同 ID 且 actor/request 完全相同才返回存储结果；相同 ID 配另一 actor 或 body 返回
`command_id_conflict`。新 ID 才按当前 state 执行。当前 bounded policy 是七天，并且只清理没有任何
outbox row 引用的过期 receipt；terminal failed effect 的 origin receipt 会继续保留。

客户端由 `RoomCommandSession` 持有当前 `(roomCode, userId)` 身份及待决命令。一个用户意图通过 canonical
JSON key 只 prepare 一次 immutable command envelope；并发的同一意图共享 in-flight promise。普通 HTTP
retry、401 refresh、连接恢复和用户再次触发仍重发同一个 envelope。只有收到 canonical command decision
才释放 ID；404 `no_state`、网络、timeout、5xx、overload 和协议解析异常都保留原 envelope。离开房间或切换
用户会增加 session generation，旧请求即使晚到也不能把 snapshot 写进新 session。

音频 gate 这类跨连接 acknowledgement 由 orchestrator 持有 prepared command，并通过同一个 session
发送；它和普通 action 服从相同的 command ID 生命周期，不维护第二套 retry 语义。

### 13.4 Result model

公共 HTTP 边界只返回一个由 platform protocol 编解码的结果 envelope：

```ts
type RoomCommandResult<TState> =
  | {
      kind: 'committed';
      commandId: string;
      snapshot: RoomSnapshot<TState>;
      outcome: { kind: 'success'; reason?: string } | { kind: 'domainRejected'; reason: string };
    }
  | {
      kind: 'rejected';
      commandId: string;
      reason: string;
    };
```

- `committed` 必须携带 snapshot；零 event 的幂等命令返回当前 revision 的 snapshot。
- `rejected` 表示没有 state transition，但对应 actor/request 的 terminal receipt 已持久化。
- `sideEffects`、event、outbox row 和 engine decision 都是 Worker/DO 内部数据，禁止序列化到公共 HTTP 响应。
- Worker encoder 和客户端 decoder 必须引用 `platform/protocol/commandResult.ts` 的同一个 contract。
- 客户端在应用 snapshot 后只把 domain outcome 交给 UI，UI 不读取 transport metadata。
- 客户端必须验证 response `commandId` 等于 immutable prepared command 的 ID。
- 未知字段、缺失 snapshot、非法 state 或 revision 都是协议错误，直接 fail fast，不改写成 domain rejection。
- `no_state` 是“尚无权威 room state”的 availability 结果，HTTP 返回 404，不能伪造成 receipt-backed
  `RoomCommandResult`。客户端保留原 command ID，待房间可用后仍可重发同一 envelope。
- D1 room code 路由到的 DO 若持久化了另一 room identity，属于目录/存储完整性损坏，直接抛错并上报；不能
  返回可被 UI 当成业务拒绝的 `room_code_mismatch`。

预期业务拒绝返回稳定 reason code：

- `command_id_conflict`
- `seat_taken`
- `invalid_seat`
- `game_in_progress`
- `not_host`
- `room_effects_pending`
- `fib_round_not_full`
- `fib_round_already_ongoing`

Reason code 全仓使用 lower snake case；Worker、engine、client translation 和测试引用同一常量，不允许同一含义
再出现 `ROOM_NOT_FOUND`、点分名或游戏自造别名。

持久化损坏、未注册 module、非法 persisted JSON 直接抛错并上报 Sentry，不在 domain 层转换成笼统的“请稍后重试”。

狼人杀 action input 也必须只有一种 canonical 表示：跳过统一为 `{ kind: 'skip' }`，确认执行统一为
`{ kind: 'confirm' }`。`target: null` 只保留给 `wolfVote` 的合法空刀；空多选、全空 witch input 或
`confirmed: false` 都不能再充当第二种跳过协议。Worker schema 和 engine adapter 在边界拒绝这些重复表示。

## 14. 权限模型

HTTP middleware 负责认证身份，engine 负责授权游戏命令。

Worker 不能只在 D1 判断 host，然后用 `state.hostUserId` 代替真实调用者调用 engine。DO 必须传入
discriminated principal：

```ts
type CommandActor = { kind: 'user'; userId: string } | { kind: 'system'; effectId: string };
```

规则：

- Host-only command 使用 authoritative `state.hostUserId` 对比 user actor 的 `userId`。
- 普通玩家使用 state 中与自己 user ID 绑定的 seat 行动。
- 只有游戏允许 bot control、调用者是 host、目标当前确实是 bot 时，才接受 `controlledSeat`。
- 接管真人 seat 直接失败。
- `controlledSeat` 只改变有效 actor seat，不改变 user identity 和 host ownership。
- System actor 只允许执行 engine 明确定义的 internal command，并且 `controlledSeat` 在类型上固定为 null；
  public HTTP command schema 不包含 internal command。
- D1 的 `rooms.host_user_id` 是目录 metadata，可以用于列表，不是 command authority。

## 15. D1 Room Directory 与建房 Saga

D1 和 DO 不能共享 transaction。因此建房必须使用显式 saga，不能宣称 catch 中删一次 D1 就实现了跨存储原子性。

### 15.1 D1 status

```ts
type RoomDirectoryStatus = 'creating' | 'active' | 'deleting' | 'failed';
```

D1 room row 保存不可复用的 `room_instance_id`、`game_type`、`host_user_id`、`creation_id` 和
status。四位 `roomCode` 只是可复用的公开目录 key，不能同时充当 Durable Object identity：目录 row
消失后，旧 DO storage 仍可能存在；若新房继续按 room code 路由，就会把两个房间错误地绑定到同一个
authoritative state。

新 room instance 使用 `GAME_ROOM.newUniqueId()` 分配，字符串形式持久化到 D1；command、state、revision、
delete 和 WebSocket upgrade 都先解析 active directory row，再用 `idFromString()` 取得同一个 stub。任何
绕过目录、直接按 room code 构造 DO ID 的路径都属于架构错误。

### 15.2 Create flow

1. 解析显式 `gameType` 和通用 create envelope。
2. 分配不可复用的 room instance ID，以 `creating` 状态插入唯一 room code、instance ID 和
   `creationId`。
3. 使用该 instance ID 路由 DO，并以相同 `creationId` 调用 `initializeRoom`。
4. DO 成功后把 D1 标记为 `active`。
5. 正常 get/join 只返回 active room。
6. 请求 retry 时按 `creationId` 恢复，不创建第二个房间。
7. Scheduled reconciliation 处理长时间停留在 `creating`、`deleting`、`failed` 的 row。

这是一条可以向前恢复的 workflow，不依赖一次 catch rollback。

Web 只在 IndexedDB 中保存规范化请求键（房主、游戏和配置）与唯一的 `creationId`。同源同存储分区的页面通过短 `readwrite` 事务获取或创建 ID，提交后才发 HTTP，不在事务中等待网络，也不依赖 Web Locks。网络结果未知、429 或 5xx 保留原 ID。成功或终态拒绝后，另一短事务仅删除键与 ID 都匹配的记录；迟到回执不能删除新一代或其他配置。ID 属于其他意图、记录损坏或存储失败均报错，不降级。建房已成功但清理失败时提示已创建的房号，拒绝后清理失败保留两个错误。

建房服务入口要求当前会话非空且与预期房主匹配。同一实例只合并同一会话、同一请求的在途操作。IndexedDB 提交后、发送 HTTP 前同步复核会话引用：换人、退出或同账号重新登录均取消原操作，不发送、不清理，原房主另行发起时仍复用未决 ID。同会话刷新令牌不影响建房。会话引用只留在内存，不进入意图键或请求。

切换时不读取、迁移、双写或删除旧 localStorage 建房记录。升级后重试旧未决请求，或回滚后重试新版未决请求，可能使用不同 ID；若服务器已成功而客户端未确认，可能多建一个房间。回滚代码不会合并两份存储，不保证跨版本去重。

DO 初始化时按 `creationId` 重新核对 D1 的实例、房主、游戏和配置。只有创建中的实例能写入初始状态；`active` 重试只能重放已有状态，不能用建房配置重建丢失的对局。删除抢先完成或开始时，旧请求不能重新激活房间，HTTP 返回 409，定时任务不再向删除中的记录写创建失败。

仅当 DO 重新核对的目录记录为 `active`、身份与配置完全匹配且成功读取 `room_state` 确认无行时，建房返回 HTTP 409 `room_authority_lost`。即使调用方先前读到 `creating`，也只告警并上报异常，不记创建失败、不重建或更改目录。Web 结束匹配的建房意图，提示用户另行创建，不自动换 ID 重发。普通驱逐后仍可重放；读取、解码等异常不是丢失证明，仍按服务端故障处理，保留原 ID。

`creating` 或 `failed(create)` 的 row 会按 5 分钟周期持续重试，直到初始化成功。创建时间超过 24 小时仍未完成的 create saga，与过期的 `active` 房间一样由每日 `expireStaleRooms` 转入 `deleting`（actor 为 `system:room-expiry`），再走删除 saga：DO 有未交付的 pending effect 时删除保持阻塞，不会丢弃；已无 pending effect 时才清空 DO 存储并释放房号。这样一次永久失败的建房不会长期占用四位房号并无限重试。

### 15.3 Delete flow

1. 根据 authoritative room state 验证 host。
2. D1 标记 `deleting`。
3. Idempotent 清理 DO storage。
4. 删除或 tombstone D1 row。
5. Reconciliation 重试未完成删除。

Cleanup 失败必须记录 room code 和 creation ID。不能吞掉异常后只写“cron 会处理”，除非对应 reconciliation 已实现并有测试。

HTTP 与定时任务共用删除执行和重试记账。删除开始后，只有 `room_effects_pending` 且已成功登记重试时，HTTP 才返回 202；定时任务继续汇总未完成删除并告警。执行异常不会伪装成 pending，记账也失败时保留两个原因。

定时任务每批按更新时间取最多 100 条到期记录。单行校验失败时按房号报错，不输出配置、不改写坏行，其余已选记录继续处理，最后汇总失败。查询失败直接上抛。坏行仍占批次名额；若最早的 100 条均损坏，后续记录需待人工处理坏行后才能推进。

房主请求在授权时若有未清副作用，房间保持 `active`。一旦 DO 收到删除指令，先持久化删除标记并以 4000 关闭旧连接；即使删除阻塞或 DO 休眠后唤醒，也拒绝迟到的连接和外部命令。闹钟仍可投递已提交的副作用及其内部命令。若授权后才出现阻塞，每日过期清理接管已到期的房主删除，只有不再存在 pending 时才可丢弃最终失败项。清空存储同时移除标记；之后由 D1 建房校验阻止迟到初始化。

## 16. Realtime protocol

WebSocket 的 `STATE_UPDATE` 携带 `snapshot` 和 `commandType`。快照封套包含 `gameType`、`revision` 和 `state`，同步与已提交的命令结果共用这一封套。消息的完整定义见[共享协议](../packages/game-engine/src/platform/realtime/protocol.ts)。

客户端规则：

- Game session 只接受预期 game type。
- Revision 只能单调增加。
- Game type 不同、revision 倒退或 state shape 非法都属于明确 connection failure。
- Reconnect 获取的 snapshot envelope 与 WebSocket update 使用同一 contract。
- 不创建每个游戏独立的 realtime transport。

## 17. Effect 与 transactional outbox

### 17.1 Platform 行为与 domain effect

持久化和正常 state broadcast 属于 platform pipeline，不需要 engine 发出假的 `PERSIST_STATE` effect。

Domain effect 包括：

- 狼人杀 growth settlement。
- 不能合理表示在 state 中的狼人杀 audio delivery metadata。
- 瞎掰王词语生成。
- Analytics event。

### 17.2 Transactional outbox

Accepted decision 在写 state/revision 的同一个 SQL transaction 中写 effect intent：

```sql
CREATE TABLE effect_outbox (
  id TEXT PRIMARY KEY,
  origin_command_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  game_type TEXT NOT NULL,
  effect_type TEXT NOT NULL,
  business_key TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL,
  attempt_count INTEGER NOT NULL,
  available_at INTEGER NOT NULL,
  created_revision INTEGER NOT NULL
);
```

Effect 以 outbox ID 和 game-specific business key 保证 idempotent。Alarm handler 是 generic scheduler，按持久化 game type 调用 module effect handler。

一个 DO 只有一个 alarm，因此 settlement 和 word generation 都通过同一个 outbox scheduler，不再各自维护不相关的 alarm key 和 retry loop。

### 17.3 Commit 语义

- State 一旦 commit，effect delivery 失败也不能把 command response 改成失败。
- 每次投递前原子增加 `attempt_count`、把 `available_at` 移到 watchdog 时间并安装 alarm；Worker 在外部
  I/O 中断时，watchdog 会重新取得该 row。
- Effect 失败记录错误和指数 backoff，再安排同一个 row；不创建第二套 retry key。
- Retry 用尽后保留 failed outbox row 和 telemetry，不静默删除。
- Effect handler 可以发送 internal idempotent command，但不能绕过 command pipeline 直接改 state。
- 只要 outbox 存在 `pending`、`processing` 或 `failed` row，房间删除就返回
  `room_effects_pending`，不能先删 DO 再丢失尚未完成的业务 effect。

狼人杀 growth effect 使用 D1 `game_settlement_results(effect_id, user_id)` 保存精确 XP、等级和卡包结果（票券时代的行另存冻结的票券列）。
奖励 RNG 从 `effectId + userId + rewardType` 确定性派生；stats、阵营记录和结果 ledger 在一个 D1
`batch()` transaction 内提交。DO 在重试时读取原结果，使用稳定 internal command ID 更新 roster。

### 17.4 Durable user event inbox

Settlement UI 通知不是 best-effort WebSocket side effect。Worker 先把每名用户的确定性 event ID 与完整
payload 写入 D1 `user_event_inbox`，相同 `(userId, eventId)` 只允许完全相同的 payload。然后才尝试推送给
在线 socket：

1. WebSocket 建连后读取该认证用户最早的未确认 event。
2. 客户端 facade 消费事件后发送严格的 `USER_EVENT_ACK`。
3. Worker 只按 socket 身份删除该用户自己的 row，再发送下一条，形成顺序 backpressure。
4. listener 抛错、断线或 ACK 丢失都不删除 row；重连后至少一次重放。
5. 客户端按 `eventId` 去重展示，但重复投递仍再次 ACK；同 ID payload 改变属于协议损坏。

该 inbox 属于 user scope，不依赖房间 DO 生命周期，因此房间删除不会丢失已提交的 settlement 通知。

## 18. 瞎掰王出题 workflow

瞎掰王 start flow 必须能从 Worker 中断中恢复。

### 18.1 State

```ts
type FibPhase = 'lobby' | 'preparing' | 'preparationFailed' | 'viewing' | 'ongoing' | 'ended';

interface PendingFibRound {
  readonly roundId: string;
  readonly requestedAt: number;
}
```

### 18.2 Command 与 effect

1. Host 发送 `fibking.roles.assign`。
2. Engine 验证 phase 和满座条件。
3. Engine 转为 `preparing`，保存 `roundId`，发出 `fibking.word.select` effect。
4. Outbox worker 从 D1 全局题库按玩家曝光历史和稳定 seed 选词；空库时使用确定性本地兜底。
5. 它使用同一个 `roundId` 发送 internal `fibking.round.complete`，附带 word、definition、source。
6. Engine 拒绝过期或重复 `roundId`。
7. Complete 成功后分配身份并转为 `viewing`；全员查看后房主 `fibking.game.begin` 进入 `ongoing`。
8. D1 选题失败通过 outbox retry，第七次失败以 `selectionFailed` 失败码进入 `preparationFailed`。
9. 房主可以「重新准备」（再发 `fibking.roles.assign`），或通过 `fibking.game.restart` 回到 lobby；重开必须携带当前 `roundId` 和终局状态。

不再使用“先 `BEGIN_DRAW`，等待外部调用，再希望第二个 action 成功”的流程。

### 18.3 Provider boundary

瞎掰王拥有自己的 `FibWordProvider`：

```ts
interface FibWordProvider {
  generateBatch(request: FibWordRequest): Promise<readonly FibWordCandidate[]>;
  reviewBatch(
    request: FibWordRequest,
    candidates: readonly FibWordCandidate[],
  ): Promise<readonly FibWordReview[]>;
}
```

Gemini 是后台题库供给 adapter，不是开局链路或全 App 的 LLM compatibility API。没有定时任务。管理员在词库页
点「+ 补词」手动触发，一次触发运行一个 Workflow、生成一个词，生成后即停下；新词作为待审投稿进入统一投稿流，
须经批准、独立审核、确认发布三步才能进库。没有每日/每月次数上限、没有发布上限。

AI provider 每次按指定类别生成 1 个候选：书面/古典词、仍在使用的网络用语、三字以上的新概念或复合表达、
可向普通人解释的冷门生活/文化/专业概念。候选必须是 2–12 个汉字；目标是新鲜且有描述空间，不接受一眼可解释的
基础词、过时烂梗或无明确含义的缩写。在线 Worker 使用 `roundId` 派生的稳定 seed 在 active 题库中选择。

Provider-facing schema 使用 Gemini structured output 支持的 JSON Schema 子集。字符、长度、候选类别完整性、候选
重复和类别由 Worker 的 Zod/runtime validator 再次严格校验。审核结果必须与原候选数量、词语和顺序逐项一致；漏项、
增项、乱序或未知字段都会让整批失败。审核结论随投稿条目保存（`review_json`），可重新审核；generation cycle 分别记录 accepted、rejected 和 duplicate 数量。

客户端不会通过 Gemini proxy 来开始一轮。

### 18.4 玩家词语历史

当前房间 `usedWords` 仍是 authoritative 50 词硬去重窗口。除此之外，三款词语游戏（瞎掰王、谁是卧底、你画我猜）
共用一套抽词机制（`packages/api-worker/src/platform/wordSupply/wordDraw.ts`）：每个词库的词条有稳定、不复用的整数
编号，`word_draw_index` 按词库分区保存当前可抽的编号，`word_seen` 以 `(user_id, pool)` 为主键保存每个账号见过的
编号。一次抽词只读一行索引加每位参与者一行已见记录，读行数与词库大小、已见比例无关。

瞎掰王与谁是卧底在同一个 D1 batch 里写入回合快照并给每位参与者追加已见；你画我猜发候选词时不写，画手选定后才
追加。三个词库互不相通：共享模块只认编号，词条内容由各游戏自己的加载函数从自己的表里读取。已删除账号的已见
记录随 `users` 级联删除。

## 19. 客户端链路架构

### 19.1 Shared RoomLink

连接、snapshot store、command dispatch、重连和在线表全部通用（`src/platform/realtime/`，设计见
`docs/realtime-link-redesign.md`）：

```ts
interface RoomLink<TState, TCommand> {
  getSnapshot(): LinkSnapshot<TState>;
  subscribe(listener: () => void): () => void;
  connect(identity: RoomIdentity, signal: AbortSignal): Promise<void>;
  dispatch(command: TCommand, options: DispatchOptions): Promise<DispatchOutcome<TState>>;
  retryNow(): void;
  close(): void;
}
```

只有一个实现。狼人杀可以在它外面 compose audio orchestration，但不能重新实现 connection 和基础 room command。瞎掰王也不再建立一套平行 facade 去重复 link status mapping。

### 19.2 Composition root

App composition root 提供 infrastructure 和 `RoomLinkFactory`，不再每加入一个游戏就新增一个 provider 和一个 context accessor：

```ts
interface RoomLinkFactory {
  create<TState, TCommand>(codec: GameStateCodec<TState>): RoomLink<TState, TCommand>;
}
```

Active room host screen 使用已解析的 game module 的 codec 创建 typed link；`RoomLease` 保证同一时刻只有一条 link 持有房间。测试注入相同 contract（`src/test-utils/roomLink.ts`）。

### 19.3 Deep link

对外只有一个 room URL：

```text
/room/:roomCode
```

`RoomPage` 通过 `RequireUser` 要求登录（`POST /room/get` 需鉴权），再读取房间目录，最后选择游戏模块。公开链接和二维码只含房号。

- 手输房号或打开分享链接时，进入该码当前对应的实例。建房成功、最近房间快捷入口及列表、管理列表已经知道实例，导航时在路由状态中携带 `roomId`，即使预查在线，入房时也必须核对。
- 目录查询按账号、房号和本次访问隔离。离开再进或切码再返回时，旧的焦点重查即使还在进行，新访问也独立查询，不读取旧缓存或等待旧响应。绑定实例和替换建房历史状态不触发额外查询。
- 建房时 `GameRoom` 从历史状态移除 `entryReason` 防止刷新重放，保留 `roomId`。`RoomMetadataResolver` 在本次访问内持有创建目标和一次性分享提示，只向目标实例的目录房主传递。首次同步前目录重查失败或连接被拒，重试仍可触发提示；实际查看者以房主身份就绪并打开分享面板后才消费，之后目录恢复或断线重连不再自动弹出，不影响手动分享。
- `RoomLinkScope` 在页面动画分支之外为当前账号和房号保留首次解析的实例。焦点重取、断线、终态关闭及从同码子页返回（即使没有路由状态）都不会换房。离开房间流程、切换账号或房号会清除这份内存绑定；不新增存储或目录请求。

失败行为：

- 房间不存在或同码已换实例：释放旧连接，显示“房间不存在”，可返回首页重新输码。不加载替换游戏、不向它发送命令或登记最近记录。网络失败仍可重试原查询。
- Game type 未知：显示“暂不支持该游戏类型”，记录准确类型并停止。
- Metadata 与 state 类型不一致：显示房间完整性错误并停止。

## 20. Shared Room UI 架构

### 20.1 `RoomShell` 拥有稳定视觉框架

狼人杀和瞎掰王都渲染同一个 `RoomShell`。Shell 负责：

- Safe area container。
- 左侧返回按钮、中间 room code、右侧 overflow menu 的稳定三列 header。
- 横幅位（内容区上方，一次一条）：Connection 横幅优先，其次 Controlled-bot 接管横幅。
- Seat board。
- Bottom action panel（玩家行动 + 主持台 + 底部细进度行）。
- Seat confirmation modal。
- Player profile card。
- QR code modal。
- 统一 spacing、尺寸、z-index 和 safe-area 行为。

游戏 screen 不得复制这段 JSX 后把复制品称为 adapter。

### 20.2 Room shell model

```ts
interface RoomShellModel {
  readonly roomCode: string;
  readonly capabilities: RoomCapabilities;
  readonly header: RoomHeaderModel;
  readonly connection: RoomConnectionViewModel;
  readonly seats: RoomSeatBoardModel;
  readonly seatConfirmation: RoomSeatConfirmationModel | null;
  readonly profile: RoomProfileCardModel | null;
  readonly share: RoomShareModel;
  readonly bottomActions: RoomBottomActionModel;
  readonly hostManagement: RoomHostManagementModel | null;
  readonly controlledSeat: RoomControlledSeatModel | null;
}
```

主持侧不设独立状态面：`hostManagement` 是主持台的唯一数据源（收起态主行动与展开态
面板渲染同一份动作数据），步进进度由 `bottomActions.progress` 承载、在底部面板顶部
渲染共享细进度行。

Game adapter 从 typed state、登录用户和本地 controller state 派生这个 model。

### 20.3 显式 capabilities

Shared UI 直接接收权限。实现使用判别联合强化最初的 boolean 草图：不允许时类型上不存在
`execute`，防止“按钮隐藏但 mutation callback 仍可调用”的双重权限通路。

```ts
type RoomCapability<Args extends readonly unknown[] = [], Result = void> =
  | { readonly isAllowed: false; readonly reason: string | null }
  | { readonly isAllowed: true; readonly execute: (...args: Args) => Result };

interface RoomCapabilities {
  readonly canTakeSeat: RoomCapability<[seat: number]>;
  readonly canMoveSeat: RoomCapability<[seat: number]>;
  readonly canLeaveSeat: RoomCapability;
  readonly canKickSeat: RoomCapability<[seat: number]>;
  readonly canClearSeats: RoomCapability;
  readonly canFillBots: RoomCapability;
  readonly canConfigureGame: RoomCapability;
  readonly canViewProfiles: RoomCapability<[target: RoomProfileTarget]>;
  readonly canTakeOverBots: RoomCapability<[seat: number]>;
  readonly canShareRoom: RoomCapability;
  readonly shouldConfirmExit: boolean;
}
```

Shell 不 import `GameStatus` 或 `FibPhase`，也不根据 generic `ongoing` 猜 `canKickSeat`。Game adapter 按自己的 phase 和 actor 穷尽式派生 capabilities。

Capability 的 `execute` 表示一个完整 UI intent，不暴露 raw room mutation。比如 `canMoveSeat.execute(5)`
打开明确的“换座”确认，确认后才由 `useRoomSeatController` 私有调用原子的 `room.seat.take`；不能在 UI
组合 `leave + take`。Mutation result、submission lock、reason mapping 和异常反馈都属于 controller，不能再由
screen、dispatcher 或 component 建第二条提交路径。

Capabilities 同时控制可见性和执行入口。一个 capability 如果计算出来却没有 production consumer，architecture contract test 必须失败。

### 20.4 Controller 边界

共享 controller 按功能拆分：

- `useReadyRoomSession`：就绪快照守卫 + 唯一的命令提交漏斗（单飞、失败提示、`{ controlledSeat }` 显式传）。
- `useBotTakeover`：机器人接管（控制 + 释放守卫 + 长按入口 + capability）；各家不直接碰其原语。
- `useRoleViewing`：查看身份协议（先 `role.viewed`、确认后弹卡、按 `identityKey` 关卡）。
- `useRoomAudioResume`：房主重连后的播报续播门。
- `useRoomSetupController` / `useRoomRosterController` + `createRoomSeatPressHandler`：入座/换座/离座、资料卡、座位点按。
- `useRoomShareController`：QR、copy、native share；图片分享走 `services/shareImage.ts`（`ShareImageOutcome`）。
- `useRoomReview`（`review/`）：本局复盘入口、确认、弹窗、后台预截图与图片导出，全游戏同一实现。

`src/games/__tests__/gameClientShape.contract.test.ts` 按 `GAME_TYPES` 穷举看守上述接法。

不得建立一个同时接收所有 selector、copy、command callback、header factory、bottom-layout factory 和 phase adapter 的大 hook。允许有一个很薄的 composition hook，但它只能组合上述 controller，不能新增游戏语义。

### 20.5 Game-specific slot

`RoomShell` 可以接受清晰的 slot：

- `contextHeader`：状态条与座位表上方的本游戏上下文行。
- `beforeSeatBoard`：游戏摘要或规则入口。
- `leadingExtraActions`：顶栏返回键旁、确实没有共享语义的操作。
- `gameOverlays`：choose-card、nomination 等不属于 shared modal 的游戏弹窗，以及 `useRoomReview().overlay`（复盘弹窗 / 导出舞台 / 分享进度）。

Slot 不能重新渲染 header、seat board、bottom panel 或 shared modal；座位盘下方没有 slot。

## 21. UI 视觉和交互 contract

### 21.1 视觉基线

狼人杀当前 RoomScreen 是房间视觉基线。抽 shared UI 时应先让狼人杀使用 `RoomShell` 并保持截图一致，再接入瞎掰王。

必须保持：

- 相同 header 高度、左右按钮尺寸和 room code 居中方式。
- 相同主持台（收起态主行动 + 展开面板）与底部进度行的位置和信息密度。
- 相同 seat tile 外形、头像、外框、名字样式、座位特效和本人 badge。
- 相同 seat grid 间距及响应式列数策略。
- 相同 bottom panel 层级和 safe-area padding。
- 相同 profile card、QR modal 和 alert/modal 行为。
- 使用现有 theme token，不建立 Fib 专属的一整套颜色和 spacing。

瞎掰王可以有自己的 role badge、摘要内容和 identity sheet，但这些内容必须落在 shared layout 中，不能形成另一种房间页面。

### 21.2 Header

Header 使用稳定三列：

- 左列固定容纳返回 icon button。
- 中列自适应但保持 room code 真正居中。
- 右列固定容纳 overflow icon button。
- 左右列宽相同，防止标题因右侧菜单内容变化而偏移。
- Icon button 使用现有 icon library，不手画 SVG。
- 所有 icon button 有可访问 label 和测试 ID。

Shared overflow items：

| Item       | 可见条件                | 行为                        |
| ---------- | ----------------------- | --------------------------- |
| 分享房间   | platform 允许分享       | 打开共享 QR/share modal     |
| 用户设置   | 已登录                  | 打开产品用户设置            |
| 填充机器人 | host 且 `canFillBots`   | 使用共享确认 alert          |
| 清空座位   | host 且 `canClearSeats` | 使用 destructive 确认 alert |

游戏配置不是 generic header item。它在 setup phase 的 bottom action 区出现，因为它修改的是本游戏设置，不是用户工具。

只有不存在共享语义时才允许追加 game-specific header item。例如狼人杀音频控制属于合理特例。

### 21.3 Seat board

- Seat tile 使用稳定 aspect ratio 和尺寸约束，名字、badge、hover、loading 不得改变 grid geometry。
- 文本必须换行或截断，不能覆盖相邻 tile。
- 空座、真人、bot、本人、controlled bot 的视觉状态彼此清晰。
- 角色只在 game adapter 允许时出现。
- `RoomSeatBoard` 使用 lazy data source，不能要求调用者预先创建所有 seat model。实现采用 React Native
  `VirtualizedList` 的 opaque data + `getItem` + `getItemCount` contract，只读取当前 window 的 seat。
- Mobile、tablet、desktop 使用同一列数算法和明确 breakpoint。
- 超大房间采用 window/range rendering，不能因为滚动尺寸溢出导致页面空白。

### 21.4 Seat tap

| 目标               | Capability        | 结果                                                    |
| ------------------ | ----------------- | ------------------------------------------------------- |
| 空座，用户未就座   | `canTakeSeat`     | 打开 centered `入座` 确认                               |
| 空座，用户已在别处 | `canMoveSeat`     | 打开 centered `换座` 确认                               |
| 本人座位           | `canViewProfiles` | 打开 profile，允许时显示 `离座`                         |
| 其他真人座位       | `canViewProfiles` | 打开 profile；允许时 host 看到 `移出座位`（先确认）     |
| Bot 座位           | `canViewProfiles` | 打开 bot profile；允许时 host 看到 `移出座位`（先确认） |
| Bot 座位长按       | `canTakeOverBots` | 接管或释放 bot                                          |
| 任意 locked seat   | capability false  | 不存在隐藏 mutation path；需要时显示具体反馈            |

Kick 与本人离座都从 `PlayerProfileCard` 发起，不经过 seat confirmation modal：本人离座直接执行，kick 先确认一次（「将N号移出座位？」）。只有入座和换座需要先确认目标座位。

### 21.5 Profile action

`PlayerProfileCard` 接收 target-specific action，而不是只接收宽泛的 `isHost`：

```ts
interface PlayerProfileActions {
  readonly canKick: boolean;
  readonly canLeave: boolean;
  onKick(): void;
  onLeave(): void;
}
```

Active flow 中如果不能 kick，不能只隐藏按钮却仍保留可调用 callback。

### 21.6 Bottom action panel

共享 panel 保持狼人杀现有层级：

- Primary：下一步最重要的游戏操作。
- Secondary：参与者常用操作，例如查看身份。
- Ghost：低频设置或恢复操作。

每个游戏只生成 typed button model，由 `RoomShell` 渲染。Game screen 不在 shell 周围另放按钮。
Disabled button 使用 `isEnabled: false` 分支，只能携带显式 `onDisabledPress` 反馈或 `null`；不能保留可提交
mutation 的 `onPress` 再通过 `fireWhenDisabled` 绕过 disabled 状态。

按钮归属是声明式合同（详见 [room-shell-contract.md](room-shell-contract.md#action-ownership)）：

- `RoomShellModel.viewer`（`{ userId, isHost, seat }`）是唯一身份声明；`resolveRoomViewerAudience`
  投影为 `host | seated | spectator`，各游戏不得自派生。
- 底部面板只放观看者**自己的**动作：每个底部按钮必填 `audience: 'participant' | 'anyone'`，
  `participant` 需有效座位，`createRoomShellModel` 逐按钮校验并抛错。底部没有 host 档：host 命令
  永不出现在底部面板（含步骤条、hint）。
- host 命令一律进 `hostManagement`；adapter 提供 `buildHostManagement`，由工厂按 `viewer.isHost` 决定
  是否调用。adapter 内不再写 `if (!isHost) return null`。
- host 的"下一步"只有一个出口——**主持任务卡**：`RoomHostManagementModel.task`（`action` / `choice` /
  `message`，可带 `steps`、`note`、`remedyActionKey`）只按 `key` 引用面板动作，自身没有 `onPress`；
  `resolveHostTaskView` 在组装期校验引用并解析出卡片视图。动作不再有 `isPrimary` /
  `remedy` / `consoleBlockedReason`，模型不再有 `hasPendingAction`。
- 渲染层不读角色：`RoomBottomActionPanel` 对 host / player / spectator 的布局完全一致。

### 21.7 Modal 和 menu

- 选择游戏模式使用现有 centered modal，不使用侧边弹层或自造浮层。
- 入座、换座使用同一个 centered seat confirmation modal；profile 离座直接执行；移出座位先确认一次。
- QR 和 profile 使用共享 modal primitive。
- Overflow menu 保持狼人杀当前 anchor、宽度、分组和 destructive item 位置。
- Modal 打开时底层不可 action，关闭后事件不能穿透。
- 不用时间戳 debounce 修复 modal 穿透。

### 21.8 Rules 和 config

Rules 入口使用共享 icon row：icon、title、supporting text、chevron 对齐一致，不能在内容流里放一个裸文字“玩法说明”。

Rules screen 使用相同的：

- `ScreenHeader`
- section header
- rule item spacing
- typography hierarchy
- safe-area 和滚动 padding

Config screen 由 `src/features/room/config/` 按引擎 `GameConfigSchema` 生成（见 [game-config-schema-design.md](game-config-schema-design.md)）：数值使用 stepper + numeric input，开关用 switch，枚举和时长用 radio pill；越界在字段下内联提示并禁用提交，不弹 alert。游戏不再手写 config 页面。

### 21.9 响应式和可访问性

- Web 内容区域居中，并遵守现有 max content width。
- Mobile 第一屏同时看见 header、status、部分房间内容和 bottom action，不让一个摘要 card 占满首屏。
- Bottom panel 不遮挡最后一行座位。
- 不使用 viewport width 动态缩放字体。
- 字体、line height、spacing、radius、shadow 全部来自 theme token。
- 所有操作满足现有最小 touch target。
- Button、menu、modal、seat 都有可访问名称。
- Dynamic text 不得与 icon、badge 或下一段内容重叠。

### 21.10 视觉验收

至少保存并审查以下 Playwright screenshot：

- Werewolf lobby：desktop、mobile。
- Werewolf ongoing：desktop、mobile。
- Fib lobby 4 人、8 人、20 人：desktop、mobile。
- Fib ongoing：本人为 guesser、honest、fibber。
- Fib bot takeover banner。
- Header menu、seat modal、profile card、QR modal、rules、config。

视觉验收同时检查：

- 无重叠。
- 无裁切。
- Header title 居中。
- Seat grid 对齐。
- Bottom panel 不跳动。
- Modal 不超出 viewport。
- Werewolf 与 Fib 的 shared component 几何一致。

## 22. 瞎掰王 Domain 设计

### 22.1 配置

- 默认人数：8。
- 最少人数：4。
- 最大人数：20。
- 只有 `lobby` 可以修改配置。
- 缩容时，如果被移除范围中存在真人座位，直接失败。
- UI 使用 stepper + numeric input。
- Engine、Worker 与客户端统一复用 `FIB_MIN_PLAYERS` 和 `FIB_MAX_PLAYERS`，只接受 4–20 的整数。

### 22.2 身份

N 个有效座位中：

- 1 个 `guesser`（大聪明）。
- 1 个 `honest`（老实人）。
- 其余全部是 `fibber`（瞎掰王）。

State 使用紧凑表示：

```ts
interface FibRoleAssignment {
  readonly guesserSeat: number;
  readonly honestSeat: number;
}
```

所有其他有效座位派生为 `fibber`，不存 N 大小的 `roleBySeat`。

| 身份   | 看见词 | 看见真释义 | 本轮公开身份 |
| ------ | ------ | ---------- | ------------ |
| 大聪明 | 是     | 否         | 是           |
| 老实人 | 是     | 是         | 否           |
| 瞎掰王 | 是     | 否         | 否           |

`ended` 后公开词、释义、大聪明、老实人和所有派生的瞎掰王身份。

### 22.3 Sparse seats 与 implicit bots

座位仍使用 sparse human map 与 implicit bot，避免保存可从配置推导出的空座和 bot：

```ts
interface FibSeatingState {
  readonly numberOfPlayers: number;
  readonly realSeats: Readonly<Record<number, FibHumanSeat>>;
  readonly fillEmptySeatsWithBots: boolean;
  readonly excludedBotSeats: readonly number[];
}
```

规则：

- 普通空座不存储；只有房主明确踢出的 implicit bot 座位写入稀疏 `excludedBotSeats`。
- `fillEmptySeatsWithBots` 为 true 时，未被明确排除的空座派生为 bot。
- Bot ID 和 display name 由 room code + seat number 确定性生成。
- Lobby 中真人可以坐到 implicit bot seat，只替换那个派生 bot。
- 房主从 bot profile 移出某个 implicit bot 时只排除目标座位，其他 bot 保留；再次“填充机器人”清空排除列表。
- 排除列表按座位升序且不重复；真人占用被排除座位期间该座计为 occupied，离座后恢复为空座。
- 清空座位会清除真人并关闭 implicit bot fill。
- Occupied count 只遍历真人与显式排除，不 materialize 全部 seat。
- 身份分配只随机选择两个不同 seat number，不枚举全部座位。

### 22.4 Lazy seat data source

```ts
interface RoomSeatDataSource {
  readonly seatCount: number;
  getSeat(seat: number): RoomSeatViewModel;
  getVersionKey(): string;
}
```

`RoomSeatBoard` 按 seat index lazy 生成 row。Adapter 不创建完整 `RoomSeatViewModel[]`。

Fib 上限为 20，adapter 仍通过同一个 lazy source contract 投影座位，不额外维护完整 view-model 数组。

### 22.5 Phase 与按钮

| Phase               | Host action（`hostManagement`）                                            | Player action（`bottomActions`，`participant`） | Spectator（`bottomActions`，`anyone`） | Seat change |
| ------------------- | -------------------------------------------------------------------------- | ----------------------------------------------- | -------------------------------------- | ----------- |
| `lobby`             | 配置、填 bot、清空座位、分配角色                                           | 入座、换座、离座（座位盘）；底部只有等待句      | 无                                     | 允许        |
| `preparing`         | 任务句「正在准备本轮词语」，「重新开始」作逃生键（红描边，菜单危险区也有） | 等待                                            | 等待                                   | 锁定        |
| `preparationFailed` | 重新准备、重新开始                                                         | 等待                                            | 等待                                   | 锁定        |
| `viewing`           | 开始游戏（全员查看后）、机器人标记已查看；菜单危险区「重新开始」           | 查看本人身份                                    | 查看题目                               | 锁定        |
| `ongoing`           | 公布答案、重新抽词、接管 bot；菜单危险区「重新开始」                       | 查看本人身份                                    | 查看题目                               | 锁定        |
| `ended`             | 重新开始                                                                   | 查看结果、本局复盘                              | 查看结果、本局复盘                     | 锁定        |

「重新开始」（`fibking.game.restart`）在大厅外任意阶段回到 lobby，保留座位和 used-word history，清除当前轮次与公开结果，让共享清空座位、移出玩家和房间设置能力恢复。引擎拒绝从 `ended` 直接分配角色；下一局从 lobby 重新「分配角色」。

「重新准备」与「重新抽词」都重新发送 `fibking.roles.assign`：前者用于准备失败，后者在 `ongoing` 作废当前词语和身份并重新抽取。

### 22.6 Bot takeover

- 只有 bot perspective 有意义的 phase 才显示 takeover。
- Host 长按 bot seat，通过共享 controller 接管。
- Identity display 使用 effective controlled seat。
- 如果 bot 是大聪明，它和真人大聪明一样看见词但看不见释义。
- 真人 seat 不能被接管。
- Release 后恢复 host 自己的 seat perspective。

## 23. 狼人杀 Module 边界

狼人杀移动到 `games/werewolf/`，但现有规则不能借目录迁移改变。

迁移要分开：

- Generic room execution 与狼人杀 handler。
- Common seat command 与狼人杀 seat-state adapter。
- 狼人杀 phase 与 shared room capability。
- 狼人杀 audio、role action、night progression、settlement 与 generic platform。

狼人杀专属内容包括：

- Board/template selection。
- Role registry 和 schema。
- Night-step plan 和 resolver。
- Audio orchestration。
- Role reveal 和 night review。
- Debug bot progression。
- Growth settlement policy。

移动文件不代表可以重命名 domain concept 或改变 transition。迁移前先用 characterization test 和 E2E 固定行为。

## 24. 模式选择、配置、房间和规则 Host

### 24.1 Mode picker

Home 的创建命令打开现有 centered modal。选项来自 `ClientGameModule.home.mode`，由
`createClientGameHome()` 穷尽聚合，包含 icon、游戏真名和简短类别。即使当前 catalog 只有一个游戏，也保留
显式选择；Home 不用“只有一个选项”作为默认进入狼人杀的理由。

Home 不再维护 `handlePickWerewolf`、`handlePickFib`。它只把所选 `gameType` 交给 generic create route。

随机角色、板子发布公告等 concrete game 内容也属于 `GameHomeContribution`：

```ts
interface GameHomeContribution {
  mode: GameModePresentation;
  spotlight: React.ComponentType | null;
  announcementTabs: readonly GameAnnouncementTabContribution[];
}
```

因此 `HomeScreen` 不 import role、template、game asset 或具体 game module。公告 modal 只渲染 catalog
提供的 tab content；tab key 使用 `<gameType>:<localId>`，重复注册立即 fail fast。

### 24.2 Generic host screens

Root navigation 使用稳定、游戏中性的 host route：

```ts
type RootStackParamList = {
  GameConfig: GameConfigRouteParams;
  GameGuide: GameGuideRouteParams;
  Room: { roomCode: string; entryReason?: 'created' };
};
```

每个游戏在自己的 `navigation/` 中声明一个 `GameNavigationDefinition`。客户端唯一的
`CLIENT_GAME_PLUGIN_CATALOG` 同时注册 module factory 和 navigation definition；它是唯一允许同时 import
多个具体游戏的客户端文件。每个游戏都有 `config` 与 `guide` 两个页面，每项只是 `{ parseParams }`；
`bindGameNavigation()` 在编译期要求两个 screen 都绑定。`null` screen、`never` route extension 和另一张
capability boolean 表都不存在。狼人杀笔记是房间内的对话框，不是页面，没有自己的 route。

`src/games/navigation.ts` 只从上述 plugin catalog 投影 route contract：`GameConfigRouteParams/
GameGuideRouteParams` 直接从已注册 definition 的 parser 返回类型推导，不再维护第二份
具体游戏清单。`GameHostRoutes.tsx` 从
`ClientGameCatalog` 读取同一个已绑定 capability 并先执行其 parser 再渲染；`AppNavigator` 的 deep-link parent
stack 也通过组合后的同一个 definition 解析。route 参数不合法时，外部 deep link
在进入 screen 前 fail fast，不 fallback 到狼人杀。`Room` 继续是唯一公开房间 URL，并由
`RoomResolverScreen` 读取权威 metadata 后选择 module。

Root stack 不注册 `BoardPicker`、`Config`、`GameRules`、`Encyclopedia` 或 `Notepad` 等狼人杀页面。狼人杀的
`BoardPicker -> Config -> Rules` 是 `WerewolfConfigFlowScreen` 内部 native stack；创建、编辑、板子提案三种
入口先由纯 `werewolfConfigFlow.ts` 严格解析，再映射到内部初始 route。`Config` 只负责板子（角色增减）并校验，
`Rules` 是创建 / 保存的最后一步，承载全部房规开关（首日警长竞选、女巫仅首夜可自救、黑死病模式）与提交；板子提案
模式没有房规，在 `Config` 直接提交。「女巫仅首夜可自救」默认关闭，关闭时全局不可自救。
首日警长竞选与女巫仅首夜可自救切换后立即写入本地偏好，作为下次新房默认；
黑死病模式每局单独选择。跨出 flow 的行为只有三个显式回调：

- 退出配置 flow。
- 返回权威 `Room` route。
- 用服务端确认的 room code 进入新房。

子页面的业务完成路径不通过 `as never`、root route 名或隐式 action bubbling 访问其他游戏/产品页面。新增游戏
只注册自己的 flow contribution 和 exhaustive route extension，不修改 `AppNavigator` 或 `HomeScreen`。

Canonical linking path 为：

```text
/game/:gameType/config/:mode/:roomCode?
/game/:gameType/guide/:roomCode?
/room/:roomCode
```

`gameType` 与 room code 在外部输入边界解析；config `mode` 由对应游戏 flow 解析，避免 generic navigator
枚举 `nominate` 等游戏专属意图。旧 `/config`、`/board-picker`、`/encyclopedia`、`/notepad/*` 不保留 alias。

### 24.3 Screen folder 一致性

每个游戏采用相同内部结构：

```text
games/<game>/
├── components/
├── home/
├── navigation/
├── screens/
├── room/
├── runtime/
├── services/
├── module.ts
└── __tests__/
```

允许游戏有特殊 screen，但必须留在 game slice，并通过 client module 注册。

## 25. 新增游戏接入清单

画画接龙已是现有游戏，其玩法、计时、媒体契约见[画画接龙设计](./pictionary-game-design.md)。
后续游戏沿用以下清单，不把每个游戏当作重新设计房间 UI 的机会。

新增游戏需要：

1. 把 ID 加入 `GAME_TYPES`，并用一条插 `game_types` 查表的 D1 迁移注册（`pnpm new-game` 先按现有迁移重放出的实际 schema 检查再生成，不重建任何表，产物须对照当前 schema 审过再提交）；有词库的游戏没有代码里的分类目录，分类是 D1 数据：`--word-category` 只作为起始分类行，`word_games`/`word_categories` 行不在注册迁移里，而是接入供词时与 `GAME_WORD_GAMES` 条目同一次改动、随供词迁移落地；之后的分类都在管理后台维护。迁移规则见 `packages/api-worker/AGENTS.md`。
2. 实现纯 game-engine module。
3. 为 state、command、event、normalize、lifecycle 添加 engine test。
4. 实现一个 Worker module，包含 create/command schema 和 effect。
5. 加入穷尽式 Worker catalog。
6. 实现一个 client game module、Home contribution、room adapter 和玩法 screen；lobby config 通过引擎 `<GAME>_CONFIG_SCHEMA` + `defineClientGameModule({ config: (define) => define({...}) })` 声明，不写 config 页面（狼人杀的角色选择 flow 是唯一例外）。本局复盘必填：`review/to<Game>ReviewDocument.ts`（`state → RoomReviewDocument` 纯函数）+ `review/<game>Review.ts`（`RoomReviewContribution`），经 `defineClientGameModule({ review })` 声明、房间屏 `useRoomReview` 接入；不写复盘 JSX、不自建导出或分享链路（[跨游戏本局复盘与图片分享设计](game-review-share-design.md)）。
7. 加入穷尽式 client catalog。
8. 添加 create、join、deep link、room shell 和主玩法测试。
9. 按 [跨游戏 UI 契约](room-shell-contract.md) 列出 config、guide、房间各阶段及关联弹窗的组件归属和状态矩阵；以狼人杀为视觉基准。
10. 优先复用完整设置控件、房间摘要、详情容器和共享房间模型；游戏专属工作区仍需对齐工具栏、状态和操作层级。差异必须由功能需要解释，不能仅因文件属于游戏目录而另建样式体系。
11. 完成契约中的定向验证和集中页面验收，分别记录已通过与未执行项；只有导入共享组件或通过单测不能声明 UI 已统一。
12. 有持久化结构变更时提供必要迁移并保留既有房间业务数据；仅支持当前客户端不等于允许发布后旧房间无法进入。
13. 批准奖励策略、经验与每日目标（每局卡包数是全平台统一的 `GAME_NORMAL_PACKS`），明确结算单位和真人门槛；游客计人数但不领奖，机器人不计人数，作者过滤在人数判断之后执行。
14. 批准并实现本游戏战绩口径：事实来源与归属、单位及分母、时间精度、历史缺口、迁移和可见时间。生成器默认提供正常终局的累计局数，不推算胜率、得分或历史；新增指标或仅保留局数都须明确批准。
15. 战绩通过游戏 public DTO/parser、累计表及原子奖励结算、公共查询、设置 `AccountStats` 和房间资料卡接通；验证严格旧新 payload、重放/回滚/级联、加载/失败/空值、既有缓存失效及实测 D1 读写预算。统计失败不得改变既有物品解锁或装备权限。

接入文档应记录：现有共享组件选择、确需新增的能力、各游戏阶段的可见信息和操作、验证命令及结果。
通用 UI 规则只维护在 [room-shell-contract.md](room-shell-contract.md) 与 [DESIGN.md](DESIGN.md)；
游戏设计文档引用它们，不复制一套容易过期的尺寸表或控件 API。

新增游戏不应修改：

- `GameRoom.ts`
- `actionPipeline.ts`
- `RoomShell.tsx`
- Shared room controllers
- `HomeScreen.tsx`
- `AppNavigator.tsx` 与 `GameHostRoutes.tsx`
- 已有游戏 module

如果确实要改其中一个文件，必须先说明缺少的能力为什么是多个游戏真正共用的能力，不能加入按游戏名判断的条件分支。

## 26. Error handling 与 fail-fast

### 26.1 Boundary 分类

| Failure                          | 处理                                              |
| -------------------------------- | ------------------------------------------------- |
| HTTP JSON 或 command schema 非法 | 400 + 稳定 reason                                 |
| 未认证 command                   | 401                                               |
| 预期权限/phase 拒绝              | 403/409 + 稳定 reason + 中文 UI feedback          |
| Create 输入的 game type 未知     | 400                                               |
| Persisted game type 未知         | Throw + log + Sentry + room integrity response    |
| State game type 不一致           | Throw + log + Sentry                              |
| State shape 不匹配               | Throw + log + Sentry                              |
| Effect provider 不可用           | 保存 outbox retry；必要时 UI 显示 preparing/retry |
| Realtime game type 不一致        | 断开 session 并显示完整性错误                     |

### 26.2 禁止 fallback

- Unknown game type 不变成狼人杀。
- Missing config 不变成默认 config。
- Missing required state 不变成空 object/array。
- Unsupported command 不返回 generic success。
- LLM parse failure 不接受 malformed content。
- Seat action 失败不关闭 modal 假装成功。
- Test helper 不关闭 unexpected alert 以便下一次 click。

## 27. Observability

每条 room log 在可用时包含：

- `roomCode`
- `gameType`
- `revision`
- `commandId`
- `commandType`
- `actorUserId`
- `effectId`
- `roundId`

不记录隐藏身份、词语释义、认证 token 或完整 state snapshot。

Metrics 区分：

- 按 game/type 分类的 command accepted/rejected/error。
- DO initialization conflict。
- State normalization failure。
- Outbox retry 和 exhausted effect。
- WebSocket reconnect 和 snapshot mismatch。
- 瞎掰王 word provider source 和失败类别。
- 按 status 分类的 room creation saga age。

## 28. 测试策略

### 28.1 Architecture contract tests

以下情况必须让静态 contract test 失败：

- Platform import game module。
- 一个 game import 另一个 game。
- Shared room UI import 狼人杀或瞎掰王类型。
- 合法 `GameType` 在任一 catalog 漏注册。
- Home 或 generic host 按 literal game name 分支。
- 迁移完成后仍存在旧 context、route、export 或 compatibility adapter。
- `unknown` 出现在允许列表之外的 parse/serialization boundary。
- Capability 定义后没有 production consumer。

### 28.2 Engine tests

每个游戏覆盖：

- Initial state construction。
- 每个 command 的 accepted/rejected phase。
- Actor/host authorization。
- Reducer/event completeness。
- Normalize corruption failure。
- Lifecycle derivation。
- Common seat command behavior。
- 随机分配使用可注入 deterministic RNG。

瞎掰王额外覆盖：

- 最少 4、默认 8、最多 20；20 接受而 21 拒绝。
- 20 人 initial state 大小保持 bounded。
- 不存在 N 大小的 empty-seat、bot、role structure。
- 恰好一个 guesser 和一个 honest seat。
- 大聪明 word visibility。
- 高位真人占座时 config shrink 失败。
- 真人替换 implicit bot。
- Start、provider complete、reveal、restart。
- Stale/duplicate `roundId` 拒绝。

### 28.3 Worker/DO tests

- Unknown game type 在 initialization write 前失败。
- Worker create/update config schema 由 `configSchemaToZod(<GAME>_CONFIG_SCHEMA)` 生成，与 engine `isValid<Game>Config` 同源。
- Initialization 按 `creationId` idempotent。
- 使用不同 metadata 重复初始化失败。
- State/game-type mismatch fail fast。
- Command schema 按 persisted game type 选择。
- Duplicate `commandId` 只产生一个 revision。
- Rejection 不写入、不广播。
- Accepted command 先 persist 后 broadcast。
- Effect failure 不改变 command result。
- Alarm 可恢复瞎掰王 word generation 和狼人杀 settlement。
- Create/delete saga reconciliation。

### 28.4 Shared UI tests

- Werewolf 和 Fib adapter 使用相同 shell geometry。
- Header item 按 capability 显示。
- 入座/换座/离座 confirmation。
- Direct kick 不出现 confirmation modal。
- Locked phase 没有 seat operation。
- Profile action 按 target 控制。
- Bot takeover 和 release。
- Shared QR/copy。
- Rules entry layout。
- 每个 phase 的 bottom action matrix。
- Lazy seat source 只请求 rendered index。

### 28.5 E2E gates

狼人杀现有 E2E 是迁移 gate。加入 Fib 前必须保持全绿。

Fib E2E 包含：

- Mode modal -> config -> room。
- 4 个真人 join 并入座。
- Host 填满剩余 bot。
- Host 手动接管相关 bot 身份。
- Start round，并模拟 provider retry 恢复。
- 大聪明看见词但看不见释义。
- 老实人看见词和释义。
- 瞎掰王看见词但看不见释义。
- Reveal、restart 保留座位。
- 输入 room code 按 game type 路由。
- Cold deep link 通过单一 room URL resolve。
- Config UI 没有人为最大值。

修改 E2E helper 必须说明产品 contract 为什么变化。禁止添加 generic retry、unexpected alert dismissal、forced click 或 locator broadening 来隐藏 `main` 不存在的 regression。

### 28.6 验证命令

每个实现阶段按[根指令](../AGENTS.md#verify-and-report)执行范围检查。PR 与 main 的 `ci-gate` 汇总完整静态、单元、集成、功能和视觉检查；定向测试不能替代完整门禁。
