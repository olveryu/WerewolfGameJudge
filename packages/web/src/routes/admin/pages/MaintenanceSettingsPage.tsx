import './MaintenanceSettingsPage.css';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';

import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Checkbox } from '@/components/Checkbox';
import { DraftFieldset } from '@/components/DraftFieldset';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { TextArea } from '@/components/TextArea';
import { TextField } from '@/components/TextField';
import { adminQueryOptions } from '@/features/admin/queries/adminQueryOptions';
import { fetchAdminMaintenance, saveAdminMaintenance } from '@/features/admin/services/adminApi';
import {
  MAINTENANCE_QUERY_KEY,
  type MaintenanceConfig,
  maintenanceEndInputValue,
  maintenanceSchema,
} from '@/features/maintenance/maintenance';
import { MaintenancePage } from '@/features/maintenance/MaintenancePage';
import { handleError } from '@/utils/errorPipeline';
import { log } from '@/utils/logger';

import { AsyncBoundary, PageHeading, Panel } from '../components/Primitives';

const maintenanceQuery = adminQueryOptions('maintenance', null, fetchAdminMaintenance);
const maintenanceLog = log.extend('AdminMaintenance');

/** D1-independent maintenance controls and an exact live preview of the public page. */
export function MaintenanceSettingsPage() {
  const settings = useQuery({
    ...maintenanceQuery,
    staleTime: 30_000,
    refetchInterval: (query) => (query.state.data?.enabled ? 30_000 : false),
  });
  return (
    <>
      <PageHeading
        title="维护"
        description="独立保存在 R2，D1 不可用时仍可管理。"
        query={settings}
      />
      <div className="admin-content">
        <AsyncBoundary query={settings}>
          {(configuration) => <MaintenanceEditor initialConfiguration={configuration} />}
        </AsyncBoundary>
      </div>
    </>
  );
}

/** What keeps a maintenance draft from being saved, read at the press (the clock included). */
function maintenanceDraftProblem(configuration: MaintenanceConfig): string | null {
  const validated = maintenanceSchema.safeParse(configuration);
  if (!validated.success) return '请填写维护说明，并选择自动恢复时间。';
  const { enabled, endsAt } = validated.data;
  if (enabled && (endsAt === null || Date.parse(endsAt) <= Date.now())) {
    return '自动恢复时间必须晚于当前时间。';
  }
  return null;
}

function MaintenanceEditor({ initialConfiguration }: { initialConfiguration: MaintenanceConfig }) {
  const [configuration, setConfiguration] = useState(initialConfiguration);
  const [previousConfiguration, setPreviousConfiguration] = useState(initialConfiguration);
  if (previousConfiguration !== initialConfiguration) {
    setPreviousConfiguration(initialConfiguration);
    setConfiguration(initialConfiguration);
  }
  const keys = useKeyGroup('维护设置');
  const [feedback, setFeedback] = useState<{ error: boolean; message: string } | null>(null);
  const queryClient = useQueryClient();

  /** The save key's work; `submit` has already validated the draft. */
  const save = async () => {
    try {
      const saved = await saveAdminMaintenance(maintenanceSchema.parse(configuration));
      setConfiguration(saved);
      queryClient.setQueryData(maintenanceQuery.queryKey, saved);
      queryClient.setQueryData(MAINTENANCE_QUERY_KEY, saved);
      setFeedback({
        error: false,
        message: saved.enabled
          ? '维护已开启。新访客立即看到维护页，已打开且可见的页面将在一分钟内检查更新。'
          : '维护已关闭。访客将在下一次状态检查时恢复访问。',
      });
    } catch (cause: unknown) {
      handleError(cause, { label: '保存维护设置', logger: maintenanceLog, feedback: false });
      setFeedback({
        error: true,
        message: `保存失败：${cause instanceof Error ? cause.message : '请求失败'}`,
      });
    }
  };
  const saveKey: SubmitKey = { key: 'save', label: '保存维护设置', action: save };
  // An invalid draft is told in place and never presses the key: only a valid one starts a save.
  const submit = (event: FormEvent) => {
    const problem = maintenanceDraftProblem(configuration);
    setFeedback(problem === null ? null : { error: true, message: problem });
    if (problem !== null) {
      event.preventDefault();
      return;
    }
    keys.form(saveKey).onSubmit(event);
  };
  const saving = keys.lookOf(saveKey.key).busy;

  return (
    <div className="admin-grid">
      <Panel
        title="网站维护"
        className="admin-span-6"
        action={
          <Badge tone={initialConfiguration.enabled ? 'warning' : 'success'}>
            {initialConfiguration.enabled ? '维护已开启' : '正常服务'}
          </Badge>
        }
      >
        <KeyGroupProvider group={keys}>
          <form className="admin-maintenance-form" onSubmit={submit}>
            <p className="ink-aside">
              到指定时间自动结束维护。时间按当前设备时区 （
              {Intl.DateTimeFormat().resolvedOptions().timeZone}）设置。
            </p>
            <DraftFieldset legend="维护设置">
              <label className="admin-maintenance-switch">
                <Checkbox
                  checked={configuration.enabled}
                  onChange={(event) =>
                    setConfiguration({ ...configuration, enabled: event.target.checked })
                  }
                />
                开启维护模式
              </label>
              <label>
                自动恢复时间
                <TextField
                  type="datetime-local"
                  value={maintenanceEndInputValue(configuration.endsAt)}
                  required={configuration.enabled}
                  onChange={(event) =>
                    setConfiguration({
                      ...configuration,
                      endsAt:
                        event.target.value === ''
                          ? null
                          : new Date(event.target.value).toISOString(),
                    })
                  }
                />
              </label>
              <label>
                维护说明
                <TextArea
                  value={configuration.message}
                  maxLength={500}
                  required
                  rows={4}
                  onChange={(event) =>
                    setConfiguration({ ...configuration, message: event.target.value })
                  }
                />
              </label>
            </DraftFieldset>
            <Button type="submit" submit={saveKey}>
              {saving ? '正在保存…' : '保存维护设置'}
            </Button>
            {feedback !== null && (
              <p
                className={feedback.error ? 'admin-error' : 'admin-notice'}
                role={feedback.error ? 'alert' : 'status'}
              >
                {feedback.message}
              </p>
            )}
          </form>
        </KeyGroupProvider>
      </Panel>
      <Panel
        title="访客页面预览"
        description="保留游戏端外观；表单保存后生效。"
        className="admin-span-6"
      >
        <MaintenancePage configuration={configuration} preview />
      </Panel>
    </div>
  );
}
