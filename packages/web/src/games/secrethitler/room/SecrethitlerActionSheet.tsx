import type {
  SecrethitlerCommand,
  SecrethitlerVote,
} from '@game-judge/game-engine/games/secrethitler/public';
import { SECRETHITLER_POLICY_PEEK_COUNT } from '@game-judge/game-engine/games/secrethitler/public';
import type { ReactNode } from 'react';

import { ActionArt } from '@/components/ActionArt';
import { Button } from '@/components/Button';
import { ChoiceCard } from '@/components/ChoiceCard';
import { ChoiceDialogBody } from '@/components/ChoiceDialogBody';
import { type DecisionActions, DecisionDialog } from '@/components/DecisionDialog';
import type { SubmitKey } from '@/components/keyPress';
import { ReadingRows } from '@/components/ReadingRows';
import { RoomPlayerPickSheet } from '@/features/room/components/RoomPlayerPickList';
import { SettlementTime } from '@/features/room/components/StageSettleCountdown';
import { confirmAction } from '@/features/room/confirm';
import { usePickerLifetime } from '@/features/room/hooks/usePickerLifetime';
import { useStageDeadline } from '@/features/room/hooks/useStageDeadline';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { TESTIDS } from '@/testids';
import { formatChineseCount } from '@/utils/formatChineseNumeral';

import {
  secrethitlerPolicyFascistImage,
  secrethitlerPolicyLiberalImage,
} from '../assets/secrethitlerPolicyImages';
import {
  secrethitlerVoteNoImage,
  secrethitlerVoteYesImage,
} from '../assets/secrethitlerVoteImages';
import { VETO_OUTCOMES } from '../policyPlan';
import type { SecrethitlerRoomScreenState } from './hooks/useSecrethitlerRoomState';
import { SECRETHITLER_ACTION_KEYS, secrethitlerActionScope } from './secrethitlerActionKeys';
import { secrethitlerInstruction } from './secrethitlerPresentation';

/**
 * Private action surface for the current government or presidential power. Controlled by the
 * caller, which hands in the room state it showed while the surface plays its exit.
 */
