/**
 * Template - game template data model
 *
 * Defines the GameTemplate interface, template validation, preset templates, and template factories.
 * Exports type definitions, pure-function validators/factories, and preset constants. No service deps, side effects, or IO.
 */
import type { GameConfigSchema } from '../../../../platform/config/configSchema';
import {
  countBottomCardRoles,
  getBottomCardBoardRequirement,
  getBottomCardCount,
  getBottomCardRoleId,
  getBottomCardRoleIds,
  getValidBottomCardDeals,
  isBottomCardRoleRemovedInPlagueMode,
} from './BottomCards';
import { Faction, getRoleCard, type RoleId } from './roles';

// ---------------------------------------------------------------------------
// Template categories (for grouped display in TemplatePicker)
// ---------------------------------------------------------------------------

export enum TemplateCategory {
  /** Classic boards (Seer/Witch/Hunter/Idiot, Wolf+Queen+Guard, Wolf King+Guard — beginner lineups) */
  Classic = 'classic',
  /** Advanced boards (Gargoyle, Blood Moon Witcher, etc. — lineups requiring experience) */
  Advanced = 'advanced',
  /** Special boards with distinctive mechanics, such as Scarlet Bee Dance and Masquerade. */
  Special = 'special',
  /** Third-party boards (Slacker, Piper, Wild Child, etc. — include third-party factions) */
  ThirdParty = 'thirdParty',
}

/** Template category -> Chinese label mapping. */
export const TEMPLATE_CATEGORY_LABELS: Record<TemplateCategory, string> = {
  [TemplateCategory.Classic]: '经典',
  [TemplateCategory.Advanced]: '进阶',
  [TemplateCategory.Special]: '特色',
  [TemplateCategory.ThirdParty]: '多方',
};

/** Preset board structure (name + role list + category). */
export interface PresetTemplate<Name extends string = string> {
  name: Name;
  roles: RoleId[];
  category: TemplateCategory;
}

// ---------------------------------------------------------------------------
// Template validation
// ---------------------------------------------------------------------------

/** Minimum number of players for a valid template */
export const MINIMUM_PLAYERS = 1;

/**
 * Validate a list of roles for template creation.
 * Returns null if valid, otherwise a human-readable reason string.
 */
export function validateTemplateRoles(roles: readonly RoleId[]): string | null {
  const bottomCardRoleCount = countBottomCardRoles(roles);
  if (bottomCardRoleCount > 1) {
    const names = getBottomCardRoleIds().map((roleId) => getRoleCard(roleId).displayName);
    return `${names.join('与')}只能选择一个，且同一角色不能重复选择`;
  }

  // Rule 1: must have at least MINIMUM_PLAYERS (actual players, excluding bottom cards)
  const playerCount = getPlayerCount(roles);
  if (playerCount < MINIMUM_PLAYERS) {
    return `至少需要 ${MINIMUM_PLAYERS} 名玩家`;
  }

  const roleCounts = new Map<RoleId, number>();
  for (const roleId of roles) {
    const count = (roleCounts.get(roleId) ?? 0) + 1;
    roleCounts.set(roleId, count);
    // Only a role without a night step of its own may be on the board more than once.
    if (count > 1 && getRoleCard(roleId).nightStepIds.length > 0) {
      return `${getRoleCard(roleId).displayName}不能重复选择`;
    }
  }

  // Rule 2: the bottom-card actor's deck must be dealable from this board.
  const bottomCardRequirement = getBottomCardBoardRequirement(roles);
  if (bottomCardRequirement !== null) return bottomCardRequirement;

  const bottomCardRoleId = getBottomCardRoleId(roles);
  if (bottomCardRoleId !== null && getValidBottomCardDeals(roles, bottomCardRoleId).length === 0) {
    return `当前角色组合无法为${getRoleCard(bottomCardRoleId).displayName}发出合法底牌`;
  }

  return null;
}

// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Game rule overrides (house rules / variant toggles)
// ---------------------------------------------------------------------------

