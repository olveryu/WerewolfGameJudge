import './MaintenancePage.css';

import pines from '@/assets/journal/pines.svg';
import { Button } from '@/components/Button';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { useGroupHold } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { Pressable } from '@/components/Pressable';
import { useAdminShortcut } from '@/features/admin/hooks/useAdminShortcut';
import { formatMaintenanceEnd, type MaintenanceConfig } from '@/features/maintenance/maintenance';

interface MaintenancePageProps {
  configuration: MaintenanceConfig;
  /** 检查是否恢复 (the live gate only; the admin preview has none). */
  refreshKey?: SubmitKey;
  error?: string;
  preview?: boolean;
  onOpenAdmin?: () => void;
}

function openAdmin(): void {
  window.location.assign('/admin');
}

/** 检查是否恢复: reads 正在检查… while any read of the status runs (the gate's polls hold it too). */
function RefreshKey({ refreshKey }: { readonly refreshKey: SubmitKey }) {
  const isChecking = useGroupHold('MaintenancePage', 'any');
  return <Button submit={refreshKey}>{isChecking ? '正在检查…' : '检查是否恢复'}</Button>;
}

/** Standalone maintenance notice; also used as the administrator's live preview. */
export function MaintenancePage({
  configuration,
  refreshKey,
  error,
  preview = false,
  onOpenAdmin = openAdmin,
}: MaintenancePageProps) {
  const { onPress } = useAdminShortcut(onOpenAdmin);
  return (
    <section className={`maintenance-page${preview ? ' maintenance-page-preview' : ''}`}>
      <div className="maintenance-orbit">
        <Pressable aria-label="进入管理后台（连续点击四次）" onClick={onPress} disabled={preview}>
          <span className="maintenance-moon">
            <InkIcon name="moon" />
          </span>
        </Pressable>
        <span className="maintenance-star maintenance-star-one" aria-hidden />
        <span className="maintenance-star maintenance-star-two" aria-hidden />
        <span className="maintenance-star maintenance-star-three" aria-hidden />
      </div>
      <div className="maintenance-card ink-scene">
        <InkWash src={pines} className="ink-landscape" />
        <span className="maintenance-eyebrow">中场休息 · 很快再见</span>
        <h1>系统维护中</h1>
        <p className="maintenance-description">{configuration.message}</p>
        <div className="maintenance-return">
          <InkIcon name="time" />
          <div>
            <span>预计恢复时间</span>
            <strong>{formatMaintenanceEnd(configuration.endsAt)}</strong>
          </div>
        </div>
        <p className="maintenance-note">让每一次相聚，都有更好的游戏体验。</p>
        {refreshKey !== undefined && <RefreshKey refreshKey={refreshKey} />}
        {error !== undefined && <p role="alert">{error}</p>}
      </div>
      <p className="maintenance-footer">
        {preview ? '维护页预览 · 保存后生效' : '恢复后将自动返回，无需反复刷新'}
      </p>
    </section>
  );
}
