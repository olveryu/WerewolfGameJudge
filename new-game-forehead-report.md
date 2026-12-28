# 猜猜我是谁（forehead）接入报告

> 由 `corepack pnpm new-game forehead --feature identity=none --feature night=none --feature guidedNarration=none --feature stageDeadline=none --feature wordSupply=none --feature bots=enabled --feature stats=enabled --feature rewards=flat` 生成骨架，随后按[任务书](docs/forehead-guess-game-design.md)与[技术设计](docs/forehead-guess-technical-design.md)完成实现。规则以两份文档为准，本报告只记录状态与证据。

## 用户要求的两处规则改动

首版完成后，用户要求改动两处玩法。第 1、2 条后来被 2026-12-24 的改动取代，见下一节；这里保留当时的内容。

1. **开局选词库**　房主点「开始游戏」弹出「选词库」，勾一个或几个，牌混在一起发。勾选与开局是同一条命令 `forehead.game.begin`，所选词库成为房间设置，下一局沿用。建房和房间设置里也是同样的多选方格。
2. **轮到就算已问**　每个回合一开始，行动席自动加 1 💩，没有「我要问」。玩家只选「猜一个」或「本轮不猜」。由此猜中的最低总数是 1，被房主跳过的回合也计 1。

合并主仓库之后又加了一处改动（2026-12-22）：

3. **猜中后保留候选牌**　猜中的人继续看到自己原来的候选牌，牌阵只读，保留猜错和手动排除的标记，猜中的那张标「猜中」。为此，已猜中一席的投影多了 `candidateIds` 与 `wrongIds`，内容和顺序与猜中前相同；房主代控的测试席仍用 25 张的保护面板。

这一版随 PR 713 在 2026-12-22 合并并上线。

## 回合分两步、排除存进房间（2026-12-24）

这一批改动取代上一节的第 1、2 条。两份设计文档、玩法页、引擎、Worker 和网页都按下面的规则更新，后文各表说的是这一版。

规则：

1. **惩罚不再是 💩**　先改成 🍅。合并最新 main 时改用 main 的「罚签」和「罚」字印，见「合并最新 main」一节；下面仍写当时的 🍅，两者一枚对一枚。
2. **一个回合两步**　先答「我问完了」（+1 🍅）或「不问」（不加），再选「我要猜」或「不猜」。猜错 +1 🍅。轮到本身不收费，一个回合花 0、1 或 2 枚，猜中的最低总数是 0。跳过和移出在哪一步都可以，已记的保留。新命令 `forehead.turn.ask`，状态多了 `step`。
3. **没有认输**　命令、状态、界面、复盘和战绩里的认输全部删除，席位状态只剩在猜、已猜中、已退出。
4. **只在进行中移出玩家**　终局后的移出只清座位、不改成绩，现在取消：要清座先重新开始，再用大厅的踢人。
5. **词库在大厅勾**　房主直接在配置卡上勾选，每勾一次就是一条 `forehead.config.update`，同桌立刻看到。`forehead.game.begin` 携带确认时的词库作为前置条件，按房间设置发牌。开始前的确认框写明词库和张数。原来的「选词库」弹层删除。
6. **手动排除是房间状态**　新命令 `forehead.marks.set`。刷新、换设备都在，同桌看得到「已排除 N 张」，看不到是哪几张。浏览器存储里不再留副本，原来「手动排除的标记可能丢失」的提示随之删除。复盘仍不列出排除过的牌。

界面：

- 「看身份」改成弹层，列出全桌，自己那一行是问号，猜中后换成自己的牌。牌阵下方不再有身份区。
- 「工具」弹层删除，「恢复全部排除」移到右上角房间菜单，先确认再执行。
- 有人猜中时，本人看到庆祝并自己关掉，其他人看到几秒后自动关上的播报。信息条常驻「已猜中 k/n」。
- 结果页不再有「在座玩家」。
- 战绩和首页最近房间有了缩略图；对局历史里每席显示那张牌的图。

几处取舍：

| 决定                                            | 原因                                                                                                     |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 排除每次提交整张清单，不提交单张增减            | 重复的命令落在同一结果上；网页一次只发一条，后来的清单替换还没发出的。两台设备同时改时，以后到的清单为准 |
| `forehead.marks.changed` 不推进 `phaseRevision` | 它不改变任何人行动的依据；其他事件都推进                                                                 |
| 公开的只有张数，编号只在本席片段里              | 任意两席的候选只差各自的答案，看到别人划掉了哪张，就知道那张不是自己                                     |
| 自己的答案可以划掉，也不会被特殊对待            | 拒绝或提示都会说出它是哪张；引擎用例交换答案后逐字节比较视图                                             |
| 已猜错的牌悄悄从清单里剔除，清单不变不产生事件  | 猜牌与整理同时到达是正常情况，不该报错                                                                   |
| 每一步的按键出现 0.4 秒后才生效                 | 下一步的按键就在上一步的位置，连点会替玩家回答还没看到的问题                                             |