/** Rule overrides that can be toggled per-room. */
export interface GameRuleOverrides {
  /** Plague mode: all wolf-faction roles replaced with villager during dealing */
  isPlagueMode?: boolean;
  /** Run the first-day sheriff election after the first night (default for new games: true). */
  isSheriffElectionEnabled?: boolean;
  /** Allow witch to save herself (default: false — witch cannot self-heal) */
  witchCanSelfHeal?: boolean;
}

/** Every house rule resolved to an explicit value; the shape the rules form edits. */
export type WerewolfRules = Required<GameRuleOverrides>;

/**
 * What follows the first night when the first-day sheriff election runs, in order (the engine's
 * `handleEndNight` opens the election before the night is announced). Every wording of the order
 * is derived from this one list: the full sentence, and the rules page flow's short phrases. A
 * step's full wording is written as the phrases a narrow flow stage may wrap between.
 */
const DAWN_STEPS_WITH_SHERIFF_ELECTION = [
  { phrases: ['进行', '警长竞选'], brief: '竞选' },
  { phrases: ['公布', '夜间结果'], brief: '公布' },
] as const;

const [ELECTION_STEP, ANNOUNCE_STEP] = DAWN_STEPS_WITH_SHERIFF_ELECTION;

/** When the first-day sheriff election runs: the one sentence the rules form and the rules page read. */
export const WEREWOLF_SHERIFF_ELECTION_ORDER = `首夜结束后先${ELECTION_STEP.phrases.join('')}，再${ANNOUNCE_STEP.phrases.join('')}。`;

/** The same order as two short phrases (「先竞选」「再公布」), for a stage of the rules page's flow. */
export const WEREWOLF_SHERIFF_ELECTION_ORDER_BRIEF = [
  `先${ELECTION_STEP.brief}`,
  `再${ANNOUNCE_STEP.brief}`,
] as const;

/**
 * What dawn does when the first-day sheriff election is off: the night is announced at once.
 * Given as its phrases (「公布」「夜间结果」), for a stage of the rules page's flow.
 */
export const WEREWOLF_DAWN_WITHOUT_SHERIFF_ELECTION = ANNOUNCE_STEP.phrases;

/**
 * House-rule schema for the Werewolf rules step. Defaults mirror the engine's
 * fallbacks when an override is absent (sheriff election on, the rest off).
 * Sheriff election and witch self-heal are remembered for the next room;
 * plague mode is chosen per game and asks for confirmation before enabling.
 */
export const WEREWOLF_RULES_SCHEMA: GameConfigSchema<WerewolfRules> = {
  fields: {
    isSheriffElectionEnabled: {
      kind: 'toggle',
      label: '首日警长竞选',
      hint: WEREWOLF_SHERIFF_ELECTION_ORDER,
      isRemembered: true,
    },
    witchCanSelfHeal: {
      kind: 'toggle',
      label: '女巫可自救',
      hint: '允许女巫对自己使用解药（默认规则：女巫不能自救）。',
      isRemembered: true,
    },
    isPlagueMode: {
      kind: 'toggle',
      label: '黑死病模式',
      hint: '所有狼人牌暗中替换为平民，玩家看到的板子仍显示有狼。此项每局单独选择，不会记住。',
      tone: 'warning',
      confirmOnEnable: {
        title: '开启黑死病模式',
        message:
          '• 发牌时，所有狼人牌将暗中替换为平民\n• 玩家看到的板子配置仍显示有狼\n• 发牌后请由房主担任真人法官主持后续流程\n• 建议提前线下安排好"演员"',
        confirmText: '开启',
      },
    },
  },
  defaults: { isSheriffElectionEnabled: true, witchCanSelfHeal: false, isPlagueMode: false },
  validate: () => null,
};

/**
 * GameTemplate - defines the player composition for a game.
 *
 * Night action order is derived dynamically from roles by the night plan in roles/nightPlan.ts.
 */
export interface GameTemplate {
  name: string;
  numberOfPlayers: number;
  roles: RoleId[];
  /** Game rule overrides (plague mode, witch self-heal, etc.) */
  rules?: GameRuleOverrides;
}

/** The card dealt in place of every card that plague mode removes. */
const PLAGUE_REPLACEMENT_ROLE_ID: RoleId = 'villager';

