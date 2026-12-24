/**
 * Secrethitler identity copy shared by the identity card (own reveal and introduction) and the
 * rules screen.
 */
import {
  SECRETHITLER_FASCIST_POLICIES_TO_WIN,
  SECRETHITLER_HITLER_ELECTION_FASCIST_POLICIES,
  SECRETHITLER_HITLER_KNOWS_MAX_PLAYERS,
  SECRETHITLER_LIBERAL_POLICIES_TO_WIN,
  SECRETHITLER_MAX_PLAYERS,
  SECRETHITLER_MIN_PLAYERS,
} from '@game-judge/game-engine/games/secrethitler/public';

import type { RolePortraitImage } from '@/components/RolePortrait';
import type {
  IdentityRevealContent,
  PortraitIntroContent,
} from '@/features/room/components/identityReveal/IdentityRevealDialog';
import type { DescriptionField } from '@/features/room/model/DescriptionField';
import {
  type RoleDescriptionKey,
  toRoleDescriptionFields,
} from '@/features/room/model/roleDescriptionFields';
import { formatRange } from '@/utils/formatRange';

import { getRevealArt, getRevealCardPortrait } from '../assets/revealArt';
import { getRolePortrait } from '../assets/roleAvatars';

/** The sections a Secret Hitler role is introduced by, in the shared section table's keys. */
type SecrethitlerRoleSections = Readonly<
  Pick<Record<RoleDescriptionKey, string>, 'winCondition' | 'firstNight'>
>;

interface SecrethitlerRoleSource {
  readonly id: string;
  readonly name: string;
  readonly factionName: string;
  /** Whether the identity card's left column carries the 阵营 row (Hitler only). */
  readonly revealsFactionRow: boolean;
  readonly guideDescription: string | { readonly rows: readonly (readonly [string, string])[] };
  readonly sections: SecrethitlerRoleSections;
}

export interface SecrethitlerRoleDetails extends SecrethitlerRoleSource {
  /** The sections through the shared section table (labels, order, icons, tones). */
  readonly description: readonly DescriptionField[];
}

/** 「5–6 人局」：希特勒与法西斯互认的人数段，分界取自引擎。 */
export const SECRETHITLER_SMALL_TABLE_TEXT = formatRange(
  SECRETHITLER_MIN_PLAYERS,
  SECRETHITLER_HITLER_KNOWS_MAX_PLAYERS,
  '人局',
);
/** 「7–10 人局」：希特勒谁也不知道的人数段。 */
export const SECRETHITLER_LARGE_TABLE_TEXT = formatRange(
  SECRETHITLER_HITLER_KNOWS_MAX_PLAYERS + 1,
  SECRETHITLER_MAX_PLAYERS,
  '人局',
);

const SECRETHITLER_ROLE_SOURCES: readonly SecrethitlerRoleSource[] = [
  {
    id: 'liberal',
    name: '自由派',
    factionName: '自由派',
    revealsFactionRow: false,
    guideDescription: '你只知道自己的身份。与其他玩家讨论并推理阵营，推动自由派政策或找出希特勒。',
    sections: {
      winCondition: `施行 ${SECRETHITLER_LIBERAL_POLICIES_TO_WIN} 张自由派政策，或处决希特勒。`,
      firstNight: '只知道自己的身份，不会获知其他玩家的身份。',
    },
  },
  {
    id: 'fascist',
    name: '法西斯',
    factionName: '法西斯阵营',
    revealsFactionRow: false,
    guideDescription: {
      rows: [
        ['目标', '帮助法西斯获胜。'],
        [SECRETHITLER_SMALL_TABLE_TEXT, '与希特勒互认。'],
        [SECRETHITLER_LARGE_TABLE_TEXT, '普通法西斯彼此认识，也知道希特勒是谁。'],
      ],
    },
    sections: {
      winCondition: `施行 ${SECRETHITLER_FASCIST_POLICIES_TO_WIN} 张法西斯政策，或让希特勒在法西斯政策达到 ${SECRETHITLER_HITLER_ELECTION_FASCIST_POLICIES} 张后当选总理。`,
      firstNight: '互认范围由人数决定；应用会私下显示获准知道的法西斯阵营座位。',
    },
  },
  {
    id: 'hitler',
    name: '希特勒',
    factionName: '法西斯阵营',
    revealsFactionRow: true,
    guideDescription: {
      rows: [
        ['目标', '与法西斯阵营一致。'],
        [SECRETHITLER_SMALL_TABLE_TEXT, '与普通法西斯互认。'],
        [SECRETHITLER_LARGE_TABLE_TEXT, '不知道其他法西斯是谁。'],
      ],
    },
    sections: {
      winCondition: `施行 ${SECRETHITLER_FASCIST_POLICIES_TO_WIN} 张法西斯政策，或在法西斯政策达到 ${SECRETHITLER_HITLER_ELECTION_FASCIST_POLICIES} 张后当选总理。`,
      firstNight: `${SECRETHITLER_SMALL_TABLE_TEXT}能识别普通法西斯；${SECRETHITLER_LARGE_TABLE_TEXT}不会获知其他法西斯玩家身份。`,
    },
  },
];

export const SECRETHITLER_ROLE_DETAILS: readonly SecrethitlerRoleDetails[] =
  SECRETHITLER_ROLE_SOURCES.map((role) => ({
    ...role,
    description: toRoleDescriptionFields(role.sections),
  }));

function getRoleDetails(identity: string): SecrethitlerRoleDetails {
  const role = SECRETHITLER_ROLE_DETAILS.find((candidate) => candidate.id === identity);
  if (role === undefined) {
    throw new Error(`[FAIL-FAST] Unknown Secret Hitler identity: ${identity}`);
  }
  return role;
}

/**
 * The card face: the 1024px card portrait on the dealt card, the 512px one on an introduction
 * (the reveal card alone ships the large set).
 */
function toCardFace(
  role: SecrethitlerRoleDetails,
  portrait: RolePortraitImage,
): PortraitIntroContent['face'] {
  return {
    kind: 'role',
    portrait,
    details: role.revealsFactionRow
      ? [
          {
            kind: 'text',
            label: '阵营',
            value: role.factionName,
            valueTestId: null,
            emphasis: 'plain',
          },
        ]
      : [],
    news: null,
  };
}

/** The owner's own card in the identity reveal: its sections, line art, scene and, if the role declares it, the faction row. */
export function toSecrethitlerIdentityReveal(identity: string): IdentityRevealContent {
  const role = getRoleDetails(identity);
  return {
    role: { name: role.name, description: role.description },
    art: getRevealArt(identity),
    face: toCardFace(role, getRevealCardPortrait(identity)),
  };
}

/** A role's introduction (the board preview): the same card, in its party's scene. */
export function toSecrethitlerRoleIntro(identity: string): PortraitIntroContent {
  const role = getRoleDetails(identity);
  return {
    role: { name: role.name, description: role.description },
    background: getRevealArt(identity).background,
    face: toCardFace(role, getRolePortrait(identity)),
  };
}

/** Returns the public display name used for a revealed identity. */
export function getSecrethitlerIdentityName(identity: string): string {
  return getRoleDetails(identity).name;
}