命令和状态与首版不兼容，没有迁移。部署时正在进行的本游戏房间无法继续，需要重新建房；停在旧页面的玩家会被要求刷新。战绩表没有变化。

## 九步状态

| 步骤         | 状态                                                                                         | 尚需的证据或操作       |
| ------------ | -------------------------------------------------------------------------------------------- | ---------------------- |
| 1 设计       | 任务书与技术设计已定稿；[11 项索引](docs/forehead-game-design.md)指向对应章节                | 无                     |
| 2 玩法       | 引擎、投影、Worker、网页全部接通，无 `TODO(gameplay)`                                        | 真机检查，见「未验证」 |
| 3 复盘       | 终局事实、名次、每席身份与代价由共享块表达                                                   | 复盘图片的实际观感未看 |
| 4 奖励与战绩 | 5 XP 加 1 个普通卡包，当天第 5 局合格局加 1 个金卡包；四项累计指标按技术设计第 7 节          | 无                     |
| 5 迁移       | `0109_forehead.sql` 只登记 `game_types` 一行并新建一张累计表；全迁移链在本地重放通过         | 无，本次改动没有迁移   |
| 6 E2E        | [功能 E2E](e2e/specs/forehead.spec.ts) 已覆盖双人对局、四人管理与旁观、测试席代控，并注册 CI | 以 PR 的 CI 结果为准   |
| 7 词库       | 不适用（`wordSupply=none`）；108 张词卡静态内置                                              | 图词审校，见「未验证」 |
| 8 验证       | 见下方验收矩阵与检查记录                                                                     | 完整 CI 以 PR 结果为准 |
| 9 上线       | 首版已随 PR 713 上线，在「小游戏」架展示                                                     | 本次改动待合并         |

## 生成摘要

| 项                     | 值                                                                                                                                           |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 游戏 ID / 特征         | `forehead` / identity=none、night=none、guidedNarration=none、stageDeadline=none、wordSupply=none、bots=enabled、stats=enabled、rewards=flat |
| 生产态 / 游戏架可见    | 是 / 是（创建游戏和游戏图鉴的「小游戏」架）                                                                                                  |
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

