/** Vendor-neutral, individually revocable credentials with one-time secret delivery. */
import './wordSubmissions.css';

import {
  GAME_WORD_GAMES,
  type GameWordGame,
  isGameWordGame,
  type WordSubmissionAgent,
  wordSubmissionAgentInputSchema,
  type WordSubmissionAgentUpdate,
  wordSubmissionAgentUpdateSchema,
  type wordSubmissionIssuedCredentialSchema,
} from '@game-judge/game-engine/product/wordSupply';
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useParams } from 'react-router';
import type { z } from 'zod';

import { Badge } from '@/components/Badge';
import { Button, ButtonLink } from '@/components/Button';
import { Checkbox } from '@/components/Checkbox';
import { DecisionDialog } from '@/components/DecisionDialog';
import { DraftFieldset } from '@/components/DraftFieldset';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { closeUnlessUnsaved, PanelDialog } from '@/components/PanelDialog';
import { SegmentedChoice } from '@/components/Tabs';
import { TextArea } from '@/components/TextArea';
import { TextField } from '@/components/TextField';
import { useOverlayContent } from '@/components/useOverlayContent';
import { API_BASE_URL } from '@/config/api';
import { adminQueryOptions } from '@/features/admin/queries/adminQueryOptions';
import { wordSubmissionsApi } from '@/features/admin/services/wordSubmissionsApi';
import { gameDisplayName } from '@/games/catalog';
import { CANCEL_KEY, showAlert } from '@/utils/alert';
import { handleError } from '@/utils/errorPipeline';
import { log } from '@/utils/logger';

import { AsyncBoundary, DataTable, DateLabel, PageHeading, Panel } from '../components/Primitives';
import { useSubmissionCommand } from './useSubmissionCommand';

type IssuedCredential = z.output<typeof wordSubmissionIssuedCredentialSchema>;
type AgentDialog =
  | { kind: 'new' }
  | { kind: 'detail'; id: string }
  | { kind: 'edit'; id: string }
  | { kind: 'credential'; issued: IssuedCredential };
const logger = log.extend('SubmissionCredential');

/** The edit-only choice that leaves the current expiry unchanged. */
const KEEP_EXPIRY = 'keep';
const KEEP_EXPIRY_OPTION = { value: KEEP_EXPIRY, label: '保持到期时间' } as const;
const EXPIRY_DAYS = ([30, 90, 365] as const).map((days) => ({
  value: String(days),
  label: `${days} 天`,
  days,
}));

