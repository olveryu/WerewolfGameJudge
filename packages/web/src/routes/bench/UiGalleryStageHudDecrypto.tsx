/**
 * Decrypto's stage-HUD gallery page (`/__bench/ui/stage-hud/decrypto`, UiGalleryStageHud): round
 * 8 of a six-seat game, both teams at one interception and one miscommunication, the viewer blue.
 */
import { DecryptoBattle } from '@/games/decrypto/room/DecryptoHudTeams';
import { DecryptoStageShell } from '@/games/decrypto/room/DecryptoStage';
import { buildDecryptoStageHud } from '@/games/decrypto/room/decryptoStageHud';

import { GALLERY_STAGE_SEAT_COUNT, UiGalleryStageHud } from './UiGalleryStageHud';

const ROUND = 8;
const ASSIGNMENTS = {
  0: 'blue',
  1: 'purple',
  2: 'blue',
  3: 'purple',
  4: 'blue',
  5: 'purple',
} as const;
const COUNTS = {
  round: ROUND,
  interceptions: { blue: 1, purple: 1 },
  miscommunications: { blue: 1, purple: 1 },
} as const;

export function UiGalleryStageHudDecrypto() {
  return (
    <UiGalleryStageHud
      gameType="decrypto"
      hud={buildDecryptoStageHud(
        { round: ROUND, assignments: ASSIGNMENTS },
        GALLERY_STAGE_SEAT_COUNT,
      )}
    >
      {(renderHud) => (
        <DecryptoStageShell
          hud={renderHud(<DecryptoBattle game={COUNTS} myTeam="blue" onRecords={null} />)}
        />
      )}
    </UiGalleryStageHud>
  );
}
