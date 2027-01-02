# 游戏配置 Schema 驱动设计

> 当前实现见 §4–§8，决策见 §2。§1 记录改造前的状态，§9 和 §11 记录当时的迁移及文件路径。
> 关联：[room-shell-contract.md](room-shell-contract.md) §Configuration、[multigame-platform-design.md](multigame-platform-design.md) §21.8 / §25。

## 1. 现状

### 1.1 三种 config screen 写法并存

| 写法                              | 游戏                              | 入口文件                                                                                                                                              |
| --------------------------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. 共享 `useRoomConfigSubmission` | avalon / drawguess / storyrelay   | `src/games/<game>/screens/<Game>ConfigScreen.tsx`                                                                                                     |
| B. 手写同样的编排                 | undercover / fibking / pictionary | `UndercoverConfigScreen.tsx`、`useFibConfigScreenState.ts`、`usePictionaryConfigScreenState.ts`                                                       |
| C. 三步 nested stack              | werewolf                          | `src/games/werewolf/navigation/WerewolfConfigFlowScreen.tsx`：`BoardPickerScreen` → `ConfigScreen`（角色选择）→ `GameRulesScreen`（规则 + 创建/保存） |

### 1.2 七份重复样板

以下代码在 7 个非狼人杀 config screen 里逐字或近似重复：

- `useNavigation<NativeStackNavigationProp<RootStackParamList, 'GameConfig'>>()` + `useRoute` + `parse<Game>ConfigRouteParams(route.params)`
- `readInitialConfig`：create → `DEFAULT_<GAME>_CONFIG`；edit → 校验 `snapshot.phase === 'ready'`、`roomCode` 匹配、`state.phase === 'lobby'`，否则 throw
- goBack-or-Home：`navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home')`
- `ScreenHeader title="<游戏名>设置"`（标题文案本身也不一致：`谁是卧底` / `阿瓦隆设置` / `瞎掰王设置` / `你画我猜`）
- `Stepper` + 越界 `showErrorAlert('人数设置有误', ...)`
- footer `共 N 人` + 主按钮 `创建房间` / `保存设置`
- 写法 B 还重复了 `useRoomCreationController` + `useRoomCommandSubmission` + `replaceWithCreatedRoom` / `returnToActiveRoom` 的编排，与 `useRoomConfigSubmission` 等价

### 1.3 配置边界五处真相

以谁是卧底 `numberOfPlayers ∈ [4, 12]`、`hasBlank → ≥ 6` 为例，同一规则出现在：

1. 引擎常量 `UNDERCOVER_MIN_PLAYERS` / `UNDERCOVER_MAX_PLAYERS` / `UNDERCOVER_BLANK_MIN_PLAYERS`
2. 引擎 `isValidUndercoverConfig`（`packages/game-engine/src/games/undercover/state/normalize.ts`）
3. Worker zod `undercoverCreateConfigSchema`（`packages/api-worker/src/games/undercover/schemas.ts`）再写一遍 `.min(UNDERCOVER_MIN_PLAYERS).max(UNDERCOVER_MAX_PLAYERS)`
4. 客户端 hint 文案硬编码 `"支持 4 至 12 人，启用白板至少需要 6 人"`
5. 客户端 `stepCount` 守卫 + alert 文案 `"支持 4 至 12 人"`

改一个边界要动五处；文案与常量没有编译期关联。

### 1.4 控件层已对齐，差距在页面结构

`src/components/Stepper.tsx`（`Stepper`）、`src/components/GameSettings.tsx`（`GameSettingsSwitch` / `GameSettingsDurationOptions`）+ `gameSettingsStyles` 正是狼人杀 `GameRulesScreen` 在用的控件。与狼人杀的体验差距不在单个控件，而在：

- 没有 header 右上角的配置工具键（狼人杀只有清空全部角色的 `configClearRoles`「清空角色」，没有恢复默认）
- 没有"记住上次配置"（狼人杀 `SettingsService.getRememberedWerewolfRules`）
- 没有二次确认开关（狼人杀黑死病模式 `confirmOnEnable`）
- 越界反馈用 alert 打断，而非禁用按钮 / 内联提示
- 页面骨架各写各的，新游戏生成器模板（`scripts/lib/new-game/templates/.../__GAME_PASCAL__ConfigScreen.tsx.tmpl`）再复制一份

