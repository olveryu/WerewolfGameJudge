import './UserDetails.css';

/** Recipient-scoped details and idempotent reward operations. */
import { useId } from 'react';

import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { IconButton } from '@/components/IconButton';
import { type KeyGroup, KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { PanelDialog } from '@/components/PanelDialog';
import { NestedHeadings, PlacedHeading } from '@/components/SectionHeading';
import { SegmentedChoice } from '@/components/Tabs';
import { TextArea } from '@/components/TextArea';
import { TextField } from '@/components/TextField';
import type { AdminUser } from '@/features/admin/model/adminContracts';
import { useAdminRewardGrant } from '@/features/admin/queries/useAdminRewardGrant';
import { handleError } from '@/utils/errorPipeline';
import { log } from '@/utils/logger';
import IconCopyOutline from '~icons/ion/copy-outline';

import { AsyncBoundary, DateLabel, StatTile } from '../components/Primitives';

const LABELS = { normal: '普通卡包', golden: '黄金卡包' } as const;
/** Ticket-era grants (unit 'draw') counted tickets, not packs. */
const TICKET_LABELS = { normal: '普通券（旧）', golden: '黄金券（旧）' } as const;
const PACK_TYPE_OPTIONS = (['golden', 'normal'] as const).map((value) => ({
  value,
  label: LABELS[value],
}));
const adminLog = log.extend('AdminDetails');
/** The detail panel's requests: one at a time (useKeyGroup). */
type UserDetailsKey = 'copy' | 'grant';
const GRANT_KEY = 'grant' satisfies UserDetailsKey;
const GRANT_HOLD = [GRANT_KEY] as const;

/** Keep uncertain grant identities intact across closing, logout and later retries. */
export function UserDetails({
  open,
  onExitComplete,
  user,
  onClose,
}: {
  open: boolean;
  onExitComplete: () => void;
  user: AdminUser;
  onClose: () => void;
}) {
  const model = useAdminRewardGrant(user.id);
  const { state, rewards } = model;
  const keys = useKeyGroup('用户详情');
  async function copyId() {
    try {
      await navigator.clipboard.writeText(user.id);
    } catch (cause: unknown) {
      handleError(cause, { label: '复制用户 ID', logger: adminLog });
    }
  }
  return (
    <KeyGroupProvider group={keys}>
      <PanelDialog
        height="expandable"
        unsavedChanges={{
          isDirty: model.hasUnsavedGrant,
          // Leaving mid-grant would drop its outcome; copying the id leaves it closable.
          isSubmitting: keys.holds(GRANT_HOLD),
        }}
        open={open}
        onExitComplete={onExitComplete}
        presentation="side"
        title={user.displayName ?? '匿名用户'}
        onClose={onClose}
        footer={null}
      >
        <header className="admin-detail-head">
          <Badge tone="muted">{user.isAnonymous ? '匿名用户' : '已注册'}</Badge>
        </header>
        <div className="admin-stats-grid admin-detail-stats">
          <StatTile label="等级" value={user.level} />
          <StatTile label="XP" value={user.xp} />
          <StatTile label="局数" value={user.gamesPlayed} />
        </div>
        <dl className="admin-details">
          <dt>用户 ID</dt>
          <dd className="admin-copy-value">
            <code>{user.id}</code>
            <IconButton
              variant="plain"
              size="sm"
              label="复制用户 ID"
              icon={<IconCopyOutline aria-hidden />}
              submit={{
                key: 'copy' satisfies UserDetailsKey,
                label: '复制用户 ID',
                action: copyId,
              }}
            />
          </dd>
          <dt>邮箱</dt>
          <dd>{user.email ?? '未绑定'}</dd>
          <dt>地区 · 节点</dt>
          <dd>
            {user.lastCountry ?? '未知'} · {user.lastColo ?? '未知'}
          </dd>
          <dt>注册</dt>
          <dd>
            <DateLabel value={user.createdAt} />
          </dd>
          <dt>最近活跃</dt>
          <dd>
            <DateLabel value={user.updatedAt} />
          </dd>
        </dl>
        <section className="admin-detail-section">
          <PlacedHeading className="admin-section-title">发放奖励</PlacedHeading>
          <AsyncBoundary query={rewards}>
            {(data) => (
              <div className="admin-stats-grid admin-detail-stats admin-balance-grid">
                <StatTile label={LABELS.normal} value={data.normalPacks} />
                <StatTile label={LABELS.golden} value={data.goldenPacks} />
              </div>
            )}
          </AsyncBoundary>
          <NestedHeadings>
            <RewardForm model={model} keys={keys} />
          </NestedHeadings>
        </section>
        <section className="admin-detail-section">
          <PlacedHeading className="admin-section-title">最近 20 条发放记录</PlacedHeading>
          {rewards.data !== undefined && (
            <ul className="admin-reward-history">
              {rewards.data.grants.length === 0 && <li className="admin-muted">暂无发放记录</li>}
              {rewards.data.grants.map((grant) => (
                <li key={grant.id}>
                  <div>
                    <Badge tone="success">
                      {(grant.unit === 'pack' ? LABELS : TICKET_LABELS)[grant.packType]} +
                      {grant.count}
                    </Badge>
                    <DateLabel value={grant.createdAt} />
                  </div>
                  <p>{grant.reason}</p>
                  <small>
                    {grant.balanceBefore} → {grant.balanceAfter} · <code>{grant.id}</code>
                  </small>
                </li>
              ))}
            </ul>
          )}
        </section>
        {state.kind === 'unresolved' && (
          <p className="admin-muted">请重试同一笔发放，避免重复奖励。</p>
        )}
      </PanelDialog>
    </KeyGroupProvider>
  );
}

function RewardForm({
  model,
  keys,
}: {
  model: ReturnType<typeof useAdminRewardGrant>;
  keys: KeyGroup;
}) {
  const id = useId();
  const { state } = model;
  const grant: SubmitKey = { key: GRANT_KEY, label: '发放奖励', action: model.submit };
  return (
    <div className="admin-reward-form">
      {state.kind === 'draft' && (
        <>
          <SegmentedChoice
            label="奖励类型"
            value={model.packType}
            options={PACK_TYPE_OPTIONS}
            onValueChange={model.setPackType}
          />
          <label htmlFor={`${id}-count`}>奖励数量</label>
          <TextField
            id={`${id}-count`}
            inputMode="numeric"
            value={model.count}
            onChange={(event) => model.setCount(event.target.value)}
          />
          <label htmlFor={`${id}-reason`}>发放备注</label>
          <TextArea
            id={`${id}-reason`}
            rows={3}
            maxLength={200}
            value={model.reason}
            onChange={(event) => model.setReason(event.target.value)}
          />
          <Button onClick={model.review}>核对发放</Button>
        </>
      )}
      {(state.kind === 'review' || state.kind === 'unresolved') && (
        <>
          <PlacedHeading className="admin-section-title">
            {state.kind === 'review' ? '确认发放' : '待确认发放'}
          </PlacedHeading>
          <p>
            {LABELS[state.input.packType]} +{state.input.count}
          </p>
          <p>{state.input.reason}</p>
          <small className="admin-mono">发放编号：{state.input.id}</small>
          <Button submit={grant}>
            {keys.lookOf(grant.key).busy
              ? '正在发放…'
              : state.kind === 'review'
                ? '确认发放奖励'
                : '重试本次发放'}
          </Button>
          {state.kind === 'review' && (
            <Button variant="secondary" onClick={model.edit}>
              返回修改
            </Button>
          )}
        </>
      )}
      {state.kind === 'success' && (
        <>
          <p role="status">
            发放成功：{LABELS[state.grant.packType]} +{state.grant.count}
          </p>
          <p>
            {state.grant.balanceBefore} → {state.grant.balanceAfter}
          </p>
          <Button variant="secondary" onClick={model.edit}>
            新建发放
          </Button>
        </>
      )}
      {model.error !== null && (
        <p role="alert" className="admin-error">
          {model.error}
        </p>
      )}
    </div>
  );
}
