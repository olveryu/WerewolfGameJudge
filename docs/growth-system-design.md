# 用户成长系统设计

> 本文说明等级、收藏与奖励的归属；开包和兑换的重试语义见[操作恢复](gacha-operation-recovery.md)。

## 1. 边界与所有权

成长与奖励是产品能力，不属于狼人杀或瞎掰王规则：

- `packages/game-engine/src/product/growth/` 拥有 XP、等级阈值与等级展示算法。
- `packages/game-engine/src/product/rewards/` 拥有奖励目录、收藏查询、开包概率、卡包产出与翻牌动画选择。
- `packages/game-engine/src/platform/random/` 提供可注入 `Rng`、安全随机数和确定性随机数。
- 具体游戏自行决定结算时点：狼人杀保留原首夜结束结算；瞎掰王揭晓答案结算；画画接龙进入画廊结算。
  狼人杀整局结束后的 MVP 是独立黄金包奖励，不追加 XP 或对局数。

产品模块是纯 TypeScript，不访问 D1、网络、React 或 Cloudflare binding。Worker game module 负责把 game event
翻译为产品奖励，客户端只展示服务端已提交的结果。

## 2. 有效狼人杀对局

狼人杀成长结算要求：

1. Engine 已提交 ended state，并产生唯一 `werewolf.game.ended` effect。
2. Effect 中至少有 6 个真人参与者；匿名玩家计入人数。纯真人人数不足只记录练习局；有机器人参局则整局不记历史、不累计战绩、不发奖（含 MVP）。重复 `userId` 是无效名单并报错，不以去重掩盖。
3. 只有 `users.is_anonymous = 0` 的注册用户获得 XP 和卡包。
4. Participant fingerprint 必须和同一 effect 已提交的 ledger 一致，否则重试直接失败。

房主只是 UI 标记，不得到额外奖励。胜负、角色和阵营不影响 XP；阵营统计从逐局结果读取。

## 3. XP 与等级

### 3.1 等级阈值

`packages/game-engine/src/product/growth/level.ts` 通过分段公式定义无产品上限的等级：

| 等级范围 | 每级累计 XP 增量 |
| -------- | ---------------- |
| Lv.1–20  | 60               |
| Lv.21–40 | 90               |
| Lv.41+   | 120              |

`LEVEL_PROGRESSION_SEGMENTS` 是等级曲线的单一来源。`getLevel(xp)`、`getLevelThreshold(level)`、
`getLevelProgress(xp)` 和 `getLevelTitle(level)` 由客户端与 Worker 共用；Worker 从同一分段配置生成 D1
结算公式。累计 XP 与 level 必须是非负 safe integer，计算出的阈值也必须可由 JavaScript 精确表示；调用方破坏
不变量时直接 `[FAIL-FAST]`，不能把非法 XP 投影成 0 级或把非法 level 显示成最高称号。

称号阶梯为：Lv.0 新手、Lv.6 入门、Lv.11 常客、Lv.21 老手、Lv.31 元老、Lv.41 传奇、Lv.52 神话、
Lv.76 超凡、Lv.101 不朽、Lv.151 永恒、Lv.201 无尽。最高称号继续覆盖后续等级，等级本身不封顶。

### 3.2 单局 XP

```text
rollXp(level) = 50 + randomIntInclusive(0, 20 + level)
```

随机数由调用方注入。狼人杀 settlement 使用 `effectId + userId + "xp"` 生成确定性 seed，因此 effect 重放不会
重新抽取结果。默认 `secureRng` 只供没有幂等重放要求的产品调用。

## 4. 卡包产出

`packages/game-engine/src/product/rewards/earnings.ts` 定义每个来源送的包数（固定数量，不再随机抽票数）：

| 来源                     | 卡包                                                           |
| ------------------------ | -------------------------------------------------------------- |
| 每局结束（所有游戏）     | 1 个普通包（`GAME_NORMAL_PACKS`，所有游戏同一常量）            |
| 每日登录                 | 1 个普通包（`DAILY_LOGIN_NORMAL_PACKS`），不送黄金             |
| 升级                     | 每升一级 1 个黄金包（`LEVEL_UP_GOLDEN_PACKS`）                 |
| 当天打满某游戏的完成局数 | 1 个黄金包（`DAILY_COMPLETION_GOLDEN_PACKS`）                  |
| 狼人杀 MVP               | `getMvpGoldenPacks`：不足 6 名真人 0，6–9 人 1 个，≥10 人 2 个 |
| 新账号                   | 1 个普通包 + 1 个黄金包（`WELCOME_PACKS`）                     |

