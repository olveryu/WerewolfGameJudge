/**
 * 工具箱网络视图：公开配置、计数和当前用户本人的状态。不含其他人的
 * 骰盅或手牌、分类剩余数或随机种子。名单公开账号、资料与入座资格。
 *
 * 本人数据「缺席」（观众、工具未启用）用 `null` 或 `spectator` 表示，
 * 与「尚未摇」（空骰盅）严格区分。
 */

import type { BaseGameState } from '../../../platform/protocol/roomSnapshot';
import {
  failDecode,
  finishObject,
  parseArray,
  parseBoolean,
  parseChoice,
  parseInteger,
  parseNonEmptyString,
  parseNullable,
  parseObject,
} from '../../../platform/protocol/runtimeDecoder';
import { parseRoomSeatProfile, type RoomSeatProfile } from '../../../platform/room/roster';
import { isStorableToolboxConfig } from '../domain/config';
import { assertToolboxDiceCup, isSameToolboxIdentityConfig } from './normalize';
import { parseToolboxConfig, parseToolboxDiceCup, parseToolboxIdentityConfig } from './parseState';
import {
  TOOLBOX_GAME_TYPE,
  type ToolboxConfig,
  type ToolboxDiceCup,
  type ToolboxIdentityConfig,
} from './types';

export interface ToolboxIdentityRoundView {
  readonly config: ToolboxIdentityConfig;
  /** 仅公开总剩余张数。 */
  readonly remainingTotal: number;
}

export type ToolboxParticipationView =
  | { readonly kind: 'spectator' }
  | {
      readonly kind: 'participant';
      readonly hand: readonly number[];
    };

export type ToolboxPhaseView =
  | {
      readonly kind: 'preparing';
      readonly seatedCount: number;
      readonly isViewerSeated: boolean;
    }
  | {
      readonly kind: 'active';
      readonly sessionId: string;
      readonly participantCount: number;
      readonly identity: ToolboxIdentityRoundView;
      readonly participation: ToolboxParticipationView;
    };

export interface ToolboxView extends BaseGameState<typeof TOOLBOX_GAME_TYPE> {
  readonly viewerUserId: string;
  readonly isViewerMember: boolean;
  readonly memberCount: number;
  readonly roster: readonly {
    readonly userId: string;
    readonly isSeated: boolean;
    readonly profile: RoomSeatProfile;
  }[];
  readonly config: ToolboxConfig;
  readonly configVersion: number;
  readonly dice: { readonly instanceId: string; readonly cup: ToolboxDiceCup } | null;
  readonly phase: ToolboxPhaseView;
}

function parseNonNegativeInteger(value: unknown, path: string): number {
  const parsed = parseInteger(value, path);
  return parsed >= 0 ? parsed : failDecode(path, 'a non-negative integer');
}

function parseParticipation(value: unknown, path: string): ToolboxParticipationView {
  const raw = parseObject(value, path);
  const kind = parseChoice(raw.kind, `${path}.kind`, ['spectator', 'participant'] as const);
  if (kind === 'spectator') return finishObject(raw, { kind }, path);
  return finishObject(
    raw,
    {
      kind,
      hand: parseArray(raw.hand, `${path}.hand`, parseNonNegativeInteger),
    },
    path,
  );
}

function parseIdentityRoundView(value: unknown, path: string): ToolboxIdentityRoundView {
  const raw = parseObject(value, path);
  return finishObject(
    raw,
    {
      config: parseToolboxIdentityConfig(raw.config, `${path}.config`),
      remainingTotal: parseNonNegativeInteger(raw.remainingTotal, `${path}.remainingTotal`),
    },
    path,
  );
}

function parsePhaseView(value: unknown, path: string, config: ToolboxConfig): ToolboxPhaseView {
  const raw = parseObject(value, path);
  const kind = parseChoice(raw.kind, `${path}.kind`, ['preparing', 'active'] as const);
  if (kind === 'preparing') {
    return finishObject(
      raw,
      {
        kind,
        seatedCount: parseNonNegativeInteger(raw.seatedCount, `${path}.seatedCount`),
        isViewerSeated: parseBoolean(raw.isViewerSeated, `${path}.isViewerSeated`),
      },
      path,
    );
  }
  const phase = finishObject(
    raw,
    {
      kind,
      sessionId: parseNonEmptyString(raw.sessionId, `${path}.sessionId`),
      participantCount: parseNonNegativeInteger(raw.participantCount, `${path}.participantCount`),
      identity: parseIdentityRoundView(raw.identity, `${path}.identity`),
      participation: parseParticipation(raw.participation, `${path}.participation`),
    },
    path,
  );
  if (phase.participantCount === 0) failDecode(`${path}.participantCount`, 'positive');
  if (!config.tools.includes('identity')) failDecode(`${path}.identity`, 'identity enabled');
  return phase;
}

