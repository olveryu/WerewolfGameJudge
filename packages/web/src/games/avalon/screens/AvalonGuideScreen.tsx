/**
 * AvalonGuideScreen — 阿瓦隆图鉴绑定层。
 *
 * 分段壳、角色段机器与详情 sheet 都是共享件（@/features/encyclopedia），
 * 与狼人杀共用同一份图鉴实现；本文件只注入阿瓦隆数据源，玩法段是共享规则版式（AVALON_RULES）。
 * 路由 roleId 深链直达角色段并打开该角色详情（对齐狼人杀 guide 语义）。
 */
import { AVALON_ROLES, type AvalonConfig } from '@game-judge/game-engine/games/avalon/public';
import { useParams, useSearchParams } from 'react-router';

import { GameRules } from '@/components/GameRules';
import { EncyclopediaRolesContent } from '@/features/encyclopedia/EncyclopediaRolesContent';
import { EncyclopediaRolesHeaderActions } from '@/features/encyclopedia/EncyclopediaRolesHeaderActions';
import {
  type EncyclopediaSegment,
  EncyclopediaShell,
} from '@/features/encyclopedia/EncyclopediaShell';
import { useEncyclopediaRolesState } from '@/features/encyclopedia/useEncyclopediaRolesState';
import { NO_INTRO_ACTIONS } from '@/features/room/components/identityReveal/IdentityRevealDialog';
import { parseAvalonGuideRouteParams } from '@/games/avalon/navigation/avalonGameNavigation';
import { AVALON_RULES, avalonRoomRules } from '@/games/avalon/rules';

import { AVALON_ENCYCLOPEDIA_SOURCE } from './avalonEncyclopediaSource';

/** Avalon introductions have no AI chat: only 关闭. */
const noRoleIntroActions = () => NO_INTRO_ACTIONS;

const GUIDE_SEGMENTS: readonly EncyclopediaSegment[] = [
  { key: 'gameplay', label: '玩法' },
  { key: 'roles', label: `角色 · ${AVALON_ROLES.length}` },
];

/** Path params come from the route; the deep-linked role comes from the search string. */
function useAvalonGuideRouteParams() {
  const pathParams = useParams();
  const [searchParams] = useSearchParams();
  const roleId = searchParams.get('roleId');
  return parseAvalonGuideRouteParams(roleId === null ? pathParams : { ...pathParams, roleId });
}

/** 阿瓦隆图鉴：玩法段 + 共享角色段。 */
export function AvalonGuideScreen() {
  const routeParams = useAvalonGuideRouteParams();
  return (
    <AvalonGuide
      parentPath={routeParams.roomCode === undefined ? '/' : `/room/${routeParams.roomCode}`}
      roleId={routeParams.roleId}
    />
  );
}

/** Reuses both encyclopedia tabs in the full route and the room dialog. */
export function AvalonGuide({
  parentPath,
  roleId,
  config,
}: {
  readonly parentPath: string | null;
  readonly config?: AvalonConfig;
  readonly roleId?: Parameters<typeof useEncyclopediaRolesState>[1];
}) {
  const rolesState = useEncyclopediaRolesState(AVALON_ENCYCLOPEDIA_SOURCE, roleId);

  const renderSegment = (segmentKey: string) => {
    if (segmentKey === 'roles') {
      return (
        <EncyclopediaRolesContent
          source={AVALON_ENCYCLOPEDIA_SOURCE}
          state={rolesState}
          roleIntroActions={noRoleIntroActions}
        />
      );
    }
    return (
      <div className="encyclopedia-scroll">
        <GameRules
          doc={AVALON_RULES}
          placement={parentPath === null ? 'room' : 'page'}
          room={config === undefined ? null : avalonRoomRules(config)}
        />
      </div>
    );
  };

  return (
    <EncyclopediaShell
      title="阿瓦隆玩法"
      testId="avalon-guide"
      parentPath={parentPath}
      segments={GUIDE_SEGMENTS}
      initialTab={roleId === undefined ? 'gameplay' : 'roles'}
      renderSegment={renderSegment}
      segmentHeaderActions={{
        roles: (
          <EncyclopediaRolesHeaderActions source={AVALON_ENCYCLOPEDIA_SOURCE} state={rolesState} />
        ),
      }}
    />
  );
}
