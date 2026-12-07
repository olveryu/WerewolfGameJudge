import '@/components/PaperboardPanel.css';
import './ToolboxRoster.css';

import { useId } from 'react';

import { Avatar } from '@/components/avatar/Avatar';
import { IconButton } from '@/components/IconButton';
import type { SubmitKey } from '@/components/keyPress';
import IconPersonRemoveOutline from '~icons/ion/person-remove-outline';

export interface ToolboxRosterMember {
  readonly id: string;
  readonly name: string;
  readonly avatarUrl: string | null;
  readonly seated: boolean;
}

export function ToolboxRoster({
  members,
  viewerId,
  isHost,
  isLocked,
  removeKey,
}: {
  readonly members: readonly ToolboxRosterMember[];
  readonly viewerId: string;
  readonly isHost: boolean;
  readonly isLocked: boolean;
  /** A member's remove key, bound to the room command it submits (commandSubmitKey). */
  readonly removeKey: (id: string) => SubmitKey;
}) {
  const titleId = useId();
  return (
    <section className="toolbox-roster paperboard-panel" aria-labelledby={titleId}>
      <header className="toolbox-roster-heading">
        <h2 id={titleId}>参与名单</h2>
      </header>
      {([true, false] as const).map((seated) => {
        const group = members.filter((member) => member.seated === seated);
        const label = seated ? '已入座' : '未入座';
        if (group.length === 0) return null;
        return (
          <div className="toolbox-roster-group" data-seated={seated} key={label}>
            <h3>
              {label} <span>{group.length} 人</span>
            </h3>
            <ul role="list" aria-label={label}>
              {group.map((member) => (
                <li key={member.id}>
                  <span className="toolbox-roster-portrait" aria-hidden>
                    <Avatar userId={member.id} avatarUrl={member.avatarUrl} size={32} />
                  </span>
                  <span className="toolbox-roster-name">
                    {member.name}
                    {member.id === viewerId ? '（你）' : ''}
                  </span>
                  {isHost && !isLocked && member.id !== viewerId && member.seated && (
                    <span className="toolbox-roster-remove">
                      <IconButton
                        size="sm"
                        variant="plain"
                        label={`移除 ${member.name} 的入座`}
                        icon={<IconPersonRemoveOutline aria-hidden />}
                        submit={removeKey(member.id)}
                      />
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