| 测试文件                                                                        | 必需用例                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/game-engine/src/games/forehead/__tests__/engine.test.ts`              | `resets to preparation only for the host and the intended game and phase`<br>`returns an ended game to preparation without another settlement`                                                                |
| `packages/api-worker/src/games/forehead/__tests__/schemas.test.ts`              | `rejects stale restart command forms and invalid restart payloads`                                                                                                                                            |
| `packages/web/src/games/forehead/room/__tests__/foreheadGuidanceMatrix.test.ts` | `marks the lobby host task as pending even when seats are missing`<br>`submits in-game restart only after confirmation`                                                                                       |
| `packages/web/src/games/forehead/room/__tests__/foreheadGuidanceMatrix.test.ts` | `exposes only the expected host actions in a full lobby`<br>`exposes only the expected host actions in a lobby with a seat open`<br>`runs each setup action through its capability`（骨架的一条用例拆成三条） |

### 与骨架的差异

- 骨架的 `domain/rules.ts`、`assets/roleAvatars.ts`、`ForeheadRoomScreen.css` 未使用，已删除；规则拆到 `domain/{cards,progress,deal,turn,result,panel,completion,visibility}.ts`，视图协议拆到 `state/{schemas,view}.ts`。
- 客户端解码共享快照后立刻用 `projectForeheadStateForUser` 算出 `ForeheadView`，页面组件只接触这份界面模型。
- 注册点与迁移清单按脚手架写入，之后没有再运行生成器。

## 共享层改动

这些改动影响所有游戏，默认行为不变；没有为单局新增通用框架。

| 改动                 | 位置                                                                                                              | 说明                                                                                                                                                                                                   | 测试                                                                                                                             |
| -------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| 重复命令的应答       | `packages/api-worker/src/platform/commands/CommandPipeline.ts`                                                    | 游戏可声明 `replaysCurrentState`：命令被重放时 decision 与 outcome 不变，快照改用房间当前状态。本游戏和阿瓦隆、你画我猜、秘密希特勒、狼人杀声明了它，其余游戏返回原版本回执                            | Worker `room.test.ts`「uses the removed player’s current panel on broadcast, reconnect and receipt replay」                      |
| 跳过回合的菜单语义   | `model/RoomAction.ts`、`model/hostManagementActions.ts`                                                           | `stageMenuRole` 增加 `skipTurn` 与 `buildSkipTurnAction`                                                                                                                                               | `hostManagementActions.test.ts`                                                                                                  |
| 有主体的确认框       | `confirm.ts`、`hooks/useScopedConfirm.ts`、`RoomMenuSheet.tsx`                                                    | 确认框声明 `subject`，主体变化或消失时自动撤回；没有 `subject` 的确认不变                                                                                                                              | `confirm.test.ts`、`useScopedConfirm.test.ts`                                                                                    |
| 局中移出玩家         | `controllers/useRoomProfileController.ts` 等                                                                      | 游戏可提供 `RoomSeatRemoval`（后果文案、主体、命令），本游戏只在进行中提供；不提供时仍只有大厅能踢人                                                                                                   | `useRoomProfileController.test.ts`、`RoomCapabilities.test.ts`                                                                   |
| 名单里的资料入口     | `RoomStageHud.tsx`、`RoomShell.tsx`                                                                               | 内容声明 `onOpenRosterProfile` 时，名单行多一个「资料」按钮                                                                                                                                            | `RoomStageHud.test.tsx`                                                                                                          |
| 接管机器人的失效时机 | `controllers/useBotTakeover.ts`                                                                                   | 被接管的机器人离座或房主变更时，同一次渲染就不再按该席显示；原来要等渲染提交后才释放，页面会先报错。这是原有缺陷，涉及所有可接管的游戏                                                                 | `useBotTakeover.test.ts`、`ForeheadRoomScreen.test.tsx`「gives up control of a test seat it removes, and goes on to the result」 |
| 名单弹层的收起过程   | `components/RoomStageHud.tsx`                                                                                     | 名单收起的动画期间改读当前名单，行动席在这 0.1 秒内被清空时页面不再报错；下一阶段没有名单时沿用最后一份，照常播完收起动画                                                                              | `RoomStageHud.test.tsx`「survives the acting seat being emptied…」「plays the open roster’s exit…」                              |
| 设置保存的作用域     | `config/GameConfigScreenDefinition.ts`                                                                            | 保存命令沿用打开设置时的局号。局号变化后须重新打开设置                                                                                                                                                 | `foreheadConfig.test.tsx`                                                                                                        |
| 多选设置字段         | `game-engine/src/platform/config/configSchema.ts`、`config/GameConfigForm.tsx`、`gameConfigFormModel.ts`          | 新字段种类 `choiceSet`：一个或几个选项，不为空、不重复、按选项顺序存放；游戏可用 `optionPictures` 提供方格图片                                                                                         | `configSchema.test.ts`、`configSchemaZod.test.ts`、`gameConfigFormModel.test.ts`、`foreheadConfig.test.tsx`                      |
| 多选方格             | `components/OptionTiles.tsx`                                                                                      | 每格是一个原生勾选框的标签，整格可点；设置页与大厅配置卡共用                                                                                                                                           | `OptionTiles.test.tsx`                                                                                                           |
| 频繁命令             | `platform/realtime/roomDiagnostics.ts`                                                                            | 以 `.marks.set` 结尾的命令按频繁命令处理，与一眼成对的抢牌相同                                                                                                                                         | 没有新增用例                                                                                                                     |
| 禁用时的对勾         | `components/Checkbox.css`                                                                                         | 已勾选的勾选框被禁用时，对勾改用灰色，原来是白勾配浅底，看不清                                                                                                                                         | UI 图鉴截图 `gallery-check-radio.png`                                                                                            |
| 名次行的标签         | `components/RoomRanking.tsx`、`RoomRanking.css`                                                                   | 名字、标签、「你」固定在一行，只有名字会缩略；原来长名字加「已退出」会折成三行                                                                                                                         | 浏览器里看过；没有新增用例                                                                                                       |
| 历史对局的图         | `features/account/MatchCard.tsx`、`MatchHistory.css`、`components/RolePortrait.tsx`、`games/model/MatchResult.ts` | 游戏可声明 `portraitIsPicture`：头像是整幅图而不是抠图人像，历史卡片铺满显示。「最近」一行里带头像的格子最宽 84 像素，局数少时头像不再撑满整行；后一处对所有有头像又记录胜负的游戏生效，没有头像的不变 | 浏览器里看过；没有新增用例                                                                                                       |

契约文档已同步：`docs/room-shell-contract.md`、`docs/game-config-schema-design.md`、`docs/DESIGN.md`、`docs/room-stage-layout-design.md`、`docs/multigame-platform-design.md`。

## 合并主仓库（2026-12-21）

合并了 `upstream/main` 到 `0d423327d`，手工处理五处冲突：

- `CommandPipeline.ts`、`EffectOutbox.ts`：以主仓库的事务与入座去重为准，「重放时按当前状态返回」改为由游戏声明 `replaysCurrentState`，当时只有本游戏使用；「画里有话」等游戏按主仓库约定返回原版本回执。
- `confirm.ts`：用主仓库的 `onShown`，`useScopedConfirm` 改为据此撤回确认框。
- `RoomStageHud.tsx`、`phaseDeadlineVariants.contract.test.ts`：两边都保留。

随接口更新，去掉首页副标题与标题长按，模块改用 `home`，设置页改用 `gameConfigFrame`。游戏选择页的桌游盒图最初用卡牌插画合成，现与其他游戏一样从[无字封画](assets/game-box/covers/forehead.webp)按[纸裱桌游盒流程](scripts/game-box/README.md)导出。已开启入口，部署后可见。

2026-12-22 又合并了 `f6a4fc8ba`（#711），没有冲突。

两次合并和审查修复之后的检查：引擎 3001 项、Worker 1332 项、网页 7171 项、根目录契约 4700 项通过；类型检查、样式检查、`knip` 通过。第一次合并后，竖屏 390×844、横屏 844×390 与 320×568 在浏览器里各看过一局进行中的页面。

合并后由两个没有参与实现的代理按 `engineering-audit` 只读审查，修复再由第三个代理复查。发现并处理：重放应答影响了其他 `perViewer` 游戏（由 Worker 整包测试发现）；换到没有名单的阶段时名单没有收起动画；勾选框截图基准过期，已用固定镜像重新生成 11 张，差异只有禁用勾选框的对勾颜色。

「猜中后保留候选牌」之后重跑：引擎 3002 项、Worker 1332 项、网页 7172 项、根目录契约 4700 项通过；类型检查、ESLint、样式检查、`knip` 通过。离线预览里看过 390×844、320×568 与 844×390 的猜中页面，没有横向溢出。另一个只读代理重新审查了这次改动，用 400 局随机对局核对投影，没有发现泄露或解析失败。保留两处小项：本机标记损坏时，已猜中的人也会看到「请重新排除」的提示；「房主代控的测试席猜中后」的网页画面没有提交用例，只由审查代理临时验证过。

## 素材

词卡图是 108 张插画，来源为 OpenAI ImageGen，格式为 320×320 WebP，由 PNG 原图直接压缩，共约 1.5 MB。罚签是用样式画的「罚」字印，原来的 Microsoft Fluent UI Emoji 图与它的许可证文件一起删除。每张图的来源与 SHA-256 记录在 `packages/web/src/games/forehead/assets/catalog.json`。`cardArt.test.ts` 逐张核对摘要，并确认没有多余或缺失的文件。图片是本地静态资源，按整个主题一次加载，加载顺序与答案无关。

封面、方形缩略图和盒图与其他游戏同一套画，来自[无字封画](assets/game-box/covers/forehead.webp)。画面是额前顶着一张牌的侧影，缩到 40 像素没有问号。

## 验收矩阵

测试文件缩写：**引擎** `packages/game-engine/src/games/forehead/__tests__/`，**Worker** `packages/api-worker/src/games/forehead/__tests__/`，**网页** `packages/web/src/games/forehead/`，**账号** `packages/api-worker/src/features/account/__tests__/`。「平台」表示由既有共享测试覆盖，没有为本游戏另写。

| 编号 | 证据                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 未覆盖                                                                                                                                    |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| A1   | 引擎 `engine.test.ts`「Forehead lobby」全组；Worker `schemas.test.ts`「accepts two to eight seats and one or several of the three packs」「rejects a lobby pack choice that is empty, repeated, out of order or unknown」；网页 `ForeheadRoomScreen.test.tsx`「lobby」（勾选即提交、没送达退回、最后一个不能取消、开局确认框写明词库）、`foreheadConfig.test.tsx`；`homeProductionFilter.contract`                                                                                                                                                                          | 游客房主走平台通用建房鉴权，没有单独用例                                                                                                  |
| B1   | 引擎 `deal.test.ts`「gives any table 24 cards a seat, distinct answers and exactly 23 shared cards」「spreads the first seat and the answer position over every value」「deals from the room’s packs and only once per game」，`engine.test.ts`「deals from the room’s packs, so a change of settings is what the next game is dealt from」                                                                                                                                                                                                                                 | 无                                                                                                                                        |
| B2   | 引擎 `deal.test.ts`「refuses a pack that is empty…」、`stateParsing.test.ts` 全文件（含「refuses the shapes of the earlier rules…」「refuses more questions than a seat had turns to ask them in」「refuses crossed-out cards that repeat, are locked already or lie outside the seat’s panel」）                                                                                                                                                                                                                                                                           | 无                                                                                                                                        |
| B3   | 引擎「Forehead crossed-out cards」全组；Worker `room.test.ts`「tells the table how many cards a seat crossed out and only that seat which ones」；网页 `ForeheadStage.test.tsx`「crossed-out cards」「crosses out its own cards and leaves the host marks alone」、`ForeheadRoomScreen.test.tsx` 的菜单恢复用例、`foreheadRestoreMarksEntry.test.ts`                                                                                                                                                                                                                        | 真实弱网下连续点牌的先后没有验证                                                                                                          |
| B4   | 缺图降级与读屏静默：网页 `ForeheadCardArt.test.tsx`；读屏名称与「看身份」弹层：`ForeheadStage.test.tsx`；尺寸、单一滚动区只在 CSS 与组件结构里实现                                                                                                                                                                                                                                                                                                                                                                                                                          | **未验收**：六类真实屏幕、大字体、横屏、微信安全区、长昵称排布                                                                            |
| C1   | 引擎 `engine.test.ts`「Forehead turn steps and costs」全组（六种回合、两步中的跳过与移出、答错步骤）；Worker「settles each step of a turn once for two devices pressing at once and rejects the late command」；网页 `ForeheadStage.test.tsx`「my turn, the question」「my turn, the guess」                                                                                                                                                                                                                                                                                | 无                                                                                                                                        |
| C2   | 引擎 `engine.test.ts`「Forehead turn ring」                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 无                                                                                                                                        |
| C3   | 引擎「Forehead turn ownership and races」（作答与跳过、猜与跳过、猜与移出都验证两种到达顺序）；Worker 同 C1；网页「never answers the next question with the second half of a double press」「holds the pick, its cards and every key until a slow answer arrives」「drops an unsent pick when the turn moves on」「keeps the skip question through the turn’s two steps and withdraws it with the turn」                                                                                                                                                                    | 真实弱网时序未验证                                                                                                                        |
| D1   | 引擎「Forehead removal」全组（含「removes from a running game only: the lobby and a finished game refuse it」）、「freezes the result: a finished game takes no removal, no turn and no marks」；Worker「uses the removed player’s current panel on broadcast, reconnect and receipt replay」、`schemas.test.ts`「rejects surrender, packs sent with the start and a removal after the game」；网页「removes a seated player from the roster…」「takes the removal question back once its consequence is no longer true」「keeps a solver the host removed in the ranking」 | 无                                                                                                                                        |
| D2   | 引擎「charges the last guessing seat nothing for a turn it is only handed」「hands the last guessing seat turn after turn…」「returns to the lobby without a result once a managing host removed everyone unsolved」；Worker「keeps the turn, the seat and the cards of an acting player whose connection breaks」                                                                                                                                                                                                                                                          | 房间过期走平台既有机制，没有单独用例                                                                                                      |
| E1   | 引擎「Forehead result」全组；网页 `ForeheadRoomScreen.test.tsx`「results」、`foreheadReview.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 复盘图片观感未看                                                                                                                          |
| E2   | 网页 `useForeheadSolvedNews.test.tsx` 全文件、`ForeheadRoomScreen.test.tsx`「the news of a solved seat」（本人、同桌、旁观、同时猜中、最后一人）与「the information bar」                                                                                                                                                                                                                                                                                                                                                                                                   | 彩纸和光芒的动效没有在真机上看过                                                                                                          |
| F1   | 引擎「Forehead settlement facts」；Worker `publicUserStats.test.ts`「writes the whole table into history and counts only registered players who guessed」                                                                                                                                                                                                                                                                                                                                                                                                                   | 无                                                                                                                                        |
| F2   | 引擎「counts a seat the host removed after its guess, wrong or right」；同 F1；游客转正不追补：账号 `matchSettlement.test.ts`「does not backfill a guest who registered between completion and delivery」（平台）                                                                                                                                                                                                                                                                                                                                                           | 无                                                                                                                                        |
| F3   | Worker `publicUserStats.test.ts`「settles one game once, refuses changed facts…」「adds the golden pack at the fifth game of a UTC+8 day only」「rolls back reward and stats together…」；延迟送达：账号 `settleGameRewards.test.ts`（平台）                                                                                                                                                                                                                                                                                                                                | 无                                                                                                                                        |
| F4   | Worker「adds both accounts’ totals when they merge」；网页 `ForeheadStatsPanel.test.tsx`、`ForeheadRoomScreen.test.tsx`「says the record is catching up…」；分页与可见性：账号 `matchHistoryReads.test.ts`（平台）                                                                                                                                                                                                                                                                                                                                                          | 第 15/16 局分页没有用本游戏数据重复验证；「战绩同步中」只在终局页看本人资料卡时提示，看其他玩家或房主重开后不提示；真实的延迟入库没有演练 |
| G1   | 引擎 `visibility.test.ts`「Forehead human views」（含交换答案测试、把答案划掉后再交换、公开张数）；Worker `room.test.ts`「shares the deal on receipts, sync, broadcasts and replays while panels differ by account」及 B3 的排除用例                                                                                                                                                                                                                                                                                                                                        | 无                                                                                                                                        |
| G2   | 引擎 `visibility.test.ts`「Forehead test seats」（含「carries a test seat’s crossed-out cards to the host who controls it and to nobody else」）；Worker「shields the playing host’s own card in every test seat they control」；网页「answers as that seat, from 25 cards that include the host card」「never shows the host who they are in 看身份」「gives up control of a test seat it removes…」                                                                                                                                                                       | 无                                                                                                                                        |
| G3   | 根目录契约（架构、D1、素材归属、图片加载、E2E 覆盖）、各注册契约、`knip`、构建与包体                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 无                                                                                                                                        |