### 1.5 狼人杀 `GameRulesScreen` 已是描述符驱动

```ts
const RULES: readonly RuleItemConfig[] = [
  { key: 'isSheriffElectionEnabled', label: '首日警长竞选', hint: '...' },
  { key: 'witchCanSelfHeal', label: '女巫可自救', hint: '...' },
  { key: 'isPlagueMode', label: '黑死病模式', hint: '...', accentColor, confirmOnEnable: {...} },
];
```

这个 `RuleItemConfig[]` 就是本设计 `ConfigFieldSpec` 的雏形，只是它活在客户端、仅支持 toggle。

## 2. 目标、非目标与决策

### 目标

1. 配置字段的范围、默认值、跨字段约束只声明一次（引擎），worker 校验、状态解析与客户端 UI 都从它派生。
2. 非狼人杀游戏的 config screen 由声明生成，游戏只写数据 + 命令，不写页面。
3. 对齐狼人杀的配置体验：重置、记忆、二次确认、内联校验、统一 header/footer。
4. 狼人杀 `GameRulesScreen` 改用同一套表单渲染，删掉手写 map。

### 非目标

- 不给非狼人杀游戏加预设/模板选择步（决策：预设仅狼人杀保留，其它游戏为单页表单）。
- 不动狼人杀角色选择 `ConfigScreen` 与 `BoardPickerScreen`（真正 game-specific 的编辑器，契约里明确要求保留）。
- 不引入 zod / react-hook-form 到 game-engine。引擎零运行时依赖；表单 ≤ 5 字段，表驱动足够。
- 不改变任何游戏的合法配置集合。迁移前后 `isValid<Game>Config` 对同一输入返回相同结果，由现有 contract test 兜底。

### 已确认决策（2026-10-26）

| 决策                                     | 结论                                            |
| ---------------------------------------- | ----------------------------------------------- |
| 引擎层是否引入 schema                    | 是，7 个 `isValid<Game>Config` 改为 schema 驱动 |
| 预设步覆盖范围                           | 仅狼人杀                                        |
| 狼人杀 Rules 页是否切到 `GameConfigForm` | 是                                              |

## 3. 架构总览

```
packages/game-engine/src/platform/config/          ← Layer 1：描述符类型 + validateConfig + checkConfigShape
packages/game-engine/src/games/<game>/public.ts    ← 每游戏导出 <GAME>_CONFIG_SCHEMA
        │
        ├─► games/<game>/state/parseState.ts  parseConfig(schema, raw.config, path)  ← 持久化 / 传输状态解析
        │
        ├─► packages/api-worker  configSchemaToZod(schema)  ← create / update 命令边界校验
        │
        └─► src/features/room/config/                      ← Layer 2：GameConfigForm + createGameConfigScreen
                  │
                  ├─► defineClientGameModule({ config: {...} })  ← 7 个非狼人杀游戏
                  │
                  └─► werewolf GameRulesScreen 直接渲染 <GameConfigForm schema={WEREWOLF_RULES_SCHEMA} />
```

## 4. Layer 1 — 引擎：`GameConfigSchema`

### 4.1 类型（已实施）

`packages/game-engine/src/platform/config/configSchema.ts`：

