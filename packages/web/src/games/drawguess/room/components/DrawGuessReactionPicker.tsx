import {
  DRAWGUESS_REACTIONS,
  type DrawGuessReaction,
} from '@game-judge/game-engine/games/drawguess/public';
import type { ReactNode } from 'react';

import { Chip } from '@/components/Chip';
import { GameStatsReactionIcon } from '@/components/GameStatsPanel';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';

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
  phaseRevision,
  turnIndex,
  submit,
  entry,
}: {
  readonly drawerSeat: number;
  readonly reactionsBySeat: Readonly<Record<number, DrawGuessReaction>>;
  readonly effectiveSeat: number | null;
  readonly controlledSeat: number | null;
  readonly phaseRevision: number;
  readonly turnIndex: number;
  readonly submit: DrawGuessRoomScreenState['submit'];
  /**
   * The guess log entry the chips share their row with (the narrow drawing layout): the chips sit
   * at its trailing end as small chips that name only the gift. Null: the chips fill their own row.
   */
  readonly entry: ReactNode | null;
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

  const reactionKey = (reaction: DrawGuessReaction, label: string) =>
    commandSubmitKey(`drawguess-reaction-${reaction}`, `送出${label}`, (actionKey) =>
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

  return (
    <div className="drawguess-reactions" data-layout={entry === null ? 'row' : 'inline'}>
      <div className="drawguess-reaction-row">
        {entry !== null && <div className="drawguess-reaction-entry">{entry}</div>}
        <div className="drawguess-reaction-controls" role="group" aria-label="本轮互动">
          {REACTIONS.map(({ kind, label }) => {
            const name = myReaction === kind ? `已送${label}` : `送${label}`;
            return entry === null ? (
              <Chip
                key={kind}
                pressed={myReaction === kind}
                submit={reactionKey(kind, label)}
                disabled={!canSend}
              >
                <GameStatsReactionIcon kind={kind} />
                <span>{name}</span>
              </Chip>
            ) : (
              <Chip
                key={kind}
                size="sm"
                pressed={myReaction === kind}
                submit={reactionKey(kind, label)}
                disabled={!canSend}
                aria-label={name}
              >
                {label}
              </Chip>
            );
          })}
        </div>
      </div>
      <p className="drawguess-reaction-hint">{actionHint}</p>
    </div>
  );
}