- 每日登录由 gacha handler 的产品流程触发，不属于游戏结算。
- 一包 5 张，开包与包内保底见 [卡包系统设计](gacha-system-design.md)。

## 5. 奖励与收藏

### 多游戏完成奖励

| 游戏     | 结算时点               | XP             | 普通包 | 每日黄金包                   |
| -------- | ---------------------- | -------------- | ------ | ---------------------------- |
| 狼人杀   | 原首夜 / 警长竞选结束  | 原随机公式不变 | 1      | 无                           |
| 瞎掰王   | 房主揭晓本轮答案       | 5              | 1      | 当日第 5 轮额外 1 个，仅一次 |
| 画画接龙 | 全部作品收齐，进入画廊 | 15             | 1      | 当日首次额外 1 个            |

其余游戏的 XP 与每日目标见 `GAME_COMPLETION_REWARDS`；每局都是 `GAME_NORMAL_PACKS`（1 个普通包），打满 `dailyCompletionTarget` 局额外 1 个黄金包。

每日按服务端完成时间的北京时间（UTC+8）日期计算。三款游戏共用账户 XP 和等级；任一完成结算升级，
每升一级送 1 个黄金包，可与每日奖励叠加。只有注册真人参与者领奖，bot、旁观者及匿名账号不领奖。
画画接龙整局全部为空白 / 缺交的玩家不结算。

新增统计上线后，所有正式游戏的完成经验、卡包、战绩及计入的局数共用真人门槛：狼人杀 6 人、阿瓦隆 5 人，你画我猜、瞎掰王、画画接龙、谁是卧底和故事接龙各 4 人。六款非狼人杀游戏由引擎在完成事件装配前判定，真人计数在接龙的实际作者过滤之前进行；中止或未完成不结算。部署前已入队的旧完成事件保留原奖励结算，不凭空补新增统计。

各游戏战绩归属各自累计表，与奖励账本在同一 D1 batch 内幂等更新。狼人杀仍延迟两小时：合并 `game_match_players` 中已达可见时间的正式结算、`game_settlement_results` 中满两小时的旧结算和 `werewolf_legacy_camp_counts` 冻结基数，不做定时归并。见[统一对局设计](game-match-history-design.md)。

### 狼人杀 MVP

房主通过独立的「评选 MVP」入口，在确认线下整局已结束后选择一位开局真人。评选不重开，保留本局详情和复盘。
取消或暂不评选仅关闭弹窗，不消耗机会；确认后本局不可改选，刷新或换设备仍保留结果。评选不触发重新开始；「重新开始」是独立的房主键。复盘与分享从查阅栏的复盘键打开。
开局真人名单在开始首夜时冻结，离房不减少人数或取消资格；bot 和旁观者不计入。匿名真人计入人数，但不能获得奖励。
黄金包数量由 `getMvpGoldenPacks` 按开局真人数决定：6–9 人 1 个，10 人及以上 2 个；不足 6 名真人可评选但奖励为 0。每局最多奖励一个注册账号一次。
选择绑定局次 nonce，服务端在写入本局 `mvpUserId` 的同一次提交内登记奖励 outbox；不足 6 人也锁定评选结果。
旧局次确认不能作用于新局；重新开始清除本局 MVP，新一局可重新评选。直接重开不发 MVP 奖励。

`packages/game-engine/src/product/rewards/catalog.ts` 是奖励 ID、类型和稀有度的唯一来源。当前类型包括头像、
头像框、座位特效、名字样式、宠物和入座动画（宠物的奖励类型 ID 仍是 `roleRevealEffect`，存储不迁移）。

`packages/game-engine/src/product/rewards/gacha.ts` 的 `openPack` 一次开 5 张：每张按普通/黄金包概率决定稀有度，
前 4 张都没到包的下限时第 5 张抬到下限，再从该稀有度的静态 pool 选择奖励。每个稀有度在模块初始化时必须有可选项；
selector 返回越界索引会直接失败，不能静默降级到另一个稀有度或少发一张卡。重复物品按 `SHARD_VALUES` 转为碎片。

`packages/game-engine/src/product/rewards/unlocks.ts` 只负责从服务端已持久化的 `unlockedItems` 投影各类收藏。
旧的“升级时直接按等级类型赠送物品”API 已删除，不保留兼容 export。

## 6. Worker 结算

入口：`packages/api-worker/src/games/werewolf/settlement/settleGameResults.ts`。