```ts
export interface CountFieldSpec {
  readonly kind: 'count';
  readonly label: string;
  readonly hint?: string;
  readonly min: number;
  readonly max: number;
  readonly unit?: string;
  readonly isRemembered?: boolean;
}
export interface ToggleFieldSpec {
  readonly kind: 'toggle';
  readonly label: string;
  readonly hint?: string;
  readonly tone?: 'default' | 'warning';
  readonly confirmOnEnable?: {
    readonly title: string;
    readonly message: string;
    readonly confirmText: string;
  };
  readonly isRemembered?: boolean;
}
export interface ChoiceFieldSpec<TValue> {
  readonly kind: 'choice';
  readonly label: string;
  readonly hint?: string;
  readonly options: readonly {
    readonly value: TValue;
    readonly label: string;
    readonly hint?: string;
  }[];
  readonly isRemembered?: boolean;
}
export interface DurationFieldSpec<TValue> {
  readonly kind: 'duration';
  readonly label: string;
  readonly hint?: string;
  readonly values: readonly TValue[];
  readonly nullLabel?: string; // null 选项的显示文案，如 '不限时'
  readonly isRemembered?: boolean;
}
/** 不可编辑，但必须出现在 config 里（worker strictObject 需要）。 */
export interface FixedFieldSpec<TValue> {
  readonly kind: 'fixed';
  readonly value: TValue;
}

/** 选一个或几个。值是非空、不重复、按 options 顺序存放的数组，同一组选择只有一种写法。 */
export interface ChoiceSetFieldSpec<TValue extends string> {
  readonly kind: 'choiceSet';
  readonly label: string;
  readonly hint?: string;
  readonly options: readonly ChoiceOption<TValue>[];
  readonly isRemembered?: boolean;
}

/** 只有完整的 number | null 能容纳可关闭的滑条；离散时长仍用 duration。 */
export type ConfigFieldSpec<TValue> =
  | ([TValue] extends [boolean] ? ToggleFieldSpec : never)
  | ([TValue] extends [number] ? CountFieldSpec : never)
  | ([TValue] extends [number | null] ? DurationFieldSpec<TValue> : never)
  | ([TValue] extends [number | null]
      ? [number | null] extends [TValue]
        ? StageLimitFieldSpec
        : never
      : never)
  | ([TValue] extends [string] ? ChoiceFieldSpec<TValue> : never)
  | ([TValue] extends [readonly string[]] ? ChoiceSetFieldSpec<TValue[number]> : never)
  | FixedFieldSpec<TValue>;

export interface ConfigValidationIssue<TConfig extends object> {
  readonly field: keyof TConfig | null; // null = 整体性问题
  readonly message: string; // 中文，直接展示
}

export interface GameConfigSchema<TConfig extends object> {
  /** 每个 config key 恰好一个 spec；声明顺序即渲染顺序。 */
  readonly fields: { readonly [K in keyof TConfig]-?: ConfigFieldSpec<TConfig[K]> };
  readonly defaults: TConfig;
  /** 跨字段不变量；字段级范围由 validateConfig 自动检查，这里只写字段间关系。 */
  readonly validate: (config: TConfig) => ConfigValidationIssue<TConfig> | null;
}
```

`fields` 是按 key 的映射类型而非数组：漏字段、多字段、kind 与值类型不匹配都是编译错误，不需要运行时覆盖检查。

### 4.2 校验函数（已实施）

```ts
/** 字段级范围（按声明顺序）+ schema.validate，返回第一个问题或 null。 */
export function validateConfig<TConfig extends object>(
  schema: GameConfigSchema<TConfig>,
  config: TConfig,
): ConfigValidationIssue<TConfig> | null;

export function isValidConfig<TConfig extends object>(schema, config): boolean;
```

`count` 字段校验 `typeof number` + `Number.isSafeInteger` + 闭区间；`choice` / `duration` 校验值 ∈ options/values；`choiceSet` 校验值是非空、不重复、按 `options` 顺序排列的数组，且每项 ∈ options；`fixed` 校验全等；`toggle` 校验 `typeof === 'boolean'`。

画画接龙、轮流讲故事各有一项 `stageLimitSeconds`，画里有话分别使用 `drawingLimitSeconds`、`writingLimitSeconds`、`votingLimitSeconds`。五项限时共用 `stageLimitField`（`kind: 'stageLimit'`），默认 `null`，对应滑条最左侧的「不限时」，右侧可选 30–180 秒的整数。每棒或每阶段独立计时。不限时或原截止前全员准备（投票阶段为投齐）后，另计完整 5 秒取代原截止，修改不重置；例如第 177 秒齐则第 182 秒锁定。未齐自然到期则直接锁定。画里有话选题固定 15 秒，不在设置中。

五项限时加两款接龙各自的每棒间隔 `transitionDurationSeconds` 和揭晓后停留 `galleryItemDurationSeconds`，共九项设置共用 `GameSettingsDuration`。标题右侧显示减键、当前值和加键，下方是可点刻度的滑条。限时每 30 秒一处刻度，松手时距刻度不超过 2 秒则吸附；加减键和方向键在不限时与 30 秒之间直接切换，在计时区逐秒调整，不吸附。短时设置按 `duration.values` 等距排列，每次加减一个档位。每棒间隔可选 0、3、5、7、10 秒，默认 3 秒；揭晓后停留仅选 3、5、7、10 秒，默认 5 秒，播放时房主仍可暂停。

