/**
 * State and orchestration for the schema-driven config screen.
 *
 * Owns the typed config, count drafts, inline issue, reset and submission for
 * one game. Create mode starts from the schema defaults; edit mode reads the
 * config out of the active lobby snapshot and fails fast when the session is
 * not the requested room or the lobby is no longer editable. Submission goes
 * through the shared create/edit controller.
 */

import type {
  AnyConfigFieldSpec,
  ConfigFieldValue,
} from '@game-judge/game-engine/platform/config/configSchema';
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';

import { useAuthContext } from '@/contexts/AuthContext';
import type { StandardConfigRouteParams } from '@/features/navigation/model/standardRouteParsers';
import { useRoomConfigSubmission } from '@/features/room/controllers/useRoomConfigSubmission';
import { useRoomLinkSnapshot } from '@/features/room/controllers/useRoomLinkSnapshot';
import { getRememberedGameConfig } from '@/features/settings/rememberedGameConfigs';
import type { RoomLink } from '@/platform/realtime/types';
import { showNoticeToast } from '@/utils/alertPresets';

import {
  type CountDrafts,
  dropCountDraft,
  parseCountDraft,
  readFieldValue,
  resolveConfigIssue,
  toConfigRecord,
  withFieldValue,
} from './gameConfigFormModel';
import type { GameConfigScreenDefinition } from './GameConfigScreenDefinition';
import { rememberConfigField } from './rememberConfigField';

interface UseGameConfigScreenStateParams<
  TGameType extends GameType,
  TState extends BaseGameState<TGameType>,
  TCommand extends object,
  TConfig extends object,
> {
  readonly gameType: TGameType;
  readonly definition: GameConfigScreenDefinition<TGameType, TState, TCommand, TConfig>;
  readonly session: RoomLink<TState, TCommand>;
  readonly params: StandardConfigRouteParams<TGameType>;
  readonly onLeaveEdit?: () => void;
}

function readConfigDraft<
  TGameType extends GameType,
  TState extends BaseGameState<TGameType>,
  TCommand extends object,
  TConfig extends object,
>(
  gameType: TGameType,
  definition: GameConfigScreenDefinition<TGameType, TState, TCommand, TConfig>,
  session: RoomLink<TState, TCommand>,
  params: StandardConfigRouteParams<TGameType>,
): { readonly config: TConfig; readonly lobby: TState | null } {
  if (params.mode === 'create') {
    return {
      config: {
        ...definition.schema.defaults,
        ...getRememberedGameConfig(gameType, definition.schema),
      },
      lobby: null,
    };
  }
  const snapshot = session.getSnapshot();
  if (snapshot.phase !== 'ready' || snapshot.identity.room.roomCode !== params.roomCode) {
    throw new Error(`[FAIL-FAST] ${gameType} config edit requires its active room session`);
  }
  const config = definition.readConfig(snapshot.room.state);
  if (config === null) {
    throw new Error(`[FAIL-FAST] ${gameType} config can only be edited in the lobby`);
  }
  return { config, lobby: snapshot.room.state };
}

export function useGameConfigScreenState<
  TGameType extends GameType,
  TState extends BaseGameState<TGameType>,
  TCommand extends object,
  TConfig extends object,