function parseRosterMember(value: unknown, path: string) {
  const raw = parseObject(value, path);
  return finishObject(
    raw,
    {
      userId: parseNonEmptyString(raw.userId, `${path}.userId`),
      isSeated: parseBoolean(raw.isSeated, `${path}.isSeated`),
      profile: parseRoomSeatProfile(raw.profile, `${path}.profile`),
    },
    path,
  );
}

function parseOwnDice(value: unknown, path: string) {
  const raw = parseObject(value, path);
  const dice = finishObject(
    raw,
    {
      instanceId: parseNonEmptyString(raw.instanceId, `${path}.instanceId`),
      cup: parseToolboxDiceCup(raw.cup, `${path}.cup`),
    },
    path,
  );
  assertToolboxDiceCup(dice.cup, path);
  return dice;
}

/** 严格解码按用户投影后的视图。 */
export function parseToolboxView(value: unknown): ToolboxView {
  const raw = parseObject(value, 'view');
  const config = parseToolboxConfig(raw.config, 'view.config');
  if (!isStorableToolboxConfig(config)) failDecode('view.config', 'a valid toolbox configuration');
  const view = finishObject(
    raw,
    {
      gameType: parseChoice(raw.gameType, 'view.gameType', [TOOLBOX_GAME_TYPE] as const),
      roomCode: parseNonEmptyString(raw.roomCode, 'view.roomCode'),
      hostUserId: parseNonEmptyString(raw.hostUserId, 'view.hostUserId'),
      viewerUserId: parseNonEmptyString(raw.viewerUserId, 'view.viewerUserId'),
      isViewerMember: parseBoolean(raw.isViewerMember, 'view.isViewerMember'),
      memberCount: parseNonNegativeInteger(raw.memberCount, 'view.memberCount'),
      roster: parseArray(raw.roster, 'view.roster', parseRosterMember),
      config,
      configVersion: parseNonNegativeInteger(raw.configVersion, 'view.configVersion'),
      dice: parseNullable(raw.dice, 'view.dice', parseOwnDice),
      phase: parsePhaseView(raw.phase, 'view.phase', config),
    },
    'view',
  );
  const ids = view.roster.map((member) => member.userId);
  if (new Set(ids).size !== ids.length) failDecode('view.roster', 'unique users');
  if (view.memberCount > ids.length) failDecode('view.memberCount', 'no more than roster size');
  if (view.isViewerMember && !ids.includes(view.viewerUserId))
    failDecode('view.roster', 'contains the viewer');
  if ((view.dice !== null) !== (view.isViewerMember && config.tools.includes('dice')))
    failDecode('view.dice', 'present for a member when dice are enabled');
  const seatedCount = view.roster.filter((member) => member.isSeated).length;
  const viewerSeated = view.roster.some(
    (member) => member.userId === view.viewerUserId && member.isSeated,
  );
  if (view.phase.kind === 'preparing') {
    if (view.phase.seatedCount !== seatedCount || view.phase.isViewerSeated !== viewerSeated)
      failDecode('view.phase', 'consistent with the roster');
  } else {
    if (
      view.phase.participantCount !== seatedCount ||
      (view.phase.participation.kind === 'participant') !== viewerSeated
    )
      failDecode('view.phase', 'consistent with the roster');
    if (!isSameToolboxIdentityConfig(view.phase.identity.config, config.identity))
      failDecode('view.phase.identity.config', 'the active configuration');
    if (view.phase.participation.kind === 'participant') {
      const { hand } = view.phase.participation;
      if (
        hand.length !== config.identity.cardsPerPlayer ||
        hand.some((index) => index >= config.identity.identities.length)
      )
        failDecode('view.phase.participation.hand', 'a complete valid hand');
    }
  }
  return view;
}
