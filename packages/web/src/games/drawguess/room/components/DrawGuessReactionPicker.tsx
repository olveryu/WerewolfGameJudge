import {
  DRAWGUESS_REACTIONS,
  type DrawGuessReaction,
} from '@game-judge/game-engine/games/drawguess/public';

import { Chip } from '@/components/Chip';
import { GameStatsReactionIcon } from '@/components/GameStatsPanel';
import { commandKeyPress } from '@/features/room/model/commandKeyPress';

import type { DrawGuessRoomScreenState } from '../hooks/useDrawGuessRoomState';

const REACTION_LABELS: Readonly<Record<DrawGuessReaction, string>> = {
  flower: '鲜花',
  egg: '鸡蛋',
  tomato: '番茄',
};
const REACTIONS = DRAWGUESS_REACTIONS.map((kind) => ({
  kind,
  label: REACTION_LABELS[kind],
}));

export function DrawGuessReactionPicker({
  drawerSeat,
  reactionsBySeat,
  effectiveSeat,
  controlledSeat,
  submission,
  phaseRevision,
  turnIndex,
  submit,
}: {
  readonly drawerSeat: number;
  readonly reactionsBySeat: Readonly<Record<number, DrawGuessReaction>>;
  readonly effectiveSeat: number | null;
  readonly controlledSeat: number | null;
  /** The room submission's in-flight state, read by each reaction key (commandKeyPress). */
  readonly submission: Pick<DrawGuessRoomScreenState, 'isSubmitting' | 'pendingActionKey'>;
  readonly phaseRevision: number;
  readonly turnIndex: number;
  readonly submit: DrawGuessRoomScreenState['submit'];
}) {
  const myReaction = effectiveSeat === null ? undefined : reactionsBySeat[effectiveSeat];
  const canSend =
    effectiveSeat !== null && effectiveSeat !== drawerSeat && myReaction === undefined;
  const actionHint =
    effectiveSeat === drawerSeat
      ? '画手不能给本轮作画送互动'
      : effectiveSeat === null
        ? '入座后可送出一次互动'
        : myReaction !== undefined
          ? '本轮已送出互动'
          : '非画手每人每轮可送出一次互动';

  const reactionKey = (reaction: DrawGuessReaction, label: string) => {
    const actionKey = `drawguess-reaction-${reaction}`;
    return commandKeyPress(submission, actionKey, () =>
      submit(
        `送出${label}`,
        {
          type: 'drawguess.reaction.send',
          phaseRevision,
          turnIndex,
          reaction,
        },
        { controlledSeat, actionKey },
      ),
    );
  };

  return (
    <section className="drawguess-reactions" aria-label="本轮互动">
      <div className="drawguess-reaction-controls">
        {REACTIONS.map(({ kind, label }) => {
          const press = reactionKey(kind, label);
          return (
            <Chip
              key={kind}
              pressed={myReaction === kind}
              {...press}
              disabled={!canSend || press.disabled}
            >
              <GameStatsReactionIcon kind={kind} />
              <span>{myReaction === kind ? `已送${label}` : `送${label}`}</span>
            </Chip>
          );
        })}
      </div>
      <p className="drawguess-reaction-hint">{actionHint}</p>
    </section>
  );
}