/** Build the physical role-card pool used by assignment. */
export function getRoleDealPool(roles: readonly RoleId[], rules?: GameRuleOverrides): RoleId[] {
  if (rules?.isPlagueMode !== true) return [...roles];
  return roles.map((roleId) =>
    getRoleCard(roleId).faction === Faction.Wolf || isBottomCardRoleRemovedInPlagueMode(roleId)
      ? PLAGUE_REPLACEMENT_ROLE_ID
      : roleId,
  );
}

/**
 * Compute the actual player count (seat count).
 * When a deck-card role is present, roles has N extra deck cards beyond seats.
 */
export function getPlayerCount(roles: readonly RoleId[]): number {
  return roles.length - getBottomCardCount(roles);
}

/** Create a custom template from a role list (no shuffle; shuffle later when assigning roles). */
export const createCustomTemplate = (roles: RoleId[]): GameTemplate => {
  return {
    name: '',
    numberOfPlayers: getPlayerCount(roles),
    roles: roles, // Keep original order, shuffle later when assigning roles
  };
};

/** Rebuild a template from an existing role list (used by database load). */
export const createTemplateFromRoles = (roles: RoleId[]): GameTemplate => ({
  name: '',
  numberOfPlayers: getPlayerCount(roles),
  roles,
});

/** Name of the preset whose roles match exactly (as a multiset), or null. */
export const findMatchingPresetName = (roles: readonly RoleId[]): PresetName | null => {
  const sortedRoles = roles.toSorted((a, b) => a.localeCompare(b));
  const preset = PRESET_TEMPLATES.find((template) => {
    const sortedPreset = template.roles.toSorted((a, b) => a.localeCompare(b));
    return (
      sortedPreset.length === sortedRoles.length &&
      sortedPreset.every((r, i) => r === sortedRoles[i])
    );
  });
  return preset === undefined ? null : preset.name;
};

/** The preset with this name; every `PresetName` names exactly one preset. */
export function getPresetBoard(name: PresetName): PresetBoard {
  const preset = PRESET_TEMPLATES.find((template) => template.name === name);
  if (preset === undefined) throw new Error(`[FAIL-FAST] No preset board named ${name}`);
  return preset;
}

/** Keeps each preset's name as a literal so `PresetName` is the exact union of preset names. */
function definePresetTemplates<Name extends string>(
  templates: PresetTemplate<Name>[],
): PresetTemplate<Name>[] {
  return templates;
}

