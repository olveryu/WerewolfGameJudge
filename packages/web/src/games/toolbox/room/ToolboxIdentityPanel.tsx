/** 本人身份弹窗：只展示服务端分配给当前用户的手牌。 */
import './ToolboxIdentityPanel.css';

import type { ToolboxIdentityConfig } from '@game-judge/game-engine/games/toolbox/public';

import { Button } from '@/components/Button';
import { PanelDialog } from '@/components/PanelDialog';

export function ToolboxIdentityViewDialog({
  config,
  hand,
  open,
  onClose,
  onExitComplete,
}: {
  readonly config: ToolboxIdentityConfig;
  readonly hand: readonly number[];
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onExitComplete: () => void;
}) {
  return (
    <PanelDialog
      open={open}
      title="我的身份"
      subtitle="只有你能看到自己的身份"
      onClose={onClose}
      onExitComplete={onExitComplete}
      footer={
        <Button variant="secondary" onClick={onClose}>
          完成
        </Button>
      }
    >
      <ol role="list" className="toolbox-draw-cards" aria-label="我的身份牌">
        {hand.map((identityIndex, order) => {
          const identity = config.identities[identityIndex];
          if (identity === undefined)
            throw new Error(
              `[FAIL-FAST] Toolbox hand index ${identityIndex} is outside the round's identity config`,
            );
          return (
            <li key={order}>
              <strong>{identity.name}</strong>
              {identity.description !== '' && <p>{identity.description}</p>}
            </li>
          );
        })}
      </ol>
    </PanelDialog>
  );
}
