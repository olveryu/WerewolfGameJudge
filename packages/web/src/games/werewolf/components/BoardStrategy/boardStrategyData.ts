/**
 * Board Strategy Data — the play advice for every preset board, in the order a table reads it: the
 * whole board in one play line, one headline per side (read without opening it) over that side's
 * points, then the first night and the common pitfalls.
 *
 * Rules are never written here: the strategy panel renders each board role's own copy
 * (`getRoleCard`) as the rule source, so a sentence states play advice only and must agree with that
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
  | {
      readonly kind: 'thirdParty';
      readonly headline: StrategyLine;
      readonly items: readonly StrategyLine[];
    }
  /** One role that follows another side's win (slacker, wild child, treasure master). */
  | {
      readonly kind: 'role';
      readonly roleId: RoleId;
      readonly headline: StrategyLine;
      readonly items: readonly StrategyLine[];
    };

export interface BoardStrategy {
  /** Difficulty rating 1-5 */
  readonly difficulty: number;
  /** Recommended experience level */
  readonly recommendLevel: '新手入门' | '进阶' | '高手';
  /** Feature tags */
  readonly tags: readonly string[];
  /** The whole board in one play line (at most 25 characters): what the table is playing for. */
  readonly oneLine: StrategyLine;
  /** The good side's plan in one short line (at most 16 characters), over its points. */
  readonly goodHeadline: StrategyLine;
  /** Good faction strategy points */
  readonly goodStrategy: readonly StrategyLine[];
  /** The wolf side's plan in one short line (at most 16 characters), over its points. */
  readonly wolfHeadline: StrategyLine;
  /** Wolf faction strategy points */
  readonly wolfStrategy: readonly StrategyLine[];
  /** Third-party or single-role section, on boards that have one */
  readonly extraStrategy?: ExtraStrategy;
  /** Night-1 key decisions */
  readonly firstNight: readonly StrategyLine[];
  /** Common pitfall scenarios */
  readonly pitfalls: readonly StrategyLine[];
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
    oneLine: s`好人跟着${'seer'}的查验找狼，狼人悍跳抢警徽`,
    goodHeadline: s`${'witch'}毒狼、${'hunter'}带狼，平民别跳神`,
    goodStrategy: [
      s`${'witch'}首夜优先救刀口，毒药用在明狼或悍跳狼身上`,
      s`${'hunter'}被查杀直接拍身份，出局带走悍跳狼`,
      s`平民不跳神，认真听发言找发言漏洞`,
      s`${'idiot'}被投票放逐时可翻牌免死，但翻牌后失去投票权，好人要把之后少的一票算进去`,
    ],
    wolfHeadline: s`倒钩冲票，末置位抗推好人`,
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
  },

  狼美守卫: {
    difficulty: 3,
    recommendLevel: '进阶',
    tags: ['强控制', '连带出局'],
    oneLine: s`${'wolfQueen'}出局会带走被魅惑者，好人要先出${'wolfQueen'}`,
    goodHeadline: s`${'guard'}首夜空守，${'witch'}毒${'wolfQueen'}`,
    goodStrategy: [
      s`${'guard'}首夜空守，第二晚守${'seer'}`,
      s`${'witch'}首夜不救，毒药用在${'wolfQueen'}身上`,
      s`${'seer'}优先验高配，警徽流留清晰`,
      s`${'knight'}白天翻牌决斗，决斗到好人自己出局，信息足够再选目标`,
    ],
    wolfHeadline: s`${'wolfQueen'}藏好，魅惑神牌，出局时带走`,
    wolfStrategy: [
      s`${'wolfQueen'}不要过早暴露，魅惑神牌，出局时带走`,
      s`安排悍跳狼，${'wolfQueen'}可倒钩`,
      s`白天抗推好人，${'wolfQueen'}魅惑${'guard'}，出局时一起带走`,
    ],
    firstNight: [s`${'guard'}首夜空守`, s`狼人首夜刀人，${'wolfQueen'}魅惑神牌`],
    pitfalls: [
      s`${'guard'}同守同救导致目标出局`,
      s`${'wolfQueen'}过早暴露被毒`,
      s`${'witch'}毒错人导致轮次落后`,
    ],
  },

  狼王守卫: {
    difficulty: 3,
    recommendLevel: '进阶',
    tags: ['狼王', '经典'],
    oneLine: s`${'darkWolfKing'}被袭击或被投票放逐出局才能开枪`,
    goodHeadline: s`${'witch'}毒${'darkWolfKing'}，被毒他就不能开枪`,
    goodStrategy: [
      s`${'guard'}首夜空守，第二晚守${'seer'}`,
      s`${'witch'}首夜不救，毒药用在${'darkWolfKing'}身上`,
      s`${'seer'}验出查杀优先推查杀`,
    ],
    wolfHeadline: s`${'darkWolfKing'}悍跳，被投出带走${'witch'}或${'guard'}`,
    wolfStrategy: [
      s`${'darkWolfKing'}可悍跳${'seer'}，被投票放逐时带走${'witch'}`,
      s`安排倒钩狼，关键轮次冲票`,
      s`白天抗推好人，${'darkWolfKing'}被投票放逐时可带走${'guard'}`,
    ],
    firstNight: [s`${'guard'}首夜空守`, s`狼人首夜刀高配玩家`],
    pitfalls: [s`${'guard'}同守同救`, s`${'darkWolfKing'}过早暴露被毒`, s`${'hunter'}开枪带走好人`],
  },

  白狼王守卫: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['白狼王', '高爆发'],
    oneLine: s`${'wolfKing'}白天自爆带人，好人神牌要藏好`,
    goodHeadline: s`${'witch'}不跳，${'guard'}第二晚守${'seer'}`,
    goodStrategy: [
      s`${'guard'}首夜空守，第二晚守${'seer'}`,
      s`${'witch'}首夜不救，隐藏身份不要跳`,
      s`${'seer'}快速报信息，警徽流留好`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
    ],
    wolfHeadline: s`${'wolfKing'}找出${'witch'}，自爆带走`,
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
  },

  猩红蜂舞: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['强控制', '高爆发'],
    oneLine: s`神职用技能前，先看清谁是猩红之子`,
    goodHeadline: s`蜂刺两狼才生效，出${'scarletWolfKing'}清多人`,
    goodStrategy: [
      s`猩红之子白天公开，神职用技能前先核对目标是不是猩红之子`,
      s`${'beeHunter'}只有刺中两狼才会让他们出局，优先刺两个最可疑的位置；蜂刺也是神职技能，刺到猩红之子会让其夜间出局`,
      s`${'scarletWolfKing'}出局时猩红之子随之出局，找到${'scarletWolfKing'}可一次清掉多人`,
      s`${'seer'}查验也是神职技能，验到猩红之子会让其夜间出局，验人前先核对目标`,
      s`${'witch'}用解药或毒药前先核对目标是不是猩红之子`,
    ],
    wolfHeadline: s`附着关键好人，${'scarletWolfKing'}藏到后期`,
    wolfStrategy: [
      s`${'scarletWolfKing'}附着关键好人，让神职不敢对他用守护或解药`,
      s`${'scarletWolfKing'}与普通狼人互不相认，白天要靠发言找队友`,
      s`其余狼人出局后${'scarletWolfKing'}可在夜间发动袭击，尽量隐藏到后期`,
    ],
    firstNight: [
      s`${'scarletWolfKing'}在狼队行动后单独睁眼，附着第一名猩红之子`,
      s`${'beeHunter'}首夜不能蜂刺，第二晚起才行动`,
      s`狼人首夜刀高配玩家`,
    ],
    pitfalls: [
      s`${'guard'}守了猩红之子，导致其夜间出局`,
      s`${'beeHunter'}刺到两名好人，自己永久失去技能`,
      s`以为${'guard'}能挡住蜂刺：蜂刺不能被${'guard'}挡住`,
    ],
  },

  石像鬼守墓人: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['信息战'],
    oneLine: s`${'gargoyle'}独自验身份，${'graveyardKeeper'}看被投出者是好是狼`,
    goodHeadline: s`${'graveyardKeeper'}关键轮再报，${'witch'}毒${'gargoyle'}`,
    goodStrategy: [
      s`${'graveyardKeeper'}不要过早跳身份，关键轮次报信息`,
      s`${'witch'}首夜优先救刀口，毒药用在${'gargoyle'}身上`,
      s`${'seer'}验人优先验疑似${'gargoyle'}的玩家`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
    ],
    wolfHeadline: s`${'gargoyle'}验神递话，可冒充${'graveyardKeeper'}`,
    wolfStrategy: [
      s`${'gargoyle'}每晚验神牌，白天给狼队递话`,
      s`狼队悍跳${'seer'}，抗推好人`,
      s`${'gargoyle'}可跳${'graveyardKeeper'}混淆好人视线`,
    ],
    firstNight: [s`狼人首夜刀高配玩家`, s`${'gargoyle'}在狼队行动后单独验人，优先验高配`],
    pitfalls: [
      s`${'graveyardKeeper'}过早跳身份被刀`,
      s`${'gargoyle'}验人信息递话失误`,
      s`狼队误刀${'gargoyle'}`,
    ],
  },

  噩梦之影守卫: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['强控制'],
    oneLine: s`${'nightmare'}每晚恐惧一人封技能，神牌要藏好`,
    goodHeadline: s`${'guard'}预判恐惧换守，${'seer'}快报`,
    goodStrategy: [
      s`${'guard'}首夜空守，预判${'nightmare'}恐惧对象换守`,
      s`${'witch'}首夜不救，隐藏身份避免被恐惧`,
      s`${'seer'}快速报信息，不要拖沓`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
    ],
    wolfHeadline: s`首夜恐惧${'seer'}，次晚恐惧${'witch'}`,
    wolfStrategy: [
      s`${'nightmare'}首夜恐惧${'seer'}，阻止其验人`,
      s`狼队悍跳${'seer'}，抗推好人`,
      s`${'nightmare'}第二晚恐惧${'witch'}或${'guard'}`,
    ],
    firstNight: [
      s`${'nightmare'}先恐惧再与狼队互认，首夜可选疑似${'seer'}的玩家`,
      s`${'guard'}首夜空守`,
    ],
    pitfalls: [
      s`${'nightmare'}首夜还不知道队友是谁，误恐惧狼人会让狼队当晚不能袭击`,
      s`${'guard'}守人被恐惧导致无效`,
      s`${'witch'}被恐惧无法开药`,
    ],
  },

  血月猎魔: {
    difficulty: 3,
    recommendLevel: '进阶',
    tags: ['高爆发', '反伤免疫'],
    oneLine: s`${'bloodMoon'}自爆封住当晚好人技能，${'witcher'}从次夜起猎狼`,
    goodHeadline: s`${'witcher'}藏好，${'witch'}毒${'bloodMoon'}`,
    goodStrategy: [
      s`${'witcher'}不要过早跳身份，第二晚开始猎杀`,
      s`${'witch'}首夜优先救刀口，毒药用在${'bloodMoon'}身上`,
      s`${'seer'}验人优先验疑似${'bloodMoon'}的玩家`,
      s`${'idiot'}被投票放逐时可翻牌免死，但翻牌后失去投票权，好人要把之后少的一票算进去`,
    ],
    wolfHeadline: s`先刀${'witcher'}，关键轮${'bloodMoon'}自爆`,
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
  },

  狼王摄梦人: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['狼王', '连带出局'],
    oneLine: s`梦游者免夜伤，${'dreamcatcher'}夜里出局会带走梦游者`,
    goodHeadline: s`摄梦高配好人，也要护好${'dreamcatcher'}`,
    goodStrategy: [
      s`${'dreamcatcher'}首夜摄梦高配好人，保护其免疫夜间伤害`,
      s`${'dreamcatcher'}被狼刀时梦游者连带出局，需注意保护${'dreamcatcher'}自身`,
      s`${'witch'}首夜优先救刀口，毒药用在${'darkWolfKing'}身上`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
    ],
    wolfHeadline: s`夜刀${'dreamcatcher'}，一刀连带梦游者`,
    wolfStrategy: [
      s`${'darkWolfKing'}可悍跳${'seer'}，被投票放逐时带走${'dreamcatcher'}`,
      s`刀${'dreamcatcher'}可连带杀死梦游者，一夜追两轮次`,
      s`白天投出${'dreamcatcher'}不触发连带——尽量引导白天推出${'dreamcatcher'}`,
    ],
    firstNight: [s`${'dreamcatcher'}首夜摄梦高配好人`, s`狼人首夜刀高配玩家`],
    pitfalls: [
      s`${'dreamcatcher'}被狼刀导致梦游者连带出局，一夜亏两人`,
      s`误以为白天投出${'dreamcatcher'}也会连带——仅夜间出局触发`,
      s`${'dreamcatcher'}摄梦错对象导致连带好人出局`,
    ],
  },

  狼王魔术师: {
    difficulty: 5,
    recommendLevel: '高手',
    tags: ['狼王', '强控制'],
    oneLine: s`${'magician'}可交换两人号码牌，后续技能和袭击跟着换`,
    goodHeadline: s`${'magician'}首夜别换，关键轮换号保神`,
    goodStrategy: [
      s`${'magician'}首夜不要换号码牌，避免换死好人`,
      s`${'witch'}首夜优先救刀口，毒药用在${'darkWolfKing'}身上`,
      s`${'magician'}关键轮次换号码牌保护神牌`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
    ],
    wolfHeadline: s`先刀${'magician'}，${'darkWolfKing'}被投出可带他`,
    wolfStrategy: [
      s`${'darkWolfKing'}可悍跳${'seer'}，被投票放逐时带走${'magician'}`,
      s`狼队优先找${'magician'}并刀掉`,
      s`安排悍跳狼，抗推好人`,
    ],
    firstNight: [s`${'magician'}首夜空过不换号码牌`, s`狼人首夜刀高配玩家`],
    pitfalls: [
      s`${'magician'}换号码牌换死好人`,
      s`${'darkWolfKing'}过早暴露被毒`,
      s`${'magician'}过早跳身份被刀`,
    ],
  },

  机械狼人通灵师: {
    difficulty: 5,
    recommendLevel: '高手',
    tags: ['信息战', '变身转化'],
    oneLine: s`${'psychic'}验出具体身份，${'wolfRobot'}学技能冒充神牌`,
    goodHeadline: s`${'psychic'}报身份，${'witch'}毒${'wolfRobot'}`,
    goodStrategy: [
      s`${'psychic'}首夜验高配，报出具体身份`,
      s`${'witch'}首夜优先救刀口，毒药用在${'wolfRobot'}身上`,
    ],
    wolfHeadline: s`${'wolfRobot'}学神技，冒充${'witch'}或${'hunter'}`,
    wolfStrategy: [
      s`${'wolfRobot'}首夜学习神牌技能，学到的主动技能从第二夜起才能使用`,
      s`狼队悍跳${'psychic'}，抗推好人`,
      s`${'wolfRobot'}可跳${'witch'}或${'hunter'}混淆视线`,
    ],
    firstNight: [
      s`${'wolfRobot'}不与狼队见面，在狼队行动后单独学习技能`,
      s`${'psychic'}首夜验高配玩家`,
    ],
    pitfalls: [
      s`误以为${'wolfRobot'}学狼就能加刀：其他狼人全部出局后才能额外袭击一次`,
      s`${'psychic'}验人信息报错`,
      s`${'witch'}毒了${'wolfRobot'}守护的人，毒药反弹到自己（${'wolfRobot'}学到${'guard'}时）`,
    ],
  },

  恶灵骑士: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['反伤免疫'],
    oneLine: s`${'spiritKnight'}夜里杀不死，验他毒他都会反伤`,
    goodHeadline: s`靠投票和${'hunter'}枪解决${'spiritKnight'}`,
    goodStrategy: [
      s`${'seer'}验${'spiritKnight'}仍能得到查验结果（显示狼人），但自己次日会出局——验出查杀后立即报信息`,
      s`${'witch'}毒${'spiritKnight'}无效且自己次日出局，毒药务必用在其他狼身上`,
      s`${'hunter'}开枪不受反伤影响，优先用白天投票或${'hunter'}开枪解决${'spiritKnight'}`,
      s`${'guard'}守护挡不住毒药，与${'witch'}解药救同一人仍会出局，守人前要考虑撞药`,
    ],
    wolfHeadline: s`${'spiritKnight'}悍跳，引${'seer'}来验`,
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
  },

  纯白夜影: {
    difficulty: 5,
    recommendLevel: '高手',
    tags: ['信息战', '高爆发'],
    oneLine: s`${'pureWhite'}与${'wolfWitch'}对验，次夜起验中就出局`,
    goodHeadline: s`${'pureWhite'}首夜验高配，次夜起验狼`,
    goodStrategy: [
      s`${'pureWhite'}首夜验人仅获取角色名称（无击杀），可大胆验高配确认身份`,
      s`从第二夜起验到狼人直接出局，优先验嫌疑最大的目标`,
      s`${'witch'}首夜优先救刀口，毒药留给${'wolfWitch'}或确认的狼人`,
      s`${'guard'}守护挡不住毒药，与${'witch'}解药救同一人仍会出局，守人前要考虑撞药`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
    ],
    wolfHeadline: s`${'wolfWitch'}找${'pureWhite'}，普通狼护${'wolfWitch'}`,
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
  },

  灯影预言家: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['狼王', '信息战'],
    oneLine: s`${'mirrorSeer'}查验全反还不自知，好人要比对两份查验`,
    goodHeadline: s`比对两个${'seer'}，矛盾处找${'mirrorSeer'}`,
    goodStrategy: [
      s`真${'seer'}坚持报查验，通过多轮验人建立逻辑链`,
      s`比对同一目标的查验结果，既要考虑${'mirrorSeer'}的反转，也要提防狼人悍跳`,
      s`${'witch'}首夜优先救刀口，毒药用在对跳中逻辑崩塌的一方`,
      s`${'guard'}守护挡不住毒药，与${'witch'}解药救同一人仍会出局，守人前要考虑撞药`,
      s`${'knight'}白天翻牌决斗，决斗到好人自己出局，信息足够再选目标`,
    ],
    wolfHeadline: s`悍跳成三${'seer'}，借${'mirrorSeer'}查杀`,
    wolfStrategy: [
      s`悍跳${'seer'}制造三${'seer'}局面，混淆${'mirrorSeer'}归属`,
      s`利用${'mirrorSeer'}报出的"查杀"（实为好人）煽动好人互推`,
      s`如果${'mirrorSeer'}查到狼人报金水，狼队可顺势站边${'mirrorSeer'}`,
      s`${'darkWolfKing'}被放逐出局可开枪带人，被${'witch'}毒杀则不能开枪，身份暴露后要防毒`,
    ],
    firstNight: [
      s`${'mirrorSeer'}看到的身份是${'seer'}，查验结果却与正常查验结果相反`,
      s`狼人首夜刀高配玩家`,
    ],
    pitfalls: [
      s`${'mirrorSeer'}以为自己是真${'seer'}，报出的"查杀"实为好人导致好人自相残杀`,
      s`好人不理解${'mirrorSeer'}的机制，无法区分真假${'seer'}`,
      s`狼人悍跳后三${'seer'}局面过于混乱`,
    ],
  },

  假面舞会: {
    difficulty: 5,
    recommendLevel: '高手',
    tags: ['强控制', '变身转化'],
    oneLine: s`${'dancer'}次夜起三人共舞淘汰少数方，${'masquerade'}用面具反转`,
    goodHeadline: s`${'dancer'}自己入池，毒药留给普通狼`,
    goodStrategy: [
      s`${'dancer'}选人共舞时确保自己参与，舞池3人可免疫狼刀`,
      s`共舞时第三方按好人处理，少数方出局，三人判定相同则无人因共舞出局`,
      s`${'witch'}毒药对${'masquerade'}和${'dancer'}均无效（两者免疫毒药），需用在普通狼身上`,
      s`${'idiot'}被投票放逐时可翻牌免死，但翻牌后失去投票权，好人要把之后少的一票算进去`,
      s`${'seer'}可优先验疑似${'masquerade'}的位置：${'masquerade'}免疫${'witch'}毒药，先靠查验锁定，再用投票或${'dancer'}共舞淘汰`,
    ],
    wolfHeadline: s`先刀${'dancer'}，${'masquerade'}免毒活到后期`,
    wolfStrategy: [
      s`${'masquerade'}与其他狼互不相认，需通过发言辨认队友`,
      s`${'masquerade'}从第二夜起赐予面具可反转共舞结算时的阵营归属，干扰${'dancer'}判断`,
      s`普通狼优先刀${'dancer'}，${'masquerade'}免疫毒药可存活到后期搅局`,
    ],
    firstNight: [
      s`${'masquerade'}和${'dancer'}首夜均不睁眼，但仍免疫${'witch'}毒药`,
      s`好人首夜靠发言建立初步逻辑`,
    ],
    pitfalls: [
      s`${'dancer'}未参与共舞，舞池中的玩家就不能靠共舞免疫狼人袭击`,
      s`${'masquerade'}赐予面具后好人在舞池结算中被反转阵营出局`,
      s`好人忘记${'masquerade'}和${'dancer'}都免疫毒药，浪费毒药`,
    ],
  },

  吹笛者: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['第三方'],
    oneLine: s`${'piper'}催眠全场就赢，好人狼人先赢则他判负`,
    goodHeadline: s`找狼也找${'piper'}，别暴露被催眠`,
    goodStrategy: [
      s`优先找狼，同时留意被催眠的玩家`,
      s`${'witch'}首夜优先救刀口，毒药用在明狼或${'piper'}身上`,
      s`不要暴露自己是否被催眠`,
      s`${'guard'}守护挡不住毒药，与${'witch'}解药救同一人仍会出局，守人前要考虑撞药`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
    ],
    wolfHeadline: s`先打神牌，再处理${'piper'}`,
    wolfStrategy: [
      s`先解决好人神牌，再处理${'piper'}`,
      s`安排悍跳${'seer'}，抗推好人`,
      s`也可与${'piper'}暂时合作，共同对抗好人`,
    ],
    extraStrategy: {
      kind: 'thirdParty',
      headline: s`${'piper'}藏好身份，每晚催眠新人`,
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
  },

  预女猎白混: {
    difficulty: 3,
    recommendLevel: '进阶',
    tags: [],
    oneLine: s`${'slacker'}首夜选榜样，胜利条件与榜样相同，要从发言判断站边`,
    goodHeadline: s`先找狼，别轻信${'slacker'}`,
    goodStrategy: [
      s`优先找狼，同时留意${'slacker'}的发言`,
      s`${'witch'}首夜优先救刀口，毒药用在明狼身上`,
      s`不要轻易相信${'slacker'}的话`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
      s`${'idiot'}被投票放逐时可翻牌免死，但翻牌后失去投票权，好人要把之后少的一票算进去`,
    ],
    wolfHeadline: s`悍跳抗推，拉拢发言摇摆的人`,
    wolfStrategy: [
      s`安排悍跳${'seer'}，抗推好人`,
      s`争取发言摇摆的玩家，其中可能有站狼队的${'slacker'}`,
    ],
    extraStrategy: {
      kind: 'role',
      roleId: 'slacker',
      headline: s`先藏身份，看榜样发言判站边`,
      items: [
        s`${'slacker'}首夜选择榜样，不知道对方的具体身份，胜利条件与榜样相同`,
        s`先别暴露自己是${'slacker'}，从榜样的发言判断自己站哪边`,
        s`关键轮次帮助自己的阵营获胜`,
      ],
    },
    firstNight: [s`${'slacker'}首夜选择榜样`, s`狼人首夜刀高配玩家`],
    pitfalls: [s`好人误信${'slacker'}导致轮次落后`, s`${'slacker'}过早暴露榜样被投出`],
  },

  预女猎白野: {
    difficulty: 3,
    recommendLevel: '进阶',
    tags: ['变身转化'],
    oneLine: s`榜样因任何原因出局，仍存活的${'wildChild'}就变狼`,
    goodHeadline: s`先推狼，留意榜样是否出局`,
    goodStrategy: [
      s`优先找狼推狼，避免误投好人触发${'wildChild'}变身`,
      s`${'witch'}首夜优先救刀口，毒药用在明狼身上`,
      s`疑似榜样的好人夜间出局后，也要留意${'wildChild'}是否改变站边`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
      s`${'idiot'}被投票放逐时可翻牌免死，但翻牌后失去投票权，好人要把之后少的一票算进去`,
    ],
    wolfHeadline: s`找准榜样，白天可推夜里可刀`,
    wolfStrategy: [
      s`安排悍跳${'seer'}，引导好人投票放逐${'wildChild'}的榜样`,
      s`夜间也可袭击疑似榜样的玩家，榜样出局且${'wildChild'}存活就能为狼队增加一人`,
      s`${'wildChild'}变狼后一起刀人，加速消耗好人`,
    ],
    extraStrategy: {
      kind: 'role',
      roleId: 'wildChild',
      headline: s`选能活得久的榜样，变狼前帮好人`,
      items: [
        s`${'wildChild'}首夜必须选择一名其他玩家作为榜样，既要考虑投票也要考虑夜间风险`,
        s`榜样存活时${'wildChild'}属好人阵营，正常帮好人`,
        s`无论榜样因何种原因出局，只要你仍存活，就变为狼人，转而帮助狼队获胜`,
      ],
    },
    firstNight: [s`${'wildChild'}首夜选择榜样`, s`狼人首夜刀高配玩家`],
    pitfalls: [
      s`误以为只有投票放逐才会触发变身：榜样被狼刀或毒杀出局，存活的${'wildChild'}也会变狼`,
      s`${'wildChild'}先于榜样或与榜样同时出局，都不会变狼`,
      s`榜样受到袭击但获救，没有出局，${'wildChild'}就不会变狼`,
    ],
  },

  唯邻是从: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['强控制', '变身转化'],
    oneLine: s`${'awakenedGargoyle'}首夜转化一名狼邻座，对方留着技能`,
    goodHeadline: s`先验狼人邻座，${'graveyardKeeper'}辅助判断`,
    goodStrategy: [
      s`${'seer'}优先验狼人座位相邻的玩家，找出被转化者`,
      s`${'graveyardKeeper'}从第二夜起可获知上一个白天被投票放逐者的阵营，辅助判断转化目标`,
      s`${'guard'}优先保护${'seer'}，好人阵营多了一个隐藏敌人需加速验人`,
      s`${'witch'}首夜优先救刀口，毒药留给已确认的狼`,
    ],
    wolfHeadline: s`转化神牌，配合他发言保人`,
    wolfStrategy: [
      s`${'awakenedGargoyle'}选择转化神牌（如${'hunter'}/${'guard'}），削弱好人战力`,
      s`被转化者保留技能但变为狼人阵营，可利用神牌技能反杀好人`,
      s`普通狼配合转化者发言，保护其不被推出`,
    ],
    firstNight: [
      s`${'awakenedGargoyle'}先与狼队共同袭击，再单独转化一名与狼人相邻的神职或平民`,
      s`被转化者天亮前收到通知，知道自己变为狼人阵营`,
    ],
    pitfalls: [
      s`好人忽略座位相邻关系，无法锁定转化目标范围`,
      s`被转化的神牌反用技能（如${'guard'}守狼、${'hunter'}带好人）`,
      s`${'awakenedGargoyle'}选择转化平民浪费了转化价值`,
    ],
  },

  孤注一掷: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['强控制', '高爆发'],
    oneLine: s`${'warden'}次夜起拉两人交易，亲自参与时规则不同`,
    goodHeadline: s`交易只知座位，回想对方发言`,
    goodStrategy: [
      s`${'dreamcatcher'}首夜保护高配好人，第二夜后注意交易目标`,
      s`交易时只知道对方座位号，不知道身份，可根据之前的发言判断对方会如何选择`,
      s`${'seer'}优先验高配，结合交易结果缩小狼坑`,
      s`${'witch'}首夜优先救刀口，毒药留给已确认的狼`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
    ],
    wolfHeadline: s`${'warden'}交易配合狼刀，一夜多杀`,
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
  },

  影子复仇者: {
    difficulty: 5,
    recommendLevel: '高手',
    tags: ['第三方', '高爆发'],
    oneLine: s`${'shadow'}模仿到${'avenger'}就绑成第三方，屠城才赢`,
    goodHeadline: s`${'avenger'}验出好人，也可能与好人对立`,
    goodStrategy: [
      s`优先找狼，同时留意${'shadow'}和${'avenger'}站在哪一边`,
      s`${'witch'}首夜优先救刀口，毒药用在明狼身上`,
      s`${'avenger'}查验为好人，但阵营可能与好人对立，不要只凭查验信任他`,
      s`${'guard'}守护挡不住毒药，与${'witch'}解药救同一人仍会出局，守人前要考虑撞药`,
    ],
    wolfHeadline: s`悍跳抗推，先刀高威胁神牌`,
    wolfStrategy: [
      s`安排悍跳${'seer'}，抗推好人`,
      s`优先刀掉威胁大的神牌`,
      s`${'avenger'}帮狼时与其他狼人互不相认，其他狼人全部出局后可主导袭击`,
    ],
    extraStrategy: {
      kind: 'thirdParty',
      headline: s`绑定后每晚袭击无视保护，要屠城`,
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
      s`未绑定时，${'shadow'}模仿狼人阵营或是底牌，${'avenger'}属好人阵营，否则属狼人阵营`,
      s`未绑定的${'avenger'}白天或夜间出局均可刺杀一人，即使被毒杀也能刺杀`,
      s`未绑定的${'shadow'}在模仿目标出局后继承其身份和技能状态，变身前后胜利条件都与目标相同`,
    ],
  },

  盗宝大师: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['信息战'],
    oneLine: s`${'treasureMaster'}是不见面的狼，每晚换一张神民牌伪装`,
    goodHeadline: s`${'psychic'}比对每晚身份变化`,
    goodStrategy: [
      s`${'psychic'}可验出具体身份，注意对比每晚身份变化`,
      s`${'dreamcatcher'}摄梦高配神牌，让其免疫夜间伤害`,
      s`${'maskedMan'}负伤免死提供额外容错，好人需在${'treasureMaster'}暴露前建立逻辑`,
      s`${'poisoner'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
    ],
    wolfHeadline: s`先刀${'psychic'}，悍跳防撞${'treasureMaster'}`,
    wolfStrategy: [
      s`${'darkWolfKing'}配合${'treasureMaster'}（虽不见面），优先刀能验身份的${'psychic'}`,
      s`普通狼悍跳身份时注意${'treasureMaster'}可能也在冒充同一身份`,
      s`其他狼人全部出局后${'treasureMaster'}可主导袭击，争取在此之前制造足够优势`,
    ],
    extraStrategy: {
      kind: 'role',
      roleId: 'treasureMaster',
      headline: s`只选神民牌，同一张不连选两晚`,
      items: [
        s`${'treasureMaster'}每晚只能从神职牌和平民牌中选（不能选狼牌），合理切换身份伪装`,
        s`不可连续两晚选同一张牌，需规划技能使用节奏`,
        s`被查验时以当夜身份为准，可利用此机制迷惑验人角色`,
      ],
    },
    firstNight: [
      s`${'treasureMaster'}在狼队之前单独查看三张底牌并选择当晚身份`,
      s`${'poisoner'}在场，狼队首夜见面但不能袭击`,
    ],
    pitfalls: [
      s`好人以为${'treasureMaster'}会"偷技能"——实际只从底牌选，不影响场上玩家`,
      s`${'treasureMaster'}选神职牌后冒充该神牌，好人难以分辨真假`,
      s`其他狼人全部出局后，${'treasureMaster'}若选${'maskedMan'}且未触发过负伤免死，被投票放逐时可免死`,
      s`${'treasureMaster'}触发这次免死后，当晚袭击两名不同玩家，随后立即出局`,
    ],
  },

  盗贼丘比特: {
    difficulty: 5,
    recommendLevel: '高手',
    tags: ['第三方', '变身转化', '连带出局'],
    oneLine: s`${'thief'}底牌有狼必选狼，人狼恋就成第三方`,
    goodHeadline: s`先找狼，场上始终是三狼`,
    goodStrategy: [
      s`优先找狼，同时留意情侣和${'thief'}的存在`,
      s`${'witch'}首夜优先救刀口，毒药用在明狼身上`,
      s`注意${'thief'}底牌有狼时必须选狼，场上始终是满 3 狼`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
      s`${'idiot'}被投票放逐时可翻牌免死，但翻牌后失去投票权，好人要把之后少的一票算进去`,
    ],
    wolfHeadline: s`没人狼恋就正常刀，有就先清好人`,
    wolfStrategy: [
      s`安排悍跳${'seer'}，抗推好人`,
      s`如果没有人狼恋，正常刀人获胜`,
      s`如果有人狼恋，先解决好人再处理情侣`,
    ],
    extraStrategy: {
      kind: 'thirdParty',
      headline: s`人狼恋情侣要杀光其他所有人`,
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
  },

  咒狐乌鸦: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['第三方', '反伤免疫'],
    oneLine: s`任一方获胜时${'cursedFox'}还活着就窃取胜利，两边都要防它`,
    goodHeadline: s`${'crow'}诅咒推狼，${'witch'}毒可留给${'cursedFox'}`,
    goodStrategy: [
      s`${'crow'}（神职）每晚诅咒嫌疑最大的狼人，帮助好人投票放逐`,
      s`${'seer'}验到${'cursedFox'}时${'cursedFox'}直接出局——但验人结果仍显示好人，需结合场面判断`,
      s`${'witch'}首夜优先救刀口，毒药可用于确认的狼人或终局留给${'cursedFox'}`,
      s`${'witch'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
    ],
    wolfHeadline: s`别刀${'cursedFox'}，引${'seer'}去验它`,
    wolfStrategy: [
      s`狼刀对${'cursedFox'}无效，不要浪费刀在疑似${'cursedFox'}的玩家上`,
      s`引导${'seer'}验${'cursedFox'}（验到就出局），间接为狼队除掉第三方威胁`,
      s`优先刀神牌和${'crow'}，削弱好人投票优势`,
      s`${'darkWolfKing'}被放逐出局可开枪带人，被${'witch'}毒杀则不能开枪，身份暴露后要防毒`,
    ],
    extraStrategy: {
      kind: 'thirdParty',
      headline: s`${'cursedFox'}低调活着，躲开${'seer'}查验`,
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
  },

  永序之轮: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['技能反弹', '投票逆转', '强控制'],
    oneLine: s`${'eclipseWolfQueen'}让技能反弹，${'sequencePrince'}可逆转重投一次`,
    goodHeadline: s`避开疑似放逐目标，误投就逆转`,
    goodStrategy: [
      s`${'seer'}避开验${'eclipseWolfQueen'}放逐的目标——被放逐者查验结果会反弹到${'seer'}自身`,
      s`${'seer'}首验可优先验${'eclipseWolfQueen'}位置，若对方未锁自己则直接获得查杀`,
      s`${'guard'}不要守疑似被放逐的玩家，否则守护效果反弹到自己`,
      s`${'sequencePrince'}的逆转投票是关键翻盘手段，首次投票出现误判时立即发动`,
      s`${'witch'}毒被放逐者会毒到自己，但解药正常生效，不会被反弹`,
    ],
    wolfHeadline: s`${'eclipseWolfQueen'}锁人护队友，首投冲票`,
    wolfStrategy: [
      s`${'eclipseWolfQueen'}首夜锁自己，避免${'seer'}首验查杀暴露狼队`,
      s`若首夜没有反弹，第二夜可改锁发言不佳的狼队友，不能连续两晚锁同一人`,
      s`利用${'sequencePrince'}存在的心理压力，首次投票大胆冲票试探`,
      s`${'eclipseWolfQueen'}同一晚可反弹多个技能，成功反弹后从下一夜起永久失去放逐能力`,
    ],
    firstNight: [
      s`${'eclipseWolfQueen'}首夜放逐时尚未与狼队互认，可锁自己防${'seer'}查验`,
      s`狼人首夜刀高配玩家，配合放逐制造信息混乱`,
      s`${'guard'}首夜空守或守${'seer'}，但需警惕放逐反弹`,
    ],
    pitfalls: [
      s`误以为第一次反弹就会解除放逐，同晚后续神职技能仍可能反弹`,
      s`${'sequencePrince'}过早发动逆转浪费唯一机会，应留在关键放逐轮`,
      s`${'eclipseWolfQueen'}暴露后被针对，放逐技能只有一次有效窗口`,
      s`好人不知道谁被放逐，盲目操作容易全线崩盘`,
    ],
  },

  隐狼乌鸦: {
    difficulty: 3,
    recommendLevel: '进阶',
    tags: ['潜伏', '验人干扰', '投票控制'],
    oneLine: s`${'hiddenWolf'}验不出来，${'crow'}诅咒让嫌疑位多吃一票`,
    goodHeadline: s`验好不等于排狼，诅咒要准`,
    goodStrategy: [
      s`${'seer'}验好人≠排狼——${'hiddenWolf'}查验为好人，4狼中恰好1个永远验不出`,
      s`${'crow'}诅咒是好人唯一的票数优势来源，必须精准诅咒嫌疑位，不可浪费`,
      s`通过发言逻辑和站边分析找${'hiddenWolf'}——${'hiddenWolf'}知道谁是狼，站边会无意识偏向狼`,
      s`${'hunter'}留枪等信息明朗，不要赌枪带走被验好人的位置`,
      s`${'witch'}首夜优先救刀口，毒药留给已确认的狼`,
    ],
    wolfHeadline: s`${'hiddenWolf'}独立发言，普通狼先刀${'crow'}`,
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
  },

  种狼骑士: {
    difficulty: 4,
    recommendLevel: '高手',
    tags: ['感染转化', '效果撤销', '信息博弈'],
    oneLine: s`${'seedWolf'}首夜可感染刀口，刀成就变成普通狼人`,
    goodHeadline: s`${'guard'}${'witch'}护神职，挡刀也挡感染`,
    goodStrategy: [
      s`${'guard'}和${'witch'}优先保护关键神职，成功挡住狼刀也会同时阻止感染`,
      s`${'seer'}信息若未出现，需考虑其可能成为感染目标且当夜查验被撤销`,
      s`${'knight'}决斗前要保留容错，成功感染会让原好人身份变成新的普通狼人`,
    ],
    wolfHeadline: s`刀高价值神职，用感染扩阵营`,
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
  },
  狼女孩: {
    difficulty: 3,
    recommendLevel: '进阶',
    tags: ['表白', '狼伴侣', '首夜不刀'],
    oneLine: s`${'wolfGirl'}首夜表白一人，白天可自爆带走对方`,
    goodHeadline: s`查验可信，狼伴侣靠发言认`,
    goodStrategy: [
      s`${'seer'}查验结果仍可信：被表白的平民查验仍是好人，狼伴侣只能靠发言和投票行为识别`,
      s`神牌被表白后不要暴露自己被表白过，${'wolfGirl'}不知道目标是神是民`,
      s`白天注意谁在替狼队挡刀：狼伴侣与狼人同一胜利条件，发言会偏向狼队`,
      s`${'guard'}不能连续两晚守护同一人，换守时要防狼队预判落点`,
      s`${'poisoner'}开毒前先排除${'hunter'}：被毒杀的${'hunter'}不能开枪`,
    ],
    wolfHeadline: s`表白发言强的人，自爆前先判断`,
    wolfStrategy: [
      s`${'wolfGirl'}表白时优先选发言强、难被抗推的玩家：若是平民就成为狼伴侣，白天能替狼队带票`,
      s`${'wolfGirl'}白天发言阶段或投票放逐后可自爆带走被表白者，后者会让本轮投票作废并直接入夜`,
      s`自爆前先听发言判断：被表白者可能是神，也可能是自己的狼伴侣`,
    ],
    firstNight: [
      s`${'wolfGirl'}睁眼表白，表白步内可见狼队友座位，选一名非狼队玩家`,
      s`表白后狼队见面（${'poisoner'}在场，首夜不刀）`,
      s`${'poisoner'}在场首夜无法袭击，狼队空票；${'poisoner'}可正常毒杀`,
      s`${'seer'}查验被表白者仍是好人，表白不改变查验结果`,
    ],
    pitfalls: [
      s`把狼伴侣当成第四头狼：他不见其他狼、不参狼票、无刀，只知${'wolfGirl'}一人`,
      s`误以为被表白的神牌会帮狼队：神牌技能与阵营不变，仍帮好人玩`,
      s`${'wolfGirl'}以为表白后就知道目标身份：她只知目标座位，不知其为神为民`,
      s`误以为被${'wolfGirl'}自爆带走的${'hunter'}能开枪：这种出局方式不能开枪`,
    ],
  },
};
