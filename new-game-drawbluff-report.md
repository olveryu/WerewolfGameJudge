# 画里有话（drawbluff）接入报告

> 由 `corepack pnpm new-game drawbluff --feature identity=none --feature night=none --feature guidedNarration=none --feature stageDeadline=none --feature wordSupply=background --feature bots=enabled --feature stats=enabled --feature rewards=flat --production` 生成。三选一、共享逻辑及功能 E2E 已接入，上线准备仍未完成。

| 步骤         | 实施状态                                   | 尚需证据或操作                   |
| ------------ | ------------------------------------------ | -------------------------------- |
| 1 设计       | 确认规则见设计文档                         | 时间与缓存的实际语义已记录       |
| 2 玩法       | 三选一、隐私投影及共享逻辑已接入           | 四人本地协议联机通过             |
| 3 复盘       | 排名、逐画记录与作者已接线                 | 已看实际画作；真实过期媒体未验证 |
| 4 奖励与战绩 | 已按确认口径接线，定向测试及本地入账通过   | 生产部署后仍须核对               |
| 5 迁移       | 登记与词库迁移已编写，合同测试通过         | 上线前核对实际写入成本           |
| 6 E2E        | 已启用四人完整对局并注册 CI                | 远端单 spec 验证待授权           |
| 7 词库       | 模拟模型的生成、审核、发布、抽题测试通过   | 上线前准备审核通过的库存         |
| 8 验证       | 定向检查及本地协议联机通过                 | 远端 CI 待验证                   |
| 9 上线       | 目录名单已注册，未部署；生产媒体规则已配置 | 用户将补题库                     |

## 生成摘要

| 项                | 值                                                                                                                                                  |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 游戏 ID / 特征    | `drawbluff` / identity=none、night=none、guidedNarration=none、stageDeadline=none、wordSupply=background、bots=enabled、stats=enabled、rewards=flat |
| 生产态 / 首页可见 | 是 / 是                                                                                                                                             |
| 布局 / 展示       | 大厅座位盘、开局后工作区；画里有话 / 画出秘密题目，编造答案骗过大家                                                                                 |
| 奖励占位值        | 15 XP · 每局普通卡包（`GAME_NORMAL_PACKS`） · 每日目标 1                                                                                            |
| 战绩基线          | 通过人数门槛的终局 completion 计 1 局；不推断胜负/分数或历史数据                                                                                    |

### 由特征推导的能力

| 开关                 | 声明 |
| -------------------- | ---- |
| `nightPhase`         | 关   |
| `botsAndTakeover`    | 开   |
| `identityViewing`    | 关   |
| `revealAnimation`    | 关   |
| `stageDeadline`      | 关   |
| `audioOrchestration` | 关   |
| `wordLibrary`        | 开   |
| `gallery`            | 关   |
| `hostConfig`         | 开   |
| `botBulkViewing`     | 关   |

已声明 `bots=enabled`：机器人座位与主持人接管已接通；身份游戏自动启用身份查看与机器人身份处理。夜晚自动启用夜晚阶段与音频编排，其他引导播报启用音频编排但不虚构夜晚阶段。生成器要求对应行为用例，能力与接线由 `capabilities.contract.test.ts` 验证。

### 必需行为测试（预检）

生成前会核对下列测试文件和用例标题；删掉某项而未替换为等价覆盖时，生成会在写文件前失败。

