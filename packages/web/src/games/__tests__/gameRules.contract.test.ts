/**
 * GameRules contract: every game type has exactly one rules doc rendered by the shared layout,
 * players' copy never mentions bots (bots are test scaffolding), and a broken doc fails fast at
 * declaration with the game id in the error. Toolbox has no rounds or outcome, so it alone has
 * no quick start.
 */
import {
  SECRETHITLER_MAX_PLAYERS,
  SECRETHITLER_MIN_PLAYERS,
} from '@game-judge/game-engine/games/secrethitler/public';
import {
  WEREWOLF_DAWN_WITHOUT_SHERIFF_ELECTION,
  WEREWOLF_SHERIFF_ELECTION_ORDER,
  WEREWOLF_SHERIFF_ELECTION_ORDER_BRIEF,
} from '@game-judge/game-engine/games/werewolf/public';
import { GAME_TYPES, type GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';

import { defineGameRules, type GameRulesDoc } from '@/components/GameRules';
import { AVALON_RULES } from '@/games/avalon/rules';
import { FIBKING_RULES } from '@/games/fibking/rules';
import { SECRETHITLER_RULES } from '@/games/secrethitler/rules';
import {
  buildWerewolfRoomRules,
  getWerewolfRoomRulesDoc,
  WEREWOLF_RULES,
} from '@/games/werewolf/rules';
import { collectRuleTexts } from '@/test-utils/gameRulesText';

/**
 * Every `games/<id>/rules.ts` (generated games included) exports exactly one rules doc; reading
 * them by glob keeps this contract from listing the games by hand.
 */
const RULES_MODULES = import.meta.glob<Readonly<Record<string, unknown>>>('../*/rules.ts', {
  eager: true,
});

function isRulesDoc(value: unknown): value is GameRulesDoc {
  return (
    typeof value === 'object' && value !== null && 'gameType' in value && 'quickStart' in value
  );
}

const DOC_LIST: readonly GameRulesDoc[] = Object.entries(RULES_MODULES).map(([file, exports]) => {
  const [doc, ...extra] = Object.values(exports).filter(isRulesDoc);
  if (doc === undefined || extra.length > 0) {
    throw new Error(`${file} must export exactly one rules doc`);
  }
  return doc;
});
const DOCS = new Map(DOC_LIST.map((doc) => [doc.gameType, doc]));

function docOf(gameType: GameType): GameRulesDoc {
  const doc = DOCS.get(gameType);
  if (doc === undefined) throw new Error(`no rules.ts doc for ${gameType}`);
  return doc;
}

describe('game rules docs', () => {
  it('has exactly one doc per game type', () => {
    expect(DOC_LIST.map((doc) => doc.gameType).toSorted()).toEqual([...GAME_TYPES].toSorted());
  });

  it.each(GAME_TYPES)('%s never mentions bots to players', (gameType) => {
    for (const text of collectRuleTexts(docOf(gameType))) expect(text).not.toMatch(/机器人|bot/i);
  });

  it('gives every game but the toolbox a quick start', () => {
    const withoutQuickStart = GAME_TYPES.filter((gameType) => docOf(gameType).quickStart === null);
    expect(withoutQuickStart).toEqual(['toolbox']);
  });

  it('keeps the werewolf sheriff order in the one sentence shared with the config hint', () => {
    expect(collectRuleTexts(WEREWOLF_RULES).join('\n')).toContain(WEREWOLF_SHERIFF_ELECTION_ORDER);
    const room = buildWerewolfRoomRules(
      { templateRoles: ['wolf', 'villager'], rules: { isSheriffElectionEnabled: true } },
      false,
    );
    expect(room.items.map((item) => item.description)).toContain(
      `已开启：${WEREWOLF_SHERIFF_ELECTION_ORDER}`,
    );
  });

  it('shortens the sheriff election order from the sentence it shortens', () => {
    // The flow stage's phrases are the sentence's two steps, in its order, never a second wording.
    const steps = WEREWOLF_SHERIFF_ELECTION_ORDER_BRIEF.map((phrase) => phrase.slice(1));
    const positions = steps.map((step) => WEREWOLF_SHERIFF_ELECTION_ORDER.indexOf(step));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(WEREWOLF_SHERIFF_ELECTION_ORDER).toContain(
      WEREWOLF_DAWN_WITHOUT_SHERIFF_ELECTION.join(''),
    );
  });

  it("draws the werewolf dawn stage from the room's sheriff election switch", () => {
    const dawnNote = (doc: GameRulesDoc) =>
      doc.quickStart?.flow.nodes.find((node) => node.title === '天亮')?.note.join('');
    expect(dawnNote(WEREWOLF_RULES)).toBe('先竞选再公布');
    expect(
      dawnNote(
        getWerewolfRoomRulesDoc({
          templateRoles: ['wolf', 'villager'],
          rules: { isSheriffElectionEnabled: true },
        }),
      ),
    ).toBe('先竞选再公布');
    expect(
      dawnNote(
        getWerewolfRoomRulesDoc({
          templateRoles: ['wolf', 'villager'],
          rules: { isSheriffElectionEnabled: false },
        }),
      ),
    ).toBe('公布夜间结果');
    expect(dawnNote(getWerewolfRoomRulesDoc({ templateRoles: ['wolf'], rules: undefined }))).toBe(
      '公布夜间结果',
    );
    expect(getWerewolfRoomRulesDoc(null)).toBe(WEREWOLF_RULES);
  });

  it('puts the assassin, not the host, on the third avalon card', () => {
    expect(AVALON_RULES.quickStart.perspectives.map((seat) => seat.title)).toEqual([
      '好人',
      '坏人',
      '刺客',
    ]);
  });

  it('says the fibking 大聪明 is revealed when identities are viewed', () => {
    expect(collectRuleTexts(FIBKING_RULES).join('\n')).toContain('大聪明在查看身份时就公开');
  });

  it('covers the secret hitler veto in the full rules', () => {
    const sections: GameRulesDoc['sections'] = SECRETHITLER_RULES.sections;
    const veto = sections
      .flatMap((section) => section.items)
      .find((item) => item.title === '否决权');
    expect(veto?.description).toMatch(/五项.*总统同意.*选举失败次数加一/);
    expect(SECRETHITLER_RULES.intro).toContain(
      `${SECRETHITLER_MIN_PLAYERS}–${SECRETHITLER_MAX_PLAYERS} 名玩家`,
    );
  });
});

describe('defineGameRules', () => {
  const valid = {
    gameType: 'toolbox',
    title: '用法',
    heading: '标题',
    intro: '介绍',
    cover: 'cover.webp',
    facts: [{ label: '骰子', value: '1–20 颗' }],
    quickStart: null,
    sections: [
      { title: '怎么用', items: [{ icon: 'people-outline', title: '名单', description: '说明' }] },
    ],
    notices: [],
  } as const satisfies GameRulesDoc;

  it('returns a valid doc unchanged', () => {
    expect(defineGameRules(valid)).toBe(valid);
  });

  it('fails fast with the game id on an empty text', () => {
    expect(() => defineGameRules({ ...valid, intro: ' ' })).toThrow(
      '[FAIL-FAST] game rules of toolbox: empty intro',
    );
  });

  it('fails fast on a section without rules', () => {
    expect(() => defineGameRules({ ...valid, sections: [{ title: '空', items: [] }] })).toThrow(
      '[FAIL-FAST] game rules of toolbox: no rule in 「空」',
    );
  });

  it('fails fast on duplicate keys the layout renders by', () => {
    expect(() => defineGameRules({ ...valid, facts: [valid.facts[0], valid.facts[0]] })).toThrow(
      '[FAIL-FAST] game rules of toolbox: duplicate fact 「骰子」',
    );
  });
});