「成人内容」开关下说明可能抽到的题材，包括性暗示、暴力和黑帮犯罪。说明仅针对系统抽题，实际题目由后台分类决定。

`describeCountRange(spec)` 从 `min`、`max` 和 `unit` 生成范围说明（默认单位「人」）。`numberOfPlayers` 沿用「减少人数」「增加人数」，其他计数字段的步进按钮按字段 `label` 命名，例如「增加每人作画轮数」。

字段说明只补充范围或图解未表达的信息。解码战人数说明补「分为两队。」；一眼成对的图解说明先出完手牌者获胜，每人牌数处保留「比赛不限时。」。创建、独立编辑和房内设置共用此表单。

### 4.3 每游戏 schema

| 游戏              | key                            | kind       | 范围 / 选项                                        | 备注                                                                                                                                 |
| ----------------- | ------------------------------ | ---------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| fibking           | numberOfPlayers                | count      | `FIB_MIN_PLAYERS`(4)..`FIB_MAX_PLAYERS`(20)        | state 持有 `config: FibConfig`，更新命令 `{ config }`，与其他游戏同一形态                                                            |
| pictionary        | numberOfPlayers                | count      | `PICTIONARY_MIN_PLAYERS`..`PICTIONARY_MAX_PLAYERS` |                                                                                                                                      |
|                   | stageLimitSeconds              | stageLimit | `stageLimitField('每棒限时')`                      |                                                                                                                                      |
|                   | transitionDurationSeconds      | duration   | 换棒间隔                                           |                                                                                                                                      |
|                   | galleryItemDurationSeconds     | duration   | 3、5、7、10 秒                                     |                                                                                                                                      |
| storyrelay        | numberOfPlayers                | count      |                                                    |                                                                                                                                      |
|                   | stageLimitSeconds              | stageLimit | `stageLimitField('每棒限时')`                      |                                                                                                                                      |
|                   | transitionDurationSeconds      | duration   | `STORY_RELAY_TRANSITION_DURATIONS`                 |                                                                                                                                      |
|                   | galleryItemDurationSeconds     | duration   | 3、5、7、10 秒                                     |                                                                                                                                      |
| drawguess         | numberOfPlayers                | count      |                                                    |                                                                                                                                      |
|                   | drawingDurationSeconds 等 4 个 | fixed      | 对应 `DRAWGUESS_*` 常量                            | UI 不渲染；预计时长用 `summary` 展示                                                                                                 |
| avalon            | numberOfPlayers                | count      | 5..10                                              | `AvalonPlayerCount` 为字面量联合，schema 泛型需接受 `number` 子类型                                                                  |
|                   | voteMode                       | choice     | `public` / `secret`                                | 替代当前两颗 `Button` 拼的分段控件                                                                                                   |
|                   | vetoLimit                      | count      | 3..5                                               |                                                                                                                                      |
| undercover        | numberOfPlayers                | count      | 4..12                                              |                                                                                                                                      |
|                   | hasBlank                       | toggle     |                                                    | `validate`：`hasBlank && numberOfPlayers < UNDERCOVER_BLANK_MIN_PLAYERS` → `{ field: 'hasBlank', message: '启用白板至少需要 6 人' }` |
| werewolf（rules） | isSheriffElectionEnabled       | toggle     | `isRemembered: true`                               | 来自 `GameRulesScreen.RULES`                                                                                                         |
|                   | witchCanSelfHeal               | toggle     | `isRemembered: true`                               |                                                                                                                                      |
|                   | isPlagueMode                   | toggle     | `tone: 'warning'`, `confirmOnEnable`, 不记忆       |                                                                                                                                      |

狼人杀的 `WEREWOLF_RULES_SCHEMA` 的 `TConfig = Required<GameRuleOverrides>`，`defaults` 全 false。角色列表 `templateRoles` 不进 schema。

### 4.4 `isValid<Game>Config` 的去向

```ts
// 迁移后
export const UNDERCOVER_CONFIG_SCHEMA: GameConfigSchema<UndercoverConfig> = { ... };
export const isValidUndercoverConfig = (config: UndercoverConfig) =>
  isValidConfig(UNDERCOVER_CONFIG_SCHEMA, config);
```

函数名保留，`normalize.ts` 与 worker 调用方不变。现有 contract test 对 `isValid<Game>Config` 的断言全部保留，作为"合法集合不变"的证据。

### 4.5 unknown → `TConfig` 的唯一收窄点

