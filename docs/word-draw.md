# 共享抽词（瞎掰王 / 谁是卧底 / 你画我猜 / 画里有话 / 解码战）

选词共用索引和账号已见记录。在符合游戏策略的候选中随机抽取，读行数与词库大小无关。
实现在 [wordDraw.ts](../packages/api-worker/src/platform/wordSupply/wordDraw.ts) 和
[wordDrawSets.ts](../packages/api-worker/src/platform/wordSupply/wordDrawSets.ts)，表结构在迁移
[0067_shared_word_draw.sql](../packages/api-worker/migrations/0067_shared_word_draw.sql)，
[0101_word_draw_pool_key.sql](../packages/api-worker/migrations/0101_word_draw_pool_key.sql) 起索引按词库分行，
[0105_word_audience.sql](../packages/api-worker/migrations/0105_word_audience.sql) 起每个词库按受众分两行（普通、成人）。

## 1. 契约

- **抽取逻辑只有一份。** 挑词、已见过滤、已见记录和提交协议都在共享模块里。
- **五个词库互不相通。** 共享模块只认整数编号，从不读词表；每个游戏传入自己的加载函数，从自己的表里取内容。

  | 游戏     | 词库表                  | 编号来源                        |
  | -------- | ----------------------- | ------------------------------- |
  | 瞎掰王   | `fib_words`             | `fib_word_sequence.id`          |
  | 谁是卧底 | `undercover_word_pairs` | `draw_ordinal` 列（计数器发号） |
  | 你画我猜 | `drawguess_words`       | `draw_ordinal` 列（计数器发号） |
  | 画里有话 | `drawbluff_words`       | `draw_ordinal` 列（计数器发号） |
  | 解码战   | `decrypto_words`        | `draw_ordinal` 列（计数器发号） |

- **整库抽取，不按分类；只按受众过滤。** 分类用于后台管词，每次抽词都从整个词库里抽。唯一的例外是受众：
  分类的 `word_categories.is_adult` 是一个词算不算成人内容的唯一来源（后台「分类管理」切换，经
  `setWordCategoryAudience`，同 batch 写审计 `setAudience`）。房间配置 `includesAdultWords`（「成人内容」，
  默认关）关着时只抽普通那一行，开着时抽两行的并集；成人行为空时开着与关着结果相同，不报错。

- **已见记录按账号跨房间保存。** 本桌任一参与真人见过的词都算旧词，机器人不参与。游戏选择[过滤策略](../packages/api-worker/src/platform/wordSupply/wordDrawSets.ts)：
  - [瞎掰王](../packages/api-worker/src/games/fibking/wordSelection.ts)严格排除旧词；[谁是卧底](../packages/api-worker/src/games/undercover/wordSelection.ts)默认也排除，房主明确允许重复后才改为优先新词。
  - [解码战](../packages/api-worker/src/games/decrypto/wordSelection.ts)和通过[共享题池](../packages/api-worker/src/platform/wordSupply/wordPool.ts)选词的你画我猜、画里有话优先新词，不足时可用旧词补足。允许补足不取消本局的排除条件。
- **读行数恒定。** 一次抽词读一或两行可抽索引（按所选受众）、每位参与者一行已见记录，再按编号取出抽中的词。

## 2. 数据

- `word_draw_index (pool, is_adult, members)`：每个词库两行，`is_adult` 0＝普通、1＝成人，`members` 是该受众当前可抽的编号列表；
  同一编号只会出现在一行里，抽词读到两行都有同一编号时 fail fast。
- `word_seen (user_id, pool, seen)`：每个账号每个词库一行，`seen` 是见过的编号，只追加。
- `word_draw_ordinals (pool, last_ordinal)`：带 `draw_ordinal` 列的词库（瞎掰王之外的四个）的发号计数器，只增不减。

编号列表是首尾带逗号的文本（`,3,17,42,`），追加和移除一个编号只用字符串函数，不扫行。`word_seen` 还接受
闭区间（`,1-250,`），瞎掰王旧的每账号最高进度就是这样无损迁移过来的。

**索引由触发器维护。** 词表的插入和状态变更把编号写进其分类受众的那一行，删除从两行都移除；改分类只在新旧分类受众
不同时搬行（同受众分类之间搬词、合并对索引零写入）；分类改受众时由 `word_categories_<池>_audience` 触发器重算本池两行。
发布、复审、种子和测试夹具都不需要调用共享代码。编号一经分配不可修改（`<词表>_draw_ordinal_immutable` 守卫），也不复用。

