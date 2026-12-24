/**
 * EncyclopediaScreen — the werewolf guide over the shared encyclopedia: engine-spec role source,
 * the gameplay segment (reads this room's public config), and the boards segment with its
 * header search and tag filter actions.
 */
import {
  getAllRoleIds,
  isValidRoleId,
  PRESET_TEMPLATES,
  type WerewolfView,
} from '@game-judge/game-engine/games/werewolf/public';
import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router';

import { IconButton } from '@/components/IconButton';
import { InkIcon } from '@/components/InkIcon';
import {
  type EncyclopediaRoleIntroActions,
  EncyclopediaRolesContent,
} from '@/features/encyclopedia/EncyclopediaRolesContent';
import { EncyclopediaRolesHeaderActions } from '@/features/encyclopedia/EncyclopediaRolesHeaderActions';
import {
  type EncyclopediaSegment,
  EncyclopediaShell,
} from '@/features/encyclopedia/EncyclopediaShell';
import { useEncyclopediaRolesState } from '@/features/encyclopedia/useEncyclopediaRolesState';
import { NO_INTRO_ACTIONS } from '@/features/room/components/identityReveal/IdentityRevealDialog';
import { useRoomLinkSnapshot } from '@/features/room/controllers/useRoomLinkSnapshot';
import { askWerewolfAssistantAboutRole } from '@/games/werewolf/assistant/werewolfAssistant';
import type { WerewolfRoomSession } from '@/games/werewolf/model/WerewolfRoomSession';
import type { WerewolfGuideRouteParams } from '@/games/werewolf/navigation/types';
import { parseWerewolfGuideRouteParams } from '@/games/werewolf/navigation/werewolfGameNavigation';
import { useAssistantAvailable } from '@/services/assistant/assistantBridge';
import { TESTIDS } from '@/testids';
import IconFilter from '~icons/ion/filter';

import { BoardsGuideContent } from './BoardsGuideContent';
import { WEREWOLF_ENCYCLOPEDIA_SOURCE } from './werewolfEncyclopediaSource';
import { WerewolfGameplayContent } from './WerewolfGameplayContent';

/** A role's introduction asks the mounted AI chat about it; without a chat it has only 关闭. */
function useRoleIntroActions(): EncyclopediaRoleIntroActions {
  const isAssistantAvailable = useAssistantAvailable('werewolf');
  return (entry, onClose) => {
    const roleId = entry.id;
    if (!isValidRoleId(roleId)) {
      throw new Error(`[FAIL-FAST] Werewolf encyclopedia entry is not a role: ${roleId}`);
    }
    return isAssistantAvailable
      ? { kind: 'ai', onAskAI: () => askWerewolfAssistantAboutRole(roleId, onClose) }
      : NO_INTRO_ACTIONS;
  };
}

const GUIDE_SEGMENTS: readonly EncyclopediaSegment[] = [
  { key: 'gameplay', label: '玩法' },
  { key: 'roles', label: `角色 · ${getAllRoleIds().length}` },
  { key: 'boards', label: `板子 · ${PRESET_TEMPLATES.length}` },
];

/** The guide's own search params; path params come from the route. */
const GUIDE_SEARCH_KEYS = ['roleId', 'initialTab'] as const;

function useWerewolfGuideRouteParams() {
  const pathParams = useParams();
  const [searchParams] = useSearchParams();
  const searchFields: Record<string, string> = {};
  for (const key of GUIDE_SEARCH_KEYS) {
    const value = searchParams.get(key);
    if (value !== null) searchFields[key] = value;
  }
  return parseWerewolfGuideRouteParams({ ...pathParams, ...searchFields });
}

