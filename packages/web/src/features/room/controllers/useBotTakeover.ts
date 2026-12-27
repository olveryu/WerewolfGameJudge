/**
 * useBotTakeover — the one bot-takeover assembly every game room runs.
 *
 * Fixed internal order: local control state (`useRoomBotControl`) →
 * lifecycle guard (`useBotTakeoverGuard`: release when no longer host or
 * the seat is no longer a bot) → effective seat (`resolveEffectiveSeat`)
 * → capability (`createBotTakeoverCapability`). Games supply only the identity (`viewer`),
 * their engine's bot-seat predicate and a name for fail-fast messages;
 * the menu selects only seats offered by the current surface.
 *
 * Bot takeover is not identity: `controlledSeat` only widens the seat the
 * viewer acts as (`effectiveSeat`). `isDelegating` is true while a bot
 * seat is under control, for UI that labels delegated actions.
 */

import { createBotTakeoverCapability, type RoomCapability } from '../model/RoomCapabilities';
import { resolveEffectiveSeat, type RoomViewer } from '../model/RoomViewer';
import { useBotTakeoverGuard } from './useBotTakeoverGuard';
import { useRoomBotControl } from './useRoomBotControl';

export interface BotTakeoverOptions {
  readonly viewer: RoomViewer;
  /** This game's bot-seat predicate against the current authoritative state. */
  readonly isBotSeat: (seat: number) => boolean;
  /** Game name for fail-fast messages. */
  readonly gameName: string;
}

export interface BotTakeover {
  /** The bot seat under control, null when acting as oneself. */
  readonly controlledSeat: number | null;
  /** The seat the viewer currently acts as: the controlled bot seat or the own seat. */
  readonly effectiveSeat: number | null;
  /** True while a bot seat is under control. */
  readonly isDelegating: boolean;
  readonly takeOver: (seat: number) => void;
  readonly release: () => void;
  /** The takeover permission with the shared denial copy. */
  readonly capability: RoomCapability<readonly [seat: number]>;
}

export function useBotTakeover({ viewer, isBotSeat, gameName }: BotTakeoverOptions): BotTakeover {
  const { controlledSeat: heldSeat, takeOver: select, release } = useRoomBotControl();
  const canControlBots = viewer.isHost;
  const seatStillBot = heldSeat === null || isBotSeat(heldSeat);
  useBotTakeoverGuard({ controlledSeat: heldSeat, canControlBots, seatStillBot, release });
  // The guard releases after the commit; the render that already lost the seat (its bot was
  // removed, the host changed) must not act or draw as it.
  const controlledSeat = canControlBots && seatStillBot ? heldSeat : null;
  const effectiveSeat = resolveEffectiveSeat(viewer, controlledSeat);
  function takeOver(seat: number) {
    if (!canControlBots) throw new Error(`[FAIL-FAST] ${gameName} bot takeover not allowed`);
    if (!isBotSeat(seat))
      throw new Error(`[FAIL-FAST] ${gameName} bot takeover received non-bot seat ${seat}`);
    select(seat);
  }
  const capability = createBotTakeoverCapability(canControlBots, takeOver);
  return {
    controlledSeat,
    effectiveSeat,
    isDelegating: controlledSeat !== null,
    takeOver,
    release,
    capability,
  };
}
