import { Avatar } from '@/components/avatar/Avatar';
import { Badge } from '@/components/Badge';
import { RolePortrait } from '@/components/RolePortrait';
import { SeatDot } from '@/components/SeatDot';
import { NestedHeadings, PlacedHeading } from '@/components/SectionHeading';
import type { ClientGameAccountStatsSection } from '@/games/catalog';
import {
  groupMatchTeams,
  type MatchSeat,
  type MatchTableResult,
  presentMatchSeat,
  presentTableResult,
} from '@/games/model/MatchResult';
import { TESTIDS } from '@/testids';

import { formatMatchDay, formatMatchTime } from './matchDate';
import { MatchGameCover } from './MatchGameCover';

export interface MatchDetailPlayer extends MatchSeat {
  readonly displayName: string | null;
  readonly avatarUrl: string | null;
  readonly isTarget: boolean;
  readonly isSelf: boolean;
}

export interface MatchDetailData {
  readonly matchId: string;
  readonly roomCode: string;
  readonly completedAt: number;
  readonly practice: boolean;
  readonly players: readonly MatchDetailPlayer[];
}

function bannerTitle(table: MatchTableResult | null): string | null {
  if (table === null) return null;
  return table.kind === 'draw' ? '平局' : `${table.team.label}获胜`;
}

/**
 * One seat of the table, like the room's seat (docs/DESIGN.md「历史对局」): the avatar with its
 * seat number, the viewer's 「我」 and the role's art on its corner, the full name and the role in
 * its side's ink. The player whose history is open is outlined.
 */
function MatchTile({
  section,
  matchId,
  player,
}: {
  readonly section: ClientGameAccountStatsSection;
  readonly matchId: string;
  readonly player: MatchDetailPlayer;
}) {
  const seat = presentMatchSeat(section.result, player);
  const roleName = section.result.role === undefined ? null : seat.headline;
  return (
    <li
      className="match-tile"
      data-target={player.isTarget}
      data-tone={seat.team?.tone ?? 'none'}
      aria-current={player.isTarget || undefined}
      data-testid={TESTIDS.matchHistoryTile(player.seat)}
    >
      <span className="match-tile-art">
        <span className="match-tile-avatar">
          <Avatar userId={`${matchId}:${player.seat}`} avatarUrl={player.avatarUrl} size="fill" />
        </span>
        <span className="match-tile-seat">
          <SeatDot seat={player.seat} />
        </span>
        {player.isSelf && (
          <span className="match-tile-self">
            <Badge tone="self" size="xs">
              我
            </Badge>
          </span>
        )}
        {seat.portrait !== null && (
          <span className="match-tile-role">
            <RolePortrait image={seat.portrait} size="fill" />
          </span>
        )}
      </span>
      <span className="match-tile-name" data-anon={!player.displayName}>
        {player.displayName || '匿名玩家'}
      </span>
      {roleName !== null && <span className="match-tile-role-name">{roleName}</span>}
      {roleName === null &&
        (seat.outcome === null ? [seat.headline, ...seat.facts] : seat.facts).map((fact) => (
          <span key={fact} className="match-tile-fact">
            {fact}
          </span>
        ))}
    </li>
  );
}

function MatchGrid({
  section,
  match,
  players,
}: {
  readonly section: ClientGameAccountStatsSection;
  readonly match: MatchDetailData;
  readonly players: readonly MatchDetailPlayer[];
}) {
  return (
    <ol className="match-grid">
      {players.map((player) => (
        <MatchTile key={player.seat} section={section} matchId={match.matchId} player={player} />
      ))}
    </ol>
  );
}

/**
 * The table of one match (docs/DESIGN.md「历史对局」): a solid banner saying who won (the game and
 * the player count, with each side's head count, when the game records no outcome), then the
 * seats in their side's block, the winners first.
 */
export function MatchDetail({
  section,
  match,
}: {
  readonly section: ClientGameAccountStatsSection;
  readonly match: MatchDetailData;
}) {
  const table = presentTableResult(section.result, match.players);
  const blocks = groupMatchTeams(section.result, match.players, table);
  const title = bannerTitle(table);
  const tone = table === null ? 'none' : table.kind === 'draw' ? 'draw' : table.team.tone;
  return (
    <div className="match-detail" data-testid={TESTIDS.matchHistoryDetail}>
      <div className="match-banner" data-tone={tone}>
        <MatchGameCover
          gameType={section.gameType}
          media={section.media}
          className="match-banner-cover"
        />
        <div className="match-banner-text">
          <PlacedHeading
            className="match-banner-title"
            data-tone={title === null ? 'plain' : undefined}
          >
            {title ?? `${section.displayName} · ${match.players.length} 人局`}
          </PlacedHeading>
          <p className="match-banner-meta">
            <time dateTime={new Date(match.completedAt).toISOString()}>
              {`${formatMatchDay(match.completedAt)} ${formatMatchTime(match.completedAt)}`}
            </time>
            {title !== null && <span>{match.players.length} 人局</span>}
            <span>房间 {match.roomCode}</span>
            {match.practice && <span>练习局</span>}
          </p>
          {table === null && blocks !== null && (
            <ul className="match-banner-camps" aria-label="阵营人数">
              {blocks.map((block) => (
                <li key={block.teamId} className="match-banner-camp" data-tone={block.team.tone}>
                  {`${block.team.label} ${block.players.length}`}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {blocks === null ? (
        <div className="match-block" data-tone="none" role="group" aria-label="参局玩家">
          <MatchGrid
            section={section}
            match={match}
            players={[...match.players].sort((a, b) => a.seat - b.seat)}
          />
        </div>
      ) : (
        <NestedHeadings>
          {blocks.map((block) => (
            <section key={block.teamId} className="match-block" data-tone={block.team.tone}>
              <div className="match-block-head">
                <PlacedHeading className="match-block-title">
                  {block.team.label}
                  <span className="match-block-count">{block.players.length} 人</span>
                </PlacedHeading>
                {block.won && <span className="match-block-won">获胜</span>}
              </div>
              <MatchGrid section={section} match={match} players={block.players} />
            </section>
          ))}
        </NestedHeadings>
      )}
    </div>
  );
}
