/** Local card visibility and command orchestration; the server decides eliminations and winners. */
import {
  getUndercoverWordCard,
  type UndercoverPublicCommand,
  type UndercoverState,
  type UndercoverWordCard,
} from '@game-judge/game-engine/games/undercover/public';
import { useEffect, useState } from 'react';

import { toast } from '@/components/AppToaster';
import type { KeyGroup } from '@/components/keyGroup';
import type { KeySpec, SubmitKey } from '@/components/keyPress';
import type { RevealEntrance } from '@/features/room/components/identityReveal/IdentityRevealDialog';
import type { ReadyRoomSession } from '@/features/room/controllers/useReadyRoomSession';
import { ROLE_VIEWED_ACTION_KEY } from '@/features/room/controllers/useRoleViewing';
import { usePickerLifetime } from '@/features/room/hooks/usePickerLifetime';
import { useSeatPicking } from '@/features/room/hooks/useSeatPicking';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';

async function requestUndercoverRestart(
  state: UndercoverState,
  submit: ReadyRoomSession<UndercoverState, UndercoverPublicCommand>['submit'],
  closeCard: () => void,
  clearSelection: () => void,
  actionKey: string,
) {
  if (state.phase === 'lobby') throw new Error('Restart requires an existing Undercover round');
  const roundId =
    state.phase === 'preparing' || state.phase === 'preparationFailed'
      ? state.pendingRound.roundId
      : state.round.roundId;
  closeCard();
  if (
    await submit(
      '重新开始',
      {
        type: 'undercover.game.restart',
        roundId,
        wasEnded: state.phase === 'ended',
      },
      { actionKey },
    )
  )
    clearSelection();
}

/**
 * 卧底回合控制的显式契约（P-2b）：词卡可见性、揭晓选择与回合命令的唯一出口，
 * 由 useUndercoverRoomState 的接口以 controls 字段引用。
 */
export interface UndercoverRoundControls {
  readonly controlledSeat: number | null;
  /**
   * 当前可见词卡；不可见或无权查看时为 null。打开时取下的那一张，打开期间引用不变
   * （开牌的退场按引用持有内容）。
   */
  readonly card: UndercoverWordCard | null;
  /**
   * 开牌入场：打开时按服务端 confirmedSeats 定下（该座位尚未确认为 first，否则 review），
   * 关卡后保留到下次打开，退场期间不变。
   */
  readonly entrance: RevealEntrance;
  readonly canViewCard: boolean;
  /** 身份查看协议：viewing 阶段且本座位未在服务端确认时，词卡需要确认动作。 */
  readonly shouldConfirm: boolean;
  readonly openCard: () => void;
  readonly closeCard: () => void;
  /**
   * 「知道了」 on the word card: while the seat's view is still to be confirmed (`shouldConfirm`),
   * the room submit key that confirms it (the card closes on its committed success); otherwise an
   * open key that closes the card.
   */
  readonly acknowledgeKey: KeySpec;
  readonly markAllBotsViewed: (actionKey: string) => Promise<unknown>;
  readonly begin: (actionKey: string) => Promise<unknown>;
  readonly isSelecting: boolean;
  readonly selectedSeat: number | null;
  readonly openingKey: string;
  /** 揭晓并出局（房间命令，`commandSubmitKey`）：自己的命令在途时忙，别的命令在途时等待。 */
  readonly revealKey: SubmitKey;
  readonly selectSeat: (seat: number) => void;
  readonly cancelRevelation: () => void;
  readonly start: (actionKey: string) => Promise<unknown>;
  readonly retry: (actionKey: string) => Promise<unknown>;
  readonly restart: (actionKey: string) => Promise<void>;
  readonly allowRepeated: (actionKey: string) => Promise<unknown>;
}

export interface UndercoverRoundControlsInput {
  readonly selectionTask: { readonly scope: string; readonly canSelect: boolean } | undefined;
  readonly state: UndercoverState;
  readonly userId: string;
  readonly controlledSeat: number | null;
  /** The ready session's single-flight submit (useReadyRoomSession). */
  readonly submit: ReadyRoomSession<UndercoverState, UndercoverPublicCommand>['submit'];
  readonly commands: KeyGroup;
}

