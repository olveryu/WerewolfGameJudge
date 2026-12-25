/**
 * Bot takeover dispatch discipline — client contract (#149 定版，步骤 6 收敛后形态).
 *
 * 房主命令只能以未接管身份派发：引擎的房主门（resolveHostActorId）拒绝
 * 一切 controlledSeat 非空的 actor，挂着接管座位发房主命令必然失败
 * （#149 在阿瓦隆修掉、drawguess 漏网的正是这一类缺陷）。因此每家的
 * 命令漏斗必须默认 controlledSeat: null，座位动作（以被接管机器人身份
 * 发出）只能由调用点显式传 `{ controlledSeat }`。
 *
 * 所有游戏只有一个命令漏斗：平台 useReadyRoomSession，两个入口——`submit`
 * （一条命令）与 `submitSequence`（一个键的多步提交，每步一条命令）；两个
 * 入口都默认 controlledSeat: null。各家房间 hook 不得
 * 再开自己的 `session.dispatch(command, …)` 漏斗；允许的直接 dispatch 只有
 * 系统性派发（播报 ack、自动提交），它们不是命令漏斗。阶段到期不再经
 * 客户端派发：公开 expire 已删，到期由服务端定时结算（D3）。
 * 登记表按 GAME_TYPES 驱动：任何游戏（含未来新游戏）没有登记其房间 hook、
 * 或 hook 重新打开自有漏斗，CI 直接失败。
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { GAME_TYPES, type GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import ts from 'typescript';

const SRC_ROOT = join(import.meta.dirname, '..');

function readSource(relativePath: string): string {
  const fullPath = join(SRC_ROOT, relativePath);
  if (!existsSync(fullPath)) throw new Error(`Expected source file to exist: ${relativePath}`);
  return readFileSync(fullPath, 'utf8');
}

/** 漏斗把当前接管座位当默认值的反模式（简写与显式自赋两种写法）。 */
const AMBIENT_CONTROLLED_SEAT_FUNNEL =
  /dispatch\(command, \{\s*controlledSeat(?::\s*controlledSeat)?,\s*label\s*\}\)/;

/** 每家经平台漏斗派发的源文件（房间 hook；storyrelay / pictionary 的阶段组件接收 submit 入参）。 */
const DISPATCH_SITES: Record<GameType, readonly string[]> = {
  werewolf: ['games/werewolf/room/hooks/useWerewolfRoomState.ts'],
  avalon: ['games/avalon/room/hooks/useAvalonRoomState.ts'],
  undercover: [
    'games/undercover/room/hooks/useUndercoverRoomState.ts',
    'games/undercover/room/hooks/useUndercoverRoundControls.ts',
  ],
  drawguess: ['games/drawguess/room/hooks/useDrawGuessRoomState.ts'],
  fibking: ['games/fibking/room/hooks/useFibRoomState.ts'],
  pictionary: [
    'games/pictionary/room/hooks/usePictionaryRoomState.ts',
    'games/pictionary/room/components/PictionaryStage.tsx',
    'games/pictionary/room/components/PictionaryTaskLayout.tsx',
    'games/pictionary/room/components/PictionaryGalleryStage.tsx',
  ],
  storyrelay: [
    'games/storyrelay/room/hooks/useStoryRelayRoomState.ts',
    'games/storyrelay/room/components/StoryRelayStage.tsx',
    'games/storyrelay/room/components/StoryRelayTaskEditor.tsx',
  ],
  spotmatch: ['games/spotmatch/room/hooks/useSpotmatchRoomState.ts'],
  secrethitler: ['games/secrethitler/room/hooks/useSecrethitlerRoomState.ts'],
  decrypto: ['games/decrypto/room/hooks/useDecryptoRoomState.ts'],
  toolbox: ['games/toolbox/room/useToolboxRoomState.ts'],
  drawbluff: ['games/drawbluff/room/hooks/useDrawbluffRoomState.ts'],
  forehead: ['games/forehead/room/hooks/useForeheadRoomState.ts'],
};