/** Role encyclopedia / board guide screen. */
export function EncyclopediaScreen({ session }: { readonly session: WerewolfRoomSession }) {
  const routeParams = useWerewolfGuideRouteParams();
  const room = useRoomLinkSnapshot(session);
  const gameState: WerewolfView | null =
    room.phase === 'ready' && room.identity.room.roomCode === routeParams.roomCode
      ? room.room.state
      : null;
  const isHost =
    room.phase === 'ready' && gameState !== null && gameState.hostUserId === room.identity.userId;
  return (
    <WerewolfEncyclopedia
      gameState={gameState}
      isHost={isHost}
      hasRoomContext={routeParams.roomCode !== undefined}
      route={routeParams}
    />
  );
}

/** Shares guide segments and controls between the direct route and the room dialog. */
export function WerewolfEncyclopedia({
  gameState,
  isHost,
  hasRoomContext,
  route = null,
}: {
  readonly gameState: WerewolfView | null;
  readonly isHost: boolean;
  readonly hasRoomContext: boolean;
  readonly route?: WerewolfGuideRouteParams | null;
}) {
  const initialTab = route?.initialTab ?? (route?.roleId === undefined ? 'gameplay' : 'roles');
  const rolesState = useEncyclopediaRolesState(WEREWOLF_ENCYCLOPEDIA_SOURCE, route?.roleId);
  const roleIntroActions = useRoleIntroActions();

  // Lifted so the boards segment's header actions can drive its search and tag filter.
  const [boardsSearchVisible, setBoardsSearchVisible] = useState(false);
  const [boardsSearchQuery, setBoardsSearchQuery] = useState('');
  const [boardsTagFilterVisible, setBoardsTagFilterVisible] = useState(false);
  const [boardsTagFilter, setBoardsTagFilter] = useState<string | null>(null);

  const toggleBoardsSearch = () => {
    if (boardsSearchVisible) setBoardsSearchQuery('');
    setBoardsSearchVisible(!boardsSearchVisible);
  };

  const boardsHeaderActions = (
    <>
      <IconButton
        label="标签筛选"
        variant="plain"
        icon={<IconFilter aria-hidden />}
        active={boardsTagFilter !== null}
        onClick={() => setBoardsTagFilterVisible(true)}
      />
      <IconButton
        label="搜索板子"
        variant="plain"
        icon={boardsSearchVisible ? <InkIcon name="close" /> : <InkIcon name="search" />}
        onClick={toggleBoardsSearch}
      />
    </>
  );

  const renderSegment = (segmentKey: string) => {
    if (segmentKey === 'roles') {
      return (
        <EncyclopediaRolesContent
          source={WEREWOLF_ENCYCLOPEDIA_SOURCE}
          state={rolesState}
          roleIntroActions={roleIntroActions}
        />
      );
    }
    if (segmentKey === 'boards') {
      return (
        <BoardsGuideContent
          searchVisible={boardsSearchVisible}
          searchQuery={boardsSearchQuery}
          setSearchQuery={setBoardsSearchQuery}
          tagFilter={boardsTagFilter}
          setTagFilter={setBoardsTagFilter}
          tagFilterDropdownVisible={boardsTagFilterVisible}
          setTagFilterDropdownVisible={setBoardsTagFilterVisible}
        />
      );
    }
    return (
      <WerewolfGameplayContent
        gameState={gameState}
        isHost={isHost}
        hasRoomContext={hasRoomContext}
        placement={route === null ? 'room' : 'page'}
      />
    );
  };

  return (
    <EncyclopediaShell
      title="狼人杀玩法"
      testId={route === null ? undefined : TESTIDS.encyclopediaScreenRoot}
      parentPath={
        route === null ? null : route.roomCode === undefined ? '/' : `/room/${route.roomCode}`
      }
      segments={GUIDE_SEGMENTS}
      initialTab={initialTab}
      renderSegment={renderSegment}
      segmentHeaderActions={{
        roles: (
          <EncyclopediaRolesHeaderActions
            source={WEREWOLF_ENCYCLOPEDIA_SOURCE}
            state={rolesState}
          />
        ),
        boards: boardsHeaderActions,
      }}
    />
  );
}