`configSchema.ts` 的 `checkConfigShape(schema, value)` 是把不可信输入收窄成 `TConfig` 的唯一检查：普通对象 → 无多余键 → 无缺失键 → 逐字段过 spec（`validateConfigFieldValue`）→ `schema.validate`，返回 `{ ok: true, config }` 或第一个问题（`notObject` / `unknownKey` / `missingKey` / `invalidField` / `invalidConfig`）。两个消费面都是它的视图，不重写规则：

- `isConfig(schema, value)`：布尔视图，Worker zod 边界（`configSchemaToZod`）用它。
- `parseConfig(schema, value, path)`（`platform/config/parseConfig.ts`）：状态解析用它，失败时抛带路径的错误，形态与 `platform/protocol/runtimeDecoder` 一致，例如 `PictionaryState.config.galleryItemDurationSeconds must be a supported value (揭晓后停留不在可选范围内)`、`UndercoverState.config contains unknown field: extra`。

每个游戏 `state/parseState.ts`（drawbluff 另有 `state/view.ts`）里 config 字段只写 `config: parseConfig(<GAME>_CONFIG_SCHEMA, raw.config, \`${path}.config\`)`，不声明 `parse<Game>Config`，不逐键手写解析；`contracts/stateConfigParsing.contract.test.ts` 钉住这一点，新游戏生成器模板同样生成这一行。给游戏加 config 字段只改 schema 一处，状态解析、Worker 边界、配置页全部派生。

适用范围不含：

- werewolf：状态里是 `GameRuleOverrides`（三个可选键的部分覆盖），不是全键必填的 `TConfig`，`checkConfigShape` 的「键集完全相等」不适用；`parseRules` 保留。
- toolbox：config（`domain/config.ts`）不在 `GameConfigSchema` 体系内，`parseToolboxConfig` / `parseToolboxIdentityConfig` 保留。

## 5. Layer 1b — Worker：zod 由 schema 生成

新增 `packages/api-worker/src/platform/room/configSchemaZod.ts`：

```ts
export function configSchemaToZod<TConfig extends object>(
  schema: GameConfigSchema<TConfig>,
): z.ZodType<TConfig>;
```

实现是 `z.custom((value) => isConfig(schema, value))`：字段范围、键集合和跨字段约束全部由引擎的 `isConfig` 判定，Worker 不逐字段映射，新增字段种类（如 `choiceSet`）也无需改这里。

7 个手写的 `<game>CreateConfigSchema` 替换为 `configSchemaToZod(<GAME>_CONFIG_SCHEMA)`。`<game>.config.update` 命令的 `config` 字段同样引用它。worker 侧的 `schemas.test.ts` 保留，断言生成的 zod 对边界内外输入的接受/拒绝结果与迁移前一致。

## 6. Layer 2 — 客户端：`src/features/room/config/`

| 文件                            | 职责                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GameConfigScreenDefinition.ts` | 游戏提供的契约：`schema`、`parseRouteParams`、`readConfig(state) → TConfig \| null`、`buildUpdateCommand`、`getFailureMessage`、`creationLabel`；可选 `summary`、`optionPictures`、`Extra`                                                                                                                                                                               |
| `gameConfigFormModel.ts`        | 纯函数：`parseCountDraft`、`withFieldValue`、`readFieldValue`、`resolveConfigIssue`（草稿不可解析 → 字段级 issue，否则 `validateConfig`）、`toConfigRecord`、`describeDefaultSummary`                                                                                                                                                                                    |
| `useGameConfigScreenState.ts`   | 状态编排：create 初始 = `schema.defaults` ⊕ `SettingsService.getRememberedGameConfig`；edit 初始 = `session.getSnapshot()` → 校验 roomCode → `readConfig`，null 即 `[FAIL-FAST]`；`setFieldValue` 对 `isRemembered` 字段写回偏好；提交走 `useRoomConfigSubmission`                                                                                                       |
| `GameConfigForm.tsx`            | 纯渲染：按 `fields` 声明顺序，count → `Stepper`（可输入，min/max 处禁用 +/−）、toggle → `GameSettingsSwitch`（`tone: 'warning'` 取 `colors.warning`，`confirmOnEnable` 走 `showConfirmAlert`）、choice → `GameSettingsChoice`、duration / stageLimit → 带刻度滑条、choiceSet → `OptionTiles`（多选方格，图片由游戏的 `optionPictures` 提供）；issue 内联显示在对应字段下 |
| `createGameConfigScreen.tsx`    | 独立页由 `ScreenHeader`、滚动表单 `main.game-config-body` 和提交区 `footer.game-config-footer` 组成；弹窗用 `PanelDialog` 复用表单和提交操作。布局见 `GameConfigPage.css`。                                                                                                                                                                                              |

游戏侧注册（[defineClientGameModule](../packages/web/src/games/model/defineClientGameModule.ts)）：

```ts
config: (define) =>
  define({
    schema: UNDERCOVER_CONFIG_SCHEMA,
    parseRouteParams: parseUndercoverConfigRouteParams,
    readConfig: (state) => (state.phase === 'lobby' ? state.config : null),
    buildUpdateCommand: (config) => ({ type: 'undercover.config.update', config }),
    getFailureMessage: getUndercoverRoomCommandFailureMessage,
    creationLabel: '创建谁是卧底房间',
    summary: (config) => '平民 … · 卧底 … · 白板 …',
  }),