| 测试文件                                                                          | 必需用例                                                                                                                                       |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/game-engine/src/games/drawbluff/__tests__/engine.test.ts`               | `resets to preparation only for the host and the intended game and phase`<br>`returns an ended game to preparation without another settlement` |
| `packages/api-worker/src/games/drawbluff/__tests__/schemas.test.ts`               | `rejects stale restart command forms and invalid restart payloads`                                                                             |
| `packages/web/src/games/drawbluff/room/__tests__/drawbluffGuidanceMatrix.test.ts` | `marks the lobby host task as pending even when seats are missing`<br>`submits in-game restart only after confirmation`                        |
| `packages/web/src/games/drawbluff/room/__tests__/drawbluffGuidanceMatrix.test.ts` | `offers fill-bots only for an open lobby and runs each setup action through its capability`                                                    |

### 生成文件

以下与后面的共享文件清单记录生成时的输出，不是当前文件目录。续接时按[注册入口](docs/primitives/P-REGISTER.md)核对实际模块，不按旧路径补建文件。

- `docs/drawbluff-game-design.md`
- [四人功能 E2E](e2e/specs/drawbluff.spec.ts)
- `packages/api-worker/migrations/0102_drawbluff.sql`
- `packages/api-worker/src/games/drawbluff/__tests__/publicUserStats.test.ts`
- `packages/api-worker/src/games/drawbluff/__tests__/schemas.test.ts`
- `packages/api-worker/src/games/drawbluff/dbSchema.ts`
- `packages/api-worker/src/games/drawbluff/effects.ts`
- `packages/api-worker/src/games/drawbluff/module.ts`
- `packages/api-worker/src/games/drawbluff/publicUserStats.ts`
- `packages/api-worker/src/games/drawbluff/schemas.ts`
- `packages/game-engine/src/games/drawbluff/__tests__/engine.test.ts`
- `packages/game-engine/src/games/drawbluff/__tests__/publicStats.test.ts`
- `packages/game-engine/src/games/drawbluff/__tests__/stateParsing.test.ts`
- `packages/game-engine/src/games/drawbluff/commands/types.ts`
- `packages/game-engine/src/games/drawbluff/domain/decision.ts`
- `packages/game-engine/src/games/drawbluff/domain/evolve.ts`
- `packages/game-engine/src/games/drawbluff/domain/rules.ts`
- `packages/game-engine/src/games/drawbluff/domain/seating.ts`
- `packages/game-engine/src/games/drawbluff/domain/visibility.ts`
- `packages/game-engine/src/games/drawbluff/engine.ts`
- `packages/game-engine/src/games/drawbluff/public.ts`
- `packages/game-engine/src/games/drawbluff/publicStats.ts`
- `packages/game-engine/src/games/drawbluff/state/codec.ts`
- `packages/game-engine/src/games/drawbluff/state/normalize.ts`
- `packages/game-engine/src/games/drawbluff/state/parseState.ts`
- `packages/game-engine/src/games/drawbluff/state/types.ts`
- `packages/web/preview/drawbluffPreview.tsx`
- `packages/web/src/games/drawbluff/assets/roleAvatars.ts`
- `packages/web/src/games/drawbluff/components/DrawbluffStatsPanel.tsx`
- `packages/web/src/games/drawbluff/components/__tests__/DrawbluffStatsPanel.test.tsx`
- `packages/web/src/games/drawbluff/home.ts`
- `packages/web/src/games/drawbluff/model/DrawbluffRoomSession.ts`
- `packages/web/src/games/drawbluff/module.ts`
- `packages/web/src/games/drawbluff/navigation/drawbluffGameNavigation.ts`
- `packages/web/src/games/drawbluff/review/__tests__/drawbluffReview.test.ts`
- `packages/web/src/games/drawbluff/review/drawbluffReview.ts`
- `packages/web/src/games/drawbluff/review/toDrawbluffReviewDocument.ts`
- `packages/web/src/games/drawbluff/room/DrawbluffRoomScreen.css`
- `packages/web/src/games/drawbluff/room/DrawbluffRoomScreen.tsx`
- `packages/web/src/games/drawbluff/room/__tests__/DrawbluffRoomScreen.test.tsx`
- `packages/web/src/games/drawbluff/room/__tests__/drawbluffGuidanceMatrix.test.ts`
- `packages/web/src/games/drawbluff/room/__tests__/drawbluffRoomCommandFailureMessage.test.ts`
- `packages/web/src/games/drawbluff/room/drawbluffGuidanceMatrix.ts`
- `packages/web/src/games/drawbluff/room/drawbluffRoomAdapter.ts`
- `packages/web/src/games/drawbluff/room/drawbluffRoomCommandFailureMessage.ts`
- `packages/web/src/games/drawbluff/room/hooks/useDrawbluffRoomState.ts`
- `packages/web/src/games/drawbluff/rules.ts`
- `packages/web/src/games/drawbluff/services/drawbluffStats.ts`
- `packages/web/src/test-utils/drawbluffState.ts`

### 修改的共享文件

- `scripts/lib/catalogues/registry.mjs`
- `docs/catalogues/README.md`
- `packages/game-engine/src/platform/protocol/gameTypes.ts`
- `packages/game-engine/src/games/registry.ts`
- `packages/web/src/games/__tests__/homeProductionFilter.contract.test.ts`
- `docs/README.md`
- `packages/game-engine/src/product/rewards/earnings.ts`
- `packages/game-engine/package.json`
- `packages/game-engine/src/platform/__tests__/architecture.contract.test.ts`
- `packages/game-engine/src/platform/__tests__/engineSkeleton.contract.test.ts`
- `packages/game-engine/src/platform/__tests__/phaseDeadlineVariants.contract.test.ts`
- `packages/game-engine/src/platform/engine/__tests__/capabilities.contract.test.ts`
- `packages/game-engine/src/platform/engine/__tests__/contracts.test.ts`
- `packages/game-engine/src/games/catalog.ts`
- `packages/api-worker/src/games/catalog.ts`
- `packages/web/src/games/catalog.ts`
- `packages/web/src/games/clientModules.tsx`
- `packages/web/src/__tests__/botDispatchDiscipline.contract.test.ts`
- `packages/web/src/__tests__/roomGuidanceMatrix.contract.test.ts`
- `packages/web/src/__tests__/roomReview.contract.test.ts`
- `packages/web/src/__tests__/revealArtCoverage.contract.test.ts`
- `contracts/architecture.contract.test.ts`
- `packages/web/preview/previewGames.ts`
- `contracts/d1MigrationManifest.json`

## 三选一调整后的验证

- `corepack pnpm --filter @game-judge/game-engine run test src/games/drawbluff src/games/drawguess src/platform/__tests__/architecture.contract.test.ts`：536 项通过。
- `corepack pnpm --filter @game-judge/game-engine run test src/platform/__tests__/engineSkeleton.contract.test.ts src/platform/__tests__/gameRegistry.contract.test.ts src/platform/__tests__/phaseDeadlineVariants.contract.test.ts src/platform/engine/__tests__/capabilities.contract.test.ts`：34 项通过。
- `corepack pnpm --filter @game-judge/web run test src/games/drawbluff src/games/drawguess src/__tests__/roomReview.contract.test.ts`：171 项通过。
- `corepack pnpm --filter @game-judge/web run test src/__tests__/roomGuidanceMatrix.contract.test.ts src/__tests__/revealArtCoverage.contract.test.ts src/games/__tests__/homeProductionFilter.contract.test.ts src/features/drawing/services/__tests__/createDrawingRenderer.test.ts`：32 项通过。
- `corepack pnpm --filter @game-judge/api-worker run test src/games/drawbluff src/games/drawguess/__tests__/wordDeal.test.ts src/games/drawguess/__tests__/mediaRoutes.test.ts src/games/__tests__/catalog.test.ts src/features/admin/__tests__/gameWords.test.ts src/features/wordSubmissions/__tests__/supplyIngestion.test.ts src/features/wordSubmissions/__tests__/submissions.test.ts`：151 项通过。
- `corepack pnpm run test contracts/architecture.contract.test.ts contracts/ciE2eCoverage.contract.test.ts contracts/d1Catalog.contract.test.ts contracts/d1MigrationRules.contract.test.ts contracts/revealArtOwnership.contract.test.ts`：3770 项通过。
- 根、Web、Worker 类型检查、Web 构建、Knip、CSS lint、改动文件 ESLint 和 Prettier、agent 文件检查及新游戏检查通过。
- 独立 worktree 的本地 Worker 中，四个新注册账号通过 HTTP 命令和 WebSocket 完成一轮：12 个候选私密且互不重复，上传四幅 PNG，完成编答、投票、互动和揭晓。每人战绩为 1 局，本地账本各记 15 XP 和 1 个普通卡包；每人已见记录恰有四个选中的题目。账本重放幂等由 Worker 定向测试覆盖。
- 390px 真实页面预览验证选词及提交后等待；观众看不到候选。700px 下房主可见三个选项，页面无水平溢出。此前 mock 对照和游客浏览器联机记录见下方；这些记录早于三选一调整。
- 协议联机之外，功能 E2E 使用四个独立浏览器上下文，覆盖选题、画布上传、编答案、投票、揭晓、终局和重开。

## 三选一调整前的验证记录

- `corepack pnpm --filter @game-judge/game-engine run test src/games/drawbluff src/platform/config/__tests__/configSchema.test.ts src/platform/__tests__/engineSkeleton.contract.test.ts src/platform/__tests__/gameRegistry.contract.test.ts src/platform/__tests__/phaseDeadlineVariants.contract.test.ts src/platform/engine/__tests__/capabilities.contract.test.ts`：通过，79 项。
- `corepack pnpm --filter @game-judge/api-worker run test src/games/drawbluff src/games/__tests__/catalog.test.ts src/features/admin/__tests__/gameWords.test.ts src/features/wordSubmissions/__tests__/supplyIngestion.test.ts src/features/wordSubmissions/__tests__/submissions.test.ts`：通过，137 项，包括模拟模型的生成、人工审核、发布及抽题。
- `corepack pnpm --filter @game-judge/web run test src/games/drawbluff src/features/drawing/services/__tests__/createDrawingRenderer.test.ts src/games/drawguess/room/__tests__/DrawGuessReactionEffects.test.tsx src/__tests__/roomReview.contract.test.ts src/__tests__/roomGuidanceMatrix.contract.test.ts src/__tests__/revealArtCoverage.contract.test.ts src/games/__tests__/homeProductionFilter.contract.test.ts`：通过，111 项；jsdom 提示不支持 canvas `getContext`。
- `corepack pnpm run test contracts/architecture.contract.test.ts contracts/ciE2eCoverage.contract.test.ts contracts/d1Catalog.contract.test.ts contracts/d1MigrationRules.contract.test.ts contracts/revealArtOwnership.contract.test.ts`：通过，3765 项。
- `corepack pnpm exec tsc --noEmit`、`corepack pnpm --filter @game-judge/web run typecheck`、`corepack pnpm --filter @game-judge/api-worker run typecheck`、`corepack pnpm run knip`：通过。
- `corepack pnpm --filter @game-judge/web run build`、`corepack pnpm run lint:css`、改动文件 ESLint、`corepack pnpm run validate:agents`、`.agents/skills/new-game/scripts/check-new-game.sh .`：通过。
- 390px 下对照了作画、编答案、投票、揭晓和排名的 mock 与正式预览，以及画手、房主和观众视角；700px 检查了布局。对照完成后已删除 mock 替身。
- 四个独立浏览器上下文连接本地 Worker，完成一局四幅画的上传、编答案、投票、互动、揭晓及排名，并打开复盘。参与者均为游客，不能证明注册用户奖励实际到账。

## 迁移与上线准备

两份迁移创建空的统计表、词表及相关索引，不复制现有数据；种子包含 1 个游戏、
1 个词库游戏、8 个分类及 2 个抽词池记录，共 12 个逻辑行。索引维护和 D1 实际计费写入
尚未测量，不能把逻辑行数当作计费值。部署前须在写入预算窗口内核对成本，配置
`drawbluff/` 媒体 48 小时生命周期已配置，原有规则保留；用户将通过后台流程准备已审核题库，
当前没有预置库存。封面已入库（`packages/web/src/assets/game-art/drawbluff.webp`）。

## 生成器原始步骤（历史记录）

以下保留生成时的操作清单供追溯；当前进度以本报告开头的表格和验证记录为准，不应把其中的骨架状态或文件清单视为现状。

1. **设计定稿**：完成 `docs/drawbluff-game-design.md` 的 11 项需求表并取得批准。占位人数、展示名、副标题和图标不是最终设计。限制开局、参与、身份分配或目录可见性时，注明规则来源、合同依据或用户确认；奖励/战绩门槛不是玩法门槛。特征声明为：identity=none、night=none、guidedNarration=none、stageDeadline=none、wordSupply=background、bots=enabled、stats=enabled、rewards=flat。
2. **玩法实现**：在 engine、worker、web 的 `drawbluff` 目录处理所有 `TODO(gameplay)`。在 engine `__tests__/engine.test.ts` 为每个批准的状态转移、边界和拒绝路径补行为断言；示例命令的 `notImplemented` 测试必须保留到玩法真正实现，不能以骨架通过冒充完成。按 [骨架与接线清单](.agents/skills/new-game/references/skeleton-and-wiring.md) 复用房间组件，验证阶段操作、隐私投影、房主控件、素材预加载、身份/机器人变体与终局界面。 本特征声明没有夜晚或其他引导播报；若设计变更，先更新特征声明再生成对应音频接线。
3. **本局复盘填空**：实现 `packages/web/src/games/drawbluff/review/toDrawbluffReviewDocument.ts` 和 `review/drawbluffReview.ts`，补齐 `review/__tests__/drawbluffReview.test.ts`。只用 `packages/web/src/features/room/review/types.ts` 的封闭 block vocabulary；需要新表达时先扩展平台。按批准玩法断言终局事实、参与者/身份/成绩归属、轮次标识、阶段可用性和观战者内容，不要只保留生成器的通用名单示例。局面 fixture `DRAWBLUFF_REVIEW_ROUNDS` 已注册，玩法变化时同步维护。
4. **奖励与战绩口径确认**：明确批准 flat / levelRoll 和奖励数值；统计确定局/轮单位、事实归属、分母/零分母、时间精度、历史缺口、迁移和可见性/缓存策略。completed-games 只是基线；不需要额外指标也必须记录批准理由。每个批准指标都要在 engine `__tests__/publicStats.test.ts` 和 Worker `__tests__/publicUserStats.test.ts` 覆盖来源、单位、边界/零分母及所有权；只验证同步清单或 DTO 形状不算语义验收。保持冻结真人名单、作者过滤顺序及严格 legacy/v2 兼容；详见 [统计接线](.agents/skills/new-game/references/skeleton-and-wiring.md#statistics-and-settlement)。
5. **审 migration**：生成器先在 node:sqlite 里按顺序重放现有全部迁移、按得到的实际 schema 做前置检查，再生成并试跑；它的产物只是起点，不是模板。提交前对照当前 schema 与本游戏需求手工审 `packages/api-worker/migrations/0102_drawbluff.sql`：只插 `game_types` 一行（`sort_order` 追加在末尾，与 `GAME_TYPES` 一致），不插词库行（词库游戏的 `word_games`/`word_categories` 行在第 7 步随供词迁移落地），不重建任何表；改了这份迁移就同步改 `contracts/d1MigrationManifest.json` 里它的 sha256；新增累计表的约束与外键按 [注册清单](.agents/skills/new-game/references/registration-checklist.md) 审。迁移规则见 `packages/api-worker/AGENTS.md`。
6. **E2E 已获批准**：`e2e/specs/drawbluff.spec.ts` 已加入 `.github/workflows/ci-tests.yml` 分片矩阵。
7. **词库（background）**：按已声明的供应模式实现 workflow，并为实际准备/后台供应流程补行为测试；同时登记 `packages/api-worker/src/games/registry.ts` 的 `workerWorkflows`（`workflowName: 'drawbluff-word-supply'`、`binding: 'DRAWBLUFF_WORD_SUPPLY'`、`exportName: 'DrawbluffWordSupplyWorkflow'`）、`packages/api-worker/src/index.ts`（`export { DrawbluffWordSupplyWorkflow } from './games/drawbluff/wordSupplyWorkflow';`）、`packages/api-worker/wrangler.toml` 的 `[[workflows]]` block（`binding = "DRAWBLUFF_WORD_SUPPLY"`），并运行 Wrangler 更新 `worker-configuration.d.ts`。架构合同核对 registry、部署配置与 Env 类型。注册迁移 `0102_drawbluff.sql` 只登记 `game_types`，不插词库行。加入共享供词契约须在这一步与全部适配一起手工完成，同一个提交落地：在 `GAME_WORD_GAMES` 加 `drawbluff`，并在同一步实现供词的新迁移里（与词表一起）插入 `word_games` 行与起始分类行——由 `--word-category` 输入渲染如下，审过再用：

```sql
INSERT INTO word_games (game) VALUES ('drawbluff');
INSERT INTO word_categories (game, id, name, sort_order) VALUES
  ('drawbluff', 'animals', '动物', 0),
  ('drawbluff', 'food', '食物', 1),
  ('drawbluff', 'dailyObjects', '日用品', 2),
  ('drawbluff', 'people', '人物身份', 3),
  ('drawbluff', 'internetMemes', '网络梗', 4),
  ('drawbluff', 'actionComedy', '动作喜剧', 5),
  ('drawbluff', 'awkwardMoments', '尴尬瞬间', 6),
  ('drawbluff', 'adultLife', '成年生活', 7);