/**
 * 允许绕过平台漏斗直接 `session.dispatch` 的站点，每条登记 `文件 → 命令类型集合`；
 * 出现未登记的直接派发，或登记站点派发了未登记的命令类型，CI 直接失败。
 * - 系统性派发：截止驱动的自动提交（消费 committed 快照）、笔画流（高频、
 *   无单飞语义）、猜词（聊天式连发，单飞会把第二条当编程错误）。
 * - 狼人杀配置流（`screens/ConfigScreen` / `GameRulesScreen`）：房间壳未挂载的
 *   独立导航流，持有自己的流程提交态；板子建议还要读 committed outcome 的
 *   `DEDUPLICATED` 原因做提示，布尔型平台 submit 不暴露该事实。房主命令，
 *   `controlledSeat` 恒 null。
 * - 聚会工具设置页：与狼人杀规则页同理，经共享 `useRoomConfigSubmission` 提交，
 *   房主命令，`controlledSeat` 恒 null。
 * - 猜猜我是谁局中移出：座位动作的单飞与忙碌态归共享资料卡（`RoomSeatRemoval.execute`
 *   与大厅的 `kickSeat` 同位），房主命令，`controlledSeat` 恒 null。
 * - 猜猜我是谁排除标记：点牌即显示，整份列表随后发出（同笔画流：高频、无单飞语义，
 *   新列表顶替还在等的旧列表）；座位动作，`controlledSeat` 由调用点显式传入。
 */
const DIRECT_DISPATCH_ALLOW_LIST: Readonly<Record<string, readonly string[]>> = {
  'games/drawguess/room/hooks/useDrawGuessStrokeSync.ts': [
    'drawguess.stroke.add',
    'drawguess.stroke.undo',
    'drawguess.stroke.clear',
  ],
  'games/drawguess/room/DrawGuessRoomScreen.tsx': [
    'drawguess.guess.submit',
    'drawguess.drawing.reserve',
  ],
  'games/werewolf/screens/ConfigScreen/useConfigScreenState.ts': ['werewolf.board.nominate'],
  'games/werewolf/screens/GameRulesScreen/useGameRulesSubmission.ts': ['werewolf.config.update'],
  'games/toolbox/config/ToolboxConfigScreen.tsx': ['toolbox.config.update'],
  'games/forehead/room/foreheadRoomAdapter.ts': ['forehead.player.remove'],
  'games/forehead/room/hooks/useForeheadMarks.ts': ['forehead.marks.set'],
};

function collectProductionFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      if (entry === '__tests__' || entry === '__mocks__') continue;
      results.push(...collectProductionFiles(fullPath));
    } else if (
      (entry.endsWith('.ts') || entry.endsWith('.tsx')) &&
      !entry.includes('.test.') &&
      !entry.includes('.spec.') &&
      !entry.includes('.stories.')
    ) {
      results.push(fullPath);
    }
  }
  return results;
}

function commandTypes(expression: ts.Expression): string[] {
  if (ts.isParenthesizedExpression(expression)) return commandTypes(expression.expression);
  if (ts.isConditionalExpression(expression))
    return [...commandTypes(expression.whenTrue), ...commandTypes(expression.whenFalse)];
  if (
    ts.isCallExpression(expression) &&
    ts.isIdentifier(expression.expression) &&
    expression.expression.text === 'createPictionaryCommand' &&
    expression.arguments[1]
  )
    return commandTypes(expression.arguments[1]);
  if (ts.isObjectLiteralExpression(expression)) {
    for (const property of [...expression.properties].reverse()) {
      if (ts.isSpreadAssignment(property) || ts.isComputedPropertyName(property.name)) break;
      if (property.name.text !== 'type') continue;
      if (ts.isPropertyAssignment(property) && ts.isStringLiteralLike(property.initializer))
        return [property.initializer.text];
      break;
    }
  }
  throw new Error(
    `direct session.dispatch without a literal command type: ${expression.getText()}`,
  );
}

function directDispatchCommandTypes(source: string, file = 'fixture.ts'): string[] {
  if (!source.includes('dispatch')) return [];
  const types: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const target = node.expression;
      if (
        (ts.isPropertyAccessExpression(target) && target.name.text === 'dispatch') ||
        (ts.isElementAccessExpression(target) &&
          ts.isStringLiteralLike(target.argumentExpression) &&
          target.argumentExpression.text === 'dispatch')
      ) {
        const command = node.arguments[0];
        if (!command) throw new Error(`Missing dispatch command in ${file}`);
        types.push(...commandTypes(command));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true));
  return types;
}

