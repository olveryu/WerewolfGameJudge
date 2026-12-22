# 猜猜我是谁（forehead）接入报告

> 由 `corepack pnpm new-game forehead --feature identity=none --feature night=none --feature guidedNarration=none --feature stageDeadline=none --feature wordSupply=none --feature bots=enabled --feature stats=enabled --feature rewards=flat` 生成骨架，随后按[任务书](docs/forehead-guess-game-design.md)与[技术设计](docs/forehead-guess-technical-design.md)完成实现。规则以两份文档为准，本报告只记录状态与证据。

## 用户要求的两处规则改动

首版完成后，用户要求改动两处玩法。两份设计文档、实现和测试都已按新规则更新，下文各表说的都是改动后的代码。

1. **开局选词库**　房主点「开始游戏」弹出「选词库」，勾一个或几个，牌混在一起发。勾选与开局是同一条命令 `forehead.game.begin`，所选词库成为房间设置，下一局沿用。建房和房间设置里也是同样的多选方格。
2. **轮到就算已问**　每个回合一开始，行动席自动加 1 💩，没有「我要问」。玩家只选「猜一个」或「本轮不猜」。由此猜中的最低总数是 1，被房主跳过的回合也计 1。

合并主仓库之后又加了一处改动（2026-12-22）：

3. **猜中后保留候选牌**　猜中的人继续看到自己原来的候选牌，牌阵只读，保留猜错和手动排除的标记，猜中的那张标「猜中」。为此，已猜中一席的投影多了 `candidateIds` 与 `wrongIds`，内容和顺序与猜中前相同；房主代控的测试席仍用 25 张的保护面板。

改动前在本地建的房间保存的是旧结构，需要重新建房。游戏没有上线，没有别的旧数据。

## 九步状态

| 步骤         | 状态                                                                                 | 尚需的证据或操作                             |
| ------------ | ------------------------------------------------------------------------------------ | -------------------------------------------- |
| 1 设计       | 任务书与技术设计已定稿；[11 项索引](docs/forehead-game-design.md)指向对应章节        | 无                                           |
| 2 玩法       | 引擎、投影、Worker、网页全部接通，无 `TODO(gameplay)`                                | 真机检查，见「未验证」                       |
| 3 复盘       | 终局事实、名次、每席身份与代价由共享块表达                                           | 复盘图片的实际观感未看                       |
| 4 奖励与战绩 | 5 XP 加 1 个普通卡包，当天第 5 局合格局加 1 个金卡包；四项累计指标按技术设计第 7 节  | 无                                           |
| 5 迁移       | `0109_forehead.sql` 只登记 `game_types` 一行并新建一张累计表；全迁移链在本地重放通过 | 未执行远端迁移                               |
| 6 E2E        | 只留场景清单模板 `e2e/specs/forehead.spec.ts.tmpl`，不进 CI                          | 启用需要用户批准                             |
| 7 词库       | 不适用（`wordSupply=none`）；108 张词卡静态内置                                      | 图词审校，见「未验证」                       |
| 8 验证       | 见下方验收矩阵与检查记录                                                             | 完整 CI 以 PR 结果为准                       |
| 9 上线       | 已注册，`isProduction: false`，生产首页不展示                                        | 上线另行批准，同时改注册表与首页过滤契约两处 |

## 生成摘要

| 项                     | 值                                                                                                                                           |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 游戏 ID / 特征         | `forehead` / identity=none、night=none、guidedNarration=none、stageDeadline=none、wordSupply=none、bots=enabled、stats=enabled、rewards=flat |
| 生产态 / 首页可见      | 否 / 否（注册但隐藏）                                                                                                                        |
| 布局 / 展示            | 大厅座位盘、开局后工作区；猜猜我是谁 / 看别人的牌，问出自己是谁                                                                              |
| 奖励（已按任务书确认） | 5 XP · 每局普通卡包（`GAME_NORMAL_PACKS`） · 每日目标 5                                                                                      |
| 战绩                   | 自然终局且本人至少有一次有效猜测才计入；猜中、获胜、提问、猜错四项累计；不回填历史                                                           |

### 由特征推导的能力