/** Stable registry order, independent of the web catalogue's display order. */
export const PRESET_TEMPLATES = definePresetTemplates([
  {
    name: '预女猎白',
    category: TemplateCategory.Classic,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'wolf',
      'seer',
      'witch',
      'hunter',
      'idiot',
    ],
  },
  {
    name: '狼美守卫',
    category: TemplateCategory.Classic,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'wolfQueen',
      'seer',
      'witch',
      'knight',
      'guard',
    ],
  },
  {
    name: '狼王守卫',
    category: TemplateCategory.Classic,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'darkWolfKing',
      'seer',
      'witch',
      'hunter',
      'guard',
    ],
  },
  {
    name: '白狼王守卫',
    category: TemplateCategory.Classic,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'wolfKing',
      'seer',
      'witch',
      'hunter',
      'guard',
    ],
  },
  {
    name: '猩红蜂舞',
    category: TemplateCategory.Special,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'scarletWolfKing',
      'seer',
      'witch',
      'guard',
      'beeHunter',
    ],
  },
  {
    name: '石像鬼守墓人',
    category: TemplateCategory.Advanced,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'gargoyle',
      'seer',
      'witch',
      'hunter',
      'graveyardKeeper',
    ],
  },
  {
    name: '噩梦之影守卫',
    category: TemplateCategory.Advanced,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'nightmare',
      'seer',
      'witch',
      'hunter',
      'guard',
    ],
  },
  {
    name: '血月猎魔',
    category: TemplateCategory.Advanced,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'bloodMoon',
      'seer',
      'witch',
      'idiot',
      'witcher',
    ],
  },
  {
    name: '狼王摄梦人',
    category: TemplateCategory.Classic,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'darkWolfKing',
      'seer',
      'witch',
      'hunter',
      'dreamcatcher',
    ],
  },
  {
    name: '狼王魔术师',
    category: TemplateCategory.Classic,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'darkWolfKing',
      'seer',
      'witch',
      'hunter',
      'magician',
    ],
  },
  {
    name: '机械狼人通灵师',
    category: TemplateCategory.Advanced,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'wolfRobot',
      'psychic',
      'witch',
      'hunter',
      'guard',
    ],
  },
  {
    name: '恶灵骑士',
    category: TemplateCategory.Advanced,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'spiritKnight',
      'seer',
      'witch',
      'hunter',
      'guard',
    ],
  },
  {
    name: '纯白夜影',
    category: TemplateCategory.Special,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'wolfWitch',
      'guard',
      'witch',
      'hunter',
      'pureWhite',
    ],
  },
  {
    name: '灯影预言家',
    category: TemplateCategory.Special,
    roles: [
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'darkWolfKing',
      'seer',
      'mirrorSeer',
      'witch',
      'guard',
      'knight',
    ],
  },
  {
    name: '假面舞会',
    category: TemplateCategory.Special,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'masquerade',
      'seer',
      'witch',
      'dancer',
      'idiot',
    ],
  },
  {
    name: '吹笛者',
    category: TemplateCategory.ThirdParty,
    roles: [
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'wolf',
      'piper',
      'seer',
      'witch',
      'hunter',
      'guard',
    ],
  },
  {
    name: '预女猎白混',
    category: TemplateCategory.ThirdParty,
    roles: [
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'wolf',
      'slacker',
      'seer',
      'witch',
      'hunter',
      'idiot',
    ],
  },
  {
    name: '预女猎白野',
    category: TemplateCategory.ThirdParty,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'wildChild',
      'seer',
      'witch',
      'hunter',
      'idiot',
    ],
  },
  {
    name: '唯邻是从',
    category: TemplateCategory.Special,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'awakenedGargoyle',
      'seer',
      'witch',
      'hunter',
      'guard',
      'graveyardKeeper',
    ],
  },
  {
    name: '孤注一掷',
    category: TemplateCategory.Special,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'warden',
      'seer',
      'witch',
      'hunter',
      'dreamcatcher',
    ],
  },
  {
    name: '狼女孩',
    category: TemplateCategory.Special,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'wolfGirl',
      'seer',
      'poisoner',
      'hunter',
      'guard',
    ],
  },
  {
    name: '影子复仇者',
    category: TemplateCategory.ThirdParty,
    roles: [
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'shadow',
      'avenger',
      'slacker',
      'seer',
      'witch',
      'guard',
    ],
  },
  {
    name: '盗宝大师',
    category: TemplateCategory.ThirdParty,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'darkWolfKing',
      'psychic',
      'poisoner',
      'hunter',
      'dreamcatcher',
      'maskedMan',
      'treasureMaster',
    ],
  },
  {
    name: '盗贼丘比特',
    category: TemplateCategory.ThirdParty,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'seer',
      'witch',
      'hunter',
      'idiot',
      'thief',
      'cupid',
    ],
  },
  {
    name: '咒狐乌鸦',
    category: TemplateCategory.ThirdParty,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'darkWolfKing',
      'cursedFox',
      'seer',
      'witch',
      'hunter',
      'crow',
    ],
  },
  {
    name: '永序之轮',
    category: TemplateCategory.Special,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'eclipseWolfQueen',
      'seer',
      'witch',
      'guard',
      'sequencePrince',
    ],
  },
  {
    name: '隐狼乌鸦',
    category: TemplateCategory.Advanced,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'hiddenWolf',
      'seer',
      'witch',
      'hunter',
      'crow',
    ],
  },
  {
    name: '种狼骑士',
    category: TemplateCategory.Special,
    roles: [
      'villager',
      'villager',
      'villager',
      'villager',
      'wolf',
      'wolf',
      'wolf',
      'seedWolf',
      'seer',
      'witch',
      'knight',
      'guard',
    ],
  },
]);

/** Name of a preset board. */
export type PresetName = (typeof PRESET_TEMPLATES)[number]['name'];

/** A preset board with its literal name. */
export type PresetBoard = (typeof PRESET_TEMPLATES)[number];
