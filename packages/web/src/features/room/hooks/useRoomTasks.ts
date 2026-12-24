import type { StepPresentation } from '@game-judge/game-engine/platform/steps';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { recordRoomEvent, type RoomActionBlockReason } from '@/platform/diagnostics/roomEvents';
import { showNoticeToast } from '@/utils/alertPresets';

import type {
  ReadyRoomStep,
  ReadyRoomSubmitOptions,
  ReadySequenceOptions,
} from '../controllers/useReadyRoomSession';
import { isNarrationSuspended, type RoomNarrationState } from '../model/audioPlaybackLock';
import { HOST_ACTION_KEYS } from '../model/hostManagementActions';
import { hostZoneKeyId, playerZoneKeyId } from '../model/RoomActionZone';
import type { RoomInteractionTask, RoomShellModel } from '../model/RoomShellModel';

export type RoomActionReadiness = 'ready' | 'reading' | 'resume' | RoomActionBlockReason | null;
export type TaskConnection = Pick<RoomShellModel['connection'], 'status' | 'pendingDurableCount'>;

interface TaskContext extends Pick<
  RoomShellModel,
  'gameType' | 'roomCode' | 'viewer' | 'commands' | 'connection'
> {
  readonly roomId: string;
  readonly revision: number;
  readonly controlledSeat: number | null;
  readonly narration?: RoomNarrationState;
  readonly reading?: boolean;
}

export interface TaskOffer {
  readonly decision: string | number;
  readonly action: string;
  readonly step?: string | number;
  readonly host?: boolean;
  readonly entry: RoomInteractionTask['entry'];
  readonly keys?: readonly string[];
  readonly commands: readonly string[];
  readonly disabled?: boolean;
  /** A changeable answer is still executable, but no longer outstanding. */
  readonly answered?: boolean;
}

/** Choice, confirmation and submission share the same pause facts. */
export function taskGate(input: {
  narration?: RoomNarrationState;
  reading?: boolean;
  connection: TaskConnection;
  busy: boolean;
  disabled?: boolean;
}) {
  const pause =
    input.narration && isNarrationSuspended(input.narration)
      ? input.narration.isResumeDue
        ? 'resume'
        : 'narration'
      : input.reading
        ? 'reading'
        : null;
  const { status, pendingDurableCount } = input.connection;
  const pending = pendingDurableCount > 0;
  const linkHold =
    status.kind === 'waiting' ? status.cause : status.kind === 'live' ? null : status.kind;
  const blocked =
    pause ??
    (input.disabled
      ? 'disabled'
      : pending
        ? 'pending'
        : (linkHold ?? (input.busy ? 'busy' : null)));
  return {
    pause,
    blocked,
    awaitingLink: linkHold !== null || pending,
    canSelect: blocked === null,
    canView: pause === null && !input.disabled && !pending,
  } as const;
}

/** A completed actor has no more work; a private result remains a separate acknowledgement. */
export function stepEligibility(step: StepPresentation | null | undefined) {
  if (!step?.isActor || (!step.pendingResult && !step.actions.length)) return null;
  return {
    disabled:
      !step.pendingResult &&
      step.actions.every((action) => action.availability.kind === 'unavailable'),
  };
}

/** One decision can require a selection followed by a separately acknowledged result. */
export function stepOffer(
  gameSequence: number,
  step: StepPresentation | null | undefined,
  command: string,
  answered = false,
): TaskOffer | null {
  const eligibility = stepEligibility(step);
  if (!step?.isActor || !eligibility) return null;
  return {
    decision: JSON.stringify([gameSequence, step.serial, step.stepId]),
    action: step.pendingResult ? 'result' : 'step',
    commands: [command],
    entry: 'step',
    keys: step.actions.map((action) => action.key),
    ...eligibility,
    answered: !step.pendingResult && answered,
  };
}

interface Lifetime {
  id: string;
  selectable: boolean;
  viewable: boolean;
  previous?: string;
  mounted?: boolean;
}

/** Viewing a private card and starting play are independent, even on the same device. */
export function viewingTasks(
  decision: string | number,
  viewerPending: boolean,
  key: string,
  viewedCommand: string,
  hostCommand: string | null,
  allViewed: boolean,
): TaskOffer[] {
  const tasks: TaskOffer[] = [];
  if (viewerPending)
    tasks.push({ decision, action: 'view', commands: [viewedCommand], entry: 'zone', keys: [key] });
  if (hostCommand)
    tasks.push({
      decision,
      action: 'begin',
      host: true,
      commands: [hostCommand],
      entry: 'zone',
      keys: [HOST_ACTION_KEYS.startGame],
      disabled: !allViewed,
    });
  return tasks;
}

