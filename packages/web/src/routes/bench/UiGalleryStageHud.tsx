/**
 * The UI gallery's stage-HUD pages (`/__bench/ui/stage-hud/<game>`): the shared `RoomStageHud` as
 * one game's stage renders it, in that game's own frame and context slot, with or without a
 * controlled bot seat (`?takeover=1`) and with an urgent roster (`?urgent=1`). A real room reads
 * the bot's private view before it shows a takeover, so the gallery is where the visual gate
 * shoots the bar's collapse levels (`data-fit`) at each width. This shell composes no game: each
 * game's page renders its own frame and builds its own HUD model, one game per page
 * (contracts/architecture.contract.test.ts).
 */
import './UiGallery.css';

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router';

import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import { RoomStageHud, type RoomStageHudRenderer } from '@/features/room/components/RoomStageHud';
import type {
  RoomSeatDataSource,
  RoomSeatViewModel,
} from '@/features/room/model/RoomSeatDataSource';
import type { RoomStageHudModel } from '@/features/room/model/RoomStage';
import { TESTIDS } from '@/testids';

/** Seats at the table: six, the longest bar a stage game draws at its common size. */
export const GALLERY_STAGE_SEAT_COUNT = 6;

/** The bot seat a takeover controls (its chip reads 「代 3 号」). */
const GALLERY_CONTROLLED_SEAT = 2;

const noop = () => undefined;

function gallerySeat(seat: number): RoomSeatViewModel {
  const isBot = seat === GALLERY_CONTROLLED_SEAT;
  return {
    seat,
    player: {
      occupant: isBot ? { kind: 'bot', seat } : { kind: 'human', userId: `gallery-${seat}` },
      displayName: isBot ? '机器人' : `玩家${seat + 1}`,
      isAnonymous: false,
    },
    isSelf: seat === 0,
    highlight: 'none',
    secondaryLabel: null,
    showReadyBadge: false,
    statusBadge: null,
    indicators: null,
    isStatusEmphasized: false,
    showLevel: false,
    decorationsEnabled: false,
  };
}

const GALLERY_SEATS: RoomSeatDataSource = {
  count: GALLERY_STAGE_SEAT_COUNT,
  revision: 0,
  getSeat: (index) => {
    if (!Number.isInteger(index) || index < 0 || index >= GALLERY_STAGE_SEAT_COUNT) {
      throw new Error(`[FAIL-FAST] Gallery stage HUD has no seat ${index}`);
    }
    return gallerySeat(index);
  },
};

/** A query flag: absent or 「0」 is off, 「1」 is on; anything else fails fast. */
function readGalleryFlag(value: string | null, name: string): boolean {
  if (value === null || value === '0') return false;
  if (value === '1') return true;
  throw new Error(`[FAIL-FAST] Gallery stage HUD flag ${name}=${value} is not 0 or 1`);
}

/**
 * The page root and the HUD renderer a game's page hands its frame, as RoomShell hands it to a
 * stage (embedded: the game's frame owns the spacing).
 */
export function UiGalleryStageHud({
  gameType,
  hud,
  children,
}: {
  readonly gameType: GameType;
  readonly hud: RoomStageHudModel;
  readonly children: (renderHud: RoomStageHudRenderer) => ReactNode;
}) {
  const [searchParams] = useSearchParams();
  const keys = useKeyGroup('陈列页');
  const takeover = readGalleryFlag(searchParams.get('takeover'), 'takeover');
  const urgent = readGalleryFlag(searchParams.get('urgent'), 'urgent');
  if (hud.roster === null) throw new Error('[FAIL-FAST] Gallery stage HUD needs a roster');
  const shown: RoomStageHudModel = urgent
    ? { ...hud, roster: { ...hud.roster, isUrgent: true } }
    : hud;
  const renderHud: RoomStageHudRenderer = (context = null, tone = 'neutral') => (
    <RoomStageHud
      gameType={gameType}
      hud={shown}
      seats={GALLERY_SEATS}
      canTakeOverBots={{ isAllowed: false, reason: null }}
      controlledSeat={
        takeover ? { seat: GALLERY_CONTROLLED_SEAT, displayName: '机器人', onRelease: noop } : null
      }
      embedded
      context={context}
      tone={tone}
    />
  );
  return (
    <KeyGroupProvider group={keys}>
      <main className="ui-gallery-stage-hud" data-testid={TESTIDS.uiGalleryStageHudRoot}>
        {children(renderHud)}
      </main>
    </KeyGroupProvider>
  );
}
