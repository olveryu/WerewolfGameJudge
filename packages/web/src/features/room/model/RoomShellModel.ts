/** Complete game-neutral model rendered by RoomShell. */

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';

import type { KeyGroup } from '@/components/keyGroup';
import type { KeySpec } from '@/components/keyPress';
import type { LinkStatus } from '@/platform/realtime/types';

import type { RoomCapabilities } from './RoomCapabilities';
import type { RoomHostManagementModel } from './RoomHostManagement';
import type { RoomPlayerActionModel } from './RoomPlayerActions';
import type { RoomProfileCardModel } from './RoomProfile';
import type { RoomSeatConfirmationModel } from './RoomSeatConfirmation';
import type { RoomSeatDataSource } from './RoomSeatDataSource';
import type { RoomShareModel } from './RoomShare';
import type { RoomViewer } from './RoomViewer';

export interface RoomConnectionViewModel {
  readonly status: LinkStatus;
  /** Durable commands persisted locally and still awaiting a Worker decision. */
  readonly pendingDurableCount: number;
  /** Reconnect now while `status.kind === 'waiting'`. */
  readonly onRetryNow: () => void;
}

export interface RoomHeaderUserAction {
  readonly user: { readonly id: string; readonly avatarUrl?: string | null } | null;
  readonly packCount: number | null;
  readonly onPress: () => void;
}

export interface RoomHeaderModel {
  /** The leave-room key: an open key, or a room submit key when leaving submits a command. */
  readonly back: KeySpec;
  readonly onTitlePress: () => void;
  readonly userAction: RoomHeaderUserAction | null;
}

export interface RoomSeatBoardModel {
  readonly source: RoomSeatDataSource;
  readonly emptySeatAction: 'take' | 'move';
  /**
   * Dimmed for the game's reason or the seat request (`createRoomShellModel`); the board also dims
   * while the room's key group has a command in flight (`RoomSeatBoard`).
   */
  readonly visuallyDisabled: boolean;
  readonly onSeatPress: (seat: number, disabledReason?: string) => void;
  readonly onBotSeatLongPress: ((seat: number) => void) | null;
}

/** The active bot-seat takeover shown by the banner slot; null hides the banner. */
export interface RoomControlledSeatModel {
  readonly seat: number;
  readonly displayName: string;
  readonly onRelease: () => void;
}

export interface RoomInteractionTask {
  readonly scope: string;
  readonly entry: 'seat' | 'result' | 'step' | 'zone' | 'stage';
  readonly zoneIds: readonly string[];
  readonly commands: readonly string[];
  readonly ready: boolean;
  readonly canSelect: boolean;
  readonly canView: boolean;
  readonly isViewCurrent: () => boolean;
  readonly isCurrent: () => boolean;
  readonly begin: () => string | null;
  readonly report: (stage: 'mounted' | 'confirm' | 'guarded' | 'armed') => void;
}

export interface RoomShellModel {
  readonly interactionTasks?: readonly RoomInteractionTask[];
  readonly roomCode: string;
  /**
   * The room's key group (`useReadyRoomSession` `commands`): `RoomShell` provides it to every
   * submit key under it and reads every room key's state from it (`resolveRoomKeyState`).
   */
  readonly commands: KeyGroup;
  /** Which game this room plays; the context a broken model invariant reports under. */
  readonly gameType: GameType;
  /**
   * Who is looking at this shell. The one identity declaration the
   * shell's ownership checks read: host management exists only for
   * `viewer.isHost`; player actions declare their audience against it.
   */
  readonly viewer: RoomViewer;
  /**
   * The game's own phase identifier — its state machine's current status,
   * verbatim (e.g. werewolf 'Ongoing' / 'Day' / 'Ended'). Rendered on the
   * shell header as the `data-phase` anchor: the machine-readable contract
   * for phase waits. The shell never interprets the value, and it must
   * never carry display copy — copy may be redesigned freely, this may not.
   */
  readonly phase: string;
  /**
   * The game's current step inside its phase, verbatim from its state
   * machine (e.g. werewolf's current night step), or null when the game
   * has no step inside the current phase. Rendered on the shell header
   * as the `data-step` anchor alongside `data-phase`: the same
   * machine-readable contract, one level down. The shell never
   * interprets the value, and it must never carry display copy.
   */
  readonly step: string | null;
  /** Authoritative narration status; presentation only, never an interaction gate. */
  readonly isAudioPlaying: boolean;
  readonly capabilities: RoomCapabilities;
  readonly header: RoomHeaderModel;
  readonly connection: RoomConnectionViewModel;
  readonly seats: RoomSeatBoardModel;
  readonly seatConfirmation: RoomSeatConfirmationModel | null;
  readonly profile: RoomProfileCardModel | null;
  readonly share: RoomShareModel;
  readonly playerActions: RoomPlayerActionModel;
  /** Host management surface; always null for non-hosts, null for a host only when the phase offers nothing to manage. */
  readonly hostManagement: RoomHostManagementModel | null;
  readonly controlledSeat: RoomControlledSeatModel | null;
}
