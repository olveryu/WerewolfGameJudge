/**
 * Board Strategy Data — the play advice for every preset board.
 *
 * The full rules are not written here: the strategy panel renders each board role's own copy
 * (`getRoleCard`) as the rule source. The `summary` still restates the board's core mechanics in a
 * sentence or two, and every strategy line leans on a rule, so each sentence must agree with that
 * copy; no test can check the meaning, so review new or changed sentences against the role files.
 * Every role a sentence names (full or shortened name) is a role
 * id interpolated through `s`, so names follow the role copy and a role that does not exist cannot be
 * written; `boardStrategyData.contract.test.ts` pins each mention to the board's roles.
 * `BOARD_STRATEGY` is keyed by `PresetName`: a preset without an entry, or an entry without a preset,
 * does not compile.
 */
import {
  getRoleCard,
  type PresetName,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/public';

// ── Types ─────────────────────────────────────────────────────────────────────

/** One strategy sentence; role mentions are ids, rendered with the role's display name. */
export interface StrategyLine {
  readonly text: string;
  /** Every role the sentence names, in order. */
  readonly roleIds: readonly RoleId[];
  /** The authored text around the role mentions (what the contract scans for bare role names). */
  readonly literals: readonly string[];
}

/** The extra section a board carries beside the good / wolf strategies. */
export type ExtraStrategy =
  /** A side that wins on its own (piper, bound shadow & avenger, wolf-human lovers, cursed fox). */
  | { readonly kind: 'thirdParty'; readonly items: readonly StrategyLine[] }
  /** One role that follows another side's win (slacker, wild child, treasure master). */
  | { readonly kind: 'role'; readonly roleId: RoleId; readonly items: readonly StrategyLine[] };

export interface BoardStrategy {
  /** Difficulty rating 1-5 */
  readonly difficulty: number;
  /** Recommended experience level */
  readonly recommendLevel: '新手入门' | '进阶' | '高手';
  /** Feature tags */
  readonly tags: readonly string[];
  /** Core gameplay description (2-3 sentences) */
  readonly summary: StrategyLine;
  /** Good faction strategy points */
  readonly goodStrategy: readonly StrategyLine[];
  /** Wolf faction strategy points */
  readonly wolfStrategy: readonly StrategyLine[];
  /** Third-party or single-role section, on boards that have one */
  readonly extraStrategy?: ExtraStrategy;
  /** Night-1 key decisions */
  readonly firstNight: readonly StrategyLine[];
  /** Common pitfall scenarios */
  readonly pitfalls: readonly StrategyLine[];
  /** How the board usually plays out — qualitative only, no win rates (there is no data source). */
  readonly overview: StrategyLine;
}

/** Tag for a strategy sentence: every interpolation is a role id. */
function s(literals: TemplateStringsArray, ...roleIds: RoleId[]): StrategyLine {
  const text = literals
    .map((literal, index) => {
      const roleId = roleIds[index];
      return roleId === undefined ? literal : literal + getRoleCard(roleId).displayName;
    })
    .join('');
  return { text, roleIds, literals: [...literals] };
}

// ── Data ──────────────────────────────────────────────────────────────────────

export const BOARD_STRATEGY: Readonly<Record<PresetName, BoardStrategy>> = {
  预女猎白: {
    difficulty: 1,
    recommendLevel: '新手入门',
    tags: ['经典'],
    summary: s`好人通过${'seer'}验人建立逻辑基点，狼人通过悍跳争夺警徽。轮次优势是胜负关键，神牌需精准追轮次。`,
    goodStrategy: [
      s`${'witch'}首夜优先救刀口，毒药用在明狼或悍跳狼身上`,
      s`${'hunter'}被查杀直接拍身份，出局带走悍跳狼`,
      s`平民不跳神，认真听发言找发言漏洞`,
      s`${'idiot'}被投票放逐时可翻牌免死，但翻牌后失去投票权，好人要把之后少的一票算进去`,
    ],
    wolfStrategy: [
      s`必悍跳${'seer'}，警上抢警徽流打警下冲票`,
      s`安排1-2狼倒钩，关键轮次冲票`,
      s`末置位狼煽动，拉好人票抗推好人`,
    ],
    firstNight: [s`${'witch'}首夜优先开解药救刀口，不要留药`, s`狼人首夜刀高配玩家`],
    pitfalls: [
      s`${'witch'}乱开毒毒到好人`,
      s`${'hunter'}乱开枪带走神牌`,
      s`平民乱跳神混淆好人视线`,
    ],
    overview: s`神牌追轮次能力强且无第三方干扰`,
  },

  狼美守卫: {
    difficulty: 3,
    recommendLevel: '进阶',
    tags: ['强控制', '连带出局'],
    summary: s`${'wolfQueen'}可连人殉情，${'guard'}需精准守人避免同守同救。狼人通过${'wolfQueen'}威胁神牌，好人需先出${'wolfQueen'}。`,
    goodStrategy: [
      s`${'guard'}首夜空守，第二晚守${'seer'}`,
      s`${'witch'}首夜不救，毒药用在${'wolfQueen'}身上`,
      s`${'seer'}优先验高配，警徽流留清晰`,
      s`${'knight'}白天翻牌决斗，决斗到好人自己出局，信息足够再选目标`,
    ],
    wolfStrategy: [
      s`${'wolfQueen'}不要过早暴露，连神牌殉情`,
      s`安排悍跳狼，${'wolfQueen'}可倒钩`,
      s`白天抗推好人，${'wolfQueen'}连${'guard'}殉情`,
    ],
    firstNight: [s`${'guard'}首夜空守`, s`狼人首夜刀人，${'wolfQueen'}连神牌`],
    pitfalls: [
      s`${'guard'}同守同救导致目标出局`,
      s`${'wolfQueen'}过早暴露被毒`,
      s`${'witch'}毒错人导致轮次落后`,
    ],
    overview: s`${'wolfQueen'}连神殉情可直接追两个轮次`,
  },

  狼王守卫: {
    difficulty: 3,
    recommendLevel: '进阶',
    tags: ['狼王', '经典'],
    summary: s`${'darkWolfKing'}出局可开枪带走一人，${'guard'}需保护关键神牌。好人需区分${'darkWolfKing'}和普通狼，避免被${'darkWolfKing'}带走神牌。`,
    goodStrategy: [
      s`${'guard'}首夜空守，第二晚守${'seer'}`,
      s`${'witch'}首夜不救，毒药用在${'darkWolfKing'}身上`,
      s`${'seer'}验出查杀优先推查杀`,
    ],
    wolfStrategy: [
      s`${'darkWolfKing'}可悍跳${'seer'}，出局带走${'witch'}`,
      s`安排倒钩狼，关键轮次冲票`,
      s`白天抗推好人，${'darkWolfKing'}出局带走${'guard'}`,
    ],
    firstNight: [s`${'guard'}首夜空守`, s`狼人首夜刀高配玩家`],
    pitfalls: [s`${'guard'}同守同救`, s`${'darkWolfKing'}过早暴露被毒`, s`${'hunter'}开枪带走好人`],
    overview: s`${'darkWolfKing'}开枪可稳定追一个轮次，${'guard'}提供容错`,
  },

  白狼王守卫: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['白狼王', '高爆发'],
    summary: s`${'wolfKing'}可自爆带走一人，是最强狼牌之一。好人需隐藏神牌身份，${'wolfKing'}需精准找到并带走${'witch'}或${'guard'}。`,
    goodStrategy: [
      s`${'guard'}首夜空守，第二晚守${'seer'}`,
      s`${'witch'}首夜不救，隐藏身份不要跳`,
      s`${'seer'}快速报信息，警徽流留好`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
    ],
    wolfStrategy: [
      s`${'wolfKing'}警上听发言找${'witch'}，找到直接自爆带走`,
      s`安排悍跳狼，其他狼隐藏身份`,
      s`${'wolfKing'}也可悍跳${'seer'}，被推前自爆带走神牌`,
    ],
    firstNight: [s`${'guard'}首夜空守`, s`狼人首夜刀人，${'wolfKing'}观察神牌位置`],
    pitfalls: [
      s`${'wolfKing'}自爆带走平民`,
      s`${'witch'}过早跳身份被带走`,
      s`${'guard'}守人失误导致神牌死亡`,
    ],
    overview: s`${'wolfKing'}自爆带人可瞬间打破平衡，${'guard'}提供容错`,
  },

  猩红蜂舞: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['强控制', '高爆发'],
    summary: s`${'scarletWolfKing'}每晚附着一名猩红之子（整局最多三名），猩红之子白天公开，被神职技能选中时夜间出局；${'scarletWolfKing'}与普通狼人互不相认。${'beeHunter'}从第二晚起每晚蜂刺两人：两狼同时出局，刺中两好人则${'beeHunter'}自己永久失去技能（下一晚使用时才知道）。`,
    goodStrategy: [
      s`猩红之子白天公开，神职用技能前先核对目标是不是猩红之子`,
      s`${'beeHunter'}只有刺中两狼才会让他们出局，优先刺两个最可疑的位置；蜂刺也是神职技能，刺到猩红之子会让其夜间出局`,
      s`${'scarletWolfKing'}出局时猩红之子随之出局，找到${'scarletWolfKing'}可一次清掉多人`,
      s`${'seer'}查验也是神职技能，验到猩红之子会让其夜间出局，验人前先核对目标`,
      s`${'witch'}用解药或毒药前先核对目标是不是猩红之子`,
    ],
    wolfStrategy: [
      s`${'scarletWolfKing'}附着关键好人，让神职不敢对他用守护或解药`,
      s`${'scarletWolfKing'}与普通狼人互不相认，白天要靠发言找队友`,
      s`其余狼人出局后${'scarletWolfKing'}可在夜间发动袭击，尽量隐藏到后期`,
    ],
    firstNight: [
      s`${'scarletWolfKing'}首夜附着第一名猩红之子`,
      s`${'beeHunter'}首夜不能蜂刺，第二晚起才行动`,
      s`狼人首夜刀高配玩家`,
    ],
    pitfalls: [
      s`${'guard'}守了猩红之子，导致其夜间出局`,
      s`${'beeHunter'}刺到两名好人，自己永久失去技能`,
      s`以为${'guard'}能挡住蜂刺：蜂刺不能被${'guard'}挡住`,
    ],
    overview: s`猩红之子限制神职技能落点，${'beeHunter'}要靠精准找狼才能双杀，信息博弈集中在白天`,
  },

  石像鬼守墓人: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['信息战'],
    summary: s`${'gargoyle'}每晚验人且不与狼队见面，${'graveyardKeeper'}可知道上一个白天被投出的人是好人还是狼人。信息差是核心博弈点，好人需通过${'graveyardKeeper'}信息修正逻辑。`,
    goodStrategy: [
      s`${'graveyardKeeper'}不要过早跳身份，关键轮次报信息`,
      s`${'witch'}首夜优先救刀口，毒药用在${'gargoyle'}身上`,
      s`${'seer'}验人优先验疑似${'gargoyle'}的玩家`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
    ],
    wolfStrategy: [
      s`${'gargoyle'}每晚验神牌，白天给狼队递话`,
      s`狼队悍跳${'seer'}，抗推好人`,
      s`${'gargoyle'}可跳${'graveyardKeeper'}混淆好人视线`,
    ],
    firstNight: [s`${'gargoyle'}首夜验人，优先验高配`, s`狼人首夜刀高配玩家`],
    pitfalls: [
      s`${'graveyardKeeper'}过早跳身份被刀`,
      s`${'gargoyle'}验人信息递话失误`,
      s`狼队误刀${'gargoyle'}`,
    ],
    overview: s`${'graveyardKeeper'}可验证出局者阵营修正逻辑，${'gargoyle'}容易被狼队误刀`,
  },

  噩梦之影守卫: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['强控制'],
    summary: s`${'nightmare'}每晚可恐惧一人使其技能失效，${'guard'}需预判恐惧对象。好人需隐藏神牌，避免被${'nightmare'}恐惧关键技能。`,
    goodStrategy: [
      s`${'guard'}首夜空守，预判${'nightmare'}恐惧对象换守`,
      s`${'witch'}首夜不救，隐藏身份避免被恐惧`,
      s`${'seer'}快速报信息，不要拖沓`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
    ],
    wolfStrategy: [
      s`${'nightmare'}首夜恐惧${'seer'}，阻止其验人`,
      s`狼队悍跳${'seer'}，抗推好人`,
      s`${'nightmare'}第二晚恐惧${'witch'}或${'guard'}`,
    ],
    firstNight: [s`${'nightmare'}首夜恐惧${'seer'}`, s`${'guard'}首夜空守`],
    pitfalls: [
      s`${'nightmare'}恐惧错人`,
      s`${'guard'}守人被恐惧导致无效`,
      s`${'witch'}被恐惧无法开药`,
    ],
    overview: s`${'nightmare'}可让神牌当夜技能失效，削弱好人追轮次能力`,
  },

  血月猎魔: {
    difficulty: 3,
    recommendLevel: '进阶',
    tags: ['高爆发', '反伤免疫'],
    summary: s`${'bloodMoon'}自爆可使当晚所有好人阵营的技能被封印，${'witcher'}可猎杀狼人。好人需利用${'witcher'}追轮次，狼人需先解决${'witcher'}。`,
    goodStrategy: [
      s`${'witcher'}不要过早跳身份，第二晚开始猎杀`,
      s`${'witch'}首夜优先救刀口，毒药用在${'bloodMoon'}身上`,
      s`${'seer'}验人优先验疑似${'bloodMoon'}的玩家`,
      s`${'idiot'}被投票放逐时可翻牌免死，但翻牌后失去投票权，好人要把之后少的一票算进去`,
    ],
    wolfStrategy: [
      s`${'bloodMoon'}关键轮次自爆，封印当晚好人技能`,
      s`狼队优先找${'witcher'}并刀掉`,
      s`安排悍跳狼，抗推好人`,
    ],
    firstNight: [s`${'witcher'}从第二夜起才能狩猎`, s`狼人首夜刀高配玩家`],
    pitfalls: [
      s`${'witcher'}猎杀好人导致自己死亡`,
      s`${'bloodMoon'}自爆时机不对`,
      s`${'witch'}毒${'witcher'}无效，浪费毒药`,
    ],
    overview: s`${'witcher'}可稳定追轮次，${'bloodMoon'}自爆收益有限`,
  },

  狼王摄梦人: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['狼王', '连带出局'],
    summary: s`${'dreamcatcher'}每晚选择一名玩家成为梦游者，梦游者免疫夜间伤害。但${'dreamcatcher'}夜间出局时梦游者一并出局（白天放逐不触发连带）。${'darkWolfKing'}和${'dreamcatcher'}都是关键追轮次角色。`,
    goodStrategy: [
      s`${'dreamcatcher'}首夜摄梦高配好人，保护其免疫夜间伤害`,
      s`${'dreamcatcher'}被狼刀时梦游者连带出局，需注意保护${'dreamcatcher'}自身`,
      s`${'witch'}首夜优先救刀口，毒药用在${'darkWolfKing'}身上`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
    ],
    wolfStrategy: [
      s`${'darkWolfKing'}可悍跳${'seer'}，出局带走${'dreamcatcher'}`,
      s`刀${'dreamcatcher'}可连带杀死梦游者，一夜追两轮次`,
      s`白天投出${'dreamcatcher'}不触发连带——尽量引导白天推出${'dreamcatcher'}`,
    ],
    firstNight: [s`${'dreamcatcher'}首夜摄梦高配好人`, s`狼人首夜刀高配玩家`],
    pitfalls: [
      s`${'dreamcatcher'}被狼刀导致梦游者连带出局，一夜亏两人`,
      s`误以为白天投出${'dreamcatcher'}也会连带——仅夜间出局触发`,
      s`${'dreamcatcher'}摄梦错对象导致连带好人出局`,
    ],
    overview: s`${'dreamcatcher'}保护效果强但被刀时连带风险大，${'darkWolfKing'}开枪可追轮次`,
  },

  狼王魔术师: {
    difficulty: 5,
    recommendLevel: '高手',
    tags: ['狼王', '强控制'],
    summary: s`${'magician'}每晚可交换两人号码牌，当晚所有对这两人的技能都会落到对方身上（仅当晚有效）。${'magician'}是最强神牌之一，可大幅改变轮次。`,
    goodStrategy: [
      s`${'magician'}首夜不要换号码牌，避免换死好人`,
      s`${'witch'}首夜优先救刀口，毒药用在${'darkWolfKing'}身上`,
      s`${'magician'}关键轮次换号码牌保护神牌`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
    ],
    wolfStrategy: [
      s`${'darkWolfKing'}可悍跳${'seer'}，出局带走${'magician'}`,
      s`狼队优先找${'magician'}并刀掉`,
      s`安排悍跳狼，抗推好人`,
    ],
    firstNight: [s`${'magician'}首夜空过不换号码牌`, s`狼人首夜刀高配玩家`],
    pitfalls: [
      s`${'magician'}换号码牌换死好人`,
      s`${'darkWolfKing'}过早暴露被毒`,
      s`${'magician'}过早跳身份被刀`,
    ],
    overview: s`${'magician'}换号码牌可改变当晚刀口和查验落点，克制狼人刀人`,
  },

  机械狼人通灵师: {
    difficulty: 5,
    recommendLevel: '高手',
    tags: ['信息战', '变身转化'],
    summary: s`${'wolfRobot'}可学习一名玩家的技能，${'psychic'}可验出玩家具体身份。信息差和技能学习是核心博弈点，${'wolfRobot'}可伪装成神牌。`,
    goodStrategy: [
      s`${'psychic'}首夜验高配，报出具体身份`,
      s`${'witch'}首夜优先救刀口，毒药用在${'wolfRobot'}身上`,
    ],
    wolfStrategy: [
      s`${'wolfRobot'}首夜学习神牌技能，伪装成神牌`,
      s`狼队悍跳${'psychic'}，抗推好人`,
      s`${'wolfRobot'}可跳${'witch'}或${'hunter'}混淆视线`,
    ],
    firstNight: [s`${'wolfRobot'}首夜学习神牌技能`, s`${'psychic'}首夜验高配玩家`],
    pitfalls: [
      s`${'wolfRobot'}学习平民技能浪费机会`,
      s`${'psychic'}验人信息报错`,
      s`${'witch'}毒了${'wolfRobot'}守护的人，毒药反弹到自己（${'wolfRobot'}学到${'guard'}时）`,
    ],
    overview: s`${'wolfRobot'}学习神牌技能后可伪装成神牌，好人难以分辨`,
  },

  恶灵骑士: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['反伤免疫'],
    summary: s`${'spiritKnight'}永久免疫夜间伤害（狼刀/毒药均无效），被非狼人阵营角色查验或${'witch'}毒杀时反伤：查验仍有结果，但查验者/下毒者次日出局。好人需精准推人而非验/毒。`,
    goodStrategy: [
      s`${'seer'}验${'spiritKnight'}仍能得到查验结果（显示狼人），但自己次日会出局——验出查杀后立即报信息`,
      s`${'witch'}毒${'spiritKnight'}无效且自己次日出局，毒药务必用在其他狼身上`,
      s`${'hunter'}开枪不受反伤影响，优先用白天投票或${'hunter'}开枪解决${'spiritKnight'}`,
      s`${'guard'}守护挡不住毒药，与${'witch'}解药救同一人仍会出局，守人前要考虑撞药`,
    ],
    wolfStrategy: [
      s`${'spiritKnight'}可悍跳神牌引诱${'seer'}来验，触发反伤杀死${'seer'}`,
      s`${'spiritKnight'}免疫夜间伤害，不需要狼队特别保护`,
      s`引导${'witch'}毒疑似${'spiritKnight'}的座位，触发反伤消耗${'witch'}`,
    ],
    firstNight: [s`${'spiritKnight'}正常参与狼人刀人（不能自爆）`, s`${'seer'}首夜验高配玩家`],
    pitfalls: [
      s`${'seer'}验${'spiritKnight'}虽得结果但次日出局——需权衡验人收益`,
      s`${'witch'}毒${'spiritKnight'}无效还搭上自己`,
      s`好人以为${'spiritKnight'}"免疫验人"——实际可验出结果，只是验人者会被反伤`,
    ],
    overview: s`${'spiritKnight'}反伤可消耗${'seer'}/${'witch'}，好人需通过投票而非技能解决它`,
  },

  纯白夜影: {
    difficulty: 5,
    recommendLevel: '高手',
    tags: ['信息战', '高爆发'],
    summary: s`${'pureWhite'}和${'wolfWitch'}每晚各自查验一人的具体身份（${'wolfWitch'}只能验非狼人阵营）。首夜仅获取信息不触发击杀，从第二夜起才有验杀效果：${'pureWhite'}验到狼人则该狼出局，${'wolfWitch'}验到${'pureWhite'}则其出局。`,
    goodStrategy: [
      s`${'pureWhite'}首夜验人仅获取角色名称（无击杀），可大胆验高配确认身份`,
      s`从第二夜起验到狼人直接出局，优先验嫌疑最大的目标`,
      s`${'witch'}首夜优先救刀口，毒药留给${'wolfWitch'}或确认的狼人`,
      s`${'guard'}守护挡不住毒药，与${'witch'}解药救同一人仍会出局，守人前要考虑撞药`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
    ],
    wolfStrategy: [
      s`${'wolfWitch'}首夜验人仅获取角色名称，优先找${'pureWhite'}位置`,
      s`从第二夜起${'wolfWitch'}验到${'pureWhite'}则其出局，尽快锁定目标`,
      s`普通狼配合悍跳，保护${'wolfWitch'}不被推出`,
    ],
    firstNight: [
      s`${'pureWhite'}和${'wolfWitch'}首夜均为纯信息查验，无击杀效果`,
      s`狼人首夜刀高配玩家`,
    ],
    pitfalls: [
      s`${'pureWhite'}以为首夜就能验杀狼人——首夜无击杀效果`,
      s`${'wolfWitch'}第二夜验到${'pureWhite'}直接出局，${'pureWhite'}需隐藏身份`,
      s`好人不知道首夜安全期，过早暴露${'pureWhite'}位置`,
    ],
    overview: s`${'wolfWitch'}先验杀${'pureWhite'}即可瓦解好人验人体系，${'pureWhite'}需在第二夜前锁定${'wolfWitch'}`,
  },

  灯影预言家: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['狼王', '信息战'],
    summary: s`场上同时存在真${'seer'}和${'mirrorSeer'}。${'mirrorSeer'}验人结果与真实阵营相反，且自身不知道真实身份、以${'seer'}身份示人。两个"${'seer'}"报出矛盾查验是核心博弈。`,
    goodStrategy: [
      s`真${'seer'}坚持报查验，通过多轮验人建立逻辑链`,
      s`好人对比两个${'seer'}的查验结果，结果矛盾时其中必有${'mirrorSeer'}`,
      s`${'witch'}首夜优先救刀口，毒药用在对跳中逻辑崩塌的一方`,
      s`${'guard'}守护挡不住毒药，与${'witch'}解药救同一人仍会出局，守人前要考虑撞药`,
      s`${'knight'}白天翻牌决斗，决斗到好人自己出局，信息足够再选目标`,
    ],
    wolfStrategy: [
      s`悍跳${'seer'}制造三${'seer'}局面，混淆${'mirrorSeer'}归属`,
      s`利用${'mirrorSeer'}报出的"查杀"（实为好人）煽动好人互推`,
      s`如果${'mirrorSeer'}查到狼人报金水，狼队可顺势站边${'mirrorSeer'}`,
      s`${'darkWolfKing'}被放逐出局可开枪带人，被${'witch'}毒杀则不能开枪，身份暴露后要防毒`,
    ],
    firstNight: [
      s`真${'seer'}和${'mirrorSeer'}同时验人，${'mirrorSeer'}不知自己结果相反`,
      s`狼人首夜刀高配玩家`,
    ],
    pitfalls: [
      s`${'mirrorSeer'}以为自己是真${'seer'}，报出的"查杀"实为好人导致好人自相残杀`,
      s`好人不理解${'mirrorSeer'}的机制，无法区分真假${'seer'}`,
      s`狼人悍跳后三${'seer'}局面过于混乱`,
    ],
    overview: s`${'mirrorSeer'}天然制造好人内耗，狼人可借力打力`,
  },

  假面舞会: {
    difficulty: 5,
    recommendLevel: '高手',
    tags: ['强控制', '变身转化'],
    summary: s`${'masquerade'}（狼）从第二夜起可赐予面具反转阵营归属，${'dancer'}（神）从第二夜起选3人共舞、人数少的阵营出局。首夜双方无技能，第二夜起展开舞池与面具的博弈。`,
    goodStrategy: [
      s`${'dancer'}选人共舞时确保自己参与，舞池3人可免疫狼刀`,
      s`${'dancer'}选3人分属不同阵营时少数方出局，利用此机制精确淘汰狼人`,
      s`${'witch'}毒药对${'masquerade'}和${'dancer'}均无效（两者免疫毒药），需用在普通狼身上`,
      s`${'idiot'}被投票放逐时可翻牌免死，但翻牌后失去投票权，好人要把之后少的一票算进去`,
      s`${'seer'}可优先验疑似${'masquerade'}的位置：${'masquerade'}免疫${'witch'}毒药，先靠查验锁定，再用投票或${'dancer'}共舞淘汰`,
    ],
    wolfStrategy: [
      s`${'masquerade'}与其他狼互不相认，需通过发言辨认队友`,
      s`${'masquerade'}从第二夜起赐予面具可反转共舞结算时的阵营归属，干扰${'dancer'}判断`,
      s`普通狼优先刀${'dancer'}，${'masquerade'}免疫毒药可存活到后期搅局`,
    ],
    firstNight: [
      s`${'masquerade'}和${'dancer'}首夜均无技能，只有普通狼刀人`,
      s`好人首夜靠发言建立初步逻辑`,
    ],
    pitfalls: [
      s`${'dancer'}选人不含自己导致舞池无免疫效果`,
      s`${'masquerade'}赐予面具后好人在舞池结算中被反转阵营出局`,
      s`好人忘记${'masquerade'}和${'dancer'}都免疫毒药，浪费毒药`,
    ],
    overview: s`${'masquerade'}不认狼但免疫毒药，面具反转机制可打乱${'dancer'}的阵营淘汰`,
  },

  吹笛者: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['第三方'],
    summary: s`${'piper'}每晚催眠一至两名玩家，所有其他存活玩家都被催眠时${'piper'}获胜；若好人或狼人先达成胜利条件，${'piper'}判负。好人需同时找狼和${'piper'}，狼人也需警惕${'piper'}。`,
    goodStrategy: [
      s`优先找狼，同时留意被催眠的玩家`,
      s`${'witch'}首夜优先救刀口，毒药用在明狼或${'piper'}身上`,
      s`不要暴露自己是否被催眠`,
      s`${'guard'}守护挡不住毒药，与${'witch'}解药救同一人仍会出局，守人前要考虑撞药`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
    ],
    wolfStrategy: [
      s`先解决好人神牌，再处理${'piper'}`,
      s`安排悍跳${'seer'}，抗推好人`,
      s`也可与${'piper'}暂时合作，共同对抗好人`,
    ],
    extraStrategy: {
      kind: 'thirdParty',
      items: [
        s`${'piper'}每晚催眠不同的玩家，不要重复`,
        s`隐藏身份，不要被好人或狼人发现`,
        s`关键轮次引导大家投出威胁最大的人`,
      ],
    },
    firstNight: [s`${'piper'}首夜催眠一至两名玩家`, s`狼人首夜刀高配玩家`],
    pitfalls: [
      s`好人优先找${'piper'}而忽略狼人`,
      s`狼人过早与${'piper'}反目`,
      s`${'piper'}过早暴露身份被投出`,
    ],
    overview: s`需同时对抗狼人和${'piper'}`,
  },

  预女猎白混: {
    difficulty: 3,
    recommendLevel: '进阶',
    tags: [],
    summary: s`${'slacker'}首夜选择一名榜样，与榜样同阵营。好人需从发言分辨${'slacker'}站哪边。`,
    goodStrategy: [
      s`优先找狼，同时留意${'slacker'}的发言`,
      s`${'witch'}首夜优先救刀口，毒药用在明狼身上`,
      s`不要轻易相信${'slacker'}的话`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
      s`${'idiot'}被投票放逐时可翻牌免死，但翻牌后失去投票权，好人要把之后少的一票算进去`,
    ],
    wolfStrategy: [
      s`安排悍跳${'seer'}，抗推好人`,
      s`争取发言摇摆的玩家，其中可能有站狼队的${'slacker'}`,
    ],
    extraStrategy: {
      kind: 'role',
      roleId: 'slacker',
      items: [
        s`${'slacker'}首夜选榜样时不知道对方身份，选定后与其同阵营`,
        s`先别暴露自己是${'slacker'}，从榜样的发言判断自己站哪边`,
        s`关键轮次帮助自己的阵营获胜`,
      ],
    },
    firstNight: [s`${'slacker'}首夜选择榜样`, s`狼人首夜刀高配玩家`],
    pitfalls: [s`好人误信${'slacker'}导致轮次落后`, s`${'slacker'}过早暴露阵营被投出`],
    overview: s`${'slacker'}与榜样同阵营，站哪边取决于首夜选的榜样，好人需结合发言判断其阵营`,
  },

  预女猎白野: {
    difficulty: 3,
    recommendLevel: '进阶',
    tags: ['变身转化'],
    summary: s`${'wildChild'}首夜选择一名榜样，榜样被投票出局时${'wildChild'}变成狼人。注意：仅投票放逐触发变身，夜间死亡不触发。好人需避免投出榜样或提前找出${'wildChild'}。`,
    goodStrategy: [
      s`优先找狼推狼，避免误投好人触发${'wildChild'}变身`,
      s`${'witch'}首夜优先救刀口，毒药用在明狼身上`,
      s`如果怀疑某人是榜样，避免投票放逐该玩家`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
      s`${'idiot'}被投票放逐时可翻牌免死，但翻牌后失去投票权，好人要把之后少的一票算进去`,
    ],
    wolfStrategy: [
      s`安排悍跳${'seer'}，引导好人投票放逐${'wildChild'}的榜样`,
      s`刀人无法触发${'wildChild'}变身，必须通过白天投票推出榜样`,
      s`${'wildChild'}变狼后一起刀人，加速消耗好人`,
    ],
    extraStrategy: {
      kind: 'role',
      roleId: 'wildChild',
      items: [
        s`${'wildChild'}首夜选择不容易被投票出局的玩家作为榜样`,
        s`榜样存活时${'wildChild'}属好人阵营，正常帮好人`,
        s`榜样被投票出局后变为狼人，转而帮助狼队获胜`,
      ],
    },
    firstNight: [s`${'wildChild'}首夜选择榜样`, s`狼人首夜刀高配玩家`],
    pitfalls: [
      s`好人投票放逐了榜样，触发${'wildChild'}变狼增加狼队人数`,
      s`${'wildChild'}先于榜样出局则始终为好人——狼人不必刻意保护`,
      s`误以为榜样被狼刀也会触发变身——仅投票放逐才触发`,
    ],
    overview: s`狼人需引导投票放逐榜样才能触发变身，好人精准找狼可避免此风险`,
  },

  唯邻是从: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['强控制', '变身转化'],
    summary: s`${'awakenedGargoyle'}首夜必须将一名与狼人座位相邻的好人转化为狼人阵营。被转化者知晓身份转变但不入狼队聊天，保留原技能。好人需找出谁被转化。`,
    goodStrategy: [
      s`${'seer'}优先验狼人座位相邻的玩家，找出被转化者`,
      s`${'graveyardKeeper'}可验证白天出局者阵营，辅助判断转化目标`,
      s`${'guard'}优先保护${'seer'}，好人阵营多了一个隐藏敌人需加速验人`,
      s`${'witch'}首夜优先救刀口，毒药留给已确认的狼`,
    ],
    wolfStrategy: [
      s`${'awakenedGargoyle'}选择转化神牌（如${'hunter'}/${'guard'}），削弱好人战力`,
      s`被转化者保留技能但变为狼人阵营，可利用神牌技能反杀好人`,
      s`普通狼配合转化者发言，保护其不被推出`,
    ],
    firstNight: [
      s`${'awakenedGargoyle'}必须选择与狼人座位相邻的一名好人转化`,
      s`被转化者天亮前收到通知，知道自己变为狼人阵营`,
    ],
    pitfalls: [
      s`好人忽略座位相邻关系，无法锁定转化目标范围`,
      s`被转化的神牌反用技能（如${'guard'}守狼、${'hunter'}带好人）`,
      s`${'awakenedGargoyle'}选择转化平民浪费了转化价值`,
    ],
    overview: s`转化机制让好人阵营多一个内鬼且难以分辨，好人需精准验人`,
  },

  孤注一掷: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['强控制', '高爆发'],
    summary: s`${'warden'}从第二夜起每晚选择2名玩家进行囚徒困境交易：同选交易则双方免夜间伤害，同选背叛则互为技能目标，一交一叛则选交易的人出局。交易信息战与常规狼刀并行。`,
    goodStrategy: [
      s`${'dreamcatcher'}首夜保护高配好人，第二夜后注意交易目标`,
      s`被选为交易对象时，根据对方身份推断选择策略`,
      s`${'seer'}优先验高配，结合交易结果缩小狼坑`,
      s`${'witch'}首夜优先救刀口，毒药留给已确认的狼`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
    ],
    wolfStrategy: [
      s`${'warden'}从第二夜起选择好人进行交易，制造额外淘汰`,
      s`${'warden'}选自己参与交易时可博弈：对方同选则自己出局，不同选则对方出局`,
      s`配合普通狼刀人，交易+刀可一夜淘汰多人`,
    ],
    firstNight: [s`${'warden'}从第二夜起才能交易，首夜和狼队一起刀人`, s`好人首夜靠发言建立逻辑`],
    pitfalls: [
      s`好人被交易时选错策略导致出局`,
      s`${'warden'}选自己交易赌博失败自己出局`,
      s`好人不理解交易规则，无法利用交易结果推理`,
    ],
    overview: s`${'warden'}交易可在狼刀之外制造额外淘汰，每人限交易1次增加决策压力`,
  },

  影子复仇者: {
    difficulty: 5,
    recommendLevel: '高手',
    tags: ['第三方', '高爆发'],
    summary: s`${'shadow'}首夜模仿一人，目标出局后继承其身份和技能；${'avenger'}首夜得知自己阵营，永远与${'shadow'}所模仿目标的阵营对立。${'shadow'}若模仿到${'avenger'}，两人绑定成第三方，从第二夜起每晚可袭击一人（无视保护），屠城获胜。${'slacker'}与首夜选的榜样同阵营。`,
    goodStrategy: [
      s`优先找狼，同时留意${'shadow'}和${'avenger'}站在哪一边`,
      s`${'witch'}首夜优先救刀口，毒药用在明狼身上`,
      s`${'avenger'}查验为好人，但阵营可能与好人对立，不要只凭查验信任他`,
      s`${'guard'}守护挡不住毒药，与${'witch'}解药救同一人仍会出局，守人前要考虑撞药`,
    ],
    wolfStrategy: [
      s`安排悍跳${'seer'}，抗推好人`,
      s`优先刀掉威胁大的神牌`,
      s`${'avenger'}帮狼时与其他狼人互不相认，其他狼人全部出局后可主导袭击`,
    ],
    extraStrategy: {
      kind: 'thirdParty',
      items: [
        s`${'shadow'}模仿到${'avenger'}后二人绑定、失去原技能，同生共死`,
        s`绑定后从第二夜起每晚可袭击一人，袭击无视一切保护效果`,
        s`绑定后胜利条件为屠城，需同时对抗好人和狼人`,
      ],
    },
    firstNight: [
      s`${'shadow'}首夜模仿一名玩家`,
      s`${'avenger'}首夜得知自身阵营`,
      s`${'slacker'}首夜选择榜样`,
    ],
    pitfalls: [
      s`把${'avenger'}当普通好人：他查验为好人，但阵营与${'shadow'}模仿目标相反`,
      s`不知道${'avenger'}非绑定时出局可刺杀一人，且刺杀不受毒杀影响`,
      s`忽略${'shadow'}继承：模仿目标出局后${'shadow'}会接过其身份和技能`,
    ],
    overview: s`${'shadow'}与${'avenger'}是否绑定，决定这局是两方还是三方博弈，局势变化大`,
  },

  盗宝大师: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['信息战'],
    summary: s`${'treasureMaster'}是永久狼人阵营，但不与狼队见面。首夜查看3张底牌（1狼+1神+1民），每晚从神职牌和平民牌中选1张获得完整技能。被查验时以当夜选择身份为准，伪装能力极强。`,
    goodStrategy: [
      s`${'psychic'}可验出具体身份，注意对比每晚身份变化`,
      s`${'dreamcatcher'}摄梦高配神牌，让其免疫夜间伤害`,
      s`${'maskedMan'}负伤免死提供额外容错，好人需在${'treasureMaster'}暴露前建立逻辑`,
      s`${'poisoner'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
    ],
    wolfStrategy: [
      s`${'darkWolfKing'}配合${'treasureMaster'}（虽不见面），优先刀能验身份的${'psychic'}`,
      s`普通狼悍跳身份时注意${'treasureMaster'}可能也在冒充同一身份`,
      s`狼队全灭后${'treasureMaster'}可主导袭击，争取在此之前制造足够优势`,
    ],
    extraStrategy: {
      kind: 'role',
      roleId: 'treasureMaster',
      items: [
        s`${'treasureMaster'}每晚只能从神职牌和平民牌中选（不能选狼牌），合理切换身份伪装`,
        s`不可连续两晚选同一张牌，需规划技能使用节奏`,
        s`被查验时以当夜身份为准，可利用此机制迷惑验人角色`,
      ],
    },
    firstNight: [s`${'treasureMaster'}查看3张底牌并选择当夜身份`, s`狼人首夜刀高配玩家`],
    pitfalls: [
      s`好人以为${'treasureMaster'}会"偷技能"——实际只从底牌选，不影响场上玩家`,
      s`${'treasureMaster'}选神职牌后冒充该神牌，好人难以分辨真假`,
      s`狼队全灭后${'treasureMaster'}接管袭击，好人放松警惕被翻盘`,
    ],
    overview: s`${'treasureMaster'}伪装能力极强且是永久狼人阵营，好人需在前几轮建立可靠验人逻辑`,
  },

  盗贼丘比特: {
    difficulty: 5,
    recommendLevel: '高手',
    tags: ['第三方', '变身转化', '连带出局'],
    summary: s`${'thief'}从两张底牌中选一张作为永久身份（有狼牌时必须选狼），${'cupid'}连接两人成为情侣。人狼恋时${'cupid'}与情侣组成第三方，需同时对抗好人和狼人。`,
    goodStrategy: [
      s`优先找狼，同时留意情侣和${'thief'}的存在`,
      s`${'witch'}首夜优先救刀口，毒药用在明狼身上`,
      s`注意${'thief'}底牌有狼时必须选狼，场上始终是满 3 狼`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
      s`${'idiot'}被投票放逐时可翻牌免死，但翻牌后失去投票权，好人要把之后少的一票算进去`,
    ],
    wolfStrategy: [
      s`安排悍跳${'seer'}，抗推好人`,
      s`如果没有人狼恋，正常刀人获胜`,
      s`如果有人狼恋，先解决好人再处理情侣`,
    ],
    extraStrategy: {
      kind: 'thirdParty',
      items: [
        s`${'thief'}底牌有狼人时必须选择狼人身份（强制规则），无狼时可自由选`,
        s`${'cupid'}首夜连接两人，人狼恋时${'cupid'}与情侣组成独立第三方`,
        s`人狼恋情侣需杀死所有其他玩家才能获胜`,
      ],
    },
    firstNight: [
      s`${'thief'}第一个行动，从两张底牌选一张（有狼必选狼）`,
      s`${'cupid'}随后连接两人成为情侣`,
    ],
    pitfalls: [s`${'cupid'}连人狼恋导致第三方搅局`, s`好人误推情侣中的好人导致另一人殉情`],
    overview: s`${'thief'}强制选狼加上人狼恋第三方，增加了好人获胜难度`,
  },

  咒狐乌鸦: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['第三方', '反伤免疫'],
    summary: s`${'cursedFox'}是独立第三方，免疫狼刀但被${'seer'}验到直接出局；${'crow'}是神职好人，每晚诅咒一人使其次日得票+1。${'cursedFox'}存活到终局可窃取任一阵营的胜利。`,
    goodStrategy: [
      s`${'crow'}（神职）每晚诅咒嫌疑最大的狼人，帮助好人投票放逐`,
      s`${'seer'}验到${'cursedFox'}时${'cursedFox'}直接出局——但验人结果仍显示好人，需结合场面判断`,
      s`${'witch'}首夜优先救刀口，毒药可用于确认的狼人或终局留给${'cursedFox'}`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
    ],
    wolfStrategy: [
      s`狼刀对${'cursedFox'}无效，不要浪费刀在疑似${'cursedFox'}的玩家上`,
      s`引导${'seer'}验${'cursedFox'}（验到就出局），间接为狼队除掉第三方威胁`,
      s`优先刀神牌和${'crow'}，削弱好人投票优势`,
      s`${'darkWolfKing'}被放逐出局可开枪带人，被${'witch'}毒杀则不能开枪，身份暴露后要防毒`,
    ],
    extraStrategy: {
      kind: 'thirdParty',
      items: [
        s`${'cursedFox'}存活到任一阵营达成胜利条件即可窃取胜利，尽量低调存活`,
        s`${'cursedFox'}被${'seer'}验到直接出局——需避免被验，可适当站边降低嫌疑`,
        s`${'cursedFox'}免疫狼刀但不免疫投票和${'witch'}毒药——白天发言需稳`,
      ],
    },
    firstNight: [s`${'crow'}首夜诅咒一名嫌疑玩家`, s`狼人首夜刀高配玩家`],
    pitfalls: [
      s`${'seer'}验${'cursedFox'}导致${'cursedFox'}出局但结果显示好人——好人可能误判逻辑`,
      s`${'crow'}诅咒好人导致好人被投出`,
      s`${'cursedFox'}存活到终局窃取胜利，好人狼人都输`,
    ],
    overview: s`${'cursedFox'}窃取胜利机制让好人狼人都需警惕，${'crow'}诅咒+1票是好人推人利器`,
  },

  永序之轮: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['技能反弹', '投票逆转', '强控制'],
    summary: s`${'eclipseWolfQueen'}放逐目标后，神职对该目标释放的技能反弹回施法者自身；${'sequencePrince'}可在首次放逐投票后翻牌逆转重新投票。双重控制机制让好人操作空间受限，需精准读场。`,
    goodStrategy: [
      s`${'seer'}避开验${'eclipseWolfQueen'}放逐的目标——被放逐者查验结果会反弹到${'seer'}自身`,
      s`${'seer'}首验可优先验${'eclipseWolfQueen'}位置，若对方未锁自己则直接获得查杀`,
      s`${'guard'}不要守疑似被放逐的玩家，否则守护效果反弹到自己`,
      s`${'sequencePrince'}的逆转投票是关键翻盘手段，首次投票出现误判时立即发动`,
      s`${'witch'}毒药谨慎使用，毒被放逐者会毒到自己`,
    ],
    wolfStrategy: [
      s`${'eclipseWolfQueen'}首夜锁自己，避免${'seer'}首验查杀暴露狼队`,
      s`第二夜起锁发言聊不好的狼队友，防其被${'witch'}毒掉或被${'seer'}查验为查杀`,
      s`利用${'sequencePrince'}存在的心理压力，首次投票大胆冲票试探`,
      s`${'eclipseWolfQueen'}技能成功触发后永久失去技能，需把握一次性窗口`,
    ],
    firstNight: [
      s`${'eclipseWolfQueen'}首夜通常锁自己——防止${'seer'}首验查杀，对狼队最稳`,
      s`狼人首夜刀高配玩家，配合放逐制造信息混乱`,
      s`${'guard'}首夜空守或守${'seer'}，但需警惕放逐反弹`,
    ],
    pitfalls: [
      s`神职技能打到被放逐者导致效果反弹到自身——${'seer'}/${'guard'}/${'witch'}全可能中招`,
      s`${'sequencePrince'}过早发动逆转浪费唯一机会，应留在关键放逐轮`,
      s`${'eclipseWolfQueen'}暴露后被针对，放逐技能只有一次有效窗口`,
      s`好人不知道谁被放逐，盲目操作容易全线崩盘`,
    ],
    overview: s`${'eclipseWolfQueen'}的放逐反弹让神职技能使用风险极大，${'sequencePrince'}是好人唯一的容错手段`,
  },

  隐狼乌鸦: {
    difficulty: 3,
    recommendLevel: '进阶',
    tags: ['潜伏', '验人干扰', '投票控制'],
    summary: s`${'hiddenWolf'}查验为好人且与狼互不相认——${'seer'}验人无法锁定全部狼人，普通狼也不知谁是${'hiddenWolf'}。${'crow'}每晚诅咒一人使其次日得票+1，是好人推票的重要补偿手段。`,
    goodStrategy: [
      s`${'seer'}验好人≠排狼——${'hiddenWolf'}查验为好人，4狼中恰好1个永远验不出`,
      s`${'crow'}诅咒是好人唯一的票数优势来源，必须精准诅咒嫌疑位，不可浪费`,
      s`通过发言逻辑和站边分析找${'hiddenWolf'}——${'hiddenWolf'}知道谁是狼，站边会无意识偏向狼`,
      s`${'hunter'}留枪等信息明朗，不要赌枪带走被验好人的位置`,
      s`${'witch'}首夜优先救刀口，毒药留给已确认的狼`,
    ],
    wolfStrategy: [
      s`${'hiddenWolf'}首夜确认狼同伴后独立行动——白天发言贴近村民风格，独立输出逻辑`,
      s`${'hiddenWolf'}知道狼同伴但不能暴露这点——站边时避免「精准保狼」的行为模式`,
      s`普通狼不知道谁是${'hiddenWolf'}，正常悍跳/倒钩即可，不用刻意配合`,
      s`普通狼优先刀${'crow'}——${'crow'}诅咒+1票对狼队票型压力大`,
    ],
    firstNight: [
      s`${'hiddenWolf'}首夜查看狼同伴座位号（单方面信息，狼人看不到${'hiddenWolf'}）`,
      s`${'crow'}首夜无发言信息可参考，建议跳过或盲诅一个无关位置`,
      s`${'seer'}首夜盲验，验出好人时需意识到可能是${'hiddenWolf'}`,
    ],
    pitfalls: [
      s`好人过度依赖验人结果排狼——验好人里藏着${'hiddenWolf'}，后期票型崩盘`,
      s`${'crow'}诅咒好人导致好人被投出——诅咒有风险，信息不足时宁可跳过`,
      s`${'hiddenWolf'}站边过于精准暴露信息优势——每次都精准保狼或踩好人会被察觉`,
      s`普通狼全出局后${'hiddenWolf'}接管杀人，好人以为清完狼了结果还有刀`,
    ],
    overview: s`${'hiddenWolf'}不参与狼队杀人、不能自爆，前期本质是1个有信息优势的投票位；${'crow'}+1票补偿${'seer'}验人效率损失`,
  },

  种狼骑士: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['感染转化', '效果撤销', '信息博弈'],
    summary: s`${'seedWolf'}首夜在狼人选定袭击目标后决定是否感染，并在所有夜间行动结束后结算。目标只有最终仍受狼刀死亡时才会转化为普通狼人；成功转化会撤销目标当夜技能，守护或解药则使感染失败。`,
    goodStrategy: [
      s`${'guard'}和${'witch'}优先保护关键神职，成功挡住狼刀也会同时阻止感染`,
      s`${'seer'}信息若未出现，需考虑其可能成为感染目标且当夜查验被撤销`,
      s`${'knight'}决斗前要保留容错，成功感染会让原好人身份变成新的普通狼人`,
    ],
    wolfStrategy: [
      s`狼队优先袭击高价值神职，${'seedWolf'}可将一次击杀转化为阵营扩张`,
      s`${'seedWolf'}应结合${'guard'}和${'witch'}用药可能性判断是否消耗感染机会`,
      s`感染成功后目标当夜技能失效，可削弱验人和保护信息链`,
    ],
    firstNight: [
      s`狼人统一袭击目标后，${'seedWolf'}选择感染或不用技能`,
      s`${'guard'}和${'witch'}的保护会决定感染最终成功或失败`,
      s`感染结果在其他夜间行动完成后统一确认`,
    ],
    pitfalls: [
      s`误以为选择感染就必定成功——目标必须最终仍有狼刀死亡来源`,
      s`忽略成功感染会撤销目标当夜已经产生的技能效果`,
      s`狼刀与毒药同中时只取消狼刀，毒杀仍会让转化目标出局`,
    ],
    overview: s`${'seedWolf'}把一次狼刀转换为阵营扩张，但保护技能可让感染失败；${'knight'}需在白天重新评估原本可信身份，双方围绕关键目标形成更强的信息博弈。`,
  },
  狼女孩: {
    difficulty: 3,
    recommendLevel: '进阶',
    tags: ['表白', '狼伴侣', '首夜不刀'],
    summary: s`${'wolfGirl'}首夜睁眼表白：表白步内可见狼队友座位，边看边选一名非狼队玩家表白。平民被表白成为狼伴侣：仍是平民、查验为好人、不入狼队，但与狼人同一胜利条件，并知晓${'wolfGirl'}的号码；神牌被表白只知自己被表白，仍帮好人玩。${'poisoner'}在场，首夜狼队无法袭击。白天${'wolfGirl'}自爆带走被表白者，被投出也可发动，当轮投票作废、直接入夜、无遗言。`,
    goodStrategy: [
      s`${'seer'}查验结果仍可信：被表白的平民查验仍是好人，狼伴侣只能靠发言和投票行为识别`,
      s`神牌被表白后不要暴露自己被表白过，${'wolfGirl'}不知道目标是神是民`,
      s`白天注意谁在替狼队挡刀：狼伴侣与狼人同一胜利条件，发言会偏向狼队`,
      s`${'guard'}不能连续两晚守护同一人，换守时要防狼队预判落点`,
      s`${'poisoner'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
    ],
    wolfStrategy: [
      s`${'wolfGirl'}表白时优先选发言强、难被抗推的玩家：若是平民就成为狼伴侣，白天能替狼队带票`,
      s`${'wolfGirl'}白天发言环节或被投票放逐后可自爆带走被表白者，但对方可能是神，也可能是自己的狼伴侣，自爆前先从发言判断`,
    ],
    firstNight: [
      s`${'wolfGirl'}睁眼表白，表白步内可见狼队友座位，选一名非狼队玩家；表白后狼队见面（${'poisoner'}在场，首夜不刀）`,
      s`${'poisoner'}在场首夜无法袭击，狼队空票；${'poisoner'}可正常毒杀`,
      s`${'seer'}查验被表白者仍是好人，表白不改变查验结果`,
    ],
    pitfalls: [
      s`把狼伴侣当成第四头狼：他不见其他狼、不参狼票、无刀，只知${'wolfGirl'}一人`,
      s`误以为被表白的神牌会帮狼队：神牌技能与阵营不变，仍帮好人玩`,
      s`${'wolfGirl'}以为表白后就知道目标身份：她只知目标座位，不知其为神为民`,
      s`以为首夜狼刀是${'wolfGirl'}定的：刀人由狼队 4 票多数决，首夜不刀是${'poisoner'}在场`,
    ],
    overview: s`首夜信息战板子：表白制造一个查验为好人的狼队帮手，好人靠白天发言甄别狼伴侣，狼队靠狼伴侣的票数优势推进抗推。`,
  },
};