/** 揭晓并出局提交时带的 actionKey（commandSubmitKey）。 */
const UNDERCOVER_REVEAL_ACTION_KEY = 'undercover-reveal';

export function useUndercoverRoundControls({
  state,
  userId,
  controlledSeat,
  selectionTask,
  submit,
  commands,
}: UndercoverRoundControlsInput): UndercoverRoundControls {
  const [visible, setVisible] = useState<{
    readonly key: string;
    readonly card: UndercoverWordCard;
  } | null>(null);
  const [entrance, setEntrance] = useState<RevealEntrance>('review');
  // The dealt round; a word card exists only while there is one.
  const round = state.phase === 'viewing' || state.phase === 'ongoing' ? state.round : null;
  const card = getUndercoverWordCard(state, userId, controlledSeat);
  const cardKey =
    card === null || round === null
      ? null
      : `${round.roundId}:${userId}:${card.seat}:${state.hostUserId}`;
  const { isCurrentPicker: isCurrentCard } = usePickerLifetime(cardKey);
  const { isCurrentPicker: isVisibleCard } = usePickerLifetime(visible?.key ?? null);
  // 出局是房主在对局中必须做的事：座位直接可点，不需要先进入选人。选中的座位经共享
  // 点选机制持有（replace 模式，按局次和揭晓序号换锚清空）。
  const isSelecting = selectionTask !== undefined && state.phase === 'ongoing';
  const selectionRoundId = selectionTask?.scope;
  // 资格 = 尚未揭晓的座位（与原 selectSeat 的静默守卫同集）：已揭晓座位
  // 的点按被机制吞掉（swallow），不落回默认座位行为。
  const picking = useSeatPicking({
    // main's behaviour, kept: a room command in flight ends picking, so the pick is dropped
    // (DESIGN.md 按键, registered reader of the room's work outside a key).
    active: isSelecting && !commands.holds('any') && selectionTask.canSelect,
    mode: 'replace',
    eligibleSeats:
      state.phase === 'ongoing'
        ? Array.from({ length: state.config.numberOfPlayers }, (_, seat) => seat).filter(
            (seat) => !state.round.revelations.some((entry) => entry.seat === seat),
          )
        : [],
    ineligibleTap: 'swallow',
    anchorKey: selectionRoundId,
    storage: { kind: 'local' },
  });
  const pickedSeat = picking.selection[0] ?? null;
  const selectedSeat =
    isSelecting &&
    pickedSeat !== null &&
    !state.round.revelations.some((entry) => entry.seat === pickedSeat)
      ? pickedSeat
      : null;
  const { openingKey, isCurrentPicker } = usePickerLifetime(
    selectedSeat === null ? null : JSON.stringify([selectionRoundId, selectedSeat]),
  );
  const exitSelection = () => {
    if (isCurrentPicker()) picking.reset();
  };
  const closeCard = () => setVisible((shown) => (shown === visible ? null : shown));
  // A new card identity (round, viewer, seat or host) hides the open card.
  const [renderedCardKey, setRenderedCardKey] = useState(cardKey);
  if (renderedCardKey !== cardKey) {
    setRenderedCardKey(cardKey);
    setVisible(null);
  }
  // Hiding the page hides the word, so a backgrounded tab never shows it to onlookers.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') setVisible(null);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  const roundId =
    state.phase === 'preparing' || state.phase === 'preparationFailed'
      ? state.pendingRound.roundId
      : state.round?.roundId;
  const shouldConfirm =
    card !== null && state.phase === 'viewing' && !state.round.confirmedSeats.includes(card.seat);
  const acknowledgeKey: KeySpec = shouldConfirm
    ? {
        submit: commandSubmitKey(ROLE_VIEWED_ACTION_KEY, '确认词卡', async (actionKey) => {
          if (!isVisibleCard()) return;
          if (state.phase !== 'viewing' || card === null)
            throw new Error('[FAIL-FAST] Card confirmation requires a viewing participant');
          const confirmed = await submit(
            '确认词卡',
            { type: 'undercover.role.viewed', roundId: state.round.roundId },
            { controlledSeat, actionKey, durable: true },
          );
          // Closes the confirmed card only: a card that changed while the confirmation ran is
          // the newer one in state, and stays open (the updater decides, against current state).
          if (confirmed) closeCard();
        }),
      }
    : { onClick: closeCard };
  // Drawn only while a live seat is picked (the zone's question); its key starts the command.
  const revealKey = commandSubmitKey(UNDERCOVER_REVEAL_ACTION_KEY, '揭晓并出局', (actionKey) => {
    if (!isCurrentPicker()) return Promise.resolve(false);
    if (state.phase !== 'ongoing' || selectedSeat === null)
      throw new Error('Reveal requires a selected live seat');
    return submit(
      '揭晓并出局',
      {
        type: 'undercover.round.reveal',
        roundId: state.round.roundId,
        revelationIndex: state.round.revelations.length,
        seat: selectedSeat,
      },
      { actionKey },
    ).then((success) => {
      if (success) exitSelection();
    });
  });
  const allowRepeated = (actionKey: string) => {
    if (state.phase !== 'preparationFailed' || state.failureCode !== 'inventoryExhausted')
      throw new Error('Allowing repeated words requires exhausted inventory');
    return submit(
      '允许重复词对',
      { type: 'undercover.round.allowRepeated', roundId: state.pendingRound.roundId },
      { actionKey },
    );
  };
  return {
    controlledSeat,
    card: visible !== null && visible.key === cardKey ? visible.card : null,
    entrance,
    canViewCard: card !== null,
    shouldConfirm,
    openCard: () => {
      if (cardKey === null || card === null || round === null) {
        throw new Error('No permitted Undercover word card');
      }
      // The word-card action declared its question and the viewer agreed; a card that changed
      // while the question was open is not the one they agreed to see.
      if (!isCurrentCard()) {
        toast.error('词卡已变化，请重新查看。');
        return;
      }
      setEntrance(round.confirmedSeats.includes(card.seat) ? 'review' : 'first');
      setVisible({ key: cardKey, card });
    },
    closeCard,
    acknowledgeKey,
    markAllBotsViewed: (actionKey: string) => {
      if (state.phase !== 'viewing') throw new Error('Bot confirmation requires viewing phase');
      return submit(
        '标记机器人已查看',
        {
          type: 'undercover.bots.markAllBotsViewed',
          roundId: state.round.roundId,
        },
        { actionKey },
      );
    },
    begin: (actionKey: string) => {
      if (state.phase !== 'viewing') throw new Error('Begin requires the viewing phase');
      return submit(
        '开始游戏',
        { type: 'undercover.game.begin', roundId: state.round.roundId },
        { actionKey },
      );
    },
    isSelecting,
    selectedSeat,
    openingKey: String(openingKey),
    revealKey,
    selectSeat: (seat: number) => {
      // 守卫已编码进机制：active（选人中且未提交中）+ 资格集（未揭晓）。
      picking.handleSeatTap(seat);
    },
    cancelRevelation: () => {
      // Its key (the zone question's cancel) waits while any command runs.
      if (isSelecting) exitSelection();
    },
    start: (actionKey: string) => {
      return submit(
        '分配角色',
        { type: 'undercover.roles.assign', shouldAllowRepeated: false },
        { actionKey },
      );
    },
    retry: (actionKey: string) => {
      if (roundId === undefined) throw new Error('Retry requires a pending round');
      return submit('重新准备', { type: 'undercover.round.retry', roundId }, { actionKey });
    },
    restart: (actionKey: string) =>
      requestUndercoverRestart(state, submit, closeCard, exitSelection, actionKey),
    allowRepeated,
  };
}
