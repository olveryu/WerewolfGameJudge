/** Werewolf gameplay segment: the shared rules layout, with this room's rules as 本局 in a room. */
import type { WerewolfView } from '@game-judge/game-engine/games/werewolf/public';

import { GameRules, type GameRulesPlacement } from '@/components/GameRules';
import {
  buildWerewolfRoomRules,
  getWerewolfRoomRulesDoc,
  WEREWOLF_RULES,
} from '@/games/werewolf/rules';

export function WerewolfGameplayContent({
  gameState,
  isHost,
  hasRoomContext,
  placement,
}: {
  readonly gameState: Pick<WerewolfView, 'templateRoles' | 'rules'> | null;
  readonly isHost: boolean;
  readonly hasRoomContext: boolean;
  readonly placement: GameRulesPlacement;
}) {
  return (
    <div className="encyclopedia-scroll">
      <GameRules
        doc={hasRoomContext ? getWerewolfRoomRulesDoc(gameState) : WEREWOLF_RULES}
        placement={placement}
        room={hasRoomContext ? buildWerewolfRoomRules(gameState, isHost) : null}
      />
    </div>
  );
}
