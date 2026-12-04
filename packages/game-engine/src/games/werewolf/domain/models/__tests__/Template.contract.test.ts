/**
 * Template Contract Tests
 *
 * Verify PRESET_TEMPLATES data is self-consistent:
 *
 * NOTE (Night-1-only scope):
 * - This project covers only Night 1.
 * - Any role that "does not act on Night 1 / starts acting from Night 2" must not have a `nightSteps` definition.
 *   This keeps it out of `template.actionOrder`, avoiding incorrect wake-up prompts in the night flow.
 */

import {
  Faction,
  getRoleCard,
  isValidRoleId,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/domain/models/roles';
import {
  createTemplateFromRoles,
  getPlayerCount,
  PRESET_TEMPLATES,
  type PresetName,
} from '@game-judge/game-engine/games/werewolf/domain/models/Template';
import { createWerewolfNightPlan } from '@game-judge/game-engine/games/werewolf/roles/nightPlan';

/**
 * Helper: Get action order from roles via NightPlan
 */
function getActionOrderFromRoles(roles: RoleId[]): RoleId[] {
  return createWerewolfNightPlan({
    seats: [],
    templateRoles: roles,
    seerLabelMap: {},
    witchCanSelfHeal: true,
  }).map((step) => step.roleId);
}

// Helper functions extracted to avoid nesting depth issues
const countWolves = (roles: RoleId[]): number =>
  roles.filter((r) => getRoleCard(r).faction === Faction.Wolf).length;
const countVillagers = (roles: RoleId[]): number =>
  roles.filter((r) => getRoleCard(r).faction === Faction.Villager).length;
const countGods = (roles: RoleId[]): number =>
  roles.filter((r) => getRoleCard(r).faction === Faction.God).length;
const countThirdParty = (roles: RoleId[]): number =>
  roles.filter((r) => getRoleCard(r).faction === Faction.Special).length;
const getSpecialRoles = (roles: RoleId[]): RoleId[] =>
  roles.filter((r) => r !== 'villager' && r !== 'wolf');

describe('PRESET_TEMPLATES - 数据自洽性', () => {
  it('应该有预定义模板', () => {
    expect(PRESET_TEMPLATES.length).toBeGreaterThan(0);
  });

  PRESET_TEMPLATES.forEach((preset, index) => {
    describe(`模板 ${index + 1}: ${preset.name}`, () => {
      const template = createTemplateFromRoles(preset.roles);
      const actionOrder = getActionOrderFromRoles(preset.roles);

      it('名称不应包含人数后缀（人数由 roles.length 派生）', () => {
        expect(preset.name).not.toMatch(/\d+人$/);
      });

      it('numberOfPlayers 应与 getPlayerCount(roles) 一致', () => {
        expect(template.numberOfPlayers).toBe(getPlayerCount(preset.roles));
      });

      it('所有 roles 都应该是合法的 RoleId', () => {
        for (const role of preset.roles) {
          expect(isValidRoleId(role)).toBe(true);
          expect(getRoleCard(role)).toBeDefined();
        }
      });

      it('actionOrder 应该只包含模板中存在的角色', () => {
        const roleSet = new Set(preset.roles);
        for (const actionRole of actionOrder) {
          expect(roleSet.has(actionRole)).toBe(true);
        }
      });

      it('actionOrder 顺序应该符合 NightPlan 定义的顺序', () => {
        // Get the expected order from NightPlan
        const expectedOrder = getActionOrderFromRoles(preset.roles);
        expect(actionOrder).toEqual(expectedOrder);
      });

      it('应该有合理的阵营分布', () => {
        const wolves = countWolves(preset.roles);
        const villagers = countVillagers(preset.roles);
        const gods = countGods(preset.roles);
        const thirdParty = countThirdParty(preset.roles);

        expect(wolves).toBeGreaterThanOrEqual(1);
        expect(wolves).toBeLessThanOrEqual(4);
        expect(villagers).toBeGreaterThanOrEqual(0);
        expect(wolves + villagers + gods + thirdParty).toBe(preset.roles.length);
      });

      it('不应该有重复的特殊角色（除村民和狼人外）', () => {
        const specialRoles = getSpecialRoles(preset.roles);
        const roleSet = new Set(specialRoles);
        expect(roleSet.size).toBe(specialRoles.length);
      });

      it('模板名称应该有意义（非空字符串）', () => {
        expect(preset.name.length).toBeGreaterThan(0);
        expect(preset.name.trim()).toBe(preset.name);
      });
    });
  });
});

describe('PRESET_TEMPLATES - 角色引用完整性', () => {
  it('所有模板引用的角色都应该在角色目录中定义', () => {
    const allRoles = new Set<string>();
    PRESET_TEMPLATES.forEach((preset) => {
      preset.roles.forEach((role) => allRoles.add(role));
    });

    for (const role of allRoles) {
      const roleSpec = getRoleCard(role as RoleId);
      expect(roleSpec).toBeDefined();
    }
  });

  it('所有模板引用的角色都应该有正确的属性', () => {
    const allRoles = new Set<string>();
    PRESET_TEMPLATES.forEach((preset) => {
      preset.roles.forEach((role) => allRoles.add(role));
    });

    for (const role of allRoles) {
      const roleSpec = getRoleCard(role as RoleId);
      expect(roleSpec.displayName.length).toBeGreaterThan(0);
    }
  });
});

describe('PRESET_TEMPLATES - 模板列表完整性', () => {
  const EXPECTED_TEMPLATE_NAMES = [
    '猩红蜂舞',
    '预女猎白',
    '狼美守卫',
    '狼王守卫',
    '白狼王守卫',
    '石像鬼守墓人',
    '噩梦之影守卫',
    '血月猎魔',
    '狼王摄梦人',
    '狼王魔术师',
    '机械狼人通灵师',
    '恶灵骑士',
    '纯白夜影',
    '灯影预言家',
    '假面舞会',
    '吹笛者',
    '预女猎白混',
    '预女猎白野',
    '唯邻是从',
    '孤注一掷',
    '狼女孩',
    '影子复仇者',
    '盗宝大师',
    '盗贼丘比特',
    '咒狐乌鸦',
    '永序之轮',
    '隐狼乌鸦',
    '种狼骑士',
  ] as const satisfies readonly PresetName[];

  it('应该包含所有预期的模板', () => {
    const templateNames = PRESET_TEMPLATES.map((t) => t.name);

    for (const expectedName of EXPECTED_TEMPLATE_NAMES) {
      expect(templateNames).toContain(expectedName);
    }
  });

  it('模板数量应该与预期一致', () => {
    expect(PRESET_TEMPLATES.length).toBe(EXPECTED_TEMPLATE_NAMES.length);
  });

  // NOTE: We intentionally don't enforce "one test file per preset" here.
  // Template presets are covered by this contract test, plus Template/Room/
  // (future) runtime integration tests.
});