export function SecrethitlerActionSheet({
  open,
  onExitComplete,
  screen,
}: {
  readonly open: boolean;
  readonly onExitComplete?: () => void;
  readonly screen: Pick<
    SecrethitlerRoomScreenState,
    'viewModel' | 'state' | 'submit' | 'controlledSeat' | 'closeAction'
  >;
}) {
  const view = screen.viewModel;
  const { remainingSeconds } = useStageDeadline({
    deadlineAt: screen.state.phase.kind === 'voting' ? screen.state.phase.deadlineAt : null,
    refreshIntervalMs: 100,
  });
  const { actionId } = screen.state;
  const { openingKey, isCurrentPicker } = usePickerLifetime(
    open ? secrethitlerActionScope(screen.state, view?.mySeat ?? null) : null,
  );
  if (view === null) return null;
  if (screen.state.phase.kind === 'night') return null;
  const instruction = secrethitlerInstruction(screen.state, view);
  if (instruction.action === null) return null;
  if (screen.state.phase.kind === 'election') {
    const phase = screen.state.phase;
    const isFinal = phase.preselectedChancellorSeat !== null;
    return (
      <RoomPlayerPickSheet
        key={openingKey}
        open={open}
        onExitComplete={onExitComplete}
        title={isFinal ? '最终提名' : '预选总理'}
        hint={isFinal ? '确认后进入投票，无法再更改。' : '确认后预选将公开，最终提名仍可更改。'}
        mode={{ kind: 'exact', size: 1 }}
        initialSelection={
          phase.preselectedChancellorSeat === null ? [] : [phase.preselectedChancellorSeat]
        }
        players={view.seats.map(({ seat, displayName }) => ({
          seat,
          displayName,
          isSelf: seat === screen.state.model.mySeat,
          tag: seat === phase.presidentSeat ? '总统' : null,
          isPreselected: isFinal && seat === phase.preselectedChancellorSeat,
          disabledReason: view.eligibleChancellorSeats.includes(seat)
            ? null
            : !view.livingSeats.includes(seat)
              ? '已出局'
              : seat === phase.presidentSeat
                ? '总统不能提名自己'
                : '任期限制',
        }))}
        confirmLabel={isFinal ? '确认提交' : '确认预选'}
        confirmKey={(seats) =>
          commandSubmitKey(
            SECRETHITLER_ACTION_KEYS.nominate,
            isFinal ? '提名总理' : '预选总理',
            async (actionKey) => {
              if (!isCurrentPicker()) return;
              const chancellorSeatId = seats[0];
              if (chancellorSeatId === undefined) throw new Error('Missing selected chancellor');
              const success = await screen.submit(
                isFinal ? '提名总理' : '预选总理',
                {
                  actionId,
                  type: isFinal
                    ? 'secrethitler.government.nominate'
                    : 'secrethitler.government.preselect',
                  chancellorSeatId,
                },
                { controlledSeat: screen.controlledSeat, actionKey },
              );
              if (success && isCurrentPicker()) screen.closeAction();
            },
          )
        }
        onClose={screen.closeAction}
        testIds={{
          modal: TESTIDS.secrethitlerNominationModal,
          count: TESTIDS.secrethitlerNominationCount,
          row: TESTIDS.secrethitlerNominationRow,
          cancel: TESTIDS.secrethitlerNominationCancel,
          confirm: TESTIDS.secrethitlerNominationConfirm,
        }}
      />
    );
  }
  const mustResolveHand =
    screen.state.phase.kind === 'legislativePresident' ||
    screen.state.phase.kind === 'legislativeChancellor';
  const mustAcknowledgeInformation =
    screen.state.phase.kind === 'executive' && screen.state.phase.power === 'policyPeek';
  const requireConfirmation = mustResolveHand || mustAcknowledgeInformation;
  /** A room submit key: busy while its own command runs, held while another one does. */
  const commandKey = (key: string, label: string, command: SecrethitlerCommand): SubmitKey =>
    commandSubmitKey(key, label, async (actionKey) => {
      if (!isCurrentPicker()) return;
      if (
        (await screen.submit(label, command, {
          controlledSeat: screen.controlledSeat,
          actionKey,
        })) &&
        isCurrentPicker()
      )
        screen.closeAction();
    });
  /** A submit key whose press asks first; the confirmation's 确定 sends the command. */
  const confirmedKey = (key: string, label: string, command: SecrethitlerCommand): SubmitKey => ({
    ...commandKey(key, label, command),
    ask: (run) => confirmAction({ label, onConfirm: run }),
  });
  /** What the card says, then the cards the user answers with; both are the dialog's body. */
  let content: ReactNode = null;
  let answer: ReactNode = null;
  /** The keys row: 关闭 where the dialog may be left, the one acknowledgement where it may not. */
  let actions: DecisionActions = requireConfirmation
    ? { kind: 'auto', reason: 'The hand is answered with its cards; the dialog closes on it.' }
    : {
        kind: 'keys',
        keys: {
          kind: 'dismiss',
          size: 'lg',
          dismiss: { label: '关闭', onPress: screen.closeAction },
        },
      };
  switch (screen.state.phase.kind) {
    case 'voting': {
      const voteKey = (vote: SecrethitlerVote) =>
        commandKey(SECRETHITLER_ACTION_KEYS.vote(vote), vote === 'ja' ? '赞成' : '反对', {
          actionId,
          type: 'secrethitler.government.castVote',
          vote,
        });
      const yes = voteKey('ja');
      const no = voteKey('nein');
      const expired = remainingSeconds === 0;
      content = (
        <>
          {remainingSeconds !== null && <SettlementTime seconds={remainingSeconds} verb="揭晓" />}
          <p>
            <ActionArt name="ballot" /> 当前选择：
            <strong className="ink-focus">
              {view.myVote === null ? '尚未投票' : view.myVote === 'ja' ? '赞成' : '反对'}
            </strong>
            。揭晓前可修改。
          </p>
        </>
      );
      answer = (
        <div className="choice-row">
          <ChoiceCard
            label="赞成"
            imageSrc={secrethitlerVoteYesImage}
            isSelected={view.myVote === 'ja'}
            submit={yes}
            disabled={expired}
            testId={TESTIDS.secrethitlerVoteYes}
          />
          <ChoiceCard
            label="反对"
            imageSrc={secrethitlerVoteNoImage}
            isSelected={view.myVote === 'nein'}
            submit={no}
            disabled={expired}
            testId={TESTIDS.secrethitlerVoteNo}
          />
        </div>
      );
      break;
    }
    case 'legislativePresident':
    case 'legislativeChancellor': {
      const action = screen.state.phase.kind === 'legislativePresident' ? 'discard' : 'enact';
      answer = (
        <>
          <div className="choice-row">
            {(view.myHand ?? []).map((policy, index) => {
              const label = [
                action === 'discard' ? '弃置' : '施行',
                policy === 'liberal' ? '自由派' : '法西斯',
                '政策',
              ];
              const command: SecrethitlerCommand =
                action === 'discard'
                  ? { actionId, type: 'secrethitler.policy.presidentDiscard', policy }
                  : {
                      actionId,
                      type: 'secrethitler.policy.chancellorResolve',
                      action: 'enact',
                      policy,
                    };
              return (
                <ChoiceCard
                  key={`${policy}-${index}`}
                  label={label}
                  imageSrc={
                    policy === 'liberal'
                      ? secrethitlerPolicyLiberalImage
                      : secrethitlerPolicyFascistImage
                  }
                  submit={confirmedKey(
                    SECRETHITLER_ACTION_KEYS.policyCard(action, index),
                    label.join(''),
                    command,
                  )}
                  testId={TESTIDS.secrethitlerPolicyCard(action, policy, index)}
                />
              );
            })}
          </div>
          {view.canRequestVeto && (
            <Button
              variant="secondary"
              submit={confirmedKey(SECRETHITLER_ACTION_KEYS.vetoRequest, '请求否决', {
                actionId,
                type: 'secrethitler.policy.chancellorResolve',
                action: 'veto',
              })}
              data-testid={TESTIDS.secrethitlerVetoRequest}
            >
              <ActionArt name="lock" />
              请求否决
            </Button>
          )}
        </>
      );
      break;
    }
    case 'vetoResponse':
      content = <ReadingRows rows={VETO_OUTCOMES} />;
      // The same two cards as the vote: approving and rejecting are equal answers, not keys.
      answer = (
        <div className="choice-row">
          <ChoiceCard
            label="同意否决"
            imageSrc={secrethitlerVoteYesImage}
            submit={confirmedKey(SECRETHITLER_ACTION_KEYS.vetoRespond(true), '同意否决', {
              actionId,
              type: 'secrethitler.policy.vetoRespond',
              approve: true,
            })}
            testId={TESTIDS.secrethitlerVetoApprove}
          />
          <ChoiceCard
            label="拒绝否决"
            imageSrc={secrethitlerVoteNoImage}
            submit={confirmedKey(SECRETHITLER_ACTION_KEYS.vetoRespond(false), '拒绝否决', {
              actionId,
              type: 'secrethitler.policy.vetoRespond',
              approve: false,
            })}
            testId={TESTIDS.secrethitlerVetoReject}
          />
        </div>
      );
      break;
    case 'executive': {
      // Only the policy peek has an action key (secrethitlerInstruction); a targeted power is used
      // on the seats, so its sheet never opens.
      if (screen.state.phase.power !== 'policyPeek') {
        throw new Error(
          `[FAIL-FAST] Secrethitler executive ${screen.state.phase.power} has no action sheet`,
        );
      }
      content = (
        <>
          <p>
            <ActionArt name="eye" /> 牌堆顶
            <strong className="ink-focus">
              {formatChineseCount(SECRETHITLER_POLICY_PEEK_COUNT)}张
            </strong>
            （顺序不变）：
          </p>
          <div className="secrethitler-policy-peek">
            {view.policyPreview?.map((policy, index) => (
              <img
                crossOrigin="anonymous"
                key={`${policy}-${index}`}
                src={
                  policy === 'liberal'
                    ? secrethitlerPolicyLiberalImage
                    : secrethitlerPolicyFascistImage
                }
                alt={policy === 'liberal' ? '自由派' : '法西斯'}
                decoding="async"
                className="secrethitler-policy-peek-image"
                data-testid={TESTIDS.secrethitlerPolicyPeekCard(index)}
              />
            ))}
          </div>
        </>
      );
      const acknowledge = commandKey(SECRETHITLER_ACTION_KEYS.acknowledgePolicyPeek, '知道了', {
        actionId,
        type: 'secrethitler.action.acknowledgePolicyPeek',
      });
      actions = {
        kind: 'keys',
        keys: {
          kind: 'confirm',
          size: 'lg',
          confirm: {
            label: '知道了',
            submit: acknowledge,
            'data-testid': TESTIDS.secrethitlerPolicyPeekAcknowledge,
          },
        },
      };
      break;
    }
  }
  return (
    <DecisionDialog
      logName={`SecrethitlerActionSheet「${instruction.action}」`}
      open={open}
      title={instruction.action}
      onClose={screen.closeAction}
      onExitComplete={onExitComplete}
      requireConfirmation={requireConfirmation}
      testId={
        mustAcknowledgeInformation
          ? TESTIDS.secrethitlerPolicyPeekModal
          : TESTIDS.secrethitlerActionModal
      }
      actions={actions}
    >
      {content !== null && answer !== null ? (
        <ChoiceDialogBody context={content} answer={answer} />
      ) : (
        <>
          {content}
          {answer}
        </>
      )}
    </DecisionDialog>
  );
}
