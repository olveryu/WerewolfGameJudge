# SeatAdapter 字段填充规范

`RoomSeatViewModel`（`src/features/room/model/RoomSeatDataSource.ts`）是各游戏向共享 `RoomSeatBoard` 提供座位数据的契约。

## 字段语义

| 字段                 | 类型                          | 语义                          | 填充规则                                                                   |
| -------------------- | ----------------------------- | ----------------------------- | -------------------------------------------------------------------------- |
| `seat`               | `number`                      | 座位索引（0-based）           | 游戏直接透传座位索引                                                       |
| `player`             | `RoomSeatPlayer \| null`      | 座位上的玩家，null 表示空座   | 有玩家坐则填玩家对象，否则 null                                            |
| `isSelf`             | `boolean`                     | 是否是当前用户自己的座位      | `player.userId === currentUser.id`                                         |
| `highlight`          | `RoomSeatHighlight`           | 座位高亮状态                  | 游戏按阶段设置（如投票中被指、夜间行动目标等）；无特殊状态填 `'none'`      |
| `secondaryLabel`     | `string \| null`              | 座位副标签（如 bot 身份显示） | 由游戏按阶段和权限填充；隐藏身份游戏的 bot 身份仅房主可见，其他观众填 null |
| `disabledReason`     | `string?`                     | 座位禁用原因（可选）          | 座位不可点时填原因，否则省略                                               |
| `showReadyBadge`     | `boolean`                     | 是否显示准备徽章              | 大厅阶段已准备的玩家填 true                                                |
| `statusBadge`        | `RoomSeatStatusBadge \| null` | 状态徽章                      | 有状态（如掉线、托管）则填，否则 null                                      |
| `indicators`         | `RoomSeatIndicators \| null`  | 独立身份、选择与行动进度      | 不启用时填 null，保持原有徽标布局；标记位置、选择文字和进度由游戏提供      |
| `isStatusEmphasized` | `boolean`                     | 状态是否强调显示              | 需要引起注意的状态填 true                                                  |
| `showLevel`          | `boolean`                     | 是否显示玩家等级              | 游戏决定；一般填 true                                                      |
| `decorationsEnabled` | `boolean`                     | 是否启用装饰                  | 玩家装备了装饰则 true                                                      |

## 各游戏 checklist

### Werewolf（基准）

- [x] `secondaryLabel`：房主可见 bot 身份；其他观众不显示
- [x] `highlight`：夜间/投票阶段高亮
- [x] `statusBadge`：托管/掉线状态

### Avalon

- [x] `secondaryLabel`：房主可见 bot 身份；其他观众不显示（2026-10-08 补，2026-11-18 收紧）
- [x] `indicators.selection`：顶部按座号显示预选、提案和任务队伍，正式队员保留头像勾选；昵称下不重复「队员」「预选」。刺杀目标仍显示文字，不影响接管高亮。
- [x] `indicators.markers`：头像底部内侧直接显示组队者、湖仙文字，无需点击；双身份并列，窄屏不足时换行。
- [x] 湖仙读取 `state.ladyHolderSeat`，9/10 人从发牌后持续显示，仅在服务端确认转移后移动；不显示查验结果。
- [x] `indicators.progressLabel`：昵称下方紧凑显示可见的夜间确认进度，不显示逐座已投票或已出牌，无内容不预留空行。

### Fibking

- [ ] 全字段待对齐

### Secret Hitler

- [x] `secondaryLabel`：房主可见 bot 身份；其他玩家和旁观者不显示

### Undercover

- [ ] 全字段待对齐

### Pictionary / Drawguess / Storyrelay

- 无座位盘，不适用
