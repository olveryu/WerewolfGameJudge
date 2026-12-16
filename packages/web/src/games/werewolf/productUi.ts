/** Werewolf-owned presentation for product rewards with Werewolf semantics. */
import { getRoleDisplayName } from '@game-judge/game-engine/games/werewolf/public';
import { HAND_DRAWN_AVATAR_IDS, type PetSelection } from '@game-judge/game-engine/product/rewards';

import type { IoniconName } from '@/components/icons/IonIcon';
import type { GameProductUiContribution } from '@/features/product/model/GameProductUi';

interface PetOption {
  /** The pet's name. */
  readonly label: string;
  readonly icon: IoniconName;
  readonly description: string;
}

/** A pet a reward brings: its name, icon and the one description line every pet shares. */
function pet(label: string, icon: IoniconName): PetOption {
  return { label, icon, description: `装备后座位旁出现${label}` };
}

/** Every pet plus `none` / `random`; the record type enforces completeness. */
const PET_OPTIONS: Readonly<Record<PetSelection, PetOption>> = {
  fateReweave: pet('天机星梭', 'planet-outline'),
  oceanPearl: pet('流珠鳐', 'water-outline'),
  unfoldLandscape: pet('丹青纸鹤', 'brush-outline'),
  fateDecree: pet('永夜渡鸦', 'ribbon-outline'),
  moonPup: pet('月影狼崽', 'moon-outline'),
  soulLantern: pet('引魂灯', 'bulb-outline'),
  sacredScarab: pet('圣甲虫', 'sunny-outline'),
  candleMothling: pet('小烛蛾', 'sparkles-outline'),
  porcelainDoll: pet('小瓷偶', 'person-outline'),
  bellSprite: pet('小钟灵', 'musical-notes-outline'),
  apothecaryMouse: pet('小药鼠', 'flask-outline'),
  mossFawn: pet('苔角小鹿', 'star-outline'),
  silverStoat: pet('银雪貂', 'sparkles-outline'),
  cinderTortoise: pet('炭纹小龟', 'flash-outline'),
  random: { label: '随机', icon: 'shuffle-outline', description: '每局随机一只宠物' },
  none: { label: '不带宠物', icon: 'close-circle-outline', description: '座位旁不出现宠物' },
  roulette: pet('骰灵', 'radio-button-on-outline'),
  roleHunt: pet('猎犬', 'search-outline'),
  scratch: pet('刮刮猫', 'hand-left-outline'),
  tarot: pet('水晶球', 'moon-outline'),
  gachaMachine: pet('蛋仔', 'baseball-outline'),
  cardPick: pet('牌灵', 'copy-outline'),
  sealBreak: pet('印兽', 'shield-outline'),
  chainShatter: pet('锁龙', 'link-outline'),
  fortuneWheel: pet('幸运星', 'pie-chart-outline'),
  meteorStrike: pet('陨石仔', 'flash-outline'),
  filmRewind: pet('胶片虫', 'film-outline'),
  vortexCollapse: pet('漩涡眼', 'planet-outline'),
};

function isPetSelection(id: string): id is PetSelection {
  return Object.hasOwn(PET_OPTIONS, id);
}

const WEREWOLF_AVATAR_IDS: ReadonlySet<string> = new Set(HAND_DRAWN_AVATAR_IDS);

const MYTHIC_AVATAR_NAMES: Readonly<Record<string, string>> = {
  nightSovereign: '永夜君主',
  fateWeaver: '司命星官',
  tidePriestess: '沧溟鲛姬',
  inkImmortal: '执笔谪仙',
  moonWolfSire: '银月狼神',
  soulFerrier: '彼岸引魂人',
  duatJudge: '执秤冥判',
  candleMoth: '烛蛾女王',
  puppetMaster: '提线戏偶师',
  belltowerWarden: '敲钟守夜人',
  plagueDoctor: '鸦喙夜医',
  antlerKing: '鹿角林王',
  auroraWayfarer: '极光旅人',
  emberforgedSmith: '炉心铸匠',
};

/** Names the hand-drawn role avatars and presents the seat pets. */
export const werewolfProductUi: GameProductUiContribution = {
  getAvatarDisplayName(avatarId) {
    const mythicName = MYTHIC_AVATAR_NAMES[avatarId];
    if (mythicName !== undefined) return mythicName;
    return WEREWOLF_AVATAR_IDS.has(avatarId) ? getRoleDisplayName(avatarId) : null;
  },
  getPetPresentation(petId) {
    if (!isPetSelection(petId)) return null;
    return { id: petId, ...PET_OPTIONS[petId] };
  },
};
