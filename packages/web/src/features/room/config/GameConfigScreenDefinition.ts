/**
 * Contract a game supplies to get a schema-driven config screen.
 *
 * The game owns its data: the engine schema, how to read the current config out
 * of an authoritative lobby snapshot, the typed update command, the creation
 * payload and failure copy. The shared screen owns presentation, create/edit
 * orchestration, inline validation, reset and submission. Games that need
 * content the schema kinds cannot express add an `Extra` block; it may not bypass
 * `schema` validation.
 */

import type { GameConfigSchema } from '@game-judge/game-engine/platform/config/configSchema';
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import type React from 'react';

import type { RuleFlow } from '@/components/GameRules';
import type { StandardConfigRouteParams } from '@/features/navigation/model/standardRouteParsers';
import type { DispatchOutcome } from '@/platform/realtime/types';

import type { OptionPictures } from './GameConfigForm';

export interface GameConfigScreenDefinition<
  TGameType extends GameType,
  TState extends BaseGameState<TGameType>,
  TCommand extends object,
  TConfig extends object,
> {
  readonly schema: GameConfigSchema<TConfig>;
  /** Public draft only. Null means the room has no static game art to fetch. */
  readonly roomImages: ((config: TConfig) => readonly string[]) | null;
  /** Use the guide's stage data, not a separate explanation of the game. */
  readonly flow?: RuleFlow;
  readonly Example?: React.ComponentType<{ readonly config: TConfig }>;
  /** Hide inapplicable controls without losing the host's saved preference. */
  readonly isFieldVisible?: (key: keyof TConfig, config: TConfig) => boolean;
  readonly parseRouteParams: (params: unknown) => StandardConfigRouteParams<TGameType>;
  /** Current config of an editable lobby, or null when the state is not editable. */
  readonly readConfig: (state: TState) => TConfig | null;
  /** The lobby scope the draft belongs to, for games that scope edits to a round. */
  readonly getEditScope?: (state: TState) => number;
  /** `state` is the lobby snapshot the draft was opened from. */
  readonly buildUpdateCommand: (config: TConfig, state: TState) => TCommand;
  readonly getFailureMessage: (result: DispatchOutcome<TState>) => string;
  /** Error-pipeline label for creation failures, e.g. `创建谁是卧底房间`. */
  readonly creationLabel: string;
  /** Footer summary line; defaults to `共 N 人` from `numberOfPlayers` when present. */
  readonly summary?: (config: TConfig) => string;
  /** Pictures for the tiles of the schema's `choiceSet` fields, by field and option value. */
  readonly optionPictures?: Partial<Readonly<Record<keyof TConfig, OptionPictures>>>;
  /** Rendered below the form inside the scrolling content. */
  readonly Extra?: React.ComponentType<{ readonly config: TConfig }>;
}