/** Raw credentials live only in this mounted screen, never a query, mutation result, or storage. */
export function SubmissionAgentsPage() {
  const { game } = useParams();
  const query = useQuery(
    adminQueryOptions('word-submissions', { kind: 'agents' }, wordSubmissionsApi.agents),
  );
  const [dialog, setDialog] = useState<AgentDialog | null>(null);
  const closing = useOverlayContent(dialog);
  const shown = closing.content;
  const presence = { open: closing.open, onExitComplete: closing.onExitComplete };
  if (!isGameWordGame(game))
    return (
      <div className="admin-content">
        <h1 className="admin-page-title">未知词库</h1>
        <ButtonLink to="/admin/words/fibking" replace>
          返回词库管理
        </ButtonLink>
      </div>
    );
  const now = query.dataUpdatedAt;
  const selected =
    shown?.kind === 'detail' || shown?.kind === 'edit'
      ? query.data?.agents.find((agent) => agent.id === shown.id)
      : undefined;
  return (
    <>
      <PageHeading
        title="Agent 授权"
        description="独立凭证授权投稿，不授予审核或发布权限。"
        query={query}
        controls={
          <ButtonLink to={`/admin/words/${game}`} replace size="sm">
            返回统一词库
          </ButtonLink>
        }
        action={<Button onClick={() => setDialog({ kind: 'new' })}>新建授权</Button>}
      />
      <div className="admin-content admin-submission-content">
        <Panel
          title="已授权的 Agent"
          description="每个助手一把独立钥匙，凭证不包含审核与发布权限。"
          flush
        >
          <AsyncBoundary query={query}>
            {(data) => (
              <>
                <DataTable
                  caption="已授权的 Agent"
                  emptyText="还没有授权。先为 Muse 或其他个人 Agent 创建独立凭证。"
                  rows={data.agents}
                  rowKey={(agent) => agent.id}
                  rowLabel={(agent) => `查看 ${agent.name} 授权详情`}
                  onRowClick={(agent) => setDialog({ kind: 'detail', id: agent.id })}
                  columns={[
                    {
                      key: 'name',
                      label: '名称 / 凭证',
                      render: (agent) => (
                        <>
                          <strong>{agent.name}</strong>
                          <small className="admin-submission-secondary">
                            {agent.credential?.prefix ?? '未签发凭证'}…
                          </small>
                        </>
                      ),
                    },
                    {
                      key: 'games',
                      label: '允许游戏',
                      secondary: true,
                      render: (agent) =>
                        agent.games.map((item) => gameDisplayName(item)).join('、'),
                    },
                    {
                      key: 'quota',
                      label: '今日投稿',
                      secondary: true,
                      render: (agent) => `${agent.submittedToday} / ${agent.dailyQuota}`,
                    },
                    {
                      key: 'status',
                      label: '状态',
                      render: (agent) => <AgentStatus agent={agent} now={now} />,
                    },
                    {
                      key: 'expiry',
                      label: '到期',
                      secondary: true,
                      render: (agent) => <DateLabel value={agent.credential?.expiresAt ?? null} />,
                    },
                    {
                      key: 'actions',
                      label: '操作',
                      render: (agent) => (
                        <Button
                          variant="text"
                          size="sm"
                          aria-label={`查看 ${agent.name} 授权`}
                          onClick={() => setDialog({ kind: 'detail', id: agent.id })}
                        >
                          详情
                        </Button>
                      ),
                    },
                  ]}
                />
                <p className="admin-submission-note admin-table-aside">
                  共 {data.agents.length} 个授权。更换凭证不会重置投稿额度。
                </p>
              </>
            )}
          </AsyncBoundary>
        </Panel>
        <ConnectionInstructions />
      </div>
      {shown?.kind === 'new' && (
        <AgentEditor
          {...presence}
          onClose={() => setDialog(null)}
          onIssued={(issued) => setDialog({ kind: 'credential', issued })}
          onSaved={() => setDialog(null)}
        />
      )}
      {selected !== undefined && shown?.kind === 'detail' && (
        <AgentDetails
          {...presence}
          agent={selected}
          onClose={() => setDialog(null)}
          onIssued={(issued) => setDialog({ kind: 'credential', issued })}
          onEdit={() => setDialog({ kind: 'edit', id: selected.id })}
        />
      )}
      {selected !== undefined && shown?.kind === 'edit' && (
        <AgentEditor
          {...presence}
          agent={selected}
          onClose={() => setDialog({ kind: 'detail', id: selected.id })}
          onSaved={() => setDialog({ kind: 'detail', id: selected.id })}
          onIssued={(issued) => setDialog({ kind: 'credential', issued })}
        />
      )}
      {shown?.kind === 'credential' && (
        <OneTimeCredential {...presence} issued={shown.issued} onClose={() => setDialog(null)} />
      )}
    </>
  );
}

function AgentStatus({ agent, now }: { agent: WordSubmissionAgent; now: number }) {
  const expired = agent.credential !== null && Date.parse(agent.credential.expiresAt) <= now;
  const label =
    agent.status === 'revoked'
      ? '已撤销'
      : agent.status === 'paused'
        ? '已暂停'
        : expired
          ? '已过期'
          : '有效';
  return <Badge tone={label === '有效' ? 'success' : 'muted'}>{label}</Badge>;
}

