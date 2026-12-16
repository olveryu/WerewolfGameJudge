import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';

import { Badge } from '@/components/Badge';
import { Pressable } from '@/components/Pressable';
import { RolePortrait } from '@/components/RolePortrait';
import type { OptionMedia } from '@/components/Select';
import {
  type MatchOutcome,
  type MatchResult,
  type MatchSeat,
  OUTCOME_MARK,
  presentMatchSeat,
} from '@/games/model/MatchResult';
import { TESTIDS } from '@/testids';
import IconChevronForward from '~icons/ion/chevron-forward';

import { formatMatchDay, formatMatchTime } from './matchDate';
import { MatchGameCover } from './MatchGameCover';

export interface MatchListItem extends MatchSeat {
  readonly matchId: string;
  readonly completedAt: number;
  readonly practice: boolean;
  readonly playerCount: number;
}

/**
 * One match of the list, a card (docs/DESIGN.md「历史对局」): the seat's role art on its side's
 * tint (the game's cover when it has no role art) with the seat number, the headline and its
 * side, and the result stamp beside the date (the date and a chevron when the game records no
 * outcome). The whole card is one key that opens the match.
 */
export function MatchCard({
  gameType,
  media,
  result,
  item,
  onOpen,
}: {
  readonly gameType: GameType;
  readonly media: OptionMedia;
  readonly result: MatchResult;
  readonly item: MatchListItem;
  readonly onOpen: () => void;
}) {
  const seat = presentMatchSeat(result, item);
  const day = formatMatchDay(item.completedAt);
  const time = formatMatchTime(item.completedAt);
  const dateTime = new Date(item.completedAt).toISOString();
  return (
    <Pressable
      pressFeedback="face"
      focusRing="inset"
      fullWidth
      onClick={onOpen}
      data-testid={TESTIDS.matchHistoryEntry(item.matchId)}
    >
      <span
        className="card-face match-card"
        data-corner="card"
        data-tone={seat.team?.tone ?? 'none'}
      >
        <span className="match-card-art" data-cover={seat.portrait === null}>
          <span className="match-card-seat">
            <Badge tone="surface" size="xs">{`${item.seat + 1}号`}</Badge>
          </span>
          {seat.portrait === null ? (
            <MatchGameCover gameType={gameType} media={media} className="match-card-cover" />
          ) : (
            <span className="match-card-portrait">
              <RolePortrait image={seat.portrait} size="fill" />
            </span>
          )}
        </span>
        <span className="match-card-body">
          <span className="match-card-title">{seat.headline}</span>
          <span className="match-card-facts">
            {seat.team !== null && seat.team.label !== seat.headline && (
              <Badge tone={seat.team.tone} size="sm">
                {seat.team.label}
              </Badge>
            )}
            {seat.facts.map((fact) => (
              <span key={fact}>{fact}</span>
            ))}
            <span>{item.playerCount} 人局</span>
            {item.practice && (
              <Badge tone="warning" size="xs">
                练习局
              </Badge>
            )}
          </span>
        </span>
        {seat.outcome === null ? (
          <span className="match-card-side" data-center>
            <time className="match-card-date" dateTime={dateTime}>
              {day}
              <br />
              {time}
            </time>
            <IconChevronForward aria-hidden />
          </span>
        ) : (
          <span className="match-card-side">
            <span className="match-stamp" data-outcome={seat.outcome}>
              {OUTCOME_MARK[seat.outcome]}
            </span>
            <time dateTime={dateTime}>{`${day} ${time}`}</time>
          </span>
        )}
      </span>
    </Pressable>
  );
}

/**
 * The recent form (docs/DESIGN.md「历史对局」): the first page's recorded outcomes, the tally
 * and one cell per match (its role art when the game has some, the outcome's mark). Loading more
 * pages never changes it. `null` when the game records no outcome or the page holds none.
 */
export function MatchRecentForm({
  result,
  items,
}: {
  readonly result: MatchResult;
  readonly items: readonly MatchListItem[];
}) {
  if (!result.showOutcome) return null;
  const recorded = items.flatMap((item) => {
    const seat = presentMatchSeat(result, item);
    return seat.outcome === null
      ? []
      : [{ matchId: item.matchId, portrait: seat.portrait, outcome: seat.outcome }];
  });
  if (recorded.length === 0) return null;
  const count = (outcome: MatchOutcome) =>
    recorded.filter((match) => match.outcome === outcome).length;
  const draws = count('draw');
  const tally = `${count('win')} 胜 ${count('loss')} 负${draws > 0 ? ` ${draws} 平` : ''}`;
  return (
    <div className="match-recent" role="group" aria-label={`最近 ${recorded.length} 局 ${tally}`}>
      <div className="match-recent-head" aria-hidden>
        <span>最近 {recorded.length} 局</span>
        <strong>{tally}</strong>
      </div>
      <ol
        className="match-recent-strip"
        aria-hidden
        style={{ '--match-recent-count': recorded.length }}
      >
        {recorded.map((match) => (
          <li key={match.matchId} className="match-recent-cell" data-outcome={match.outcome}>
            {match.portrait !== null && (
              <span className="match-recent-portrait">
                <RolePortrait image={match.portrait} size="fill" />
              </span>
            )}
            <span className="match-recent-mark">{OUTCOME_MARK[match.outcome]}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