## 检查记录

以下都在首版的两处规则改动和第三轮审查修复之后的代码上运行，本机执行，不是 CI 结果；都是合并主仓库之前的数字，合并后的结果见「合并主仓库」。2026-12-24 的改动不在其中，见本节末尾。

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

### 2026-12-24 的改动

本机执行，不是 CI 结果。除注明的以外，都在最后一版代码上运行；单项超时放宽到 60 秒，因为本机同时有其他程序占用。

| 检查                                                             | 结果                                                                                                                |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 类型检查、ESLint（改动文件，零告警）、样式检查、`knip`、Prettier | 通过                                                                                                                |
| 引擎整包测试                                                     | 167 个文件，3033 项通过，1 项跳过；之后引擎没有再改                                                                 |
| Worker 整包测试                                                  | 141 个文件，1344 项通过，1 项跳过；在独立审查之前运行，之后只改了引擎的状态校验，本游戏的 Worker 用例重跑 31 项通过 |
| 网页整包测试                                                     | 619 个文件，7323 项通过；前一次运行有 1 项不稳定（见下）                                                            |
| 根目录契约                                                       | 4719 项通过                                                                                                         |
| `catalogue:check`、`scripts/new-game.test.mjs`                   | 通过；在复审修复之前运行                                                                                            |
| `validate:agents`                                                | **未通过**：原因仍是未跟踪的 `.claude/launch.json`，没有别的失败项                                                  |
| 引擎与网页构建                                                   | 通过；首页 1880.5 KiB，预算 3072 KiB（gzip）                                                                        |