function ConnectionInstructions() {
  return (
    <div className="admin-grid">
      <Panel title="凭证允许的操作" className="admin-span-6">
        <ol className="admin-submission-instructions">
          <li>
            读取字段与分类：<code>GET /v1/word-submission-spec</code>
          </li>
          <li>
            提交前预检：<code>POST /v1/word-submissions/validate</code>
          </li>
          <li>
            保存候选：<code>POST /v1/word-submissions</code>，附带唯一 Idempotency-Key。
          </li>
          <li>
            查询自己的结果：<code>GET /v1/word-submissions/:id</code>
          </li>
        </ol>
        <p className="admin-submission-note">
          接口地址：{API_BASE_URL}。使用 Authorization: Bearer YOUR_TOKEN。
        </p>
      </Panel>
      <Panel title="权限与安全" className="admin-span-6">
        <p>不允许启动模型审核、发布、删除线上内容或管理其他凭证。</p>
        <p>
          <strong>完整 Token 只在创建或更换时显示一次。</strong>
        </p>
        <p className="admin-submission-note">
          202 仅表示已收稿。来源链接和 Agent 自评不是审核凭证；瞎掰王由服务端独立检索证据。
        </p>
        <p className="admin-submission-note">
          管理后台共用口令，审计只记录“共享管理员”，不声称识别具体操作者。
        </p>
      </Panel>
    </div>
  );
}

/** Where each dialog is open, and its exit hook; the page holds the closing dialog. */
interface DialogPresence {
  readonly open: boolean;
  readonly onExitComplete: () => void;
}

