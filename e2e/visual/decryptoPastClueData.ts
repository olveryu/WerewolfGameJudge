/**
 * Decrypto match tables for the visual fixtures (`room-fixtures.ts`), replayed through the real
 * engine by `buildDecryptoRoundsTestGame`. They are the tables the hierarchy samples were drawn and
 * measured from, so every cell in a screenshot is a cell of the sample. Each group is a settled
 * history per team and the round left open after it (null when the screen is the history's last
 * round: its reveal, its result or the tiebreak it ends in).
 */
import type {
  DecryptoRoundsTestData,
  DecryptoTeam,
} from '../../packages/web/src/test-utils/decryptoState';

type Code = readonly [number, number, number];
type Clues = readonly [string, string, string];
type Entry = DecryptoRoundsTestData['history']['blue'][number];

/** One settled history entry; `intercept` is the other team's interception of this code. */
function entry(
  team: DecryptoTeam,
  round: number,
  code: Code,
  clues: Clues,
  decode: Code = code,
  intercept: Code | null = null,
): Entry {
  return { round, team, code, clues, decode, intercept };
}

const blue = (round: number, code: Code, clues: Clues, decode?: Code, intercept?: Code | null) =>
  entry('blue', round, code, clues, decode, intercept);
const purple = (round: number, code: Code, clues: Clues, decode?: Code, intercept?: Code | null) =>
  entry('purple', round, code, clues, decode, intercept);

const BLUE_WORDS = ['苹果', '桥梁', '火山', '钢琴'] as const;
const PURPLE_WORDS = ['月亮', '雨伞', '沙漠', '冰箱'] as const;
const KEYWORDS = { blue: BLUE_WORDS, purple: PURPLE_WORDS } as const;
/** Long keywords for the extreme sample. */
const BLUE_LONG_WORDS = ['苹果派', '跨海大桥', '万里长城', '哈利波特魔法学校'] as const;

const BLUE_R1 = [blue(1, [4, 2, 3], ['黑白键', '赵州', '岩浆'])];
const PURPLE_R1 = [purple(1, [1, 3, 4], ['星空', '骆驼', '冷藏'])];

const BLUE_R7 = [
  blue(1, [1, 2, 3], ['牛顿', '赵州', '岩浆']),
  blue(2, [2, 3, 1], ['跨海', '喷发', '红富士'], [2, 3, 1], [3, 1, 2]),
  blue(3, [3, 1, 2], ['富士山', '削皮', '鹊桥'], [3, 1, 2], [3, 1, 2]),
  blue(4, [1, 3, 2], ['白雪公主', '熔岩', '斜拉'], [1, 3, 2], [2, 3, 1]),
  blue(5, [2, 1, 3], ['钢索', '青涩', '庞贝'], [1, 2, 3], [2, 3, 1]),
  blue(6, [3, 2, 1], ['地热', '渡口', '果园'], [3, 2, 1], [1, 2, 3]),
  blue(7, [1, 2, 3], ['平安夜', '断桥', '硫磺'], [1, 2, 3], [3, 2, 1]),
];

const BLUE_MIX = [
  blue(1, [1, 2, 3], ['牛顿', '赵州', '岩浆']),
  blue(2, [4, 1, 2], ['黑白键', '红富士', '跨海'], [4, 1, 2], [1, 2, 3]),
  blue(3, [3, 4, 1], ['喷发', '肖邦', '削皮'], [3, 4, 1], [3, 4, 1]),
  blue(4, [2, 3, 4], ['鹊桥', '熔岩', '琴凳'], [2, 3, 4], [2, 1, 4]),
  blue(5, [1, 2, 4], ['白雪公主', '斜拉', '调音'], [2, 1, 4], [3, 2, 4]),
  blue(6, [3, 1, 4], ['庞贝', '青涩', '八十八'], [3, 1, 4], [3, 1, 2]),
  blue(7, [2, 4, 3], ['渡口', '演奏会', '硫磺'], [2, 4, 3], [4, 2, 3]),
];

const PURPLE_R7 = [
  purple(1, [1, 2, 3], ['星空', '下雨', '骆驼']),
  purple(2, [3, 1, 2], ['绿洲', '嫦娥', '梅雨'], [3, 1, 2], [1, 2, 3]),
  purple(3, [2, 3, 1], ['屋檐', '金字塔', '中秋'], [3, 2, 1], [1, 3, 2]),
  purple(4, [1, 3, 2], ['潮汐', '海市蜃楼', '雨衣'], [1, 3, 2], [1, 2, 3]),
  purple(5, [3, 2, 1], ['仙人掌', '水坑', '阿波罗'], [3, 2, 1], [3, 1, 2]),
  purple(6, [2, 1, 3], ['折叠', '月饼', '驼铃'], [2, 1, 3], [2, 1, 3]),
  purple(7, [1, 2, 3], ['玉兔', '遮阳', '沙丘'], [1, 2, 3], [2, 3, 1]),
];

const PURPLE_R8 = [
  ...PURPLE_R7,
  purple(8, [3, 2, 1], ['烈日', '伞柄', '熬夜'], [3, 2, 1], [1, 2, 3]),
];

const PURPLE_R2 = [
  ...PURPLE_R1,
  purple(2, [2, 1, 3], ['梅雨', '嫦娥', '绿洲'], [2, 1, 3], [1, 2, 3]),
];

const PURPLE_TB2 = [
  purple(1, [1, 3, 4], ['星空', '骆驼', '冷藏'], [3, 1, 4]),
  purple(2, [2, 1, 3], ['梅雨', '嫦娥', '绿洲'], [1, 2, 3], [2, 3, 1]),
];

