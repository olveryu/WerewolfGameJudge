<div align="center">

# 🐺 狼人杀电子法官

**不用法官的线下聚会游戏平台**

12 个游戏 · 一间房 · 一个 4 位房间码，全桌一起玩

[![Live](https://img.shields.io/badge/▶_立即玩-werewolfgamer.com-blue?style=for-the-badge)](https://werewolfgamer.com)
[![CI](https://github.com/olveryu/WerewolfGameJudge/actions/workflows/ci.yml/badge.svg)](https://github.com/olveryu/WerewolfGameJudge/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/olveryu/WerewolfGameJudge?style=flat-square&logo=github)](https://github.com/olveryu/WerewolfGameJudge/stargazers)

[English](./README.en.md) · [隐私说明](PRIVACY.md) · [更新日志](CHANGELOG.md)

<img src="packages/web/src/assets/game-art/werewolf.webp" alt="狼人杀主视觉：月夜下的狼人" width="820">

</div>

---

## ⚡ 30 秒上手

1. **房主**打开 [werewolfgamer.com](https://werewolfgamer.com)，选游戏、创建房间
2. 把 **4 位房间码**发给同桌的朋友
3. 朋友输码入座，房主点「分配角色」或「开始游戏」开局——之后跟着 App 的提示玩

手机浏览器和微信小程序都能玩，同一间房：小程序（搜「狼人面杀电子裁判助手」）用微信登录，打开即玩，它在 web-view 里加载的就是同一个网页版。网页版免登录可看首页与图鉴，创建房间需先登录（邮箱或匿名访客一键进入），也可添加到手机主屏幕像 App 一样用。

---

## 🎮 游戏一览

<table>
  <tr>
    <td width="50%">
      <img src="packages/web/src/assets/game-art/werewolf.webp" alt="狼人杀主视觉" width="100%">
      <br><b>🐺 狼人杀</b> · 按板子定（预设 12 人）
      <br>首夜由 App 主持：依次语音唤醒板子上有夜间行动的角色，正常情况下夜里无须有人手动推进；天亮时语音喊「天亮了，请睁眼」（不播报死讯），并自动结算；白天发言投票由玩家自行进行
    </td>
    <td width="50%">
      <img src="packages/web/src/assets/game-art/avalon.webp" alt="阿瓦隆主视觉" width="100%">
      <br><b>🏰 阿瓦隆</b> · 5–10 人
      <br>好坏两阵营轮流组队出任务：好人先赢下 3 个任务获胜，坏人靠破坏任务、连续否决或终局刺杀梅林翻盘
    </td>
  </tr>
  <tr>
    <td>
      <img src="packages/web/src/assets/game-art/fibking.webp" alt="瞎掰王主视觉" width="100%">
      <br><b>🤥 瞎掰王</b> · 4–20 人
      <br>每轮一个冷门词：老实人知道真实释义，瞎掰王现场编，大聪明听完所有人的描述后，由房主代其逐个点选座位辨真假
    </td>
    <td>
      <img src="packages/web/src/assets/game-art/undercover.webp" alt="谁是卧底主视觉" width="100%">
      <br><b>🕵️ 谁是卧底</b> · 4–12 人（白板需 6 人起）
      <br>多数人拿到同一个词，卧底拿一个相关但不同的词、白板没词；线下描述讨论，房主揭示出局者，系统自动判定胜负
    </td>
  </tr>
  <tr>
    <td>
      <img src="packages/web/src/assets/game-art/pictionary.webp" alt="画画接龙主视觉" width="100%">
      <br><b>🎨 画画接龙</b> · 4–20 人
      <br>每人写题后在「看文字作画」和「看画猜词」之间交替接龙，最后逐本、逐条回放每人的画册
    </td>
    <td>
      <img src="packages/web/src/assets/game-art/drawguess.webp" alt="经典你画我猜主视觉" width="100%">
      <br><b>✏️ 经典你画我猜</b> · 4–20 人
      <br>轮流一人作画、其余人在聊天里打字猜词，猜中按速度计分；画手按首个猜中者得分与后续猜中人数得分，全员猜中则画手本轮 0 分；每人画 2 轮后按总分排名
    </td>
  </tr>
  <tr>
    <td>
      <img src="packages/web/src/assets/game-art/storyrelay.webp" alt="轮流讲故事主视觉" width="100%">
      <br><b>📖 轮流讲故事</b> · 4–20 人
      <br>每人开一篇故事，后续每棒只能看到上一段续写，全部写完后逐篇、逐段揭晓全文；没有胜负，纯看一桌人能编多离谱
    </td>
    <td>
      <img src="packages/web/src/assets/game-art/spotmatch.webp" alt="一眼成对主视觉" width="100%">
      <br><b>👀 一眼成对</b> · 2–20 人
      <br>所有人同时找手牌与桌面公共牌的唯一共同图案，点中即出牌；先出完手牌者获胜，其余按剩余张数排名
    </td>
  </tr>
  <tr>
    <td>
      <img src="packages/web/src/assets/game-art/secrethitler.webp" alt="秘密希特勒主视觉" width="100%">
      <br><b>🗳️ 秘密希特勒</b> · 5–10 人
      <br>自由派与法西斯两阵营选举政府、秘密施行政策：自由派施行五项自由派政策或处决希特勒获胜；法西斯施行六项法西斯政策，或在法西斯政策达到三项后让希特勒当选总理获胜
    </td>
    <td>
      <img src="packages/web/src/assets/game-art/decrypto.webp" alt="解码战主视觉" width="100%">
      <br><b>🔐 解码战</b> · 4–8 人
      <br>两队各有四个秘密词，出题人用三条线索传递三位密码；队友破解本队密码，同时尝试拦截对手。累计拦截两次获胜，累计误解两次落败
    </td>
  </tr>
  <tr>
    <td>
      <img src="packages/web/src/assets/game-art/drawbluff.webp" alt="画里有话主视觉" width="100%">
      <br><b>🖼️ 画里有话</b> · 4–15 人
      <br>每人从三个秘密题目里选一个，同时作画；轮流亮画时，其他人编假答案混进真题，再投票找真题。猜中、画被猜中、假答案骗到人都得分，按总分排名
    </td>
    <td>
      <img src="packages/web/src/assets/game-art/forehead.webp" alt="猜猜我是谁主视觉" width="100%">
      <br><b>🤔 猜猜我是谁</b> · 2–8 人
      <br>每人抽到一张身份牌，只有自己看不见；轮流向大家提是非问题，从自己的候选牌里把它找出来。每问一个问题、每猜错一次各算 1 枚罚签，罚签最少的猜中者获胜
    </td>
  </tr>
  <tr>
    <td>
      <img src="packages/web/src/assets/game-art/toolbox.webp" alt="聚会工具主视觉" width="100%">
      <br><b>🎲 聚会工具</b> · 身份牌未开始时进房自动入座
      <br>摇骰子、发身份，聚会道具随手用；不判胜负，不计战绩与奖励
    </td>
    <td>
      <br><b>…以及同一套房间</b>
      <br>12 个游戏共用同一套房间、座位、断线重连与对局记录，聚会工具也开在同一套房间里，都在同一个 App 里玩。
    </td>
  </tr>
</table>

---

## 📱 界面一览

<table>
  <tr>
    <td align="center"><img src="e2e/visual/__screenshots__/home-signed-out.png" width="160" alt="首页"><br><sub>首页 · 创建 / 进入房间</sub></td>
    <td align="center"><img src="e2e/visual/__screenshots__/game-picker-entry.png" width="160" alt="创建游戏"><br><sub>创建游戏 · 主游戏与小游戏</sub></td>
    <td align="center"><img src="e2e/visual/__screenshots__/werewolf-encyclopedia.png" width="160" alt="狼人杀玩法"><br><sub>狼人杀玩法 · 50 角色 / 28 板子</sub></td>
    <td align="center"><img src="e2e/visual/__screenshots__/gacha-five-pack.png" width="160" alt="开卡包"><br><sub>卡包 · 一包 5 张</sub></td>
  </tr>
</table>

---

## 🙅 为什么不用真人法官

线下玩这类游戏，总要有人当主持——而主持的人不能玩：

- 🙅 法官/主持只能旁观，一局都参与不了
- 📖 新手主持容易记混流程、漏判胜负
- 🔇 口述推进效率低，身份和阶段一多就出错

这个 App 接管主持工作：按游戏需要发身份或词、推进阶段、结算，有胜负的游戏还判胜负；狼人杀不判胜负，App 只主持首夜、天亮与警长竞选；狼人杀、阿瓦隆、秘密希特勒还有语音播报。**所有人，包括房主，都是玩家。**

---

## ✨ 平台特性

|                            |                                                                                                                                                                         |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 📱 **多设备实时同步**      | 4 位房间码加入，操作经服务端处理后由 WebSocket 实时推送给全房间                                                                                                         |
| 🔌 **断线自动恢复**        | 游戏状态持久化在 Cloudflare Durable Objects（边缘 SQLite），重连自动恢复到最新状态                                                                                      |
| 🎰 **卡包收集 · 等级成长** | 每局得 XP 与 1 个卡包，每包 5 张，收集头像、头像框、座位装饰、名字样式、宠物、座位动画共 **1000+ 件**，5 级稀有度（Common → Mythic），每包至少 1 张稀有以上；等级无上限 |
| 🌐 **跨平台**              | 手机浏览器 · 微信小程序（web-view），同一间房                                                                                                                           |

---

## 🐺 狼人杀专区（招牌游戏）

- 🔊 **首夜语音主持**：依次语音唤醒板子上有夜间行动的角色，正常情况下夜里无须有人手动推进，房主也能入座当玩家、和大家一起闭眼；配 BGM 与音效
- 🎭 **50 种角色 · 28 套预设板子**：神职、特殊狼人与第三方角色都有，预设均为 12 人局，另支持自定义板子——[预设板子参考](docs/PRESET_BOARDS.md)
- 🤖 **AI 规则助手**：点角色卡上的 AI 气泡，随时问技能细节与策略（Gemini 3.5 Flash Lite，Worker 代理）
- ☀️ 白天发言、投票、放逐由玩家同桌进行——App 主持首夜、天亮与警长竞选，这是狼人杀最需要法官的部分

---

## 🏗 架构

```
┌─────────────────────────────────────────────────┐
│          Cloudflare Worker（游戏逻辑权威）         │
│  ┌──────────┐  ┌───────────┐  ┌──────────────┐  │
│  │ REST API │  │ game-engine│  │ Durable Object│  │
│  │ (Auth +  │  │ (纯逻辑)  │  │  (GameRoom)  │  │
│  │  Game)   │  │           │  │  WebSocket   │  │
│  └────┬─────┘  └─────┬─────┘  └──────┬───────┘  │
│       └──────────────┴───────────────┘           │
│            Cloudflare D1 · R2                     │
└─────────────────────┬───────────────────────────┘
          手机浏览器 · 微信小程序（web-view）
           WebSocket 提交命令与同步状态 · 房主播放音频
```

三层结构：**平台层**共用房间、座位、连接、重连与广播管线；**游戏层**每个游戏有独立状态机与规则（`packages/game-engine/src/games/<game>/` 与 `packages/web/src/games/<game>/`）；**目录层**在引擎、Worker、客户端各只有一个穷尽式 catalog，漏注册会在编译期或契约测试中失败。

核心约束：服务端是唯一游戏逻辑权威，客户端不做逻辑决策；所有客户端平等，Host 只是 UI 与音频角色；`GameState` 是单一真相源，服务端读-算-写-广播。

技术栈：React 19 · Vite 8 · TypeScript 6 · Cloudflare Workers / D1 / R2 / Durable Objects · Vitest · Playwright · Sentry

---

## 🛠 开发

```bash
pnpm install          # 安装依赖
pnpm run dev          # 自动迁移和安全 seed 本地 D1，然后启动 Worker + Vite
pnpm --filter @game-judge/web run dev:admin-mock  # 仅启动管理后台 UI 模拟，不需要 Worker 或 D1

# 可选：仅初始化本地 D1，不启动服务器
node scripts/setup-local-dev.mjs
```

首次启动创建 `dev@test.local` / `dev123`（全奖励解锁）并导入共享示例词库。
每次启动按最新奖励目录给该开发账号补齐缺失奖励，补入新增示例词，不覆盖进度、手改词或禁用状态；初始化失败时不启动服务器。
本地数据库位于当前工作树的 `packages/api-worker/.wrangler/state`，不会操作远程数据库。
端口被占用时自动选择可用端口，并将 Vite 连接到本次启动的 Worker；访问启动日志中的 Web 地址。
Worker 默认使用 `127.0.0.1:8787`，被占用时由系统分配可用端口。
缺失的 `JWT_SECRET` 会生成并保存在 Worker 的 `.env.local`（已有 `.dev.vars` 时补入该文件），
后续启动复用密钥；已有密钥不会覆盖。任一服务器退出时另一服务器也会停止。

管理后台 UI 模拟模式登录密码为 `local-admin`。数据由浏览器内存中的 MSW fixtures 提供，写操作仅在当前标签页有效；普通 `pnpm run dev` 和生产构建不会启用模拟 API。

本地按改动范围运行检查，完整质量门禁和 E2E 由 CI 执行。命令和代码约定见 [AGENTS.md](AGENTS.md#commands)，[发布 PR 与恢复](docs/DEPLOYMENT.md#release-process)另有说明。新游戏可用 `pnpm run new-game` 从生成器脚手架起步，接入清单见多游戏平台设计文档。

---

## 📚 文档

完整索引见 [docs/README.md](docs/README.md)。常用入口：

- [多游戏平台设计](docs/multigame-platform-design.md) · [房间壳契约](docs/room-shell-contract.md) · [部署指南](docs/DEPLOYMENT.md)
- 各游戏设计：[阿瓦隆](docs/avalon-game-design.md) · [瞎掰王供词](docs/fibking-word-supply.md) · [谁是卧底](docs/undercover-game-design.md) · [画画接龙](docs/pictionary-game-design.md) · [经典你画我猜](docs/drawguess-game-design.md) · [轮流讲故事](docs/story-relay-game-design.md) · [一眼成对](docs/spotmatch-game-design.md) · [秘密希特勒](docs/secrethitler-game-design.md) · [解码战](docs/decoding-battle-game-design.md) · [画里有话](docs/drawbluff-game-design.md) · [猜猜我是谁](docs/forehead-game-design.md) · [聚会工具](docs/tabletop-toolbox-proposal.md)
- [设计系统](docs/DESIGN.md) · [实时链路](docs/realtime-link-redesign.md) · [狼人杀线下操作流程](docs/offline-sop.md)
- [卡包系统](docs/gacha-system-design.md) · [成长系统](docs/growth-system-design.md)
- AI 编码助手配置：[AGENTS.md](AGENTS.md) · [docs/agent-config.md](docs/agent-config.md)

---

## ❓ 常见问题

<details>
<summary><b>需要注册账号吗？</b></summary>

微信小程序内用微信登录，无需单独注册。网页版浏览首页与图鉴不用登录；创建房间需先登录，支持邮箱账号或匿名访客一键进入——需要保存自定义板子等数据时建议用邮箱账号。

</details>

<details>
<summary><b>每个游戏都自动主持吗？</b></summary>

是的。12 个游戏都由服务端推进阶段并结算，有胜负的游戏还由服务端判胜负（狼人杀不判胜负，只主持首夜、天亮与警长竞选），共用同一套房间与断线恢复；需要同桌口头进行的环节（卧底的描述、狼人杀的白天发言）由玩家线下进行，App 给出阶段提示。

</details>

<details>
<summary><b>游戏数据存储在哪里？</b></summary>

游戏状态在 Cloudflare Durable Objects（边缘 SQLite），房间元数据在 D1，房间创建满 24 小时后自动清理。AI、错误监控、邮件与反馈等外部服务处理的数据、用途与保留规则见[隐私说明](PRIVACY.md)。

</details>

<details>
<summary><b>可以自定义狼人杀板子吗？</b></summary>

可以。除了 28 套预设模板，可自由组合角色创建自定义模板并保存复用。

</details>

---

## 贡献

欢迎 Bug 报告、功能建议与代码 PR。请参阅 [CONTRIBUTING.md](CONTRIBUTING.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)；发现安全漏洞请看 [SECURITY.md](SECURITY.md)。

## 贡献者

<a href="https://github.com/olveryu/WerewolfGameJudge/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=olveryu/WerewolfGameJudge" alt="贡献者" />
</a>

## 许可证

[MIT](LICENSE) © 2024-present