function AgentEditor({
  open,
  onExitComplete,
  agent,
  onClose,
  onIssued,
  onSaved,
}: DialogPresence & {
  agent?: WordSubmissionAgent;
  onClose: () => void;
  onIssued: (issued: IssuedCredential) => void;
  onSaved: () => void;
}) {
  const formId = useId();
  const [initialGames] = useState<readonly GameWordGame[]>(agent?.games ?? GAME_WORD_GAMES);
  const [games, setGames] = useState<GameWordGame[]>([...initialGames]);
  const initialDays = agent === undefined ? 30 : undefined;
  const [days, setDays] = useState<30 | 90 | 365 | undefined>(initialDays);
  const [validationError, setValidationError] = useState('');
  // The form element as state (a callback ref): the submit callback reads its fields.
  const [form, setForm] = useState<HTMLFormElement | null>(null);
  const keys = useKeyGroup('Agent 授权表单');
  const fieldDefaults = authorizationFieldDefaults(agent);
  const [isFieldEdited, setIsFieldEdited] = useState(false);
  const save = useSubmissionCommand(async (input: WordSubmissionAgentUpdate) => {
    if (agent === undefined) {
      const issued = await wordSubmissionsApi.createAgent(
        wordSubmissionAgentInputSchema.parse(input),
      );
      onIssued(issued);
    } else {
      await wordSubmissionsApi.updateAgent(agent.id, input);
      onSaved();
    }
  });
  const saveKey: SubmitKey = {
    key: 'save',
    label: '保存 Agent 授权',
    action: async () => {
      if (form === null) throw new Error('[FAIL-FAST] Agent 授权表单: submitted without its form');
      const data = new FormData(form);
      const result = wordSubmissionAgentUpdateSchema.safeParse({
        name: data.get('name'),
        description: data.get('description'),
        games,
        ...(days === undefined ? {} : { expiresInDays: days }),
        dailyQuota: Number(data.get('dailyQuota')),
        pendingQuota: Number(data.get('pendingQuota')),
      });
      if (!result.success) {
        setValidationError(result.error.issues.map((issue) => issue.message).join('；'));
        return;
      }
      setValidationError('');
      // A failure is shown in place (`save.error`); the mutation already reported it.
      await save.mutateAsync(result.data);
    },
  };
  const title = agent === undefined ? '新建 Agent 授权' : '修改 Agent 授权';
  const unsavedChanges = {
    isDirty:
      isFieldEdited ||
      days !== initialDays ||
      games.length !== initialGames.length ||
      games.some((game) => !initialGames.includes(game)),
    // Leaving mid-save would drop its outcome (the shown credential).
    isSubmitting: keys.holds('any'),
  };
  return (
    <KeyGroupProvider group={keys}>
      <PanelDialog
        open={open}
        onExitComplete={onExitComplete}
        title={title}
        closeLabel="关闭授权表单"
        presentation="centered"
        height="full"
        unsavedChanges={unsavedChanges}
        onClose={onClose}
        footer={
          <div className="admin-panel-actions">
            {/* 取消 leaves the form: it waits with the panel while the save runs. */}
            <DraftFieldset legend="取消编辑授权参数">
              <Button
                variant="secondary"
                onClick={() => closeUnlessUnsaved(title, unsavedChanges, onClose)}
              >
                取消
              </Button>
            </DraftFieldset>
            <Button type="submit" form={formId} submit={saveKey}>
              {keys.lookOf(saveKey.key).busy
                ? '正在保存…'
                : agent === undefined
                  ? '创建并显示凭证'
                  : '保存授权参数'}
            </Button>
          </div>
        }
      >
        <form
          id={formId}
          className="admin-submission-form"
          ref={setForm}
          onInput={(event) => {
            const data = new FormData(event.currentTarget);
            setIsFieldEdited(
              AUTHORIZATION_TEXT_FIELDS.some((name) => data.get(name) !== fieldDefaults[name]),
            );
          }}
          onSubmit={keys.form(saveKey).onSubmit}
        >
          <DraftFieldset legend="授权参数">
            <AuthorizationFields
              defaults={fieldDefaults}
              minPendingQuota={Math.max(1, agent?.pending ?? 0)}
              games={games}
              onGamesChange={setGames}
            />
            <fieldset>
              <legend>有效期</legend>
              <SegmentedChoice
                label="凭证有效期"
                orientation="vertical"
                value={days === undefined ? KEEP_EXPIRY : String(days)}
                options={agent === undefined ? EXPIRY_DAYS : [KEEP_EXPIRY_OPTION, ...EXPIRY_DAYS]}
                onValueChange={(value) =>
                  setDays(EXPIRY_DAYS.find((option) => option.value === value)?.days)
                }
              />
            </fieldset>
          </DraftFieldset>
          {agent !== undefined && (
            <p className="admin-submission-note">
              保存不更换凭证、不重置已用额度。
              <strong>选择天数将从保存时间重新计算现有凭证的有效期。</strong>
            </p>
          )}
          <p className="admin-muted">
            仅保存凭证哈希。完整凭证请交给对应 Agent，不要共享管理员口令。
          </p>
          {(validationError || save.error !== null) && (
            <p role="alert" className="admin-error-box">
              {validationError || save.error?.message}
              。请求失败时请先刷新授权列表核对。
            </p>
          )}
        </form>
      </PanelDialog>
    </KeyGroupProvider>
  );
}

/** The form's text fields, by `name`; compared with their defaults to tell an edited form. */
const AUTHORIZATION_TEXT_FIELDS = ['name', 'description', 'dailyQuota', 'pendingQuota'] as const;

type AuthorizationFieldDefaults = Record<(typeof AUTHORIZATION_TEXT_FIELDS)[number], string>;

/** What the fields open with: the agent's values, or a new agent's. */
function authorizationFieldDefaults(
  agent: WordSubmissionAgent | undefined,
): AuthorizationFieldDefaults {
  return {
    name: agent?.name ?? '',
    description: agent?.description ?? '',
    dailyQuota: String(agent?.dailyQuota ?? 100),
    pendingQuota: String(agent?.pendingQuota ?? 200),
  };
}