```

分类是 D1 数据，代码里没有分类目录：这批起始行之后，增删、改名、排序、合并都在管理后台「分类管理」里做，不改代码、不写迁移。然后 typecheck 会逐个点名按 `GameWordGame` 穷举的适配（Env 供词开关、提交适配器、发布/编辑/供词 provider、抽词、admin 仪表盘表名映射）；admin 游戏名取自客户端 catalog 的 `gameDisplayName`，无须手写。生成器不改 `GAME_WORD_GAMES`，因为没有这些适配时加入会让生成产物过不了 typecheck；`contracts/d1Catalog.contract.test.ts` 会在 `word_games` 行与 `GAME_WORD_GAMES` 不一致时报错。抽词行也不由注册迁移产出：只有走共享抽词（`platform/wordSupply/wordDraw.ts`）的池才需要一行 `word_draw_index` 与 `word_draw_ordinals` 行（fibking/undercover/drawguess 有，decrypto 不走共享抽词、没有）；它们随词表、draw_ordinal 列与维护触发器一起，写在实现供词的迁移里，不在注册迁移里。
8. **验证**：运行 skill acceptance commands、generator contract、受影响包测试/typecheck、lint/format 和 `knip`。覆盖玩法完成、授权/隐私、确认与音频回执顺序、统计原子性/重试及 profile/settings 的加载、错误、空态、真实数量；注册迁移要在完整迁移链上跑 `contracts/d1Catalog.contract.test.ts`（查表与代码逐行相等）并检查外键。完整 quality/E2E 由 CI 执行。每一步记录验证证据，或用户批准的不适用理由。
9. **上线（已同步目录名单）**：`--production` 已将 registry `isProduction` 设为 true，并更新 `homeProductionFilter.contract.test.ts` 中的 `PRODUCTION_GAME_TYPES`；这不等于部署或玩法验收。先完成其他步骤。

只有九步都有实现与验证证据（或批准的不适用理由），才能将游戏视为可上线。详细验收见 [new-game skill](.agents/skills/new-game/SKILL.md) 与 [能力和报告说明](.agents/skills/new-game/references/capabilities-and-report.md)。
