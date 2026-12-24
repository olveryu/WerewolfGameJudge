/**
 * 「身份方案」折叠区（由预览中确认的 SavedConfigurations 提升而来）：选择方案载入、填写方案名称、
 * 保存新方案、更新或删除已选方案。方案保存在本人账号，匿名用户只看到登录提示。
 */
import {
  TOOLBOX_IDENTITY_LIMITS,
  type ToolboxIdentityConfig,
} from '@game-judge/game-engine/games/toolbox/public';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';

import { Button } from '@/components/Button';
import { Disclosure } from '@/components/Disclosure';
import { DraftFieldset } from '@/components/DraftFieldset';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { Select } from '@/components/Select';
import { TextField } from '@/components/TextField';
import { confirmAction } from '@/features/room/confirm';
import { handleError } from '@/utils/errorPipeline';
import { configLog } from '@/utils/logger';

import { isBlankToolboxIdentityDraft, readToolboxIdentityDraft } from './toolboxIdentityDraft';
import type { ToolboxIdentitySetupState } from './ToolboxIdentityEditor';
import {
  createToolboxPreset,
  deleteToolboxPreset,
  getToolboxPresetFailureMessage,
  type ToolboxPreset,
  toolboxPresetListOptions,
  updateToolboxPreset,
} from './toolboxPresetsApi';

type PresetMutation =
  | {
      readonly kind: 'create';
      readonly name: string;
      readonly identity: ToolboxIdentityConfig;
    }
  | {
      readonly kind: 'update';
      readonly preset: ToolboxPreset;
      readonly name: string;
      readonly identity: ToolboxIdentityConfig;
    }
  | { readonly kind: 'delete'; readonly preset: ToolboxPreset };

const MUTATION_LABELS: Readonly<Record<PresetMutation['kind'], string>> = {
  create: '保存身份方案',
  update: '更新身份方案',
  delete: '删除身份方案',
};

/**
 * The preset choice's「选择方案」row: no preset picked. Preset ids are server UUIDs, never this.
 */
const NO_PRESET = 'none';

/** The saved preset a picked id names; the choice only ever offers `saved`. */
function presetOf(saved: readonly ToolboxPreset[], id: string): ToolboxPreset {
  const preset = saved.find((item) => item.id === id);
  if (preset === undefined) {
    throw new Error(`[FAIL-FAST] Toolbox preset choice offers no preset ${id}`);
  }
  return preset;
}

function reportPresetFailure(label: string, error: unknown): void {
  const message = getToolboxPresetFailureMessage(error);
  handleError(error, {
    label,
    logger: configLog,
    isExpected: () => message !== null,
    ...(message === null ? {} : { alertMessage: message }),
  });
}

function runPresetMutation(request: PresetMutation): Promise<ToolboxPreset | null> {
  switch (request.kind) {
    case 'create':
      return createToolboxPreset({ name: request.name, identity: request.identity });
    case 'update':
      return updateToolboxPreset({
        id: request.preset.id,
        name: request.name,
        identity: request.identity,
        expectedVersion: request.preset.version,
      });
    case 'delete':
      return deleteToolboxPreset(request.preset.id).then(() => null);
  }
}

function successMessage(request: PresetMutation): string {
  switch (request.kind) {
    case 'create':
      return `「${request.name}」已保存到账号。`;
    case 'update':
      return `「${request.name}」已更新。`;
    case 'delete':
      return `「${request.preset.name}」已删除。`;
  }
}

