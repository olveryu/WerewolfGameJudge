/**
 * Engine test harness (AU-44) — the vitest session over the one
 * engine driver (`../engineDriver.ts`).
 *
 * Target form (from the audit): tests exercise an engine through
 * authoritative commands only — never injecting progressed state —
 * running every command through decide → evolve → normalize, with
 * an optional persistence round-trip (JSON serialize + the game's
 * own parser) per command, which is the strictest existing form
 * (avalon). Games migrate their hand-rolled dispatch boilerplate to
 * this session; game-specific flows stay in each game's test files
 * as thin helpers over it. This file adds only the vitest assertion
 * the driver cannot carry (the driver stays test-runner agnostic).
 */

import { expect } from 'vitest';

import type { BaseGameState } from '../../protocol/roomSnapshot';
import { createEngineDriver, type EngineDriver, type EngineDriverOptions } from '../engineDriver';
import type { GameCommand, GameEffect, GameEngineDefinition, GameEvent } from '../types';

export interface EngineSession<
  TState,
  TCommand extends GameCommand,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
> extends EngineDriver<TState, TCommand, TEvent, TEffect> {
  /** Assert a command rejects with exactly this reason. */
  expectReject(
    command: TCommand,
    reason: string,
    userId?: string,
    controlledSeat?: number | null,
  ): void;
}

export function createEngineSession<
  TGameType extends string,
  TState extends BaseGameState<TGameType>,
  TConfig,
  TCommand extends GameCommand,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
>(
  engine: GameEngineDefinition<TGameType, TState, TConfig, TCommand, TEvent, TEffect>,
  options: EngineDriverOptions<TState, TConfig>,
): EngineSession<TState, TCommand, TEvent, TEffect> {
  const driver = createEngineDriver(engine, options);
  return Object.assign(driver, {
    expectReject: (
      command: TCommand,
      reason: string,
      userId?: string,
      controlledSeat?: number | null,
    ) => {
      expect(driver.decideAs(command, driver.context(userId, controlledSeat))).toEqual({
        kind: 'reject',
        reason,
      });
    },
  });
}
