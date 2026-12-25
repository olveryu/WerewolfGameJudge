/**
 * Builds the config page for one session-based game: `${displayName}设置` header with a reset
 * action, the schema form plus the game's optional Extra block, and a footer with the summary
 * line and the create/save button (disabled while the form has an issue).
 */
import './GameConfigPage.css';

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import type { ComponentType } from 'react';
import { useParams } from 'react-router';

import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import { GameFlowStrip } from '@/components/GameRules';
import { GameSettingsSection, GameSettingsSummary } from '@/components/GameSettings';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { PanelDialog } from '@/components/PanelDialog';
import { ScreenHeader } from '@/components/ScreenHeader';
import { roomPath } from '@/features/room/navigation/roomFlowNavigation';
import type { RoomLink } from '@/platform/realtime/types';
import { TESTIDS } from '@/testids';
import { useWarmImages } from '@/utils/useWarmImages';

import { ConfigResetButton } from './ConfigResetButton';
import { GameConfigForm } from './GameConfigForm';
import { describeDefaultSummary } from './gameConfigFormModel';
import type { GameConfigScreenDefinition } from './GameConfigScreenDefinition';
import { useGameConfigScreenState } from './useGameConfigScreenState';

/** The room-settings surface: controlled by the caller, which keeps it mounted through its exit. */
export interface GameConfigDialog {
  readonly roomCode: string;
  readonly open: boolean;
  readonly onClose: () => void;
  /** After the exit has played (`useOverlayContent`). */
  readonly onExitComplete?: () => void;
}

export type GameConfigScreen<
  TState extends BaseGameState<string>,
  TCommand extends object,
> = ComponentType<{
  readonly session: RoomLink<TState, TCommand>;
  readonly dialog?: GameConfigDialog;
}>;

/**
 * What the module factory tells a game's configuration page about the game: its name in the page
 * title (「${displayName}设置」), and where a new room's configuration goes back to when it was
 * opened without history (gameConfigCreateParentPath).
 */
export interface GameConfigScreenFrame {
  readonly displayName: string;
  readonly createParentPath: string;
}

/**
 * Handed to a game module's `config` callback so the game declares its definition once and
 * `TConfig` is inferred from `schema`; the module factory supplies gameType and the frame.
 */
export type GameConfigDefiner<
  TGameType extends GameType,
  TState extends BaseGameState<TGameType>,
  TCommand extends object,
> = <TConfig extends object>(
  definition: GameConfigScreenDefinition<TGameType, TState, TCommand, TConfig>,
) => GameConfigScreen<TState, TCommand>;

function createGameConfigScreen<
  TGameType extends GameType,
  TState extends BaseGameState<TGameType>,
  TCommand extends object,
  TConfig extends object,
>(
  gameType: TGameType,
  frame: GameConfigScreenFrame,
  definition: GameConfigScreenDefinition<TGameType, TState, TCommand, TConfig>,
): GameConfigScreen<TState, TCommand> {
  const { displayName, createParentPath } = frame;
  const Extra = definition.Extra;
  const Example = definition.Example;
  const summary = definition.summary ?? describeDefaultSummary;

  function GameConfigPage({
    session,
    dialog,
  }: {
    readonly session: RoomLink<TState, TCommand>;
    readonly dialog?: GameConfigDialog;
  }) {
    const routeParams = useParams();
    const params =
      dialog === undefined
        ? definition.parseRouteParams(routeParams)
        : { gameType, mode: 'edit' as const, roomCode: dialog.roomCode };
    const state = useGameConfigScreenState({
      gameType,
      definition,
      session,
      params,
      ...(dialog === undefined ? {} : { onLeaveEdit: dialog.onClose }),
    });
    useWarmImages(definition.roomImages?.(state.config) ?? [], 'room draft');
    const summaryText = summary(state.config);
    const keys = useKeyGroup('房间设置');
    const submitKey: SubmitKey = {
      key: 'submit',
      label: state.isEditMode ? '保存设置' : '创建房间',
      action: state.submit,
    };
    const form = (
      <DraftFieldset legend="房间设置">
        {Example && <Example config={state.config} />}
        {definition.flow && (
          <div className="ink-note">
            <GameFlowStrip flow={definition.flow} />
          </div>
        )}
        <GameConfigForm
          gameType={gameType}
          schema={definition.schema}
          isFieldVisible={definition.isFieldVisible}
          config={state.config}
          countDrafts={state.countDrafts}
          issue={state.issue}
          optionPictures={definition.optionPictures}
          onFieldChange={state.setFieldValue}
          onCountDraftChange={state.setCountDraft}
          onStepCount={state.stepCount}
        />
        {Extra !== undefined && (
          <GameSettingsSection>
            <Extra config={state.config} />
          </GameSettingsSection>
        )}
      </DraftFieldset>
    );
    const submit = (
      <>
        {state.editIssue !== null && <p role="status">{state.editIssue}</p>}
        {summaryText !== null && <GameSettingsSummary>{summaryText}</GameSettingsSummary>}
        <Button
          size="lg"
          fullWidth
          submit={submitKey}
          disabled={!state.canSubmit}
          data-testid={TESTIDS.gameConfigSubmit(gameType)}
        >
          {state.isEditMode ? '保存设置' : '创建房间'}
        </Button>
      </>
    );
    if (dialog !== undefined) {
      return (
        <KeyGroupProvider group={keys}>
          <PanelDialog
            open={dialog.open}
            title="房间设置"
            pageTitle
            height="full"
            unsavedChanges={{ isDirty: state.isDirty, isSubmitting: keys.holds('any') }}
            onClose={dialog.onClose}
            onExitComplete={dialog.onExitComplete}
            footer={submit}
          >
            {form}
          </PanelDialog>
        </KeyGroupProvider>
      );
    }
    return (
      <KeyGroupProvider group={keys}>
        <div className="game-config-page" data-testid={TESTIDS.configScreenRoot}>
          <ScreenHeader
            title={`${displayName}设置`}
            parentPath={params.mode === 'create' ? createParentPath : roomPath(params.roomCode)}
            backTestId={TESTIDS.configBackButton}
          >
            <DraftFieldset legend="重置房间设置">
              <ConfigResetButton
                onClick={state.reset}
                disabled={state.editIssue !== null}
                data-testid={TESTIDS.gameConfigReset(gameType)}
              />
            </DraftFieldset>
          </ScreenHeader>
          <main className="game-config-body" data-testid={TESTIDS.gameConfigScreenRoot(gameType)}>
            {form}
          </main>
          <footer className="game-config-footer">{submit}</footer>
        </div>
      </KeyGroupProvider>
    );
  }
  GameConfigPage.displayName = `${displayName}ConfigPage`;
  return GameConfigPage;
}

export function createGameConfigDefiner<
  TGameType extends GameType,
  TState extends BaseGameState<TGameType>,
  TCommand extends object,
>(
  gameType: TGameType,
  frame: GameConfigScreenFrame,
): GameConfigDefiner<TGameType, TState, TCommand> {
  return (definition) => createGameConfigScreen(gameType, frame, definition);
}
