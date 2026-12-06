/** Werewolf gameplay segment: the shared rules layout, with this room's rules as 本局 in a room. */
import type { GameState } from '@game-judge/game-engine/games/werewolf/public';

import { GameRules, type GameRulesPlacement } from '@/components/GameRules';
import { buildWerewolfRoomRules, WEREWOLF_RULES } from '@/games/werewolf/rules';

export function WerewolfGameplayContent({
  gameState,
  isHost,
  hasRoomContext,
  placement,
}: {
  readonly gameState: Pick<GameState, 'templateRoles' | 'rules'> | null;
  readonly isHost: boolean;
  readonly hasRoomContext: boolean;
  readonly placement: GameRulesPlacement;
}) {
  return (
    <div className="encyclopedia-scroll">
      <GameRules
        doc={WEREWOLF_RULES}
        placement={placement}
        room={hasRoomContext ? buildWerewolfRoomRules(gameState, isHost) : null}
      />
    </div>
  );
}