/** Only equal, continuously offered decisions retain a lifetime. No ID is derived from game data. */
export function useRoomTasks(
  context: TaskContext,
  offers: readonly (TaskOffer | null)[],
): RoomInteractionTask[] {
  const { roomId, roomCode, gameType, viewer, controlledSeat, revision, commands, connection } =
    context;
  const specs = offers
    .filter((offer) => offer !== null)
    .map((offer) => {
      const scope = JSON.stringify([
        roomId,
        gameType,
        viewer.userId,
        viewer.isHost,
        viewer.seat,
        offer.host ? 'host' : controlledSeat,
        offer.decision,
        offer.action,
        offer.step,
      ]);
      const gate = taskGate({
        narration: context.narration,
        reading: context.reading,
        busy: commands.holds('any'),
        connection,
        disabled: offer.disabled,
      });
      return { offer, scope, gate };
    });
  const [tokens, setTokens] = useState(() => new Map<string, object>());
  if (tokens.size !== specs.length || specs.some((spec) => !tokens.has(spec.scope))) {
    const next = new Map(specs.map(({ scope }) => [scope, tokens.get(scope) ?? {}]));
    if (next.size !== specs.length) throw new Error('[FAIL-FAST] Duplicate room interaction');
    setTokens(next);
  }
  const live = useRef(new Map<object, Lifetime>());
  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    const current = new Map<object, Lifetime>();
    for (const { scope, gate } of specs) {
      const token = tokens.get(scope)!;
      const previous = live.current.get(token);
      current.set(token, {
        ...previous,
        id: previous?.id ?? crypto.randomUUID(),
        selectable: gate.canSelect,
        viewable: gate.canView,
      });
    }
    live.current = current;
  }, [tokens, specs]);
  const room = useMemo(() => ({ roomId, roomCode, gameType }), [roomId, roomCode, gameType]);
  useEffect(() => {
    for (const { scope, offer, gate } of specs) {
      const lifetime = live.current.get(tokens.get(scope)!)!;
      const readiness = offer.answered ? 'answered' : (gate.blocked ?? 'ready');
      if (lifetime.previous === readiness) continue;
      lifetime.previous = readiness;
      if (readiness === 'answered') continue;
      const taskId = lifetime.id;
      if (readiness === 'reading' || readiness === 'resume') {
        recordRoomEvent(room, {
          type: 'room.interaction.checkpoint',
          taskId,
          revision,
          stage: readiness,
        });
      }
      recordRoomEvent(
        room,
        readiness === 'ready'
          ? { type: 'room.action.ready', taskId, revision }
          : {
              type: 'room.action.blocked',
              taskId,
              revision,
              reason:
                readiness === 'reading'
                  ? 'disabled'
                  : readiness === 'resume'
                    ? 'narration'
                    : readiness,
            },
      );
    }
  }, [tokens, specs, room, revision]);
  return specs.map(({ scope, offer, gate }) => {
    const token = tokens.get(scope)!;
    const isCurrent = () => active.current && live.current.get(token)?.selectable === true;
    return {
      scope,
      entry: offer.entry,
      commands: offer.commands,
      zoneIds: (offer.keys ?? []).map(offer.host ? hostZoneKeyId : playerZoneKeyId),
      ready: !offer.answered && gate.canSelect,
      canSelect: gate.canSelect,
      canView: gate.canView,
      isViewCurrent: () => active.current && live.current.get(token)?.viewable === true,
      isCurrent,
      begin: () => {
        const lifetime = live.current.get(token);
        if (active.current && lifetime?.selectable) return lifetime.id;
        showNoticeToast('暂不可操作', '请等待当前操作结束或重新选择');
        return null;
      },
      report: (stage) => {
        const lifetime = live.current.get(token);
        if (!active.current || !lifetime) return;
        if (stage === 'mounted') {
          if (lifetime.mounted) return;
          lifetime.mounted = true;
        }
        recordRoomEvent(room, {
          type: 'room.interaction.checkpoint',
          taskId: lifetime.id,
          revision,
          stage,
        });
      },
    };
  });
}

type Submit<C> = (label: string, command: C, options: ReadyRoomSubmitOptions) => Promise<boolean>;

/** Capture the originating task, not whichever task is current when a callback eventually runs. */
export function taskSubmit<C extends { readonly type: string }>(
  submit: Submit<C>,
  tasks: readonly RoomInteractionTask[],
): Submit<C> {
  return (label, command, options) => {
    const owners = tasks.filter((task) => task.commands.includes(command.type));
    if (owners.length > 1) throw new Error('[FAIL-FAST] Ambiguous room command ownership');
    const owner = owners[0];
    if (!owner) return submit(label, command, options);
    const taskId = owner.begin();
    if (!taskId) return Promise.resolve(false);
    return submit(label, command, { ...options, taskId });
  };
}

type Sequence<C extends object, S> = (
  label: string,
  options: ReadySequenceOptions,
  work: (step: ReadyRoomStep<C, S>) => Promise<boolean>,
) => Promise<boolean>;

/** A drawing reservation and its hand-in share the original sequence owner. */
export function taskSequence<C extends object, S>(
  submit: Sequence<C, S>,
  task: RoomInteractionTask | undefined,
): Sequence<C, S> {
  return (label, options, work) => {
    if (!task) throw new Error('[FAIL-FAST] No active hand-in');
    const taskId = task.begin();
    return taskId ? submit(label, { ...options, taskId }, work) : Promise.resolve(false);
  };
}

export interface StageTaskContext {
  readonly shellModel: RoomShellModel;
  readonly roomId: string;
  readonly revision: number;
  readonly reading?: boolean;
}

/** Stage eligibility comes from the work item, never from editing, reactions or live guesses. */
export function useStageTask(
  { shellModel, roomId, revision, reading }: StageTaskContext,
  decision: string,
  readiness: 'ready' | 'answered' | null,
  commands: readonly string[],
  host = false,
) {
  return useRoomTasks(
    {
      ...shellModel,
      roomId,
      revision,
      reading,
      controlledSeat: shellModel.controlledSeat?.seat ?? null,
    },
    [
      readiness === null
        ? null
        : {
            decision,
            action: 'handIn',
            entry: 'stage',
            commands,
            host,
            answered: readiness === 'answered',
          },
    ],
  );
}

/** Called by the component that actually renders an entry, independently of its enabled state. */
export function useMountedTasks(tasks: readonly RoomInteractionTask[] | undefined) {
  useEffect(() => {
    for (const task of tasks ?? []) task.report('mounted');
  }, [tasks]);
}
