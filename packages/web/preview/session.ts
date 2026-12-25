import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';

import type { PreviewCommandContext, PreviewEngine } from './offlineServices';

export interface SceneStatus {
  readonly stage: string;
  readonly pending?: readonly string[];
  readonly timer?: { readonly at: number; readonly command: { readonly type: string } };
}

/** One authority per scenario, shared by same-origin preview frames, never persisted. */
export function createSession<T extends BaseGameState<string>, E>(
  initial: T,
  engine: PreviewEngine<T, object, E>,
  describe: (state: T) => SceneStatus,
  seed: string,
  start: number,
) {
  let state = initial;
  let status = describe(state);
  let revision = 1;
  let generation = 0;
  let sequence = 0;
  let lastCommand: { revision: number; type: string } | null = null;
  let instant = start;
  let runningSince: number | null = null;
  const clock = window.parent.performance;
  const listeners = new Set<() => void>();
  const now = () => instant + (runningSince === null ? 0 : Math.floor(clock.now() - runningSince));
  const notify = () => listeners.forEach((listener) => listener());
  const dispatch = (
    command: object,
    actor: PreviewCommandContext['actor'],
    controlledSeat: number | null,
  ) => {
    if (!('type' in command) || typeof command.type !== 'string') throw new Error('无效预览命令');
    const commandId = actor.kind === 'system' ? actor.effectId : `preview-${++sequence}`;
    const decision = engine.decide(state, command, {
      actor,
      controlledSeat,
      commandId,
      nowMs: now(),
      randomSeed: `${seed}:${commandId}`,
    });
    if (decision.kind === 'reject')
      return { kind: 'rejected', reason: decision.reason, commandId } as const;
    const next = decision.events.reduce((current, event) => engine.evolve(current, event), state);
    state = engine.normalize(next);
    const previousStage = status.stage;
    status = describe(state);
    if (status.stage !== previousStage) generation++;
    lastCommand = { revision: ++revision, type: command.type };
    notify();
    return { kind: 'committed', commandId, outcome: decision.outcome } as const;
  };
  return {
    now,
    pictures: new Map<string, string>(),
    dispatch,
    read: () => ({ state, revision, lastCommand, status, generation }),
    subscribe(this: void, listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    run(enabled: boolean) {
      instant = now();
      runningSince = enabled ? clock.now() : null;
    },
    advance() {
      const timer = status.timer;
      if (!timer) throw new Error('当前没有定时事件');
      instant = Math.max(timer.at, now());
      if (runningSince !== null) runningSince = clock.now();
      const result = dispatch(
        timer.command,
        { kind: 'system', effectId: `timer-${revision}` },
        null,
      );
      if (result.kind === 'rejected') throw new Error(`${timer.command.type}: ${result.reason}`);
      if (result.outcome.kind === 'domainRejected') throw new Error(result.outcome.reason);
    },
  };
}

export type Session = ReturnType<typeof createSession>;

declare global {
  interface Window {
    previewSession?: Session;
    attachPreview?: (frame: Window, create: () => Session) => Session;
  }
}

/** Attach once per frame; direct embedded links work without a parent workbench. */
export function connectSession(create: () => Session) {
  const session = window.parent.attachPreview?.(window, create) ?? create();
  if (window.parent !== window || new URLSearchParams(location.search).has('embedded')) {
    window.previewSession = session;
    Date.now = session.now;
  }
  return session;
}
