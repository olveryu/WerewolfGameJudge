# 进行中舞台布局（你画我猜 / 画画接龙 / 轮流讲故事 / 一眼成对 / 画里有话）

> 状态：设计已确认（2026-11-10），并按本文落实到正式页面。第 4 节的分节名单、第一行让位与 `RoomTaskFrame` 键盘/溢出日志也适用于解码战、一眼成对与画里有话。
> 历史设计样例：评审通过的静态 mock（375×667 / 390×844 / 320×568 / 768×1024 四档）。不规定未来座位排布；共享规则以[房间决策](DESIGN.md#room-decisions)为准。
> 归属：共享部分改 `RoomShell`，规则写回 [room-shell-contract.md](room-shell-contract.md)。

## 1. 问题

这三款游戏进行中时，一屏同时堆了：标题栏、对局工作区自带的标题与倒计时、`AnsweringTopBar`（倒计时环 + 头像串）、
接管横幅、底部面板（「第 n 步 / 共 m 步」进度行 + 房主任务卡里的「主持管理 · 全部操作」入口）、右下角接管浮钮。
进行中三款游戏的房主任务都是 `null`，底部面板只剩一行进度和一个入口，却稳定吃掉一整块高度；画布和编辑框被压到最小。

## 2. 目标布局

自上而下四段，画布 / 编辑框拿走全部剩余高度：

| 段            | 内容                                                                                                                                                                                                                                                              | 归属                                   |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| 标题栏        | 返回、房间号、分享；「菜单」入口；头像                                                                                                                                                                                                                            | `RoomShell`                            |
| 信息条（HUD） | 一行 chip：游戏信息（第几棒 / 第几轮 / 题目提示 / 活动阶段）、名单 chip、倒计时 chip（接力类——画画接龙、故事接龙——不设活动芯片，阶段由舞台标题承载）；第二行可显示接管 chip、次要信息（我的分数）和游戏提供的轻量操作；下方一条倒计时细条；窄屏优先保留首行倒计时 | `RoomShell` 渲染，游戏给模型与可选操作 |
| 主区          | 任务标题或题目、画布 / 上一棒内容 / 编辑框；你画我猜的猜词摘要条（宽屏为侧栏）                                                                                                                                                                                    | 游戏                                   |
| 底部操作区    | 画图工具栏 + 整宽主按钮，或输入框 + 发送                                                                                                                                                                                                                          | 游戏                                   |

## 3. 决策

1. **适用范围**：只在三款游戏的「进行中」阶段——你画我猜 `wordSelect` / `drawing` / `roundEnd`，
   接龙两款 `answering` / `transition`。大厅、画廊、终局（有复盘、重新开始）与其他游戏不变。
2. **舞台菜单**：舞台阶段由标题栏的「菜单」按钮打开；手册、配置和可用的阶段操作都从菜单进入，
   不渲染底部面板。舞台阶段房主任务必须为 `null`、底部动作必须为空，违反即抛错（fail fast）。
3. **机器人接管**：并入名单。名单 chip 点开底部抽屉，按游戏选定的分节列出所有在座玩家
   （`progress`：「正在行动 / 未完成 / 已完成」；`teams`：按队分节，节标题带队色），每行的逐座进度不变；
   房主未接管时，未完成的机器人行带「接管」按钮。删除 `BotTakeover` 浮钮与 `TakeoverSheet`。
   你画我猜也有名单 chip；机器人画手剩余不到 30 秒且无人接管时 chip 带「!」。
   游戏可为名单行提供「资料」按钮（`onOpenRosterProfile`，猜猜我是谁）；不提供时名单行不变。
4. **接管状态**：舞台阶段不渲染 `ControlledSeatBanner`，改为信息条里的「代 N 号 · 退出」chip
   （沿用 `controlledSeatBanner` / `controlledSeatReleaseButton` 测试 id）。名单放在第一行
   （`rosterPlacement: 'primary'`，解码战与一眼成对）时，接管 chip 与名单键、倒计时一起组成第一行的尾组；
   放不下按第 4 节的让位顺序逐级收紧，不另起第二行。其余游戏的接管 chip 仍在第二行。
5. **步进进度**：舞台阶段的「第 n 步」进度不再进底部面板，改为游戏信息 chip（「第 3/6 棒」）。两款接龙用同一份棒次数据画分段墨迹，朱砂标当前棒，独立于交稿人数和计时；
   画画接龙的揭晓进度由画册和棒次展示，不另加底部进度行。
6. **画图工具栏**：保留全部功能（工具面板、颜色面板含最近使用与 HSV、粗细、撤销 / 重做、清空），
   按钮改纯图标、保留可访问名称，降低一行高度。
7. **倒计时**：有固定时长的阶段使用信息条 chip + 细条；剩余 ≤ 10 秒变红；到 0 显示「切换中」。画廊标题计时与信息条同一组件，剩 10 秒内不变红。不限时作答不显示时钟。全员提交后，顶部名单键的进度替换为「5 秒后结算」和剩余时间细条，到 0 显示「结算中…」。名单和接管入口始终可用。
   替换 `AnsweringTopBar` 与你画我猜自带的倒计时。
8. **你画我猜互动与排名**：累计排名从信息条的游戏操作打开，可实时查看本局积分并列名次。与画里有话共用鲜花、鸡蛋、番茄的淡彩插画，入口保留短名，送出后朱圈标记。只在服务端确认新互动后飞入画布并呈现花束、蛋液或番茄飞溅，赠送者通过画布动画播报，不在底部重复列名。初始快照不重播，多个互动依序播放，减少动态效果时静态展示同一幅插画。

## 4. 共享模型

四款游戏统一复用 `RoomStageHud` 与 `RoomStagePanel` 的蓝灰描边、圆角、错位阴影和间距；游戏不复制这些视觉规则。
普通舞台由外壳放置信息条；需要嵌入的舞台可用 `element(renderHud)` 渲染同一个 HUD，并提供中间反馈和语义 tone。
嵌入只省去外边距，不移除共享边框；名单、倒计时、排名操作、机器人接管仍由共享组件保留。
名单的进度插画不控制本人标识或逐人状态。按队分组始终保留两者；按进度分组的手札名单用座号标记本人，仅将分组标题已完整表达的状态留给读屏，已交行另显示勾。其他逐人状态仍显示原文。
排行榜统一用共享 `RoomRanking`，三种 `kind`：`round`（本轮小榜，加分胶囊＋总分两列，列名由游戏给）、`standings`（局中累计榜）、`final`（终局排名，所有第 1 名合成一张冠军横幅，其余为色条行）；名次用共享 `rankByScore`（竞赛排名）或引擎给的名次，游戏只给行数据（数值文案、细节行、标签），组件只负责展示，不跨游戏导入实现。画作类游戏的答案揭晓统一用共享 `DrawingAnswerBanner`（主色横幅：答案、谁画的、猜中情况、可全屏的缩略图）。

`RoomShell` 的 `content` 新增第三种：

```ts
{
  kind: 'stage';
  hud: RoomStageHudModel;
  element: ReactElement;
}
```

```ts
interface RoomStageHudModel {
  rosterPlacement?: 'primary'; // 名单（与接管 chip）留在第一行尾组
  chips: readonly RoomStageChip[]; // 游戏信息，按顺序渲染在名单 chip 之前
  roster: RoomStageRosterModel | null; // 名单 chip + 抽屉
  timer: RoomStageTimerModel | null; // 倒计时 chip + 细条
  secondaryChips: readonly RoomStageChip[]; // 倒计时与接管 chip 之后（你画我猜的分数），窄屏先折行
}
interface RoomStageChip {
  key: string;
  label: string;
  detail: string | null;
  tone: 'neutral' | 'accent';
  compact?: { label: string; spoken: string }; // 让位第 4 级起显示的短文案；读屏始终读 spoken
}
interface RoomStageTimerModel {
  label: string;
  remainingSeconds: number | null;
  totalSeconds: number | null;
}
interface RoomStageRosterModel {
  chipLabel: string;
  title: string;
  sections: RoomStageRosterSections;
  pendingLabel: string; // 无状态徽标的座位显示的状态
  isUrgent: boolean;
}
type RoomStageRosterSections =
  | {
      kind: 'progress';
      groupTitles: { acting: string; pending: string; done: string };
      actingSeat: number | null; // 你画我猜的画手
    }
  | {
      kind: 'teams';
      teams: readonly {
        key: string;
        title: string;
        tone: 'teamA' | 'teamB';
        seats: readonly number[];
      }[];
    };
```

- 名单行由共享纯函数 `groupRoomStageRoster(source, { actingSeat, pendingLabel })` 从 `RoomSeatDataSource` 推导：
  在座玩家逐个归组（`actingSeat` → 正在行动；状态徽标 `tone === 'success'` → 已完成；其余 → 未完成），
  状态文字取徽标文案，无徽标取 `pendingLabel`。`sectionRoomStageRoster(source, roster)` 再按 `sections` 分节：
  `progress` 即三组；`teams` 按队列出，每个在座座位必须恰好属于一队（否则抛错），节内按座位号排序。
  游戏用同一函数算 chip 上的计数，名单不读游戏状态。名单调用方：你画我猜、画画接龙、轮流讲故事、一眼成对、
  画里有话用 `progress`，解码战用 `teams`。
- 名单在第一行（`rosterPlacement: 'primary'`）时名单键默认显示人形图标、人数与尾部箭头，让位第 1 级起只剩人形图标（见下表）；读屏始终读 `chipLabel`。
- 提交类阶段的座位徽标统一走 `submissionStatusBadge(labels, isDone)`：已交 `success`、未交 `muted`。
  还在作答是阶段的正常状态，不用 `warning`；`warning` 只用于需要处理的状态。
- 接管按钮读 `model.capabilities.canTakeOverBots`，接管中（`model.controlledSeat !== null`）不显示。
- 主区与底部操作区仍用 `RoomTaskFrame`（header = 本阶段的标题或题目，或空，footer = 底部操作区），沿用其键盘避让。
  `RoomTaskFrame` 必填 `gameType`：主体内容超出时按游戏记一次日志（键盘未开 `warn`、键盘打开 `info`，
  带 `overflowPx` 与视口高），不靠隐藏溢出掩盖；键盘是否打开由框架判定一次，插槽内的组件用
  `useRoomTaskKeyboard()` 读取（在框架外调用即抛错），据此切换各自的紧凑布局。

### 第一行让位

名单在第一行时，第一行是「首个游戏 chip ＋ context 插槽 ＋ 尾组（接管 chip、名单键、倒计时）」。
context 伸缩（`min-width: 0`），尾组不收缩。`RoomStageHud` 在挂载与每次尺寸或内容变化后的下一帧实测，
取第一个既不让第一行溢出、也不让 context 被挤到内容宽度以下的级别，写进第一行的 `data-fit`：

| 级别 | 让出的内容                                                           |
| ---- | -------------------------------------------------------------------- |
| 0    | 全部完整显示                                                         |
| 1    | 名单键只剩人形图标                                                   |
| 2    | 接管 chip 只剩图标与座位号                                           |
| 3    | 第一行间距收紧（接管 chip 与名单键之间除外，见下）                   |
| 4    | 带 `compact` 的 chip 换成短文案，解码战收紧轮次墨迹，保留战况入口    |
| 5    | 尾组折到第二行，左对齐（选择器 `[data-roster-placement='primary']`） |

接管 chip 里的「退出」使用与行内操作一致的 `sm` 文字键，触屏热区仍为至少 44×44px。与名单键之间始终保留 `--space-small`，
中心距不小于 44px，热区不重叠（画廊截图测试断言中心距）。解码战 390 宽：不代打第 0 级、代打不超过第 4 级，
都是单行（画廊截图测试断言）。

到第 5 级时记一次 `info` 日志（游戏、行宽、内容宽）。级别只由实测决定，不按视口宽度断点写死；
`data-fit` 属性变化不会再触发测量。

### 游戏的信息条模型

游戏的 HUD 模型由各游戏一个纯 builder 产出，房间屏与 UI 画廊共用同一份：解码战 `buildDecryptoStageHud`、
一眼成对 `buildSpotmatchStageHud`。画廊 `/__bench/ui/stage-hud/<game>` 用固定数据渲染真实 `RoomStageHud`，
截图钉住各宽度与接管组合下的让位结果。

## 5. 游戏改动

- **你画我猜**：倒计时、轮次、题目 / 提示、我的累计分进信息条；信息条内提供可打开的本局总排名（本轮结算阶段放在第一行计时左侧、信息条保持一行，其余阶段在第二行）；作画阶段窄屏把猜词流收成「最近两条 + N 条」摘要条，首条之前显示「还没有人猜／猜词记录」，可访问名称仍含总条数，
  点开是聊天式记录抽屉，一列排法下任何宽度都如此（左右并排只有分栏排法一套，猜词记录在分栏右栏）；画手的工具栏进底部操作区，猜词者的输入框进底部操作区；
  每轮结算榜在画手一行显示本轮收到的鲜花、鸡蛋、番茄图标计数，终局排名每人显示本局累计收到数（三项含 0，共享 `DrawingReactionCountList`）；
  分享复盘逐轮列出画手本轮收到数，最终排名在玩家姓名下显示本局累计；两处都按画手归属，只展示数量、不列赠送者；
  `roundEnd` 的底部等待句「等待本轮结算」删除，由信息条的「结算」倒计时承载。`wordSelect` 在服务端出题完成前没有
  截止时间（引擎 `deadlineAt: null`），这段时间信息条不显示倒计时，机器人画手也不标红。
- **画画接龙**：第几棒 chip、名单 chip；作画时 `RoomTaskHeading` 依次展示上一棒来源、原句和动作，上一棒未完成时不署名。画画接龙、画里有话、你画我猜用 `DrawingFit` 适配完整 4:3 画面。单列中 `RoomTaskFrame` 把题面、画纸和 `tools` 排成连续一组，余量留在组外，`footer` 的提交键或输入行钉底；分栏时画具和提交同在侧栏。
- **故事接龙**：第几棒 chip、名单 chip（无活动芯片）；上一段默认展开、最多占主区 45%、可收起成两行；编辑框填满剩余高度，字数在右下角。
- **画里有话**：选题、作画、编答案、投票、揭晓走 `RoomTaskFrame`，终局在工作区。

两款接龙的每一棒和画里有话的作画、编答案均不限时。按「完成编辑」后，以服务端确认作为完成标志；「继续编辑」只打开本地编辑器，不撤回已交版本。全员首次提交后固定 5 秒结算，修改不重置时间。截止时以最后确认的版本为准，不等待客户端再次交稿。投票也遵循同一截止规则。

画画接龙猜图和画里有话编答案共用横排操作区：左侧输入框，右侧操作按钮。倒计时期间继续编辑时，操作区只提示未提交的修改不会生效，不重复计时。

## 6. 契约与测试

- `room-shell-contract.md`：新增「舞台内容」一节；房主任务卡「唯一常驻房主入口」改为「非舞台内容时」；
  接管横幅、进度行在舞台内容下的替代写明。
- 三款游戏的引导矩阵：舞台阶段豁免理由由「底部进度行」改为「顶部信息条」。
- `pictionaryBottomProgress.test.ts` 改为只覆盖画廊；新增各游戏信息条模型测试、`groupRoomStageRoster` 测试、
  `RoomShell` 舞台渲染测试（标题栏主持管理、空底部断言、接管 chip、名单抽屉接管）。
- 删除 `AnsweringTopBar`、`answeringTopBarSeats`、`BotTakeover`、`TakeoverSheet` 及其测试。

## 7. 提交拆分

1. 共享：舞台内容、信息条、名单抽屉、标题栏主持管理、工具栏纯图标；契约文档。
2. 你画我猜迁移。
3. 画画接龙迁移。
4. 故事接龙迁移；`BotTakeover` 浮钮与 `TakeoverSheet` 随之无人使用，同一提交删除。
5. 删除废弃代码（`AnsweringTopBar`、`answeringTopBarSeats`）。

每步跑受影响范围的单测、web typecheck、eslint / prettier（改动文件）、knip、根契约；最后在四档尺寸做一次浏览器验收。
