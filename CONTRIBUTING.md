# Contributing to WerewolfGameJudge

感谢你对本项目的关注！欢迎任何形式的贡献。

## Getting Started

1. Fork 本仓库
2. Clone 到本地：`git clone https://github.com/<your-username>/WerewolfGameJudge.git`
3. 安装依赖：`pnpm install`
4. 创建分支：`git checkout -b feat/your-feature`

## Development

开发、测试与检查见[命令参考](docs/agent-config.md#commands)，环境要求见[根指引](AGENTS.md#commands)。本地用 `pnpm run dev`（Worker + Vite），按改动范围选测并检查脚本和源码。PR 与 main 的 `ci-gate` 汇总[静态检查](.github/workflows/ci-static.yml)和[测试分片](.github/workflows/ci-tests.yml)，不调用本地聚合命令。

## Commit Convention

本项目使用 [Conventional Commits](https://www.conventionalcommits.org/)：

```
<type>(<scope>): <description>
```

| Type       | 用途     |
| ---------- | -------- |
| `feat`     | 新功能   |
| `fix`      | Bug 修复 |
| `refactor` | 重构     |
| `test`     | 测试     |
| `docs`     | 文档     |
| `chore`    | 杂务     |

commit message 会被 `commitlint` 自动校验。

## Pull Request

1. 确保 CI 的 `ci-gate` 通过（它汇总 CI 的全部必需 job）
2. PR 标题遵循 Conventional Commits 格式
3. 简要描述变更内容和动机

## 测试门禁 | Test Gates

以下约束由 contract 测试强制执行，规则以测试为准：

- 每个狼人杀预设板子恰好对应一个 board UI 测试，且禁止 `.skip` / `.only`：`packages/web/src/games/werewolf/room/__tests__/contracts/boardUICoverage.contract.test.ts`
- 狼人杀引擎（`packages/game-engine/src/games/werewolf`、`packages/game-engine/src/platform/steps`）中角色文件以外的代码不点名具体角色（测试内有白名单），每个角色恰好声明一次：`packages/game-engine/src/games/werewolf/roles/__tests__/roleOwnership.contract.test.ts`、`packages/game-engine/src/games/werewolf/roles/__tests__/roleSteps.contract.test.ts`

另有一条约定（目前没有测试强制，见 `packages/game-engine/src/games/werewolf/domain/models/__tests__/Template.contract.test.ts` 头注释）：狼人杀只覆盖首夜，第二夜起才行动的角色不声明夜间步骤。

## Reporting Issues

请使用 GitHub Issues，选择对应模板（Bug Report / Feature Request）。

## License

贡献的代码将遵循本项目的 [MIT License](LICENSE)。

## Windows 开发者注意事项

- 换行符（EOL）和 Git：Windows 与 Unix 风格的换行符不同，若你在 Windows 上工作且看到大量“未更改但被修改”的文件，通常是 EOL 导致。仓库已添加 `.gitattributes` 来统一处理文本文件（将在仓库内保存为 LF），本地 Git 会根据 `core.autocrlf` 将其转换为适合本机的格式。

- 常见处理步骤（当看到大量文件被标记为修改时）：

```bash
# 在确保无未提交重要更改的前提下运行：
git add --renormalize .
git commit -m "chore: normalize line endings"
```

- Husky 钩子在不同平台上的注意事项：
  - 钩子里平台专属的 `source` 路径（例如 macOS 上的 `/opt/homebrew/opt/asdf/libexec/asdf.sh`）必须先做存在性检查，否则会在 Windows 上让钩子失败并阻止 commit/push。仓库现有钩子已按下面的写法处理，新增钩子沿用同样写法：

```sh
if [ -f /opt/homebrew/opt/asdf/libexec/asdf.sh ]; then
	. /opt/homebrew/opt/asdf/libexec/asdf.sh
fi
```

- 不要用 `--no-verify` 绕过 Husky 钩子；钩子失败时修复钩子或本地环境。

- 开发环境建议：
  - 保持 `pnpm install` 后的钩子依赖（`husky`, `lint-staged`, `commitlint`）可用。
  - 如果你在 Windows 上开发，建议设置 `git config --global core.autocrlf true`（如习惯 CRLF），并遵循仓库的 `.gitattributes`。
