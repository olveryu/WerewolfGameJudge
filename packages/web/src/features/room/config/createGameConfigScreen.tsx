/**
 * Builds the config page for one session-based game: `${displayName}设置` header with a reset
 * action, the schema form plus the game's optional Extra block, and a footer with the summary
 * line and the create/save button (disabled while the form has an issue or the gate is closed).
 */
import './GameConfigPage.css';

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import type { ComponentType } from 'react';
import { useParams } from 'react-router';

import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import { GameSettingsSection, GameSettingsSummary } from '@/components/GameSettings';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { PanelDialog } from '@/components/PanelDialog';
import { ScreenHeader } from '@/components/ScreenHeader';
import { confirmAction } from '@/features/room/confirm';
import { roomPath } from '@/features/room/navigation/roomFlowNavigation';
import type { RoomLink } from '@/platform/realtime/types';
import { TESTIDS } from '@/testids';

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
 * Handed to a game module's `config` callback so the game declares its definition once and
 * `TConfig` is inferred from `schema`; the module factory supplies gameType and displayName.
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
  displayName: string,
  definition: GameConfigScreenDefinition<TGameType, TState, TCommand, TConfig>,
): GameConfigScreen<TState, TCommand> {
  const Extra = definition.Extra;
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
    const summaryText = summary(state.config);
    const keys = useKeyGroup('房间设置');
    const submitKey: SubmitKey = {
      key: 'submit',
      label: state.isEditMode ? '保存设置' : '创建房间',
      action: state.submit,
    };
    const form = (
      <DraftFieldset legend="房间设置">
        <GameConfigForm
          gameType={gameType}
          schema={definition.schema}
          config={state.config}
          countDrafts={state.countDrafts}
          issue={state.issue}
          fieldRenderers={definition.fieldRenderers}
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
        {dialog !== undefined && !state.isEditAvailable && (
          <p role="status">房间状态或权限已变化，不能保存设置。</p>
        )}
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
      const requestClose = () => {
        if (state.isDirty)
          confirmAction({
            label: '放弃修改？',
            body: '还没有保存此次修改。',
            onConfirm: dialog.onClose,
          });
        else dialog.onClose();
      };
      return (
        <KeyGroupProvider group={keys}>
          <PanelDialog
            open={dialog.open}
            title="房间设置"
            onClose={requestClose}
            // Leaving mid-save would drop the save's outcome: no close key and no Escape until it settles.
            heldBy="any"
            onExitComplete={dialog.onExitComplete}
            dismissOnEscape
            footer={submit}
          >
            <div className="game-config-dialog-tools">
              {/* Resetting edits the draft: it freezes with the draft's fields while the save runs. */}
              <DraftFieldset legend="重置房间设置">
                <ConfigResetButton
                  onClick={state.reset}
                  disabled={!state.isEditAvailable}
                  data-testid={TESTIDS.gameConfigReset(gameType)}
                />
              </DraftFieldset>
            </div>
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
            parentPath={params.mode === 'create' ? '/games' : roomPath(params.roomCode)}
            backTestId={TESTIDS.configBackButton}
          >
            <DraftFieldset legend="重置房间设置">
              <ConfigResetButton
                onClick={state.reset}
                disabled={false}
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
>(gameType: TGameType, displayName: string): GameConfigDefiner<TGameType, TState, TCommand> {
  return (definition) => createGameConfigScreen(gameType, displayName, definition);
}
