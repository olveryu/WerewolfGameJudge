/**
 * GameRulesScreen — final Werewolf config step: house rules + create/save.
 *
 * Renders WEREWOLF_RULES_SCHEMA through the shared GameConfigForm. Fields the schema marks as
 * remembered persist through the shared rememberConfigField as soon as they are toggled; plague
 * mode never is. Every edit is reported
 * to the flow, so going back to ConfigScreen keeps the edited rules.
 */
import '@/features/room/config/GameConfigPage.css';

import {
  type GameRuleOverrides,
  getPlayerCount,
  WEREWOLF_RULES_SCHEMA,
  type WerewolfRules,
} from '@game-judge/game-engine/games/werewolf/public';
import type { ConfigFieldValue } from '@game-judge/game-engine/platform/config/configSchema';
import { useState } from 'react';

import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import { GameSettingsSummary } from '@/components/GameSettings';
import { InkSketch } from '@/components/InkSketch';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { PanelSubpage } from '@/components/PanelDialog';
import { ScreenHeader } from '@/components/ScreenHeader';
import { GameConfigForm } from '@/features/room/config/GameConfigForm';
import { rememberConfigField } from '@/features/room/config/rememberConfigField';
import { boardImages } from '@/games/werewolf/assets/boardImages';
import type { WerewolfRoomSession } from '@/games/werewolf/model/WerewolfRoomSession';
import type { WerewolfRulesParams } from '@/games/werewolf/navigation/types';
import { TESTIDS } from '@/testids';
import { useWarmImages } from '@/utils/useWarmImages';

import { useGameRulesSubmission } from './useGameRulesSubmission';

/** Resolves overrides to the explicit shape the form edits; absent keys display as off. */
function toWerewolfRules(overrides: GameRuleOverrides): WerewolfRules {
  return {
    isSheriffElectionEnabled: overrides.isSheriffElectionEnabled ?? false,
    witchCanSelfHeal: overrides.witchCanSelfHeal ?? false,
    isPlagueMode: overrides.isPlagueMode ?? false,
  };
}

function rejectCountField(key: keyof WerewolfRules): never {
  throw new Error(`[FAIL-FAST] Werewolf rule ${key} is not a count field`);
}

interface GameRulesScreenProps {
  readonly session: WerewolfRoomSession;
  readonly params: WerewolfRulesParams;
  /** Receives every rules edit so the flow hands them back to ConfigScreen. */
  readonly onRulesChange: (rules: GameRuleOverrides) => void;
  /**
   * The step inside the room-settings panel: pushed over the role configuration in the same sheet
   * (`PanelSubpage`); mounted to push it, unmounted to go back.
   */
  readonly dialog?: {
    readonly onBack: () => void;
    readonly onSaved: () => void;
  };
}

export function GameRulesScreen({ session, params, onRulesChange, dialog }: GameRulesScreenProps) {
  useWarmImages(boardImages(params.roles), 'werewolf draft');
  const [rules, setRules] = useState<GameRuleOverrides>(params.rules);
  const { submit, isEditMode, isEditAvailable } = useGameRulesSubmission({
    session,
    roles: params.roles,
    rules,
    existingRoomCode: params.existingRoomCode,
    ...(dialog === undefined ? {} : { onLeaveEdit: dialog.onSaved }),
  });

  const updateRules = (next: GameRuleOverrides) => {
    setRules(next);
    onRulesChange(next);
  };
  const keys = useKeyGroup('游戏规则');
  const submitKey: SubmitKey = {
    key: 'submit',
    label: isEditMode ? '保存配置' : '创建房间',
    action: submit,
  };

  const applyRule = (key: keyof WerewolfRules, value: ConfigFieldValue) => {
    if (typeof value !== 'boolean') {
      throw new Error(`[FAIL-FAST] Werewolf rule ${key} received a non-boolean value`);
    }
    updateRules({ ...rules, [key]: value });
    rememberConfigField('werewolf', key, WEREWOLF_RULES_SCHEMA.fields[key], value);
  };

  const fields = (
    <DraftFieldset legend="规则设置">
      <GameConfigForm
        gameType="werewolf"
        schema={WEREWOLF_RULES_SCHEMA}
        fieldArt={{
          isSheriffElectionEnabled: <InkSketch motif="badge" />,
          witchCanSelfHeal: <InkSketch motif="potion" />,
          isPlagueMode: <InkSketch motif="identity" />,
        }}
        config={toWerewolfRules(rules)}
        countDrafts={{}}
        issue={null}
        onFieldChange={applyRule}
        onCountDraftChange={rejectCountField}
        onStepCount={rejectCountField}
      />
    </DraftFieldset>
  );
  const submitControl = (
    <>
      {dialog !== undefined && !isEditAvailable && (
        <p role="status">房间状态或权限已变化，不能保存设置。</p>
      )}
      <GameSettingsSummary>板子 {getPlayerCount(params.roles)} 人</GameSettingsSummary>
      <Button
        size="lg"
        fullWidth
        submit={submitKey}
        disabled={!isEditAvailable}
        data-testid={TESTIDS.gameRulesSubmitButton}
      >
        {isEditMode ? '保存配置' : '创建房间'}
      </Button>
    </>
  );
  if (dialog !== undefined) {
    return (
      <KeyGroupProvider group={keys}>
        <PanelSubpage
          title="游戏规则"
          pageTitle
          // Back keeps the rule edits (they live in the flow, counted by the panel's own
          // `unsavedChanges`); only the save in flight holds the step and the whole panel.
          unsavedChanges={{ isDirty: false, isSubmitting: keys.holds('any') }}
          onBack={dialog.onBack}
          footer={submitControl}
        >
          {fields}
        </PanelSubpage>
      </KeyGroupProvider>
    );
  }
  return (
    <KeyGroupProvider group={keys}>
      <div className="game-config-page" data-testid={TESTIDS.gameRulesScreenRoot}>
        <ScreenHeader title="游戏规则" />
        <main className="game-config-body">{fields}</main>
        <footer className="game-config-footer">{submitControl}</footer>
      </div>
    </KeyGroupProvider>
  );
}