function AuthorizationFields({
  defaults,
  minPendingQuota,
  games,
  onGamesChange,
}: {
  defaults: AuthorizationFieldDefaults;
  minPendingQuota: number;
  games: GameWordGame[];
  onGamesChange: (games: GameWordGame[]) => void;
}) {
  return (
    <>
      <label>
        名称
        <TextField
          name="name"
          required
          maxLength={80}
          autoComplete="off"
          placeholder="例如 Muse"
          defaultValue={defaults.name}
        />
      </label>
      <label>
        用途说明
        <TextArea name="description" maxLength={300} rows={2} defaultValue={defaults.description} />
      </label>
      <fieldset>
        <legend>允许投稿的游戏</legend>
        {GAME_WORD_GAMES.map((item) => (
          <label className="admin-submission-check" key={item}>
            <Checkbox
              checked={games.includes(item)}
              onChange={(event) =>
                onGamesChange(
                  event.target.checked ? [...games, item] : games.filter((entry) => entry !== item),
                )
              }
            />
            {gameDisplayName(item)}
          </label>
        ))}
      </fieldset>
      <label>
        每日投稿上限
        <TextField
          name="dailyQuota"
          type="number"
          min={1}
          max={1000}
          step={1}
          defaultValue={defaults.dailyQuota}
          required
        />
      </label>
      <label>
        未处理候选上限
        <TextField
          name="pendingQuota"
          type="number"
          min={minPendingQuota}
          max={1000}
          step={1}
          defaultValue={defaults.pendingQuota}
          required
        />
      </label>
    </>
  );
}

function AgentDetails({
  open,
  onExitComplete,
  agent,
  onClose,
  onIssued,
  onEdit,
}: DialogPresence & {
  agent: WordSubmissionAgent;
  onClose: () => void;
  onIssued: (issued: IssuedCredential) => void;
  onEdit: () => void;
}) {
  const update = useSubmissionCommand(async (status: WordSubmissionAgent['status']) => {
    await wordSubmissionsApi.setAgentStatus(agent.id, status);
  });
  const rotate = useSubmissionCommand(async () => {
    const issued = await wordSubmissionsApi.rotate(agent.id, 30);
    onIssued(issued);
  });
  const remove = useSubmissionCommand(async () => {
    await wordSubmissionsApi.deleteAgent(agent.id);
    onClose();
  });
  // Each request shows its failure in place (the mutation's `error`, reported by the mutation).
  const keys = useKeyGroup('Agent 授权详情');
  const toggleKey: SubmitKey = {
    key: 'toggle',
    label: '暂停/恢复投稿权限',
    action: () => update.mutateAsync(agent.status === 'paused' ? 'active' : 'paused'),
  };
  // The confirming card closes on its press; the entry key carries the request from there.
  const rotateKey: SubmitKey = {
    key: 'rotate',
    label: '更换凭证',
    action: () => rotate.mutateAsync(),
    ask: (run) =>
      showAlert('更换凭证', '旧凭证立即失效，新凭证有效期为 30 天。Agent 身份及额度不会重置。', {
        kind: 'confirm',
        confirm: { label: '更换并显示新凭证', onPress: run },
        dismiss: CANCEL_KEY,
      }),
  };
  const revokeKey: SubmitKey = {
    key: 'revoke',
    label: '撤销授权',
    action: () => update.mutateAsync('revoked'),
    ask: (run) =>
      showAlert('撤销授权', `永久撤销 ${agent.name} 的请求权限，已有批次和审核记录仍保留。`, {
        kind: 'confirm',
        danger: true,
        confirm: { label: '撤销', onPress: run },
        dismiss: CANCEL_KEY,
      }),
  };
  const deleteKey: SubmitKey = {
    key: 'delete',
    label: '删除授权',
    action: () => remove.mutateAsync(),
    ask: (run) =>
      showAlert('删除授权', `将 ${agent.name} 从授权列表移除，已有投稿和审核历史保留。`, {
        kind: 'confirm',
        danger: true,
        confirm: { label: '删除', onPress: run },
        dismiss: CANCEL_KEY,
      }),
  };
  return (
    <KeyGroupProvider group={keys}>
      <PanelDialog
        open={open}
        onExitComplete={onExitComplete}
        presentation="side"
        height="expandable"
        // Leaving mid-request would drop its outcome (the error shown in place).
        unsavedChanges={{ isDirty: false, isSubmitting: keys.holds('any') }}
        title={agent.name}
        onClose={onClose}
        footer={
          <div className="admin-panel-actions">
            {agent.status !== 'revoked' && (
              <>
                <Button variant="danger-outline" submit={revokeKey}>
                  撤销授权…
                </Button>
                {/* It replaces this panel with the editor: a way out, so it waits with the panel
                    (leaving mid-request drops the request's in-place error, and the editor would
                    open on the agent the request is changing). */}
                <DraftFieldset legend="授权详情">
                  <Button onClick={onEdit}>修改授权参数</Button>
                </DraftFieldset>
              </>
            )}
            {agent.status === 'revoked' && (
              <Button variant="danger-outline" submit={deleteKey}>
                删除授权…
              </Button>
            )}
          </div>
        }
      >
        <dl className="admin-details">
          <dt>用途</dt>
          <dd>{agent.description || '未填写'}</dd>
          <dt>允许游戏</dt>
          <dd>{agent.games.map((item) => gameDisplayName(item)).join('、')}</dd>
          <dt>今日投稿</dt>
          <dd>
            {agent.submittedToday} / {agent.dailyQuota}
          </dd>
          <dt>未处理候选</dt>
          <dd>
            {agent.pending} / {agent.pendingQuota}
          </dd>
          <dt>凭证前缀</dt>
          <dd>{agent.credential?.prefix ?? '未签发'}</dd>
          <dt>到期时间</dt>
          <dd>
            {agent.credential === null
              ? '未签发'
              : new Date(agent.credential.expiresAt).toLocaleString('zh-CN')}
          </dd>
        </dl>
        {agent.status !== 'revoked' && (
          <div className="admin-submission-actions">
            <Button variant="secondary" submit={toggleKey}>
              {agent.status === 'paused' ? '恢复投稿权限' : '暂停投稿权限'}
            </Button>
            <Button variant="secondary" submit={rotateKey}>
              更换凭证…
            </Button>
          </div>
        )}
        {(update.error !== null || rotate.error !== null || remove.error !== null) && (
          <p role="alert" className="admin-error-box">
            {update.error?.message ?? rotate.error?.message ?? remove.error?.message}
          </p>
        )}
      </PanelDialog>
    </KeyGroupProvider>
  );
}