```

`define` 回调让 `TConfig` 从 `schema` 推断，游戏不重复写类型参数。

### 6.1 各游戏的逃生口

| 游戏       | 机制      | 内容                                                                      |
| ---------- | --------- | ------------------------------------------------------------------------- |
| drawguess  | `Extra`   | `DrawGuessConfigEstimate`：每人轮数、总轮数、预计时长（固定时长常量派生） |
| storyrelay | `summary` | `N 个故事 · 每人 N 棒`                                                    |
| avalon     | `Extra`   | `AvalonBoardPreview`：按人数的固定板子与任务人数；人数越界时不渲染        |
| undercover | `summary` | 平民 / 卧底 / 白板人数                                                    |

### 6.2 记住上次配置

`SettingsService.getRememberedGameConfig(gameType, schema)` 对每个 `isRemembered` 字段返回已存且仍通过 `validateConfigFieldValue` 的值，否则返回 schema 默认值；`setRememberedGameConfigField(gameType, key, value)` 持久化到 `rememberedGameConfigs.<gameType>.<key>`。配置编辑只经 `features/room/config/rememberConfigField.ts` 的 `rememberConfigField` 写偏好（共用配置页与狼人杀规则页都调它）：字段不是 `isRemembered` 就不写；写入失败按「保存设置偏好」上报，不回滚本局取值（丢的只是下次的默认值）。旧的顶层 `isSheriffElectionEnabled` / `witchCanSelfHeal` 在读取时并入 `rememberedGameConfigs.werewolf`。

### 6.3 行为变化（相对改造前）

- 越界反馈：stepper 到边界即禁用，手输越界在字段下显示 `玩家人数需为 4 至 12 的整数` 并禁用提交；不再弹 alert。
- 单选项的无障碍名统一为选项本身（如 `不限时`），不再带分组标题前缀。
- 所有游戏的建房配置页 header 右上角新增「重置配置」；房间设置面板不放这个键（关闭面板不保存即放弃修改）。

## 7. Layer 3 — 狼人杀

- 引擎 [Template.ts](../packages/game-engine/src/games/werewolf/domain/models/Template.ts) 导出 `WerewolfRules = Required<GameRuleOverrides>` 与 `WEREWOLF_RULES_SCHEMA`（三个 toggle，警长 / 女巫 `isRemembered`，黑死病 `tone: 'warning'` + `confirmOnEnable`）。
- [GameRulesScreen](../packages/web/src/games/werewolf/screens/GameRulesScreen/GameRulesScreen.tsx) 用 `GameConfigForm` 渲染该 schema，但状态仍是 `GameRuleOverrides`（部分对象）：只有用户设置过的 key 作为 override 提交，缺省 key 保持引擎默认；表单看到的是 `toWerewolfRules(rules)` 解析后的完整视图。
- `useConfigScreenState` 新房间初始规则 = `getRememberedGameConfig('werewolf', WEREWOLF_RULES_SCHEMA)`。
- 角色选择 `ConfigScreen`、`BoardPickerScreen`、`WerewolfConfigFlowScreen`、`useGameRulesSubmission` 不变。

## 8. testID 规范

[packages/web/src/testids.ts](../packages/web/src/testids.ts)：

```ts
gameConfigScreenRoot: (gameType) => `${gameType}-config`,                       // main.game-config-body
gameConfigField: (gameType, key) => `${gameType}-config-field-${key}`,          // 控件 / 自定义渲染器根
gameConfigFieldOption: (gameType, key, value) => `${gameType}-config-field-${key}-${value}`, // null → 'unlimited'
gameConfigFieldIssue: (gameType, key) => `${gameType}-config-issue-${key}`,
gameConfigReset: (gameType) => `${gameType}-config-reset`,
gameConfigSubmit: (gameType) => `${gameType}-config-submit`,
gameRuleSwitch: (rule) => `werewolf-config-field-${rule}`,                       // 别名，狼人杀 rules 页
```

`TESTIDS.configScreenRoot`（`config-screen-root`）在独立配置页的 `.game-config-page` 根上。

## 9. 迁移计划

以下记录迁移时的验收：每步独立可合并，每步结束跑 `pnpm exec tsc --noEmit` + 对应 workspace 测试；最后一步跑 `pnpm run quality` + `pnpm run e2e`。当时的指令同步检查已退役。现行指令维护见[工程指引](agent-config.md#editing-checklist)，提交和推送要求见[根规则](../AGENTS.md#verify-and-report)。

| 步   | 内容                                                                                                                                                                                   | DoD                                                                        |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 1 ✅ | 引擎 `platform/config/` 类型 + `validateConfig` + 单测；7 游戏导出 `<GAME>_CONFIG_SCHEMA`，`isValid<Game>Config` 改为委托；`UNDERCOVER_CATEGORY_NAMES` 搬入引擎                        | 引擎 168 个测试文件全绿；`fields` 映射类型在编译期保证覆盖 `keyof TConfig` |
| 2 ✅ | worker `configSchemaToZod`，替换 7 个 `<game>CreateConfigSchema`                                                                                                                       | worker `schemas.test.ts` 全绿；新增边界内外对照测试                        |
| 3 ✅ | 客户端 `GameConfigForm` + `GameSettingsChoice` + `useGameConfigScreenState` + `createGameConfigScreen`                                                                                 | Board UI contract test 覆盖 create/edit/reset/内联错误四态                 |
| 4 ✅ | pictionary / fibking / storyrelay / drawguess 切换（纯字段 + `summary` / `extra`）                                                                                                     | 各游戏 config E2E 通过；旧 ConfigScreen 文件删除                           |
| 5 ✅ | avalon（`choice` + `extra: AvalonBoardPreview`）、undercover（`summary`）                                                                                                              | 同上                                                                       |
| 6 ✅ | `SettingsService` 泛化 + 旧键迁移；狼人杀 `GameRulesScreen` 切 `GameConfigForm`                                                                                                        | 狼人杀 config/rules E2E 通过；`rulesHandoff.contract.test.tsx` 通过        |
| 7 ✅ | 新游戏生成器模板 `__GAME_PASCAL__ConfigScreen.tsx.tmpl` 删除，`module.ts.tmpl` 改为 `config: (define) => define({...})`；`scripts/new-game.test.mjs`、`.agents/skills/new-game` 同步   | 当时的指令同步检查通过；生成一个临时游戏跑通 config E2E 后删除             |
| 8 ✅ | 文档：`room-shell-contract.md` §Configuration 改写为 schema 契约；`multigame-platform-design.md` §21.8 / §25 / §28.3 更新；`agents/path-rules/screens.md` 更新；本文件状态改为"已实施" | `docs/README.md` 索引一致；当时的指令同步检查通过                          |

## 10. 风险与处置结果

| 风险                                                          | 处置                                                                                                                                                              |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 越界反馈从 alert 改为禁用 + 内联，是可见行为变化              | 已落地；`FibConfigPage.expectIncrementDisabledAtMaximum` 替代原 alert 断言；配置 contract test 覆盖 inline issue + submit disabled                                |
| `AvalonPlayerCount` 等字面量联合与 `count` 的 `number` 不兼容 | `ConfigFieldSpec<TValue>` 用 `[TValue] extends [number]` 接受字面量联合；UI 中间态可能持有越界 number，`AvalonBoardPreview` 用 `isAvalonPlayerCount` 守卫后再索引 |
| `RoomCreationRequest.config` 仍是 `Record<string, unknown>`   | 未改；`toConfigRecord(config)` 为默认创建载荷                                                                                                                     |
| 记忆存储键迁移                                                | 读取时将顶层旧键并入 `rememberedGameConfigs.werewolf`，嵌套值优先；`SettingsService.test` 覆盖无存储 / 仅旧键 / 新旧并存三种起始状态                              |
| 生成器能力组合                                                | 生成器契约验证独立能力选项对应的模板接线，避免只覆盖某个固定预设组合                                                                                              |
| 引擎禁止 `as`                                                 | `checkConfigShape` 用类型谓词链（`isRecord` → `hasValidFields`）完成 unknown → `TConfig` 收窄，`isConfig` / `parseConfig` 复用它，架构契约测试通过                |

## 11. 文件清单（实际落地）

以下为迁移时的快照。查找现行设置持久化请从[用户设置存储](../packages/web/src/features/settings/services/userSettingsStorage.ts)进入。

### 新增

- `packages/game-engine/src/platform/config/configSchema.ts` + `__tests__/configSchema.test.ts`
- `packages/game-engine/src/platform/config/parseConfig.ts` + `__tests__/parseConfig.test.ts`；`contracts/stateConfigParsing.contract.test.ts`
- `packages/api-worker/src/platform/room/configSchemaZod.ts` + `__tests__/configSchemaZod.test.ts`
- `src/features/room/config/{GameConfigScreenDefinition,gameConfigFormModel,useGameConfigScreenState}.ts`、`{GameConfigForm,createGameConfigScreen}.tsx`、`__tests__/gameConfigFormModel.test.ts`
- `src/games/drawguess/screens/DrawGuessConfigEstimate.tsx`
- `src/games/avalon/screens/AvalonBoardPreview.tsx`

### 修改

- 7 个 `packages/game-engine/src/games/<game>/state/types.ts`（+ undercover `normalize.ts`、fibking `engine.ts`）与 `public.ts`；`werewolf/domain/models/Template.ts`
- `packages/game-engine/package.json` exports、`platform/__tests__/architecture.contract.test.ts`
- 7 个 `packages/api-worker/src/games/<game>/schemas.ts`
- `src/games/model/defineClientGameModule.ts`（`ConfigScreen` → `config: (define) => …`）
- 7 个 `src/games/<game>/module.ts`
- `src/games/werewolf/screens/GameRulesScreen/GameRulesScreen.tsx`、`ConfigScreen/useConfigScreenState.ts`
- `src/features/settings/services/SettingsService.ts`
- [GameSettings.tsx](../packages/web/src/components/GameSettings.tsx)（`GameSettingsChoice`、`GameSettingsDuration`）、`GameSettings.css`；计数和增减键见 [Stepper.tsx](../packages/web/src/components/Stepper.tsx)。
- `src/testids.ts`、`jest.setup.ts`、`e2e/pages/{Fib,Pictionary}ConfigPage.ts`、`e2e/specs/{avalon,undercover,drawguess,storyrelay,fibking,fibking-responsive,werewolf-config,room-narration}.spec.ts`
- `scripts/lib/new-game/templates/**`（engine `types.ts` / `public.ts`、worker `schemas.ts`、client `module.ts`）、`scripts/new-game.test.mjs`、`.agents/skills/new-game/SKILL.md`
- `docs/room-shell-contract.md`、`docs/multigame-platform-design.md`、`agents/path-rules/screens.md`、`docs/README.md`

### 删除

- `src/games/{avalon,drawguess,undercover,storyrelay}/screens/*ConfigScreen.tsx`
- `src/games/fibking/screens/ConfigScreen/`、`src/games/pictionary/screens/ConfigScreen/`
- `src/games/{fibking,pictionary}/navigation/types.ts`（无引用）
- `GameSettingsDurationOptions`、`isAvalonVoteMode`、`isValidPictionaryPlayerCount`
- `scripts/lib/new-game/templates/shared/src/games/__GAME_ID__/screens/__GAME_PASCAL__ConfigScreen.tsx.tmpl`

## 12. 开放问题（已关闭）

1. `confirmOnEnable` 等中文文案归属：放在引擎 schema，与 `ROLE_SPECS.displayName` 同策略。已按此实施。
2. `choice` 的呈现：统一用 `GameSettingsChoice` radio pill（阿瓦隆 2 项、卧底 11 项均可换行排布），不再区分分段 / 单选行，不加 `presentation` 字段。
