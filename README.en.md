<div align="center">

# 🐺 Werewolf Game Judge

**The in-person party-game platform that needs no judge**

12 games · one room · one 4-digit code, and the whole table plays

[![Live](https://img.shields.io/badge/▶_Play_Now-werewolfgamer.com-blue?style=for-the-badge)](https://werewolfgamer.com)
[![CI](https://github.com/olveryu/WerewolfGameJudge/actions/workflows/ci.yml/badge.svg)](https://github.com/olveryu/WerewolfGameJudge/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/olveryu/WerewolfGameJudge?style=flat-square&logo=github)](https://github.com/olveryu/WerewolfGameJudge/stargazers)

[简体中文](./README.md) · [Privacy Notice](PRIVACY.md#english) · [Changelog](CHANGELOG.md)

<img src="packages/web/src/assets/game-art/werewolf.webp" alt="Werewolf key art: a werewolf under the full moon" width="820">

</div>

---

## ⚡ Playing in 30 Seconds

1. **The host** opens [werewolfgamer.com](https://werewolfgamer.com), picks a game, and creates a room
2. Share the **4-digit room code** with the table
3. Friends enter the code and take a seat; the host starts the game with Assign Roles (分配角色) or Start Game (开始游戏), and from there everyone follows the app's prompts

Play in a phone browser or in the WeChat Mini Program, in the same room. The Mini Program (search "狼人面杀电子裁判助手") signs you in with WeChat and is ready to play as soon as it opens; it loads the same web version in a web-view. On the web, the home page and game guides are open without an account; creating a room asks you to sign in first (email, or one-tap anonymous guest). The web version can also be added to your home screen and used like an app.

---

## 🎮 Games at a Glance

<table>
  <tr>
    <td width="50%">
      <img src="packages/web/src/assets/game-art/werewolf.webp" alt="Werewolf key art" width="100%">
      <br><b>🐺 Werewolf</b> · Set by board (presets: 12)
      <br>The app hosts Night 1: voice narration wakes, in turn, the roles on the board that act at night, and under normal conditions nobody has to advance the night by hand; at dawn the narration calls "Dawn has come, open your eyes" (天亮了，请睁眼) without announcing deaths, and dawn is resolved automatically; daytime discussion and voting stay with the players
    </td>
    <td width="50%">
      <img src="packages/web/src/assets/game-art/avalon.webp" alt="Avalon key art" width="100%">
      <br><b>🏰 Avalon</b> · 5–10 players
      <br>Good and evil take turns building quest teams: good wins 3 quests first, evil flips it by sabotaging quests, forcing repeated rejections, or assassinating Merlin at the end
    </td>
  </tr>
  <tr>
    <td>
      <img src="packages/web/src/assets/game-art/fibking.webp" alt="FibKing key art" width="100%">
      <br><b>🤥 FibKing</b> · 4–20 players
      <br>One obscure word per round: the Honest know the real definition, the FibKing bluffs one, and the Brain listens to everyone — then the host taps seats one by one on the Brain's call to sort truth from bluff
    </td>
    <td>
      <img src="packages/web/src/assets/game-art/undercover.webp" alt="Undercover key art" width="100%">
      <br><b>🕵️ Undercover</b> · 4–12 players (blank slate needs 6+)
      <br>Most players share one word, the undercover gets a related but different word, the blank slate gets nothing; describe and discuss in person, the host reveals eliminations, the system calls the winner
    </td>
  </tr>
  <tr>
    <td>
      <img src="packages/web/src/assets/game-art/pictionary.webp" alt="Pictionary Relay key art" width="100%">
      <br><b>🎨 Pictionary Relay</b> · 4–20 players
      <br>Everyone writes a prompt, then relays alternate between drawing a phrase and guessing a drawing, ending with each player's gallery replayed in turn, entry by entry
    </td>
    <td>
      <img src="packages/web/src/assets/game-art/drawguess.webp" alt="Draw and Guess key art" width="100%">
      <br><b>✏️ Draw & Guess</b> · 4–20 players
      <br>Players take turns drawing while everyone else types guesses in chat; guesses score by speed; the drawer scores from the first correct guess plus each later one, and gets 0 for the round if everyone guesses it; 2 rounds per drawer, ranked by total score
    </td>
  </tr>
  <tr>
    <td>
      <img src="packages/web/src/assets/game-art/storyrelay.webp" alt="Story Relay key art" width="100%">
      <br><b>📖 Story Relay</b> · 4–20 players
      <br>Everyone starts a story and each next writer sees only the previous segment; once every story is complete, they are revealed story by story, segment by segment — no winners, just chaos
    </td>
    <td>
      <img src="packages/web/src/assets/game-art/spotmatch.webp" alt="Spot Match key art" width="100%">
      <br><b>👀 Spot Match</b> · 2–20 players
      <br>Everyone races at once to find the single symbol shared by their hand card and the center card; a match plays the card, the first to empty their hand wins, and the rest rank by cards left
    </td>
  </tr>
  <tr>
    <td>
      <img src="packages/web/src/assets/game-art/secrethitler.webp" alt="Secret Hitler key art" width="100%">
      <br><b>🗳️ Secret Hitler</b> · 5–10 players
      <br>Liberals and Fascists elect governments and enact policies in secret: Liberals win by enacting five Liberal policies or executing Hitler; Fascists win by enacting six Fascist policies, or by electing Hitler Chancellor once three Fascist policies are in play
    </td>
    <td>
      <img src="packages/web/src/assets/game-art/decrypto.webp" alt="Decrypto key art" width="100%">
      <br><b>🔐 Decrypto</b> · 4–8 players
      <br>Each team holds four secret words, and its encryptor gives three clues for a three-digit code; teammates crack their own code while trying to intercept the other team's. Two interceptions win, two miscommunications lose
    </td>
  </tr>
  <tr>
    <td>
      <img src="packages/web/src/assets/game-art/drawbluff.webp" alt="Draw Bluff key art" width="100%">
      <br><b>🖼️ Draw Bluff</b> · 4–15 players
      <br>Everyone secretly picks one of three prompts and draws at the same time; as each drawing is shown, the others write fake answers to mix in with the real one, then vote for the real prompt. Guessing right, having your drawing guessed, and fooling others with a fake answer all score, ranked by total
    </td>
    <td>
      <img src="packages/web/src/assets/game-art/forehead.webp" alt="Guess Who I Am key art" width="100%">
      <br><b>🤔 Guess Who I Am</b> · 2–8 players
      <br>Everyone is dealt an identity card that only they cannot see; players take turns asking the table yes-or-no questions and pick their own card out of their candidates. Each question asked and each wrong guess costs one penalty, and the solver with the fewest penalties wins
    </td>
  </tr>
  <tr>
    <td>
      <img src="packages/web/src/assets/game-art/toolbox.webp" alt="Party Toolbox key art" width="100%">
      <br><b>🎲 Party Toolbox</b> · auto-seated unless an identity-card round is under way
      <br>Roll dice, deal identities, keep party props at hand; no winner, no match history or rewards
    </td>
    <td>
      <br><b>…all on the same room system</b>
      <br>All 12 games share the same rooms, seats, reconnection, and match history, and the Party Toolbox runs in the same rooms, all in one app.
    </td>
  </tr>
</table>

---

## 📱 App Tour

<table>
  <tr>
    <td align="center"><img src="e2e/visual/__screenshots__/home-signed-out.png" width="160" alt="Home"><br><sub>Home · create / join a room</sub></td>
    <td align="center"><img src="e2e/visual/__screenshots__/game-picker-entry.png" width="160" alt="Create a game"><br><sub>Create a game · main games and mini games</sub></td>
    <td align="center"><img src="e2e/visual/__screenshots__/werewolf-encyclopedia.png" width="160" alt="Werewolf guide"><br><sub>Werewolf guide · 50 roles / 28 boards</sub></td>
    <td align="center"><img src="e2e/visual/__screenshots__/gacha-five-pack.png" width="160" alt="Opening a card pack"><br><sub>Card packs · 5 cards a pack</sub></td>
  </tr>
</table>

---

## 🙅 Why No Human Judge?

In-person, these games always need a moderator — and the moderator doesn't get to play:

- 🙅 The judge only watches from the sidelines, game after game
- 📖 Inexperienced moderators mix up the flow and miss win conditions
- 🔇 Verbal pacing is slow, and errors creep in as roles and phases pile up

This app takes over the moderator's job: dealing identities or words where the game uses them, advancing phases, settling results, and deciding the winner in games that have one; Werewolf has no winner decision, and the app hosts only Night 1, dawn, and the sheriff election; Werewolf, Avalon, and Secret Hitler are also narrated by voice. **Everyone at the table — host included — is a player.**

---

## ✨ Platform Features

|                                 |                                                                                                                                                                                                                                                       |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 📱 **Real-time sync**           | Join with a 4-digit room code; every action is processed by the server and pushed to the whole room over WebSocket in real time                                                                                                                       |
| 🔌 **Auto-recovery**            | Game state persists in Cloudflare Durable Objects (edge SQLite); reconnecting restores the latest state                                                                                                                                               |
| 🎰 **Card packs & progression** | Every match earns XP and 1 card pack of 5 cards; collect **1,000+ items** — avatars, frames, seat flairs, name styles, pets, seat animations — across 5 rarity tiers (Common → Mythic), with at least 1 Rare or better in every pack; uncapped levels |
| 🌐 **Cross-platform**           | Phone browser · WeChat Mini Program (web-view), all in the same room                                                                                                                                                                                  |

---

## 🐺 Werewolf Spotlight (the flagship)

- 🔊 **Voice-narrated Night 1**: narration wakes, in turn, the roles on the board that act at night and, under normal conditions, nobody has to advance the night by hand, so the host can take a seat and close their eyes like everyone else; BGM and sound effects included
- 🎭 **50 roles · 28 preset boards**: gods, special wolves, and third-party roles all included; presets are all 12-player boards, custom boards supported — [Preset Boards](docs/PRESET_BOARDS.md)
- 🤖 **AI rules assistant**: tap the AI bubble on any role card to ask about skills and strategy (Gemini 3.5 Flash Lite, proxied by the Worker)
- ☀️ Daytime discussion, voting, and elimination stay at the table — the app hosts Night 1, dawn, and the sheriff election, the parts of Werewolf that most need a judge

---

## 🏗 Architecture

```
┌─────────────────────────────────────────────────┐
│       Cloudflare Worker (Game Logic Authority)    │
│  ┌──────────┐  ┌───────────┐  ┌──────────────┐  │
│  │ REST API │  │ game-engine│  │ Durable Object│  │
│  │ (Auth +  │  │ (pure     │  │  (GameRoom)  │  │
│  │  Game)   │  │  logic)   │  │  WebSocket   │  │
│  └────┬─────┘  └─────┬─────┘  └──────┬───────┘  │
│       └──────────────┴───────────────┘           │
│                 Cloudflare D1 · R2                 │
└─────────────────────┬───────────────────────────┘
     Phone browser · WeChat Mini Program (web-view)
       WebSocket commands and state sync · Host plays audio
```

Three layers: the **platform layer** shares rooms, seats, connections, reconnection, and the broadcast pipeline; the **game layer** gives each game its own state machine and rules (`packages/game-engine/src/games/<game>/` and `packages/web/src/games/<game>/`); the **catalog layer** composes all games through exactly one exhaustive catalog per runtime (engine, Worker, client), so a missing registration fails at compile time or in contract tests.

Core constraints: the server is the single authority for game logic and clients make no logic decisions; all clients are equal and the host is only a UI/audio role; `GameState` is the single source of truth, read-computed-written-broadcast by the server.

Tech stack: React 19 · Vite 8 · TypeScript 6 · Cloudflare Workers / D1 / R2 / Durable Objects · Vitest · Playwright · Sentry

---

## 🛠 Development

```bash
pnpm install          # Install dependencies
pnpm run dev          # Migrate and safely seed local D1, then start Worker + Vite
pnpm --filter @game-judge/web run dev:admin-mock  # Admin console UI mock only; no Worker or D1 needed

# Optional: initialize local D1 without starting servers
pnpm -F @game-judge/api-worker db:migrate:local
pnpm -F @game-judge/api-worker db:seed:local
```

The first start creates `dev@test.local` / `dev123` with all rewards unlocked and
sample words for four word-bank games, including 24 local Decrypto keywords. Later starts only insert missing data;
accounts, progress and word edits are preserved. Initialization failures prevent
server startup. Local state lives in this worktree's
`packages/api-worker/.wrangler/state`; no remote database is touched.
Occupied ports are skipped, and Vite connects to the Worker started by this run;
open the Web URL printed at startup. The Worker defaults to `127.0.0.1:8787` and
uses an OS-assigned port when occupied. A missing `JWT_SECRET` is generated and
persisted in the Worker's `.env.local` (or appended to an existing `.dev.vars`)
and reused on later starts; existing keys are preserved. Both servers stop when
either exits.

The admin console UI mock signs in with the password `local-admin`. Its data comes from MSW
fixtures held in browser memory, and writes last only for the current tab; plain `pnpm run dev`
and production builds never enable the mock API.

Choose local checks for the affected area from [AGENTS.md](AGENTS.md#commands). CI runs the full quality and E2E gates. See [release PRs and recovery](docs/DEPLOYMENT.md#release-process). New games can start from the generator scaffold with `pnpm run new-game`. See the multi-game platform design doc for the registration checklist.

---

## 📚 Docs

The full index is [docs/README.md](docs/README.md). Common entry points:

- [Multi-game Platform Design](docs/multigame-platform-design.md) · [Room Shell Contract](docs/room-shell-contract.md) · [Deployment Guide](docs/DEPLOYMENT.md)
- Game designs: [Avalon](docs/avalon-game-design.md) · [FibKing Word Supply](docs/fibking-word-supply.md) · [Undercover](docs/undercover-game-design.md) · [Pictionary Relay](docs/pictionary-game-design.md) · [Draw & Guess](docs/drawguess-game-design.md) · [Story Relay](docs/story-relay-game-design.md) · [Spot Match](docs/spotmatch-game-design.md) · [Secret Hitler](docs/secrethitler-game-design.md) · [Decrypto](docs/decoding-battle-game-design.md) · [Draw Bluff](docs/drawbluff-game-design.md) · [Guess Who I Am](docs/forehead-game-design.md) · [Party Toolbox](docs/tabletop-toolbox-proposal.md)
- [Design System](docs/DESIGN.md) · [Realtime Link](docs/realtime-link-redesign.md) · [Werewolf Offline Gameplay SOP](docs/offline-sop.md)
- [Card Pack System](docs/gacha-system-design.md) · [Growth System](docs/growth-system-design.md)
- AI coding agent configuration: [AGENTS.md](AGENTS.md) · [docs/agent-config.md](docs/agent-config.md)

---

## ❓ FAQ

<details>
<summary><b>Do I need to register?</b></summary>

In the WeChat Mini Program you sign in with WeChat — no separate registration. On the web, the home page and the game guides need no account; creating a room asks you to sign in, by email or as a one-tap anonymous guest. Use an email account if you want to keep custom boards and similar data.

</details>

<details>
<summary><b>Is every game auto-judged?</b></summary>

Yes. In all 12 games the server advances phases and settles results, and decides the winner in games that have one (Werewolf has no winner decision; the app hosts only Night 1, dawn, and the sheriff election), on the same room and reconnection machinery. Steps that belong at the table (Undercover descriptions, Werewolf daytime discussion) stay with the players, with the app prompting each phase.

</details>

<details>
<summary><b>Where is game data stored?</b></summary>

Game state is stored in Cloudflare Durable Objects (edge SQLite), with room metadata in D1. Rooms are automatically cleaned up 24 hours after creation. Features such as AI, error monitoring, email, and feedback use external services; see the [Privacy Notice](PRIVACY.md#english) for the data processed, purposes, and retention rules.

</details>

<details>
<summary><b>Can I create custom Werewolf boards?</b></summary>

Yes. Beyond the 28 preset templates, you can freely combine roles to create custom templates and save them for future use.

</details>

---

## Contributing

Bug reports, feature suggestions, and PRs are all welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md); for security issues see [SECURITY.md](SECURITY.md).

## Contributors

<a href="https://github.com/olveryu/WerewolfGameJudge/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=olveryu/WerewolfGameJudge" alt="Contributors" />
</a>

## License

[MIT](LICENSE) © 2024-present
