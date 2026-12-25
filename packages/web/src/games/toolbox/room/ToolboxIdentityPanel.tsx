/** 本人身份（看一眼的底部抽屉）：只展示服务端分配给当前用户的手牌。 */
import './ToolboxIdentityPanel.css';

import type { ToolboxIdentityConfig } from '@game-judge/game-engine/games/toolbox/public';

import { ActionArt } from '@/components/ActionArt';
import { InfoSheet } from '@/components/InfoSheet';
import { TESTIDS } from '@/testids';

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
    <InfoSheet
      open={open}
      title="我的身份"
      header={{ description: '只有你能看到自己的身份', closeLabel: '关闭详情' }}
      onClose={onClose}
      onExitComplete={onExitComplete}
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
              <ActionArt name="cards" />
              <strong className="ink-underline" data-testid={TESTIDS.toolboxHand}>
                {identity.name}
              </strong>
              {identity.description !== '' && <p>{identity.description}</p>}
            </li>
          );
        })}
      </ol>
    </InfoSheet>
  );
}