1. `werewolf.game.ended` 由 generic outbox 在 room state 提交后执行。
2. Settlement 计算 canonical participant fingerprint，并为每个注册用户构造确定性 XP/卡包。
3. 携带历史事实的新事件由 `game_matches` 按 `effect_id` 冻结名单指纹和提交标记，`game_match_players` 保存座位与奖励。仅旧队列事件继续使用 `game_settlement_results`。
4. 一个 D1 batch 写入 result ledger 与 `user_stats`；阵营统计直接读 result ledger，不另写副本。
5. 重试先校验 ledger，再返回相同结果；不会重新随机或重复增加 stats。
6. Worker 发送幂等 internal roster-level command，然后写入 `user_event_inbox`。
7. 应用级 `useAccountEvents` 通过认证 HTTP 读取事件，刷新账户查询并展示后才 ACK；失败保留 D1 事件。

`user_stats.last_room_code` 是历史产品字段，不是幂等边界。幂等性由 effect result ledger 保证。

其他游戏的新完赛事件同样写入对局账本，按北京时间日期跨新旧账本合计每日完成数。旧队列事件和独立 MVP 使用 `features/account/settleGameRewards.ts` 的产品奖励账本。
`product_game_reward_claims` 冻结房间实例、局次、奖励种类和参与名单；`product_game_reward_results` 保存原始结算结果。
同一个 D1 batch 完成资格冻结、每日次数判断、读取当前 XP、升级、余额更新和结果落盘。重放返回原结果，
游客事后注册不会因重试补领旧局。通知写入失败由 outbox 重试，离房后仍通过账户 inbox 收到通知和刷新余额。

## 7. 客户端

```text
Werewolf effect
  -> user_event_inbox
  -> authenticated account HTTP inbox
  -> accountEvent parser
  -> useAccountEvents (foreground, independent of room)
  -> stats/gacha query invalidation
  -> toast -> HTTP ACK
```

- [设置页](../packages/web/src/routes/settings/SettingsPage.tsx)展示等级进度、对局数和收藏进度。
- [外观页](../packages/web/src/routes/appearance/AppearancePage.tsx)展示并装备服务端确认已解锁的外观。
- `packages/web/src/routes/gacha/` 开卡包并展示服务端开出的结果。
- [解锁页](../packages/web/src/routes/unlocks/UnlocksPage.tsx)展示完整奖励目录和解锁状态。

客户端不计算卡包余额、不决定稀有度，也不在 settlement toast 中自行增加本地统计。

账户消费者在前台每 30 秒检查一次空收件箱，返回前台立即检查。切换账户或进入后台取消
旧消费。ACK 响应丢失时，同一消费者不重复展示通知；刷新整个页面后可能再次展示尚未确认
的通知，但不会重复结算奖励。房间 WebSocket 仅承载房间状态。

## 8. D1 数据

[账号数据定义](../packages/api-worker/src/features/account/dbSchema.ts)中：

- `user_stats`：`xp`、`level`、`games_played`、`unlocked_items`、普通/黄金包余额、碎片、OCC
  `version`、每日奖励时间和最近结算时间，以及最近一次开包/兑换的重放记录 `last_gacha_mutation`。

**历史切换方案（不是日常操作）：** Lv.51 封顶用户不通过版本化 migration 自动修改。无限等级代码部署完成后，由一次性生产运维操作按累计
XP 回算受影响用户的等级，并根据历史 settlement ledger 与确定性奖励算法补发黄金包；操作必须使用旧值条件，
确保重复执行不会二次补偿。

狼人杀拥有的 `game_settlement_results` 与 `werewolf_legacy_camp_counts` 位于
`packages/api-worker/src/games/werewolf/dbSchema.ts`。历史 SQL migration 继续按编号保留在 Worker
`migrations/`，运行时不通过 aggregate schema 重新混合 table ownership。

## 9. 验证门禁

- Product 模块只能 import `product/` 或 `platform/`，不能 import 具体游戏。
- 具体游戏可以采用 product API，但 `platform/` 不能反向 import product 或 game。
- 根 `src/growth`、`src/utils` 与旧 package export 必须不存在。
- RNG 输入、奖池完整性和 selector index 使用 fail-fast tests。
- 任何结算修改都必须覆盖 effect replay、participant mismatch、并发 effect 和 D1 ledger corruption。
- 提交前按[根指令](../AGENTS.md#verify-and-report)检查改动范围；CI 执行完整门禁及 E2E。
