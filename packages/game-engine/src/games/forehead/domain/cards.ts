/**
 * Forehead card library: stable card IDs and Chinese names per theme.
 *
 * The engine knows only IDs and names; the pictures live in the web package. An ID is never
 * reused for another word. `aliases` are the synonyms a table may say aloud; they only guard a
 * pack against two cards that mean the same thing (docs/forehead-guess-technical-design.md §10).
 */

export interface ForeheadCard {
  readonly id: string;
  readonly name: string;
  readonly aliases?: readonly string[];
}

export const FOREHEAD_THEMES = ['animals', 'objects', 'jobs'] as const;
export type ForeheadTheme = (typeof FOREHEAD_THEMES)[number];

const ANIMALS: readonly ForeheadCard[] = [
  { id: 'A01', name: '獾' },
  { id: 'A02', name: '棕熊', aliases: ['熊'] },
  { id: 'A03', name: '河狸' },
  { id: 'A04', name: '野牛' },
  { id: 'A05', name: '骆驼' },
  { id: 'A06', name: '猫', aliases: ['猫咪'] },
  { id: 'A07', name: '鸡', aliases: ['母鸡'] },
  { id: 'A08', name: '花栗鼠' },
  { id: 'A09', name: '奶牛', aliases: ['牛', '乳牛'] },
  { id: 'A10', name: '螃蟹' },
  { id: 'A11', name: '鳄鱼' },
  { id: 'A12', name: '狗', aliases: ['小狗'] },
  { id: 'A13', name: '海豚' },
  { id: 'A14', name: '鸭子' },
  { id: 'A15', name: '老鹰', aliases: ['鹰'] },
  { id: 'A16', name: '大象' },
  { id: 'A17', name: '狐狸' },
  { id: 'A18', name: '青蛙' },
  { id: 'A19', name: '长颈鹿' },
  { id: 'A20', name: '猩猩', aliases: ['大猩猩'] },
  { id: 'A21', name: '刺猬' },
  { id: 'A22', name: '马' },
  { id: 'A23', name: '袋鼠' },
  { id: 'A24', name: '考拉', aliases: ['树袋熊'] },
  { id: 'A25', name: '狮子' },
  { id: 'A26', name: '章鱼' },
  { id: 'A27', name: '猫头鹰' },
  { id: 'A28', name: '熊猫', aliases: ['大熊猫'] },
  { id: 'A29', name: '孔雀' },
  { id: 'A30', name: '企鹅' },
  { id: 'A31', name: '兔子' },
  { id: 'A32', name: '海豹' },
  { id: 'A33', name: '鲨鱼' },
  { id: 'A34', name: '树懒' },
  { id: 'A35', name: '老虎' },
  { id: 'A36', name: '乌龟', aliases: ['龟'] },
];

const OBJECTS: readonly ForeheadCard[] = [
  { id: 'I01', name: '闹钟' },
  { id: 'I02', name: '双肩包', aliases: ['背包', '书包'] },
  { id: 'I03', name: '篮子' },
  { id: 'I04', name: '自行车', aliases: ['单车'] },
  { id: 'I05', name: '书签' },
  { id: 'I06', name: '扫帚' },
  { id: 'I07', name: '水桶' },
  { id: 'I08', name: '相机', aliases: ['照相机'] },
  { id: 'I09', name: '蜡烛' },
  { id: 'I10', name: '椅子' },
  { id: 'I11', name: '筷子' },
  { id: 'I12', name: '指南针' },
  { id: 'I13', name: '沙发' },
  { id: 'I14', name: '皇冠' },
  { id: 'I15', name: '鼓' },
  { id: 'I16', name: '铃铛', aliases: ['铃'] },
  { id: 'I17', name: '吉他' },
  { id: 'I18', name: '锤子' },
  { id: 'I19', name: '耳机' },
  { id: 'I20', name: '钥匙' },
  { id: 'I21', name: '风筝' },
  { id: 'I22', name: '梯子', aliases: ['人字梯'] },
  { id: 'I23', name: '灯泡' },
  { id: 'I24', name: '磁铁' },
  { id: 'I25', name: '话筒', aliases: ['麦克风'] },
  { id: 'I26', name: '镜子' },
  { id: 'I27', name: '手机', aliases: ['移动电话'] },
  { id: 'I28', name: '铅笔' },
  { id: 'I29', name: '剪刀' },
  { id: 'I30', name: '勺子', aliases: ['汤匙'] },
  { id: 'I31', name: '茶壶' },
  { id: 'I32', name: '座机', aliases: ['电话', '固定电话'] },
  { id: 'I33', name: '牙刷' },
  { id: 'I34', name: '雨伞', aliases: ['伞'] },
  { id: 'I35', name: '手表', aliases: ['腕表'] },
  { id: 'I36', name: '窗户', aliases: ['窗'] },
];

