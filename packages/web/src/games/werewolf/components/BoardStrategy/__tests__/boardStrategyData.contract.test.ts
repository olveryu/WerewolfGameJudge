/**
 * The strategy guide stays true to the boards: every role it names is on the board, the one-line
 * plan points at one or two core roles only (every special role of the board is still covered: the
 * panel renders each one's own rule copy under 「更多」), role names (full or shortened) are never
 * typed by hand, and no unsourced win rates; the lines read without opening anything stay short.
 * Coverage of the preset names themselves is a compile-time guarantee (`Record<PresetName, …>`).
 */
import {
  getAllRoleIds,
  getPresetBoard,
  getRoleCard,
  PRESET_TEMPLATES,
  type PresetName,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/public';

import {
  BOARD_STRATEGY,
  type BoardStrategy,
  type StrategyLine,
} from '@/games/werewolf/components/BoardStrategy/boardStrategyData';

const BASE_ROLE_IDS: ReadonlySet<RoleId> = new Set<RoleId>(['wolf', 'villager']);

/** The one-line plan fits one 390px panel line at body size; a side headline fits beside its label. */
const ONE_LINE_MAX_CHARS = 25;
const HEADLINE_MAX_CHARS = 16;
/** The one-line plan names the board's core roles, not every special role. */
const ONE_LINE_MAX_ROLES = 2;

/** Length as read: characters other than punctuation and spaces. */
function readLength(text: string): number {
  return text.replaceAll(/[\p{P}\s]/gu, '').length;
}

const BOARD_NAMES: readonly PresetName[] = PRESET_TEMPLATES.map((template) => template.name);

/** Display names of the special roles, longest first so a short name never hides a longer one. */
const SPECIAL_ROLE_NAMES = getAllRoleIds()
  .filter((roleId) => !BASE_ROLE_IDS.has(roleId))
  .map((roleId) => getRoleCard(roleId).displayName)
  .toSorted((a, b) => b.length - a.length);

/** The short lines read without opening anything: the one-line plan and the side headlines. */
function shortLinesOf(strategy: BoardStrategy): readonly { line: StrategyLine; max: number }[] {
  const headlines = [
    strategy.goodHeadline,
    strategy.wolfHeadline,
    ...(strategy.extraStrategy === undefined ? [] : [strategy.extraStrategy.headline]),
  ];
  return [
    { line: strategy.oneLine, max: ONE_LINE_MAX_CHARS },
    ...headlines.map((line) => ({ line, max: HEADLINE_MAX_CHARS })),
  ];
}

function sectionsOf(strategy: BoardStrategy): readonly (readonly StrategyLine[])[] {
  return [
    shortLinesOf(strategy).map(({ line }) => line),
    strategy.goodStrategy,
    strategy.wolfStrategy,
    strategy.extraStrategy?.items ?? [],
    strategy.firstNight,
    strategy.pitfalls,
  ];
}

function mentionedRoles(strategy: BoardStrategy): ReadonlySet<RoleId> {
  const mentioned = new Set(
    sectionsOf(strategy)
      .flat()
      .flatMap((line) => line.roleIds),
  );
  if (strategy.extraStrategy?.kind === 'role') mentioned.add(strategy.extraStrategy.roleId);
  return mentioned;
}

/**
 * Short forms of the special role names (every leading part of two or more characters, longest
 * first), so an abbreviation such as 纯白 or 灯影 is caught like the full name.
 */
const SPECIAL_ROLE_SHORT_FORMS = [
  ...new Set(
    SPECIAL_ROLE_NAMES.flatMap((name) =>
      Array.from({ length: name.length - 2 }, (_, index) => name.slice(0, name.length - 1 - index)),
    ),
  ),
]
  .filter((shortForm) => !SPECIAL_ROLE_NAMES.includes(shortForm))
  .toSorted((a, b) => b.length - a.length);

/**
 * Game terms that start like a role name but are not one: the scarlet wolf king's marked players
 * (猩红之子) and the dreamcatcher's action (摄梦, the role copy's own verb).
 */
const NON_ROLE_TERMS: readonly string[] = ['猩红之子', '摄梦'];

/** Role names, full or shortened, written into the authored text instead of as role ids. */
function handTypedRoleNames(line: StrategyLine): readonly string[] {
  return line.literals.flatMap((literal) => {
    const found: string[] = [];
    let rest = literal;
    for (const name of [...SPECIAL_ROLE_NAMES, ...NON_ROLE_TERMS, ...SPECIAL_ROLE_SHORT_FORMS]) {
      if (!rest.includes(name)) continue;
      if (!NON_ROLE_TERMS.includes(name)) found.push(name);
      rest = rest.replaceAll(name, ' ');
    }
    return found;
  });
}

describe('board strategy contract', () => {
  it.each(BOARD_NAMES)('%s names only roles on the board', (boardName) => {
    const boardRoles = new Set(getPresetBoard(boardName).roles);
    const offBoard = [...mentionedRoles(BOARD_STRATEGY[boardName])].filter(
      (roleId) => !boardRoles.has(roleId),
    );
    expect(offBoard).toEqual([]);
  });

  it.each(BOARD_NAMES)('%s points its one-line plan at no more than two roles', (boardName) => {
    const named = new Set(BOARD_STRATEGY[boardName].oneLine.roleIds);
    expect(named.size).toBeLessThanOrEqual(ONE_LINE_MAX_ROLES);
  });

  it.each(BOARD_NAMES)('%s writes role names only through role ids', (boardName) => {
    const handTyped = sectionsOf(BOARD_STRATEGY[boardName]).flat().flatMap(handTypedRoleNames);
    expect(handTyped).toEqual([]);
  });

  it.each(BOARD_NAMES)('%s states no win rates', (boardName) => {
    const texts = sectionsOf(BOARD_STRATEGY[boardName])
      .flat()
      .map((line) => line.text);
    expect(texts.filter((text) => /\d\s*%|胜率/.test(text))).toEqual([]);
  });

  it.each(BOARD_NAMES)('%s tags 第三方 exactly when it has a third-party section', (boardName) => {
    const strategy = BOARD_STRATEGY[boardName];
    expect(strategy.tags.includes('第三方')).toBe(strategy.extraStrategy?.kind === 'thirdParty');
  });

  it.each(BOARD_NAMES)('%s keeps its one-line plan and headlines short', (boardName) => {
    const tooLong = shortLinesOf(BOARD_STRATEGY[boardName])
      .filter(({ line, max }) => readLength(line.text) > max)
      .map(({ line }) => line.text);
    expect(tooLong).toEqual([]);
  });

  it.each(BOARD_NAMES)('%s repeats no sentence within a section', (boardName) => {
    for (const section of sectionsOf(BOARD_STRATEGY[boardName])) {
      const texts = section.map((line) => line.text);
      expect(new Set(texts).size).toBe(texts.length);
    }
  });
});