function OneTimeCredential({
  open,
  onExitComplete,
  issued,
  onClose,
}: DialogPresence & { issued: IssuedCredential; onClose: () => void }) {
  const [feedback, setFeedback] = useState('');
  const keys = useKeyGroup('一次性凭证');
  async function copy() {
    try {
      await navigator.clipboard.writeText(issued.token);
      setFeedback('凭证已复制。');
    } catch (cause) {
      handleError(cause, { label: '复制投稿凭证', logger, feedback: false });
      setFeedback('复制失败，请手动选择并保存完整凭证。');
    }
  }
  return (
    <KeyGroupProvider group={keys}>
      <DecisionDialog
        logName="SubmissionAgentsCredentialDialog"
        open={open}
        onExitComplete={onExitComplete}
        role="alertdialog"
        title="请立即保存完整凭证"
        onClose={null}
        actions={{
          kind: 'keys',
          keys: {
            kind: 'confirm',
            size: 'md',
            confirm: { label: '我已保存，关闭', onPress: onClose },
          },
        }}
      >
        <p>{issued.agent.name} 的完整 Token 只显示这一次，关闭后无法找回；丢失时请更换凭证。</p>
        <label className="admin-submission-form">
          完整投稿凭证
          <TextArea readOnly rows={3} value={issued.token} />
        </label>
        <Button variant="soft" submit={{ key: 'copy', label: '复制凭证', action: copy }}>
          复制凭证
        </Button>
        <p className="admin-submission-note">
          只交给对应 Agent。不要放进公开仓库、截图或共享聊天。
        </p>
        <p role="status">{feedback}</p>
      </DecisionDialog>
    </KeyGroupProvider>
  );
}