const JOBS: readonly ForeheadCard[] = [
  { id: 'J01', name: '画家', aliases: ['艺术家'] },
  { id: 'J02', name: '宇航员', aliases: ['航天员'] },
  { id: 'J03', name: '建筑工', aliases: ['建筑工人'] },
  { id: 'J04', name: '厨师', aliases: ['大厨'] },
  { id: 'J05', name: '侦探' },
  { id: 'J06', name: '工厂工人', aliases: ['工人'] },
  { id: 'J07', name: '农民', aliases: ['农夫'] },
  { id: 'J08', name: '消防员' },
  { id: 'J09', name: '卫兵', aliases: ['守卫'] },
  { id: 'J10', name: '医生' },
  { id: 'J11', name: '法官' },
  { id: 'J12', name: '维修工', aliases: ['修理工', '机械师'] },
  { id: 'J13', name: '上班族', aliases: ['白领'] },
  { id: 'J14', name: '飞行员', aliases: ['机长'] },
  { id: 'J15', name: '警察', aliases: ['警官'] },
  { id: 'J16', name: '科学家' },
  { id: 'J17', name: '歌手' },
  { id: 'J18', name: '教师', aliases: ['老师'] },
  { id: 'J19', name: '程序员', aliases: ['程序猿', '软件工程师'] },
  { id: 'J20', name: '小丑' },
  { id: 'J21', name: '杂技演员', aliases: ['杂耍艺人'] },
  { id: 'J22', name: '高球选手', aliases: ['高尔夫球手'] },
  { id: 'J23', name: '游泳选手', aliases: ['游泳运动员'] },
  { id: 'J24', name: '骑师', aliases: ['赛马骑手'] },
  { id: 'J25', name: '冲浪选手', aliases: ['冲浪运动员'] },
  { id: 'J26', name: '篮球选手', aliases: ['篮球运动员'] },
  { id: 'J27', name: '舞蹈演员', aliases: ['舞者'] },
  { id: 'J28', name: '摄影师' },
  { id: 'J29', name: '摄像师', aliases: ['摄影机师'] },
  { id: 'J30', name: '理发师' },
  { id: 'J31', name: '渔夫', aliases: ['渔民'] },
  { id: 'J32', name: '裁缝' },
  { id: 'J33', name: '记者' },
  { id: 'J34', name: '邮递员', aliases: ['快递员'] },
  { id: 'J35', name: '提琴手', aliases: ['小提琴手'] },
  { id: 'J36', name: '播音员', aliases: ['主播'] },
];

const DECKS: Readonly<Record<ForeheadTheme, readonly ForeheadCard[]>> = {
  animals: ANIMALS,
  objects: OBJECTS,
  jobs: JOBS,
};

const CARDS_BY_ID: ReadonlyMap<string, ForeheadCard> = new Map(
  FOREHEAD_THEMES.flatMap((theme) => DECKS[theme]).map((card) => [card.id, card]),
);

/** Every card of one theme, in catalogue order. */
export function getForeheadDeck(theme: ForeheadTheme): readonly ForeheadCard[] {
  return DECKS[theme];
}

/** Several packs as one: the cards of each in pack order. */
export function mixForeheadDecks(themes: readonly ForeheadTheme[]): readonly ForeheadCard[] {
  return themes.flatMap((theme) => DECKS[theme]);
}

/** Whether packs are listed once each and in `FOREHEAD_THEMES` order. */
export function isForeheadThemeSet(themes: readonly ForeheadTheme[]): boolean {
  const ordered = FOREHEAD_THEMES.filter((theme) => themes.includes(theme));
  return isSameForeheadThemes(ordered, themes);
}

export function isSameForeheadThemes(
  left: readonly ForeheadTheme[],
  right: readonly ForeheadTheme[],
): boolean {
  return left.length === right.length && left.every((theme, index) => theme === right[index]);
}

/** The card behind an ID; an unknown ID is a contract breach. */
export function getForeheadCard(cardId: string): ForeheadCard {
  const card = CARDS_BY_ID.get(cardId);
  if (card === undefined) throw new Error(`[FAIL-FAST] Unknown Forehead card ${cardId}`);
  return card;
}

/** Whether an ID belongs to one of these packs. */
export function isForeheadThemeCard(themes: readonly ForeheadTheme[], cardId: string): boolean {
  return themes.some((theme) => DECKS[theme].some((card) => card.id === cardId));
}

function normalizeWord(word: string): string {
  return word.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
}

/** A playable pack repeats no ID and no word, counting each card's synonyms as its words. */
export function isDistinctForeheadDeck(deck: readonly ForeheadCard[]): boolean {
  const words = deck.flatMap((card) => [card.name, ...(card.aliases ?? [])]).map(normalizeWord);
  return (
    words.every((word) => word.length > 0) &&
    new Set(words).size === words.length &&
    new Set(deck.map((card) => card.id)).size === deck.length
  );
}