| 开关                 | 声明 |
| -------------------- | ---- |
| `nightPhase`         | 关   |
| `botsAndTakeover`    | 开   |
| `identityViewing`    | 关   |
| `revealAnimation`    | 关   |
| `stageDeadline`      | 关   |
| `audioOrchestration` | 关   |
| `wordLibrary`        | 关   |
| `gallery`            | 关   |
| `hostConfig`         | 开   |
| `botBulkViewing`     | 关   |

已声明 `bots=enabled`：机器人座位与主持人接管已接通；身份游戏自动启用身份查看与机器人身份处理。夜晚自动启用夜晚阶段与音频编排，其他引导播报启用音频编排但不虚构夜晚阶段。生成器要求对应行为用例，能力与接线由 `capabilities.contract.test.ts` 验证。

### 必需行为测试（预检）

生成前会核对下列测试文件和用例标题；删掉某项而未替换为等价覆盖时，生成会在写文件前失败。

| 测试文件                                                                        | 必需用例                                                                                                                                       |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/game-engine/src/games/forehead/__tests__/engine.test.ts`              | `resets to preparation only for the host and the intended game and phase`<br>`returns an ended game to preparation without another settlement` |
| `packages/api-worker/src/games/forehead/__tests__/schemas.test.ts`              | `rejects stale restart command forms and invalid restart payloads`                                                                             |
| `packages/web/src/games/forehead/room/__tests__/foreheadGuidanceMatrix.test.ts` | `marks the lobby host task as pending even when seats are missing`<br>`submits in-game restart only after confirmation`                        |
| `packages/web/src/games/forehead/room/__tests__/foreheadGuidanceMatrix.test.ts` | `offers fill-bots only for an open lobby and runs each setup action through its capability`                                                    |

### 与骨架的差异

- 骨架的 `domain/rules.ts`、`assets/roleAvatars.ts`、`ForeheadRoomScreen.css` 未使用，已删除；规则拆到 `domain/{cards,progress,deal,turn,result,panel,completion,visibility}.ts`，视图协议拆到 `state/{schemas,view}.ts`。
- 骨架默认让客户端读完整状态。本游戏改为 `perViewer` 投影，网页与预览只接触 `ForeheadView`，权威状态类型不进入网页生产代码。
- 注册点与迁移清单按脚手架写入，之后没有再运行生成器。

## 共享层改动

这些改动影响所有游戏，默认行为不变；没有为单局新增通用框架。

| 改动                 | 位置                                                                                                     | 说明                                                                                                                                              | 测试                                                                                                            |
| -------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 重复命令的应答       | `packages/api-worker/src/platform/commands/CommandPipeline.ts`                                           | 游戏可声明 `replaysCurrentState`：命令被重放时 decision 与 outcome 不变，快照改用房间当前状态。只有本游戏声明，其他游戏按主仓库约定返回原版本回执 | Worker `room.test.ts`「takes a removed player’s cards away on the broadcast, the reconnect and an old receipt」 |
| 跳过回合的菜单语义   | `model/RoomAction.ts`、`model/hostManagementActions.ts`                                                  | `stageMenuRole` 增加 `skipTurn` 与 `buildSkipTurnAction`                                                                                          | `hostManagementActions.test.ts`                                                                                 |
| 有主体的确认框       | `confirm.ts`、`hooks/useScopedConfirm.ts`、`RoomMenuSheet.tsx`                                           | 确认框声明 `subject`，主体变化或消失时自动撤回；没有 `subject` 的确认不变                                                                         | `confirm.test.ts`、`useScopedConfirm.test.ts`                                                                   |
| 局中移出玩家         | `controllers/useRoomProfileController.ts` 等                                                             | 游戏可提供 `RoomSeatRemoval`（后果文案、主体、命令）；不提供时仍只有大厅能踢人                                                                    | `useRoomProfileController.test.ts`、`RoomCapabilities.test.ts`                                                  |
| 名单里的资料入口     | `RoomStageHud.tsx`、`RoomShell.tsx`                                                                      | 内容声明 `onOpenRosterProfile` 时，名单行多一个「资料」按钮                                                                                       | `RoomStageHud.test.tsx`                                                                                         |
| 接管机器人的失效时机 | `controllers/useBotTakeover.ts`                                                                          | 被接管的机器人离座或房主变更时，同一次渲染就不再按该席显示；原来要等渲染提交后才释放，页面会先报错。这是原有缺陷，涉及所有可接管的游戏            | `useBotTakeover.test.ts`、`ForeheadRoomScreen.test.tsx`「of the test seat the host controls」                   |
| 名单弹层的收起过程   | `components/RoomStageHud.tsx`                                                                            | 名单收起的动画期间改读当前名单，行动席在这 0.1 秒内被清空时页面不再报错；下一阶段没有名单时沿用最后一份，照常播完收起动画                         | `RoomStageHud.test.tsx`「survives the acting seat being emptied…」「plays the open roster’s exit…」             |
| 草稿损坏的告知       | `services/infra/discardableEntry.ts`、`services/scopedDraftStore.ts`、`hooks/useScopedDraft.ts`          | 丢弃损坏条目时返回是否真的丢了内容，调用方可选传 `onDiscarded` 提示用户；不传的游戏行为不变                                                       | `useScopedDraft.test.ts`                                                                                        |
| 设置保存的作用域     | `config/GameConfigScreenDefinition.ts`                                                                   | `buildUpdateCommand` 多收到当前房间状态，便于命令携带局号                                                                                         | `foreheadConfig.test.tsx`                                                                                       |
| 多选设置字段         | `game-engine/src/platform/config/configSchema.ts`、`config/GameConfigForm.tsx`、`gameConfigFormModel.ts` | 新字段种类 `choiceSet`：一个或几个选项，不为空、不重复、按选项顺序存放；游戏可用 `optionPictures` 提供方格图片                                    | `configSchema.test.ts`、`configSchemaZod.test.ts`、`gameConfigFormModel.test.ts`、`foreheadConfig.test.tsx`     |
| 多选方格             | `components/OptionTiles.tsx`                                                                             | 每格是一个原生勾选框的标签，整格可点                                                                                                              | `OptionTiles.test.tsx`                                                                                          |
| 开始键可先打开选择   | `model/hostManagementActions.ts`                                                                         | `buildStartGameAction` 除直接提交外，也可打开一个选择；键名和位置不变                                                                             | `hostManagementActions.test.ts`                                                                                 |
| 禁用时的对勾         | `components/Checkbox.css`                                                                                | 已勾选的勾选框被禁用时，对勾改用灰色，原来是白勾配浅底，看不清                                                                                    | UI 图鉴截图 `gallery-check-radio.png`                                                                           |
| 名次行的标签         | `components/RoomRanking.tsx`、`RoomRanking.css`                                                          | 名字、标签、「你」固定在一行，只有名字会缩略；原来长名字加「已退出」会折成三行                                                                    | 浏览器里看过；没有新增用例                                                                                      |

契约文档已同步：`docs/room-shell-contract.md`、`docs/game-config-schema-design.md`、`docs/DESIGN.md`、`docs/room-stage-layout-design.md`、`docs/multigame-platform-design.md`。

## 合并主仓库（2026-12-21）

合并了 `upstream/main` 到 `0d423327d`，手工处理五处冲突：

- `CommandPipeline.ts`、`EffectOutbox.ts`：以主仓库的事务与入座去重为准，「重放时按当前状态返回」改为由游戏声明 `replaysCurrentState`，只有本游戏使用；「画里有话」等游戏按主仓库约定返回原版本回执。
- `confirm.ts`：用主仓库的 `onShown`，`useScopedConfirm` 改为据此撤回确认框。
- `RoomStageHud.tsx`、`phaseDeadlineVariants.contract.test.ts`：两边都保留。

随接口更新：去掉首页副标题与标题长按，模块改用 `home`，设置页改用 `gameConfigFrame`。主仓库的游戏选择页要求每个游戏有桌游盒图，本游戏的盒图由 `scripts/game-box/compose_forehead.py` 用卡牌插画合成，不是图像生成；本游戏尚未上架，正式上架前可以重出。

2026-12-22 又合并了 `f6a4fc8ba`（#711），没有冲突。

两次合并和审查修复之后的检查：引擎 3001 项、Worker 1332 项、网页 7171 项、根目录契约 4700 项通过；类型检查、样式检查、`knip` 通过。第一次合并后，竖屏 390×844、横屏 844×390 与 320×568 在浏览器里各看过一局进行中的页面。

合并后由两个没有参与实现的代理按 `engineering-audit` 只读审查，修复再由第三个代理复查。发现并处理：重放应答影响了其他 `perViewer` 游戏（由 Worker 整包测试发现）；换到没有名单的阶段时名单没有收起动画；勾选框截图基准过期，已用固定镜像重新生成 11 张，差异只有禁用勾选框的对勾颜色。

「猜中后保留候选牌」之后重跑：引擎 3002 项、Worker 1332 项、网页 7172 项、根目录契约 4700 项通过；类型检查、ESLint、样式检查、`knip` 通过。离线预览里看过 390×844、320×568 与 844×390 的猜中页面，没有横向溢出。另一个只读代理重新审查了这次改动，用 400 局随机对局核对投影，没有发现泄露或解析失败。保留两处小项：本机标记损坏时，已猜中的人也会看到「请重新排除」的提示；「房主代控的测试席猜中后」的网页画面没有提交用例，只由审查代理临时验证过。

## 素材

词卡图是 108 张插画，来源为 OpenAI ImageGen，格式为 320×320 WebP，由 PNG 原图直接压缩，共约 1.5 MB。计数图来自 Microsoft Fluent UI Emoji，提交 `1ffb34c752ecf5d402f04cfb4b392c77f57c54bc`，MIT 许可，内容未改。计数图的许可证与上游路径，以及每张图的来源与 SHA-256，记录在 `packages/web/src/games/forehead/assets/`。`cardArt.test.ts` 逐张核对摘要，并确认没有多余或缺失的文件。图片是本地静态资源，按整个主题一次加载，加载顺序与答案无关。

## 验收矩阵

测试文件缩写：**引擎** `packages/game-engine/src/games/forehead/__tests__/`，**Worker** `packages/api-worker/src/games/forehead/__tests__/`，**网页** `packages/web/src/games/forehead/`，**账号** `packages/api-worker/src/features/account/__tests__/`。「平台」表示由既有共享测试覆盖，没有为本游戏另写。

| 编号 | 证据                                                                                                                                                                                                                                                                                                                                                                                     | 未覆盖                                                                                                                                    |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| A1   | 引擎 `engine.test.ts`「Forehead lobby」全组；Worker `schemas.test.ts`「accepts two to eight seats and one or several of the three packs」；网页 `ForeheadRoomScreen.test.tsx`「lobby」（含开局选词库、一个都没勾、有人离座、断线、发送失败）、`foreheadConfig.test.tsx`；`homeProductionFilter.contract`                                                                                 | 游客房主走平台通用建房鉴权，没有单独用例                                                                                                  |
| B1   | 引擎 `deal.test.ts`「gives any table 24 cards a seat, distinct answers and exactly 23 shared cards」「spreads the first seat and the answer position over every value」「deals from the chosen packs and only once per game」，`engine.test.ts`「deals from the packs the host picks at the start and keeps them as the room’s choice」                                                  | 无                                                                                                                                        |
| B2   | 引擎 `deal.test.ts`「refuses a pack that is empty…」、`stateParsing.test.ts` 全文件                                                                                                                                                                                                                                                                                                      | 无                                                                                                                                        |
| B3   | 网页 `ForeheadStage.test.tsx`「local marks」「personal tools」「a controlled test seat」（含代控往返后标记恢复）「sends a guess only after the named confirmation, once」                                                                                                                                                                                                                | 标记按设计只存本机，换设备不带过去                                                                                                        |
| B4   | 缺图降级与读屏静默：网页 `ForeheadCardArt.test.tsx`；读屏名称与两处跳转：`ForeheadStage.test.tsx`；尺寸、单一滚动区只在 CSS 与组件结构里实现                                                                                                                                                                                                                                             | **未验收**：六类真实屏幕、大字体、横屏、微信安全区、长昵称排布                                                                            |
| C1   | 引擎 `engine.test.ts`「Forehead turn costs」；网页 `ForeheadStage.test.tsx`「my turn」（含回合开始自动 +1、连点两下不会多传一圈）                                                                                                                                                                                                                                                        | 无                                                                                                                                        |
| C2   | 引擎 `engine.test.ts`「Forehead turn ring」                                                                                                                                                                                                                                                                                                                                              | 无                                                                                                                                        |
| C3   | 引擎「Forehead turn ownership and races」（不猜与跳过、猜与跳过、猜与移出都验证两种到达顺序）；Worker `room.test.ts`「ends one turn for two devices pressing at once and rejects the late command」；网页「holds the pick, its cards and every key until a slow answer arrives」「withdraws the skip question when that turn ends first」「drops an unsent pick when the turn moves on」 | 真实弱网时序未验证                                                                                                                        |
| D1   | 引擎「Forehead surrender and removal」「freezes the result: a later removal only clears the seat」；Worker 移出用例；网页「removes a seated player from the roster…」「takes the removal question back once its consequence is no longer true」「keeps a removed solver in the ranking…」                                                                                                | 无                                                                                                                                        |
| D2   | 引擎「gives the last guessing seat a new turn every time…」「returns to the lobby without a result when everyone left unsolved」；Worker「keeps the turn, the seat and the cards of an acting player whose connection breaks」；网页「surrenders only after the question that says what it costs」                                                                                       | 房间过期走平台既有机制，没有单独用例                                                                                                      |
| E1   | 引擎「Forehead result」全组；网页 `ForeheadRoomScreen.test.tsx`「results」（含终局后不再提供接管）、`foreheadReview.test.ts`                                                                                                                                                                                                                                                             | 复盘图片观感未看                                                                                                                          |
| F1   | 引擎「Forehead settlement facts」；Worker `publicUserStats.test.ts`「writes the whole table into history and counts only registered players who guessed」                                                                                                                                                                                                                                | 无                                                                                                                                        |
| F2   | 引擎「counts a seat the host removed after its guess, wrong or right」；同 F1；游客转正不追补：账号 `matchSettlement.test.ts`「does not backfill a guest who registered between completion and delivery」（平台）                                                                                                                                                                        | 无                                                                                                                                        |
| F3   | Worker `publicUserStats.test.ts`「settles one game once, refuses changed facts…」「adds the golden pack at the fifth game of a UTC+8 day only」「rolls back reward and stats together…」；延迟送达：账号 `settleGameRewards.test.ts`（平台）                                                                                                                                             | 无                                                                                                                                        |
| F4   | Worker「adds both accounts’ totals when they merge」；网页 `ForeheadStatsPanel.test.tsx`、`ForeheadRoomScreen.test.tsx`「says the record is catching up…」；分页与可见性：账号 `matchHistoryReads.test.ts`（平台）                                                                                                                                                                       | 第 15/16 局分页没有用本游戏数据重复验证；「战绩同步中」只在终局页看本人资料卡时提示，看其他玩家或房主重开后不提示；真实的延迟入库没有演练 |
| G1   | 引擎 `visibility.test.ts`「Forehead human views」（含交换答案测试）；Worker `room.test.ts`「sends each account its own view on the receipt, the first sync, broadcasts and replays」                                                                                                                                                                                                     | 无                                                                                                                                        |
| G2   | 引擎 `visibility.test.ts`「Forehead test seats」；Worker「shields the playing host’s own card in every test seat they control」；网页「shows 25 cards that include the host card…」「gives up control…」两条                                                                                                                                                                             | 无                                                                                                                                        |
| G3   | 根目录契约（架构、D1、素材归属、图片加载、E2E 覆盖）、各注册契约、`knip`、构建与包体                                                                                                                                                                                                                                                                                                     | 无                                                                                                                                        |

## 检查记录

以下都在两处规则改动和第三轮审查修复之后的代码上运行，本机执行，不是 CI 结果；都是合并主仓库之前的数字，合并后的结果见「合并主仓库」。

| 检查                                                   | 结果                                                                                               |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| 类型检查（引擎、Worker 及其测试、网页、E2E、根目录）   | 通过                                                                                               |
| 引擎整包测试                                           | 164 个文件，3012 项通过，1 项跳过                                                                  |
| Worker 整包测试                                        | 139 个文件，1268 项通过，1 项跳过（见下方 `.env.local` 说明）                                      |
| 网页整包测试（含其他游戏、路由、共享组件）             | 603 个文件，7007 项；7006 项一次通过，1 项高负载下超时，单独重跑三次都通过                         |
| 根目录契约                                             | 4644 项通过                                                                                        |
| ESLint（改动文件，零告警）、样式检查、`knip`、Prettier | 通过                                                                                               |
| `catalogue:check`、`check-new-game.sh`                 | 通过                                                                                               |
| `validate:agents`                                      | **未通过**：工作区里有未跟踪的 `.claude/launch.json`，不属于本次改动，没有删除；除此之外没有失败项 |
| 引擎与网页构建                                         | 通过；首页 1851.4 KiB，预算 3072 KiB（gzip）                                                       |

整包测试把单项超时放宽到 60 秒，因为本机同时有其他程序占用。超时的那一项是聚会工具离线预览的「重试进入」，它的等待上限是 1 秒，与本游戏无关。

`packages/api-worker/.env.local` 会盖过测试用的配置，直接跑 Worker 测试时，AI 助手、每日卡包等与本游戏无关的用例会因登录校验失败。上面的结果是用 Wrangler 自带开关 `CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV=false` 不加载该文件得到的，文件本身没有读取、修改或删除。

根目录的 `scripts/` 测试没有计入，因为其中一项会启动真实的本地开发脚本并写出 `packages/api-worker/.env.local`。

破坏性检查做过三次，共故意改坏三十六处。前两次二十处在首版上进行，针对投影、代控屏蔽、移出撤权、重开权限、发牌随机源、重放应答、接管失效、发送中取消、过期确认框，以及第二轮审查的修复。第三次十六处针对两处规则改动：漏记、记错人、重复记 💩，忽略所选词库、只发第一包、不保存选择、接受无效选择，结果只记一个词库，连点多传一圈，选词库面板发错选择、缺人或断线也能开局、重开后自动弹出、丢失图片和张数，方格顺序错误，设置页丢图片。每处都有对应用例失败，随后代码逐字节还原。

## 实际试玩（2026-12-21）

经用户同意，在本地 Worker 与网页上用内置浏览器（390×844）实际玩了多局，只用本地数据。

- 走过的流程：设置、建房、入座、选词库、排除与刷新保留、猜错、连点不猜、房主跳过、移出玩家、猜中、名次、复盘、再来一局、改人数、机器人补位与代控、认输、局中重开、旁观、玩法页、无人猜中提示。
- 320×640、720×820 与横屏 844×390 各看过一遍，没有发现溢出或裁切。
- 用脚本随机跑了 60 局（2212 条命令，其中 172 次三方同时提交），没有异常；战绩与经验对得上本地数据库。
- 发现并修复四处问题：名次行折行（见上文共享层表格）；四字词被排除后斜线压住末字（`ForeheadStage.css`，词名现在压在斜线上面）；两条命令同时到达时后一条报错；入座后立刻换座报错。后两处主仓库在 PR 685 里已独立修复，合并时采用了主仓库的实现和用例。

试玩后、合并前的检查：Worker 整包 139 个文件，1270 项通过，1 项跳过；网页的房间、全部游戏、共享组件与契约用例 447 个文件，4621 项通过；根目录契约 4644 项通过；类型检查、ESLint、样式检查、`knip`、Prettier 通过。

## 未验证

下面各项不能写成已验收：

1. 真实手机、大字号、折叠屏和微信内置浏览器的排布与触控（小屏与横屏只在桌面浏览器里模拟过）。
2. 108 张图在小尺寸下的辨识度，以及职业词是否容易混淆、同义词与文化适配。文件存在且摘要一致，不等于图词审校通过。
3. 多台真实设备同房游玩、弱网与切后台。
4. 「选词库」面板、多选方格和两键底栏在手机上的点按手感；画面已在浏览器里看过。
5. E2E 未编写，等待批准。
6. 未部署，未执行远端迁移，未改生产开关。

## 独立审查

### 第一轮

由一个没有参与实现的只读代理审查，重点是私牌泄露、并发与房主权限。投影、回执、广播和日志里没有发现泄露。

| 级别       | 发现                                                               | 处理                                                                              |
| ---------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| 高         | 房主正在代控的测试席被移出时，房间页面崩溃                         | 已修，改在共享的 `useBotTakeover`；进行中与结果页都有用例                         |
| 中         | 猜测发送途中仍能按「取消」，切到后台也会丢掉选择，看起来像没有发出 | 已修，发送期间冻结取消键并保留选择                                                |
| 低到中     | 发牌用 32 位种子，玩家可由自己看到的牌离线反推本人身份             | 已修，改用平台安全随机源 `secureRng`（技术设计 5.2 允许）                         |
| 低         | 移出确认框打开时该玩家猜中，后果文案会过期                         | 已修，后果变化时自动撤回确认框                                                    |
| 低         | 缺「仅房主可重开」的用例                                           | 已补引擎与 Worker 用例                                                            |
| 低         | 猜测用例没有覆盖发送途中的重复点按                                 | 已补                                                                              |
| 低，未确认 | 开局页底部按键没有避让手机底部安全区                               | 已在本游戏样式里避让；共享的 `RoomTaskFrame` 没有改，其他游戏是否受影响需真机确认 |

### 第二轮

第一轮修复之后，由四个代理分别从规则与验收、隐私与 Worker、网页、共享层审查最终代码，每条发现再由另一个代理尝试推翻。没有发现玩法规则偏差，也没有发现新的私牌泄露。确认的问题如下，另有报告占位符与格式问题，都已处理。

| 级别 | 发现                                                                           | 处理                                                     |
| ---- | ------------------------------------------------------------------------------ | -------------------------------------------------------- |
| 中   | 技术设计 7.2 要求的「战绩同步中」没有实现，刚打完第一局会显示「暂无战绩」      | 已做。用本人历史里是否已有本局判断是否入库，不在本机加数 |
| 低   | 名单收起的 0.1 秒动画里行动席被移出，房间页面崩溃                              | 已修，改在共享的 `RoomStageHud`                          |
| 低   | 终局后仍能接管已认输的测试席                                                   | 已修，终局名单不再提供接管                               |
| 低   | 猜测发送途中切到后台、随后发送失败，回来时选择仍在                             | 已修，离开过应用的失败猜测会清掉选择                     |
| 低   | 本机标记损坏时被静默清空                                                       | 已修，提示标记可能丢失                                   |
| 低   | 已猜中和旁观页面没有底部按键，列表末尾没有避让安全区                           | 已修，仍需真机确认                                       |
| 低   | 四处验收证据不足：猜后被移出的结算、代控往返的标记、先跳过后猜、断线不影响牌局 | 已补用例，原有行为都正确                                 |

### 第三轮

两处规则改动之后，由四个代理分别从引擎与 Worker、网页、测试、文档审查，每组发现再由另一个代理尝试推翻。没有发现规则错误或私牌泄露。确认的问题都已处理：

| 级别 | 发现                                                                                           | 处理                                             |
| ---- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| 中   | 大厅「词库」一行的文字太长，按样式计算在手机宽度会把「词库」挤成上下两行                       | 已修，只写「共 72 张」，词库名称由旁边的图卡显示 |
| 低   | 开局提交途中，已勾选的对勾是白色配浅底，看不清                                                 | 已修，改在共享的 `Checkbox.css`                  |
| 低   | 奖励说明写成所有猜过牌的玩家都有，游客其实没有                                                 | 已修，写明注册玩家                               |
| 低   | 工具面板写「不扣 💩」，应为「不加」                                                            | 已修                                             |
| 低   | 没有用例打完一局多词库的牌；选词库面板的图片和张数没有断言；一条连点用例依赖真实时间           | 已补用例，连点用例改用可控时钟                   |
| 低   | 设计文档的示意图数字、去重范围、类型定义和几处「尚未执行」的说法已过时；代码里一条注释不再成立 | 已改                                             |
