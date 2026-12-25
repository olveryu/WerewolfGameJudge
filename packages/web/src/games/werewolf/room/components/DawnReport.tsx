import './DawnReport.css';

import type { WerewolfView } from '@game-judge/game-engine/games/werewolf/public';
import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';
import { isBotOccupant } from '@game-judge/game-engine/platform/room/seating/roster';

import morning from '@/assets/journal/sunset.webp';
import { InkWash } from '@/components/InkWash';
import { PublicSeatFace } from '@/features/room/components/PublicSeatFace';

/** Snapshot the announced seats at the time the host opens the report. */
export function buildDawnReport(state: Pick<WerewolfView, 'roster'>, deaths: readonly number[]) {
  return (
    <div className="dawn-report">
      <div className="dawn-report-heading">
        <InkWash src={morning} className="dawn-report-scene" />
        <small>第一夜</small>
        <strong>{deaths.length === 0 ? '昨夜平安夜' : `昨夜死亡 ${deaths.length} 人`}</strong>
      </div>
      {deaths.map((seat) => {
        const occupant = state.roster[seat];
        if (!occupant) throw new Error(`[FAIL-FAST] Announced seat ${seat} missing from roster`);
        const bot = isBotOccupant(occupant);
        const player = bot
          ? { occupant: { kind: 'bot' as const, seat } }
          : {
              occupant: { kind: 'human' as const, userId: occupant.userId },
              avatarUrl: occupant.profile.avatarUrl,
            };
        return (
          <div className="dawn-report-seat" key={seat}>
            <span className="dawn-report-face" aria-hidden>
              <PublicSeatFace player={player} />
            </span>
            <span className="dawn-report-number">{formatSeat(seat)}</span>
            <bdi>{bot ? '机器人' : occupant.profile.displayName}</bdi>
          </div>
        );
      })}
    </div>
  );
}