**把集合压进一行是有意的取舍。** 它违反第一范式，换来的是 D1 按行计费下的恒定读行数。教科书式的「一次见过
一行」在本桌接近耗尽时每次要读几百行，而常玩的那桌人正好长期处在这个区间。

## 3. 流程

**瞎掰王、谁是卧底**（抽 1 个并记录）：

1. 已有本回合快照就原样返回，重试不会抽第二次。
2. 读可抽索引和参与者的已见记录，在 Worker 里按上述策略随机选择编号。
3. 用游戏自己的加载函数取内容；已下架或被本房间排除的编号换一个再抽。
4. 一个 D1 batch 写入回合快照，并给每位参与者追加已见。快照写入带一个条件：参与者的已见记录自读取后没有
   变过。条件不成立时什么都不写，整次抽词重来。这样并发房间不会把另一房间刚记录的词当作新词。

回合快照沿用各游戏原有的表（`fib_round_word_selections`、`undercover_round_word_selections`），它们随房间
级联删除，所以流水不会累积。

**你画我猜**（发 3 个候选，选定后记录）：

1. 发候选词只读不写：优先本桌没人玩过的，不够时用玩过的补足，本局已用的始终避开。
2. 画手选定或超时指派后，引擎发出 `drawguess.word.recordSeen`，Worker 把这一个词记入全桌真人的已见记录。
   没被选中的候选词不记，仍可再次出现。

**耗尽**：共享模块返回耗尽和词库大小，由游戏决定怎么办。瞎掰王进入 `inventoryExhausted`；谁是卧底区分
「暂无可用词语」与「新词已用完」，后者可由房主允许使用旧词；你画我猜用玩过的词补足，只有词库无词可发时才报错。

## 4. 读写行数

六位参与者、本地 D1 的 `meta.rows_read` / `rows_written`，2026-11-11 实测。「之前」是 `origin/main` 的选词代码。

| 一次抽词          | 之前（30 词 / 600 词） | 现在（与词库大小、已见比例无关） |
| ----------------- | ---------------------- | -------------------------------- |
| 瞎掰王            | 读 130 / 1840，写 10   | 读 50，写 10                     |
| 谁是卧底          | 读 64 / 1204，写 3     | 读 36，写 9                      |
| 你画我猜发 3 个词 | 读 60 / 1200，写 0     | 读 19，写 0                      |

现在的读行数是每位参与者 5–7 行加一个常数（瞎掰王 7 行，多出的 2 行是原有的「参与者账号存在」检查），其中
每人 2 行用于「已见记录没变过」的提交条件。你画我猜每选定一个词另有一次写入：每位参与者一行。各游戏的选词测试用同一个计数包装（`test/rowCountingDb.ts`）钉住这些数字
不随词库大小和已见比例变化。

**加载函数只按编号查询。** 查询里再带 `status = 'active'` 条件时，SQLite 在一次查多个编号的情况下会改走状态
索引并读完所有启用词（实测 600 词读 613 行）。状态在代码里过滤。

## 5. 账号生命周期

- 账号删除时已见记录级联删除。
- 微信账号并入邮箱账号时，两个账号各词库的已见记录合并。
- 只有瞎掰王的已见记录会让匿名账号免于 14 天不活跃清理（沿用原规则）；其他词库的记录随匿名账号一起清理。

## 6. 已知范围与后续

- `fib_word_progress` 和 `fib_word_exposures` 自 `0067` 起不再读写（`0067` 先于 Worker 部署，当时没有删除），
  已由迁移 `0095_game_catalog_lookup.sql` 删除。
- `fib_words.selection_key` 列和 `idx_fib_words_selection` 索引在本次改动之前就已不参与选词，本次没有处理。
- 可抽索引和已见记录都是一行存整个集合，适用于几万词以内的词库；超过后需要分段。
- `INSERT OR REPLACE` 这类不触发删除触发器的写法会在索引里留下失效编号。抽到失效编号时会自动换一个，不会
  报错，但索引本身不会自愈；现有写入路径都用 `ON CONFLICT DO UPDATE`，不受影响。
