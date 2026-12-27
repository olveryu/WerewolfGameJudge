/**
 * Public round progress and team marks. The spoken labels include the limit and viewer's team.
 */

import {
  DECRYPTO_MARK_LIMIT,
  DECRYPTO_MAX_ROUNDS,
  DECRYPTO_TEAMS,
  type DecryptoGame,
  type DecryptoTeam,
} from '@game-judge/game-engine/games/decrypto/public';
import { useState } from 'react';

import { Button } from '@/components/Button';
import { InfoSheet } from '@/components/InfoSheet';
import { InkIcon } from '@/components/InkIcon';
import { Pressable } from '@/components/Pressable';

import { DECRYPTO_TEAM_NAMES } from '../model/decryptoTask';

export function DecryptoMeter({
  kind,
  count,
  marks = false,
}: {
  readonly kind: 'intercept' | 'miscommunication';
  readonly count: number;
  readonly marks?: boolean;
}) {
  if (count < 0 || count > DECRYPTO_MARK_LIMIT)
    throw new Error(`[FAIL-FAST] Decrypto ${kind} count ${count} outside 0–${DECRYPTO_MARK_LIMIT}`);
  return (
    <span className="decrypto-meter" data-kind={kind} aria-hidden>
      {marks
        ? Array.from({ length: DECRYPTO_MARK_LIMIT }, (_, index) => (
            <span key={index} data-filled={index < count || undefined} />
          ))
        : `${kind === 'intercept' ? '拦截' : '误解'} ${count}`}
    </span>
  );
}

/** What the team counts read: each team's interceptions and miscommunications. */
export type DecryptoTeamCounts = Pick<DecryptoGame, 'interceptions' | 'miscommunications'>;

/** 「蓝队（我方），拦截 1/2，误解 0/2」 */
export function decryptoTeamCountsLabel(
  game: DecryptoTeamCounts,
  team: DecryptoTeam,
  myTeam: DecryptoTeam | null,
): string {
  return (
    `${DECRYPTO_TEAM_NAMES[team]}${team === myTeam ? '（我方）' : ''}，` +
    `拦截 ${game.interceptions[team]}/${DECRYPTO_MARK_LIMIT}，` +
    `误解 ${game.miscommunications[team]}/${DECRYPTO_MARK_LIMIT}`
  );
}

export function DecryptoHudTeams({
  game,
  myTeam,
}: {
  readonly game: DecryptoTeamCounts;
  readonly myTeam: DecryptoTeam | null;
}) {
  return (
    <div className="decrypto-hud-teams">
      <span className="decrypto-mark-labels">
        <span>
          拦截<small>猜中对方密码</small>
        </span>
        <span>
          误解<small>猜错本队密码</small>
        </span>
      </span>
      {DECRYPTO_TEAMS.map((team) => (
        <span
          key={team}
          className="decrypto-hud-team"
          data-team={team}
          data-mine={team === myTeam || undefined}
          role="group"
          aria-label={decryptoTeamCountsLabel(game, team, myTeam)}
        >
          <span className="decrypto-hud-team-name" aria-hidden>
            {DECRYPTO_TEAM_NAMES[team]}
          </span>
          <DecryptoMeter marks kind="intercept" count={game.interceptions[team]} />
          <DecryptoMeter marks kind="miscommunication" count={game.miscommunications[team]} />
        </span>
      ))}
    </div>
  );
}

/** Round progress and the shared glance sheet, without mounting a second task surface. */
export function DecryptoBattle({
  game,
  myTeam,
  onRecords,
}: {
  readonly game: DecryptoTeamCounts & Pick<DecryptoGame, 'round'>;
  readonly myTeam: DecryptoTeam | null;
  readonly onRecords: (() => void) | null;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="decrypto-battle">
      <span className="decrypto-round-marks" aria-hidden>
        {Array.from({ length: DECRYPTO_MAX_ROUNDS }, (_, index) => (
          <span key={index} data-filled={index < game.round || undefined} />
        ))}
      </span>
      <Pressable aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span className="decrypto-battle-key" data-open={open || undefined}>
          战况 <InkIcon name={open ? 'up' : 'down'} />
        </span>
      </Pressable>
      <InfoSheet
        open={open}
        title="两队战况"
        header={{
          description: null,
          actions: <span>第 {game.round} 轮</span>,
          closeLabel: '关闭战况',
        }}
        onClose={() => setOpen(false)}
      >
        <DecryptoHudTeams game={game} myTeam={myTeam} />
        {onRecords && (
          <Button
            variant="text"
            aria-haspopup="dialog"
            onClick={() => {
              setOpen(false);
              onRecords();
            }}
          >
            查看每轮记录 <InkIcon name="next" />
          </Button>
        )}
      </InfoSheet>
    </div>
  );
}