不稳定的一项是 `PanelDialog.test.tsx`「keeps the tabs root driving the panels in the body」：切换标签后立刻断言旧面板已隐藏，而隐藏要等下一帧。把 main（`6e0fdb33`）的代码导出到临时目录，同样运行 `src/components` 六次，也失败两次，所以是原有问题，这里没有改。

截图比对没有在本机跑。游戏列表多了一款，`select-sheet-stats-11*` 这组基线需要在 CI 的固定镜像里重新生成。

## 实际试玩（2026-12-21）

经用户同意，在本地 Worker 与网页上用内置浏览器（390×844）实际玩了多局，只用本地数据。

- 走过的流程：设置、建房、入座、选词库、排除与刷新保留、猜错、连点不猜、房主跳过、移出玩家、猜中、名次、复盘、再来一局、改人数、机器人补位与代控、认输、局中重开、旁观、玩法页、无人猜中提示。
- 320×640、720×820 与横屏 844×390 各看过一遍，没有发现溢出或裁切。
- 用脚本随机跑了 60 局（2212 条命令，其中 172 次三方同时提交），没有异常；战绩与经验对得上本地数据库。
- 发现并修复四处问题：名次行折行（见上文共享层表格）；四字词被排除后斜线压住末字（`ForeheadStage.css`，词名现在压在斜线上面）；两条命令同时到达时后一条报错；入座后立刻换座报错。后两处主仓库在 PR 685 里已独立修复，合并时采用了主仓库的实现和用例。