/** 身份方案折叠区；载入与保存都经过编辑器的 `setup`，保存前按引擎规则校验当前身份。 */
export function ToolboxPresetSection({
  setup,
  isAnonymous,
  isDisabled,
}: {
  readonly setup: ToolboxIdentitySetupState;
  readonly isAnonymous: boolean;
  readonly isDisabled: boolean;
}) {
  const choiceId = useId();
  const nameId = useId();
  const queryClient = useQueryClient();
  const presets = useQuery({ ...toolboxPresetListOptions, enabled: !isAnonymous });
  const choiceLabelId = useId();
  const [selectedId, setSelectedId] = useState(NO_PRESET);
  const [name, setName] = useState('');
  const keys = useKeyGroup('身份方案');
  const mutation = useMutation({
    mutationFn: runPresetMutation,
    onSuccess: (saved, request) => {
      configLog.info('Toolbox preset mutation committed', { kind: request.kind });
      setSelectedId(saved?.id ?? NO_PRESET);
      setName(saved?.name ?? '');
      setup.showMessage(successMessage(request));
    },
    onError: (error, request) => reportPresetFailure(MUTATION_LABELS[request.kind], error),
    // 冲突和不存在都需要最新列表才能重试；成功后列表也已变化。
    onSettled: () => queryClient.invalidateQueries({ queryKey: toolboxPresetListOptions.queryKey }),
  });
  useEffect(() => {
    if (presets.error !== null) configLog.warn('Toolbox preset list failed', {}, presets.error);
  }, [presets.error]);

  const saved = presets.data ?? [];
  const selected = saved.find((preset) => preset.id === selectedId) ?? null;
  // Saving, updating and deleting run on the page's keys: the choice and the name are their draft,
  // each in a DraftFieldset that freezes while one runs.
  const summaryCount = saved.length > 0 ? `（${saved.length} 套）` : '（可选）';

  const load = (preset: ToolboxPreset) => {
    const apply = () => {
      setSelectedId(preset.id);
      setName(preset.name);
      setup.replace(preset.identity);
    };
    const current = readToolboxIdentityDraft(setup.draft);
    if (
      isBlankToolboxIdentityDraft(setup.draft) ||
      JSON.stringify(current) === JSON.stringify(preset.identity)
    ) {
      apply();
      return;
    }
    confirmAction({
      label: '载入方案？',
      body: `当前编辑的身份会被「${preset.name}」替换，已保存的方案不受影响。`,
      confirmText: '载入',
      onConfirm: apply,
    });
  };
  const readSubmission = (): {
    readonly name: string;
    readonly identity: ToolboxIdentityConfig;
  } | null => {
    const identity = setup.validate(null);
    if (identity === null) return null;
    const trimmed = name.trim();
    if (trimmed === '') {
      setup.showMessage('请填写方案名称。');
      return null;
    }
    return { name: trimmed, identity };
  };
  const saveNew = async () => {
    const submission = readSubmission();
    if (submission !== null) await mutation.mutateAsync({ kind: 'create', ...submission });
  };
  const save: SubmitKey = { key: 'save', label: MUTATION_LABELS.create, action: saveNew };
  // The selected preset's keys exist only while a preset is selected. Update and delete are
  // confirmed first; the confirmation only asks (`ask`), the request runs on the key. The draft is
  // frozen while the confirmation is open, so the update reads the submission it asked about; a
  // press throws synchronously (fail-fast) rather than reject, so the group reports it as a
  // program error.
  const presetKeys = (preset: ToolboxPreset): { update: SubmitKey; remove: SubmitKey } => ({
    update: {
      key: 'update',
      label: MUTATION_LABELS.update,
      action: () => {
        const submission = readSubmission();
        if (submission === null) {
          throw new Error('[FAIL-FAST] Toolbox preset update confirmed without a valid draft');
        }
        return mutation.mutateAsync({ kind: 'update', preset, ...submission }).then(() => {});
      },
      ask: (run) => {
        const submission = readSubmission();
        if (submission === null) return;
        confirmAction({
          label: '更新方案？',
          body:
            submission.name === preset.name
              ? `将用当前编辑的身份覆盖「${preset.name}」。`
              : `将用当前编辑的身份覆盖「${preset.name}」，并改名为「${submission.name}」。`,
          confirmText: '更新',
          onConfirm: run,
        });
      },
    },
    remove: {
      key: 'delete',
      label: MUTATION_LABELS.delete,
      action: async () => {
        await mutation.mutateAsync({ kind: 'delete', preset });
      },
      ask: (run) =>
        confirmAction({
          label: '删除方案？',
          body: `删除「${preset.name}」后无法恢复，当前编辑的身份不受影响。`,
          tone: 'danger',
          confirmText: '删除',
          onConfirm: run,
        }),
    },
  });

  if (isAnonymous)
    return (
      <div className="toolbox-identity-saved">
        <Disclosure variant="plain" label="身份方案（可选）">
          <div className="toolbox-identity-saved-body">
            <p className="ink-aside">登录后可保存和使用方案。</p>
          </div>
        </Disclosure>
      </div>
    );
  return (
    <KeyGroupProvider group={keys}>
      <div className="toolbox-identity-saved">
        <Disclosure variant="plain" label={`身份方案${summaryCount}`}>
          <div className="toolbox-identity-saved-body">
            {presets.isPending ? (
              <p>正在载入方案…</p>
            ) : presets.isError ? (
              <div role="alert">
                <p>方案列表加载失败</p>
                <Button
                  variant="secondary"
                  submit={{
                    key: 'retry',
                    label: '重试加载身份方案',
                    action: async () => {
                      await presets.refetch();
                    },
                  }}
                >
                  重试
                </Button>
              </div>
            ) : (
              saved.length > 0 && (
                <>
                  <label htmlFor={choiceId} id={choiceLabelId}>
                    使用已保存的方案
                  </label>
                  <DraftFieldset legend="已保存的方案">
                    <Select
                      id={choiceId}
                      labelId={choiceLabelId}
                      name="toolbox-preset"
                      title="选择已保存的方案"
                      options={[
                        { value: NO_PRESET, label: '选择方案' },
                        ...saved.map((preset) => ({ value: preset.id, label: preset.name })),
                      ]}
                      value={selected?.id ?? NO_PRESET}
                      disabled={isDisabled}
                      onChange={(id) => {
                        if (id === NO_PRESET) setSelectedId(NO_PRESET);
                        else load(presetOf(saved, id));
                      }}
                    />
                  </DraftFieldset>
                </>
              )
            )}
            <label htmlFor={nameId}>方案名称</label>
            <DraftFieldset legend="方案名称">
              <TextField
                id={nameId}
                value={name}
                maxLength={TOOLBOX_IDENTITY_LIMITS.nameMaxLength}
                autoComplete="off"
                disabled={isDisabled}
                onChange={(event) => setName(event.currentTarget.value)}
              />
            </DraftFieldset>
            <div className="toolbox-identity-inline-actions">
              <Button variant="secondary" submit={save} disabled={isDisabled}>
                保存新方案
              </Button>
              {selected !== null && (
                <SelectedPresetKeys {...presetKeys(selected)} isDisabled={isDisabled} />
              )}
            </div>
          </div>
        </Disclosure>
      </div>
    </KeyGroupProvider>
  );
}

function SelectedPresetKeys({
  update,
  remove,
  isDisabled,
}: {
  readonly update: SubmitKey;
  readonly remove: SubmitKey;
  readonly isDisabled: boolean;
}) {
  return (
    <>
      <Button variant="secondary" submit={update} disabled={isDisabled}>
        更新已选方案
      </Button>
      <Button variant="danger-outline" submit={remove} disabled={isDisabled}>
        删除已选方案
      </Button>
    </>
  );
}
