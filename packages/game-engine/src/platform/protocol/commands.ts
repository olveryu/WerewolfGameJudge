/** Canonical commands shared by every seated room game. */

/** Public diagnostic vocabulary. Never expose a game's private action names. */
export const ROOM_COMMAND_KINDS = [
  'seat.take',
  'seat.leave',
  'seat.clear',
  'seat.kick',
  'seat.fillBots',
  'profile.update',
  'roles.assign',
  'role.viewed',
  'game.begin',
  'game.restart',
  'audio.ack',
  'step.submit',
  'other',
] as const;

export type RoomSeatCommand<TProfile> =
  | {
      readonly type: 'room.seat.take';
      readonly seat: number;
      readonly profile: TProfile;
    }
  | { readonly type: 'room.seat.leave' }
  | { readonly type: 'room.seat.kick'; readonly seat: number }
  | { readonly type: 'room.seat.clear' }
  | { readonly type: 'room.seat.fillBots' };

/** The seat vocabulary of a game without bots: every seat command except fill-bots. */
export type RoomHumanSeatCommand<TProfile> = Exclude<
  RoomSeatCommand<TProfile>,
  { readonly type: 'room.seat.fillBots' }
>;

export interface RoomProfileUpdateCommand<TProfileUpdate> {
  readonly type: 'room.profile.update';
  readonly profile: TProfileUpdate;
}