function expectSharedReadySessionSubmit(source: string): void {
  // The file either owns the platform submit (the room hook) or receives it
  // as an input (stage components); it never opens its own dispatch funnel.
  expect(source).toMatch(/useReadyRoomSession\(|ReadyRoomSession<[^>]+>\['submit'\]/);
  expect(source).not.toMatch(/useRoomCommandSubmission\(/);
  expect(source).not.toMatch(/session\.dispatch\(command/);
  expect(source).not.toMatch(AMBIENT_CONTROLLED_SEAT_FUNNEL);
}

describe('bot dispatch discipline — registration covers every game', () => {
  it('every GAME_TYPES entry has a registered dispatch site, and no extras', () => {
    expect(Object.keys(DISPATCH_SITES).sort()).toEqual([...GAME_TYPES].sort());
  });
});

describe('bot dispatch discipline — every command goes through the platform submit', () => {
  it('both platform entries default to the uncontrolled identity', () => {
    const shared = readSource('features/room/controllers/useReadyRoomSession.ts').replace(
      /\s+/g,
      ' ',
    );
    // submit
    expect(shared).toMatch(
      /const \{ controlledSeat = null, durable = false, taskId, \.\.\.presentation \} = options;/,
    );
    expect(shared).toMatch(
      /session\.dispatch\(command, \{ controlledSeat, label, durable, taskId \}\)/,
    );
    // submitSequence: each step
    expect(shared).toContain('const { taskId } = options;');
    expect(shared).toMatch(
      /const \{ controlledSeat = null, durable = false, onCommitted, \.\.\.presentation \} = stepOptions;/,
    );
    expect(shared).toMatch(
      /session\.dispatch\(command, \{ controlledSeat, label: stepLabel, durable, taskId,? \}\)/,
    );
    // no third entry
    expect([...shared.matchAll(/session\.dispatch\(/g)]).toHaveLength(2);
  });

  for (const gameType of GAME_TYPES) {
    for (const file of DISPATCH_SITES[gameType]) {
      it(`${gameType}: ${file} dispatches only through the platform funnel (submit / submitSequence)`, () => {
        expectSharedReadySessionSubmit(readSource(file));
      });
    }
  }
});

describe('bot dispatch discipline — direct dispatches are the registered system sites only', () => {
  const gameFiles = collectProductionFiles(join(SRC_ROOT, 'games'));

  it('does not let an allowed first branch hide a different or unknown second command', () => {
    const dispatch = (other: string) =>
      `session.dispatch(blank ? { type: 'storyrelay.task.empty.submit' } : ${other}, options)`;
    expect(directDispatchCommandTypes(dispatch("{ type: 'unregistered.command' }"))).toEqual([
      'storyrelay.task.empty.submit',
      'unregistered.command',
    ]);
    expect(() => directDispatchCommandTypes(dispatch('unknownCommand'))).toThrow(
      'without a literal command type',
    );
  });

  it('the ambient controlledSeat funnel pattern appears nowhere under src/games', () => {
    const offenders = gameFiles.filter((file) =>
      AMBIENT_CONTROLLED_SEAT_FUNNEL.test(readFileSync(file, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });

  it('every direct session.dispatch is an allow-listed file dispatching its allow-listed command types', () => {
    const actual: Record<string, string[]> = {};
    for (const file of gameFiles) {
      const types = directDispatchCommandTypes(readFileSync(file, 'utf8'), file);
      if (types.length > 0) actual[file.slice(SRC_ROOT.length + 1)] = [...new Set(types)].sort();
    }
    const expected = Object.fromEntries(
      Object.entries(DIRECT_DISPATCH_ALLOW_LIST).map(([file, types]) => [file, [...types].sort()]),
    );
    expect(actual).toEqual(expected);
  });
});

describe('bot dispatch discipline — drawguess seat actions pass the seat explicitly', () => {
  const screen = () => readSource('games/drawguess/room/DrawGuessRoomScreen.tsx');

  it('word choosing (a drawer seat action) passes controlledSeat explicitly', () => {
    expect(screen()).toMatch(
      /submit\(\s*'选择题目',\s*\{[^}]*\},\s*\{[^}]*\bcontrolledSeat\b[^}]*\},?\s*\)/,
    );
  });

  it('the drawing workspace exposes neither give-up nor host abort commands', () => {
    expect(screen()).not.toContain('drawguess.round.finish');
    expect(screen()).not.toContain('drawguess.game.abort');
  });
});
