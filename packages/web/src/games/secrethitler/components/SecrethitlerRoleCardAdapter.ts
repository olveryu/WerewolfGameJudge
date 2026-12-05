/**
 * Secrethitler identity copy shared by the role card and the rules screen.
 */
import type { IdentityRevealDialogProps } from '@/features/room/components/identityReveal/IdentityRevealDialog';
import type { DescriptionField, RevealRoleData } from '@/features/room/model/RevealRoleData';
import {
  type RoleDescriptionKey,
  toRoleDescriptionFields,
} from '@/features/room/model/roleDescriptionFields';

import { getRevealArt, getRevealCardPortrait } from '../assets/revealArt';
import { getRolePortrait } from '../assets/roleAvatars';

/** The sections a Secret Hitler role is introduced by, in the shared section table's keys. */
type SecrethitlerRoleSections = Readonly<
  Pick<Record<RoleDescriptionKey, string>, 'winCondition' | 'firstNight'>
>;

interface SecrethitlerRoleSource {
  readonly id: string;
  readonly name: string;
  readonly alignment: 'villager' | 'wolf';
  readonly factionName: string;
  /** Whether the identity reveal's left column carries the 阵营 row (Hitler only). */
  readonly revealsFactionRow: boolean;
  readonly guideDescription: string;
  readonly sections: SecrethitlerRoleSections;
}

export interface SecrethitlerRoleDetails extends SecrethitlerRoleSource {
  /** The sections through the shared section table (labels, order, icons, tones). */
  readonly description: readonly DescriptionField[];
}

const SECRETHITLER_ROLE_SOURCES: readonly SecrethitlerRoleSource[] = [
  {
    id: 'liberal',
    name: '自由派',
    alignment: 'villager',
    factionName: '自由派',
    revealsFactionRow: false,
    guideDescription: '你只知道自己的身份。与其他玩家讨论并推理阵营，推动自由派政策或找出希特勒。',
    sections: {
      winCondition: '施行 5 张自由派政策，或处决希特勒。',
      firstNight: '只知道自己的身份，不会获知其他玩家的身份。',
    },
  },
  {
    id: 'fascist',
    name: '法西斯',
    alignment: 'wolf',
    factionName: '法西斯阵营',
    revealsFactionRow: false,
    guideDescription:
      '你的目标是帮助法西斯获胜。5–6 人局会与希特勒互认；7–10 人局的普通法西斯彼此认识，也知道希特勒是谁。',
    sections: {
      winCondition: '施行 6 张法西斯政策，或让希特勒在法西斯政策达到 3 张后当选总理。',
      firstNight: '互认范围由人数决定；应用会私下显示获准知道的法西斯阵营座位。',
    },
  },
  {
    id: 'hitler',
    name: '希特勒',
    alignment: 'wolf',
    factionName: '法西斯阵营',
    revealsFactionRow: true,
    guideDescription:
      '你的目标与法西斯阵营一致。5–6 人局会与普通法西斯互认；7–10 人局不知道其他法西斯是谁。',
    sections: {
      winCondition: '施行 6 张法西斯政策，或在法西斯政策达到 3 张后当选总理。',
      firstNight: '5–6 人局能识别普通法西斯；7–10 人局不会获知其他法西斯玩家身份。',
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

/** Converts one game identity into the shared role-card presentation model. */
export function toRevealRoleData(identity: string): RevealRoleData {
  const role = getRoleDetails(identity);
  return {
    id: role.id,
    name: role.name,
    alignment: role.alignment,
    portrait: getRolePortrait(identity),
    factionName: role.factionName,
    description: role.description,
  };
}

/** The owner's own card in the identity reveal: its sections, line art, scene and, if the role declares it, the faction row. */
export function toSecrethitlerIdentityReveal(
  identity: string,
): Pick<IdentityRevealDialogProps, 'role' | 'art' | 'face'> {
  const role = getRoleDetails(identity);
  return {
    role: { name: role.name, description: role.description },
    art: getRevealArt(identity),
    face: {
      kind: 'role',
      portrait: getRevealCardPortrait(identity),
      details: role.revealsFactionRow
        ? [{ label: '阵营', value: role.factionName, valueTestId: null }]
        : [],
      news: null,
    },
  };
}

/** Returns the public display name used for a revealed identity. */
export function getSecrethitlerIdentityName(identity: string): string {
  return toRevealRoleData(identity).name;
}