试玩后、合并前的检查：Worker 整包 139 个文件，1270 项通过，1 项跳过；网页的房间、全部游戏、共享组件与契约用例 447 个文件，4621 项通过；根目录契约 4644 项通过；类型检查、ESLint、样式检查、`knip`、Prettier 通过。

## 实际试玩（2026-12-24）

在本地 Worker 与网页上，用内置浏览器的两个独立会话（一个本地测试账号、一个游客，390×844）打完一局两人局。

- 房主在大厅勾词库，另一台设备立刻看到且只能读；开局确认框写明词库。
- 「我问完了」加 1 🍅，「不问」不加；「看身份」里自己是问号，对方的「已排除」张数实时变化；菜单里的「恢复全部排除」先确认再执行。
- 猜中的人看到庆祝，连点不会把它点掉；另一台设备收到播报并自动关闭；没关的庆祝在终局后改成「看排名」。
- 结果页没有「在座玩家」；奖励到账；战绩页的游戏选择器和历史对局都显示本游戏的图。
- 离线预览看过八人局的「看身份」弹层：竖屏一列，844×390 横屏两列。

用键盘勾词库时，方格会在保存期间冻结并失去焦点，再按 Tab 会接着走到下一个词库。这是 `docs/DESIGN.md` 登记的「提交即冻结」的做法，没有改。