const BLUE_TB2 = [
  blue(1, [4, 2, 3], ['黑白键', '赵州', '岩浆'], [2, 4, 3]),
  blue(2, [1, 3, 2], ['红富士', '喷发', '鹊桥'], [3, 1, 2], [1, 3, 4]),
];

/** A 60-character clue, the clue field's maximum. */
const LONG_60 =
  '一种红色或绿色的圆形水果，咬一口脆甜多汁，牛顿据说就是被它砸到脑袋才想到万有引力，每天吃一个据说医生就会离你远远的呢呀哈';

const BLUE_LONG = [
  blue(1, [1, 2, 3], [LONG_60, '赵州', '岩浆']),
  blue(2, [2, 1, 4], ['连接两岸让人和车通过的长长建筑', '红富士', '黑白键'], [2, 1, 4], [1, 2, 3]),
];

const X45 =
  '连接两岸的长长建筑，下面有大船慢慢经过，上面跑着汽车和火车，晚上整座都会亮起好看的彩灯';
const X38 = '古代皇帝下令修的防御工事，从东边的大海一直弯弯曲曲地延伸到西边的沙漠里面';
const X32 = '一个戴眼镜的男孩骑着扫帚去上学的地方，那里有会自己动的楼梯和画像';
const X30 = '刚从烤箱里拿出来热乎乎的甜点，外皮金黄酥脆，里面是甜甜的果酱馅';

const BLUE_X = [
  blue(1, [1, 2, 3], [X30, '赵州', '八达岭']),
  blue(2, [4, 1, 2], ['霍格沃茨', '肉桂', X45], [4, 1, 2], [1, 2, 3]),
  blue(3, [3, 4, 1], [X38, '分院帽', '下午茶'], [3, 4, 1], [3, 4, 1]),
  blue(4, [2, 3, 4], ['港珠澳', '烽火台', X32], [2, 3, 4], [2, 1, 4]),
  blue(5, [1, 2, 4], [LONG_60, '斜拉', '九又四分之三站台'], [2, 1, 4], [3, 2, 4]),
  blue(6, [3, 1, 4], ['孟姜女', '黄油', '魔杖'], [3, 1, 4], [3, 1, 2]),
  blue(7, [2, 4, 3], ['跨海', '猫头鹰', '砖'], [2, 4, 3], [4, 2, 3]),
];

/** The open round of the round-8 groups. */
const ROUND_8 = {
  blue: { code: [1, 3, 2], clues: ['一天一个', '泡温泉', '彩虹'] },
  purple: { code: [1, 2, 3], clues: ['满月', '雨靴', '驼峰'] },
} as const;

export const DECRYPTO_PAST_CLUE_DATA = {
  /** Round 1 settled: its reveal and result screens. */
  roundOneResult: {
    keywords: KEYWORDS,
    history: { blue: BLUE_R1, purple: PURPLE_R1 },
    current: null,
  },
  /**
   * Round 2 settled from `round2`'s open round: blue misdecodes one position and both
   * interceptions miss, so the result has a decode row with a wrong cell and interception rows.
   */
  roundTwoResult: {
    keywords: KEYWORDS,
    history: {
      blue: [...BLUE_R1, blue(2, [4, 3, 2], ['弹奏', '温泉', '斜拉'], [4, 2, 3], [1, 3, 2])],
      purple: [...PURPLE_R1, purple(2, [1, 2, 3], ['嫦娥', '梅雨', '绿洲'], [1, 2, 3], [4, 3, 1])],
    },
    current: null,
  },
  round1: {
    keywords: KEYWORDS,
    history: { blue: [], purple: [] },
    current: {
      blue: { code: [1, 2, 3], clues: ['牛顿', '赵州', '岩浆'] },
      purple: { code: [1, 2, 3], clues: ['星空', '下雨', '骆驼'] },
    },
  },
  round2: {
    keywords: KEYWORDS,
    history: { blue: BLUE_R1, purple: PURPLE_R1 },
    current: {
      blue: { code: [4, 3, 2], clues: ['弹奏', '温泉', '斜拉'] },
      purple: { code: [1, 2, 3], clues: ['嫦娥', '梅雨', '绿洲'] },
    },
  },
  typical: { keywords: KEYWORDS, history: { blue: BLUE_R7, purple: PURPLE_R7 }, current: ROUND_8 },
  spread: { keywords: KEYWORDS, history: { blue: BLUE_MIX, purple: PURPLE_R7 }, current: ROUND_8 },
  long: {
    keywords: KEYWORDS,
    history: { blue: BLUE_LONG, purple: PURPLE_R2 },
    current: {
      blue: { code: [1, 2, 4], clues: ['削皮', '斜拉', '琴凳'] },
      purple: ROUND_8.purple,
    },
  },
  extreme: {
    keywords: { blue: BLUE_LONG_WORDS, purple: PURPLE_WORDS },
    history: { blue: BLUE_X, purple: PURPLE_R7 },
    current: {
      blue: { code: [1, 2, 3], clues: ['红富士', '大理石桥面', '长城脚下'] },
      purple: ROUND_8.purple,
    },
  },
  tiebreakRound2: {
    keywords: KEYWORDS,
    history: { blue: BLUE_TB2, purple: PURPLE_TB2 },
    current: null,
  },
  tiebreakRound8: {
    keywords: KEYWORDS,
    history: {
      blue: [...BLUE_R7, blue(8, [1, 3, 2], ['一天一个', '泡温泉', '彩虹'], [1, 3, 2], [2, 1, 3])],
      purple: PURPLE_R8,
    },
    current: null,
  },
} as const satisfies Record<string, DecryptoRoundsTestData>;

export type DecryptoPastClueGroup = keyof typeof DECRYPTO_PAST_CLUE_DATA;