>({
  gameType,
  definition,
  session,
  params,
  onLeaveEdit,
}: UseGameConfigScreenStateParams<TGameType, TState, TCommand, TConfig>) {
  const { user } = useAuthContext();
  const navigate = useNavigate();
  const { schema } = definition;
  const [initialDraft] = useState(() => readConfigDraft(gameType, definition, session, params));
  const [config, setConfig] = useState(initialDraft.config);
  const roomSnapshot = useRoomLinkSnapshot(session);
  const getEditIssue = useCallback(
    (snapshot: typeof roomSnapshot): string | null => {
      if (params.mode !== 'edit') return null;
      if (
        snapshot.phase !== 'ready' ||
        snapshot.identity.room.roomCode !== params.roomCode ||
        user === null ||
        snapshot.room.state.hostUserId !== user.id
      ) {
        return '房间状态或权限已变化，请返回房间查看。';
      }
      const { getEditScope } = definition;
      if (
        getEditScope !== undefined &&
        initialDraft.lobby !== null &&
        getEditScope(snapshot.room.state) !== getEditScope(initialDraft.lobby)
      ) {
        return '房间已进入新一局，请重新打开设置。';
      }
      return definition.readConfig(snapshot.room.state) === null
        ? '房间状态或权限已变化，请返回房间查看。'
        : null;
    },
    [definition, initialDraft.lobby, params, user],
  );
  const editIssue = getEditIssue(roomSnapshot);
  const [countDrafts, setCountDrafts] = useState<CountDrafts>({});

  const issue = useMemo(
    () => resolveConfigIssue(schema, config, countDrafts),
    [schema, config, countDrafts],
  );

  const setFieldValue = useCallback(
    (key: keyof TConfig, value: ConfigFieldValue) => {
      setConfig((current) => withFieldValue(current, key, value));
      setCountDrafts((current) => dropCountDraft(current, String(key)));
      const spec: AnyConfigFieldSpec = schema.fields[key];
      rememberConfigField(gameType, String(key), spec, value);
    },
    [gameType, schema],
  );

  const setCountDraft = useCallback((key: keyof TConfig, text: string) => {
    setCountDrafts((current) => ({ ...current, [String(key)]: text }));
    const parsed = parseCountDraft(text);
    if (parsed !== null) setConfig((current) => withFieldValue(current, key, parsed));
  }, []);

  const stepCount = useCallback(
    (key: keyof TConfig, delta: number) => {
      const current = readFieldValue(config, key);
      if (typeof current !== 'number') {
        throw new Error(`[FAIL-FAST] ${String(key)} is not a count field`);
      }
      setFieldValue(key, current + delta);
    },
    [config, setFieldValue],
  );

  const reset = useCallback(() => {
    if (getEditIssue(session.getSnapshot()) !== null) return;
    setConfig(readConfigDraft(gameType, definition, session, params).config);
    setCountDrafts({});
  }, [definition, gameType, getEditIssue, params, session]);

  const submission = useRoomConfigSubmission({
    params,
    navigate,
    getFailureMessage: definition.getFailureMessage,
    creationLabel: definition.creationLabel,
    ...(onLeaveEdit === undefined ? {} : { onLeaveEdit }),
    createRequest: () => {
      if (user === null) {
        throw new Error(`[FAIL-FAST] ${gameType} room creation requires an authenticated user`);
      }
      return { expectedHostUserId: user.id, gameType, config: toConfigRecord(config) };
    },
    updateConfig: () => {
      if (initialDraft.lobby === null) {
        throw new Error(`[FAIL-FAST] ${gameType} config update requires its active room session`);
      }
      return session.dispatch(definition.buildUpdateCommand(config, initialDraft.lobby), {
        controlledSeat: null,
        label: '保存设置',
        durable: false,
      });
    },
  });

  const submit = useCallback(async (): Promise<void> => {
    const currentEditIssue = getEditIssue(session.getSnapshot());
    if (currentEditIssue !== null) {
      submission.rejectStaleEdit(currentEditIssue);
      return;
    }
    if (issue !== null) {
      showNoticeToast('设置有误', issue.message);
      return;
    }
    await submission.submit();
  }, [getEditIssue, issue, session, submission]);

  return {
    config,
    countDrafts,
    issue,
    isEditMode: params.mode === 'edit',
    canSubmit: editIssue === null && issue === null,
    editIssue,
    isDirty:
      JSON.stringify(config) !== JSON.stringify(initialDraft.config) ||
      Object.keys(countDrafts).length > 0,
    setFieldValue,
    setCountDraft,
    stepCount,
    reset,
    submit,
  };
}