## 合并最新 main（2026-12-25）

首版上线后，main 换了「松墨与朱印」主题，把 💩 改成「罚签」，改由客户端从共享快照算出每个人的画面，并给每款游戏加了小助手、离线预览覆盖检查和 E2E。这次改动合到 `6de9d98e8` 上，共 32 处冲突，按「外观和基础设施听 main，玩法和交互听这次改动」解决。

- **罚签**　用户在合并时选定用 main 的「罚签」。🍅 的图和文案全部撤下。
- **共享快照**　按人下发的视图编解码器删除，用例改为在共享快照上验证每个人的界面模型。手动排除因此和答案一样在快照里，界面只显示张数。
- **封面**　用 main 的画，撤下自己合成的主画和脚本。
- **房间任务**　「问」和「猜」各登记为一个任务。
- **契约版本**　#739 曾把全局协议升到 2，随后回退。#753 同步 #759 后只将猜猜我是谁升到 3，旧版猜猜我是谁页面会被要求刷新，其他游戏沿用默认版本 1。
- **小助手、玩法页、预览场景**　改按两步回合写，去掉认输。
- **战绩**　首版的历史记录里可能有「认输」，历史卡片继续认得。
- **E2E**　三条旅程按新规则重写，在本机 Chrome 里对着开发服务器跑过，全部通过；CI 结果以 PR 为准。

## 未验证

下面各项不能写成已验收：

1. 真实手机、大字号、折叠屏和微信内置浏览器的排布与触控（小屏与横屏只在桌面浏览器里模拟过）。
2. 108 张图在小尺寸下的辨识度，以及职业词是否容易混淆、同义词与文化适配。文件存在且摘要一致，不等于图词审校通过。
3. 多台真实设备同房游玩、弱网与切后台。
4. 2026-12-24 的界面在真实手机上的点按手感和动效：大厅勾词库、两步底栏、「看身份」弹层、猜中播报。它们只在桌面浏览器模拟的手机尺寸里看过。
5. 重写后的 E2E 在 CI 环境里的结果，以 PR 为准。
6. 本次改动部署后的线上房间。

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

| 级别 | 发现                                                                           | 处理                                                       |
| ---- | ------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| 中   | 技术设计 7.2 要求的「战绩同步中」没有实现，刚打完第一局会显示「暂无战绩」      | 共享战绩接口读取本局的入库状态，结算通知到达后刷新实际局数 |
| 低   | 名单收起的 0.1 秒动画里行动席被移出，房间页面崩溃                              | 已修，改在共享的 `RoomStageHud`                            |
| 低   | 终局后仍能接管已认输的测试席                                                   | 已修，终局名单不再提供接管                                 |
| 低   | 猜测发送途中切到后台、随后发送失败，回来时选择仍在                             | 已修，离开过应用的失败猜测会清掉选择                       |
| 低   | 本机标记损坏时被静默清空                                                       | 已修，提示标记可能丢失                                     |
| 低   | 已猜中和旁观页面没有底部按键，列表末尾没有避让安全区                           | 已修，仍需真机确认                                         |
| 低   | 四处验收证据不足：猜后被移出的结算、代控往返的标记、先跳过后猜、断线不影响牌局 | 已补用例，原有行为都正确                                   |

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

### 第四轮（2026-12-24 的改动）

按 `.agents/skills/engineering-audit` 执行：先查一遍对抗审查，再自审，再由没有参与实现的只读代理独立审查，最后对修复部分复审。当时改动还没有提交，所以没有 CI 结果，用本机的整套检查代替。

**实现后的对抗审查**　四个代理找问题，四个代理尝试推翻，报 18 条，确认 16 条（含重复），推翻 2 条。引擎与 Worker 没有发现问题。

