/**
 * The strategy guide stays true to the boards: every role it names is on the board, every special
 * role of the board is named, role names (full or shortened) are never typed by hand, and no
 * unsourced win rates.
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

const BOARD_NAMES: readonly PresetName[] = PRESET_TEMPLATES.map((template) => template.name);

/** Display names of the special roles, longest first so a short name never hides a longer one. */
const SPECIAL_ROLE_NAMES = getAllRoleIds()
  .filter((roleId) => !BASE_ROLE_IDS.has(roleId))
  .map((roleId) => getRoleCard(roleId).displayName)
  .toSorted((a, b) => b.length - a.length);

function sectionsOf(strategy: BoardStrategy): readonly (readonly StrategyLine[])[] {
  return [
    [strategy.summary],
    strategy.goodStrategy,
    strategy.wolfStrategy,
    strategy.extraStrategy?.items ?? [],
    strategy.firstNight,
    strategy.pitfalls,
    [strategy.overview],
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

  it.each(BOARD_NAMES)('%s names every special role on the board', (boardName) => {
    const mentioned = mentionedRoles(BOARD_STRATEGY[boardName]);
    const unnamed = [...new Set(getPresetBoard(boardName).roles)].filter(
      (roleId) => !BASE_ROLE_IDS.has(roleId) && !mentioned.has(roleId),
    );
    expect(unnamed).toEqual([]);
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

  it.each(BOARD_NAMES)('%s repeats no sentence within a section', (boardName) => {
    for (const section of sectionsOf(BOARD_STRATEGY[boardName])) {
      const texts = section.map((line) => line.text);
      expect(new Set(texts).size).toBe(texts.length);
    }
  });
});