| 级别 | 发现                                                                             | 处理                                               |
| ---- | -------------------------------------------------------------------------------- | -------------------------------------------------- |
| 高   | 没关的庆祝会盖住大厅甚至下一局，排队的播报写着过期的人数                         | 已修，只记席位，内容从当前牌局读取，牌局没了就消失 |
| 高   | 正在点牌的人会顺手把刚弹出的播报点掉                                             | 已修，弹出后 0.8 秒内不接受关闭                    |
| 高   | 新主画正中是一张问号牌，缩到 40 像素看到的仍是问号                               | 已重做，正中改为侦探                               |
| 高   | `knip` 不过：两个导出已没有外部使用者                                            | 已改回私有                                         |
| 低   | 离开房间时还在等的排除清单会报错；被新清单取代的失败也会提示；代控换席会丢掉清单 | 已修，每席各留一份草稿，离开即停                   |
| 低   | 「看身份」在手机宽度排两列，名字被截断                                           | 已修，窄于 26em 排一列                             |
| 低   | 播报把测试席叫成「3 号 机器人3号」                                               | 已修，与信息条共用同一个命名函数                   |
| 低   | 名单标记里有走不到的分支；视图带着没人读的 `isTest`；`DESIGN.md` 的登记漏了一处  | 已删，已补登记                                     |
| 低   | 未跟踪的 `.claude/launch.json` 不过格式检查                                      | 不属于本次改动，没有处理                           |

**自审**　通读全部生产代码的差异。删掉播报里没人读的 `seat` 字段，技术设计补上播报与排除同步的说明，没有其他发现。

**独立审查**　审查对象是基线 `92c0f1a8` 加未提交改动，树 `16645206`。四个只读代理分别看规则与隐私、客户端时序、十条要求、工程质量，另四个代理尝试推翻。评级都是「很好」，没有规则错误，没有私牌泄露。规则与隐私一组用自己写的规则模型跑了 800 局随机对局，并交换隐藏牌逐字节比较视图 46,745 次。报 13 条，确认 12 条（两条是同一问题），推翻 1 条：

| 级别 | 发现                                                                                                     | 处理                                                                           |
| ---- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 高   | 播报盖住下一位的按键时，按键的 0.4 秒防连点已经在下面走完；关掉播报的连点会按到「我问完了」，多记一枚 🍅 | 已修，播报关掉后才开始计时。新用例覆盖自动关闭和手动关闭，去掉修复后两条都失败 |
| 低   | 页面在后台时，播报照样倒计时关掉，玩家回来看不到                                                         | 已修，回到前台后重新停满 3.6 秒                                                |
| 低   | 历史卡片把整幅词卡画塞进抠图人像的位置，露出色条                                                         | 已修，铺满显示；顺带给「最近」一行的格子封顶                                   |
| 说明 | 断线重连同时收到两次猜中时，先关掉别人的会连本人的庆祝一起关掉                                           | 已修，本人的排在最前                                                           |
| 说明 | 状态解析放过了「还没轮到就已猜中」和「圈数多于回合数」                                                   | 已修，恢复这两条约束并补用例                                                   |
| 说明 | 两台设备同时划牌时，后到的清单覆盖先到的，文档却说结果相同                                               | 保留现有做法，改正文档和注释                                                   |
| 说明 | 玩法页说玩家可以「退出」；示意图、三处注释和本报告的一行用例名过时                                       | 已改                                                                           |
| 推翻 | 手机休眠回来后，错过的播报会逐条出现                                                                     | 是设计里写明的排队，每条都能点掉。嫌慢时可以合并成一条，属于玩法取舍           |

**复审**　只看上面这些修复和它们影响到的交互，对象是树 `500c0a14`，两个新代理审查，另两个尝试推翻。用真实引擎随机玩了 400 桌，房间页随机点按约 9200 次，没有误答，也没有按键卡死。报 6 条，全部确认，都已处理：

| 级别 | 发现                                                                           | 处理                                                                |
| ---- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| 高   | 「最近」一行封顶时把没有头像的一眼成对也改窄了，会让截图比对失败               | 已修，只对有头像的格子生效；没有头像时量得 140 像素，与现有截图相同 |
| 低   | 平板宽度下，回合在「看身份」等弹层下面开始时，关弹层的双击仍会按到回合按键     | 已修，任何弹层开着时防连点都不计时；新用例去掉修复后失败            |
| 说明 | 终局后播报自动关闭时，排在后面的不会一起关                                     | 已修，自动关闭与手动关闭用同一条规则                                |
| 说明 | 三处说明与代码不符：词卡图的加载时机、排除清单的顺序、`DESIGN.md` 的头像尺寸表 | 已改                                                                |

**末次复审**　只看复审修复，对象是树 `38f56f9e`，一个新代理审查，另一个尝试推翻。播报队列用真实引擎随机跑了 400 局，没有异常。报 1 条，确认：按键已经可用之后再打开并关掉「看身份」，防连点不会重新计时，平板宽度下双击背景仍会按到按键（低）。已在 `useSettledKey` 里修，「确认猜」补上同样的保护；两条新用例去掉修复后失败。这几行（树 `e51a3fde`）又由一个新代理审查，用故意改坏、严格模式和 11 种日常操作逐一试过，没有发现问题。
