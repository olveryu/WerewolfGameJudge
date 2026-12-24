import '@/components/PaperboardPanel.css';
import './ToolboxRoster.css';

import { Avatar } from '@/components/avatar/Avatar';
import { IconButton } from '@/components/IconButton';
import { InkIcon } from '@/components/InkIcon';
import type { SubmitKey } from '@/components/keyPress';
import { NestedHeadings, PlacedHeading } from '@/components/SectionHeading';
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
  return (
    <section className="toolbox-roster paperboard-panel">
      <header className="toolbox-roster-heading">
        <PlacedHeading className="toolbox-roster-title">参与名单</PlacedHeading>
        <span>共 {members.length} 人</span>
      </header>
      <NestedHeadings>
        {([true, false] as const).map((seated) => {
          const group = members.filter((member) => member.seated === seated);
          const label = seated ? '已入座' : '未入座';
          if (group.length === 0) return null;
          return (
            <div className="toolbox-roster-group" data-seated={seated} key={label}>
              <PlacedHeading className="toolbox-roster-group-title">
                {label} <span>{group.length} 人</span>
              </PlacedHeading>
              <ul role="list" aria-label={label} className={seated ? 'ink-card' : undefined}>
                {group.map((member) => (
                  <li key={member.id}>
                    {seated && (
                      <span className="ink-number">
                        <InkIcon name="check" />
                      </span>
                    )}
                    <span className="toolbox-roster-portrait" aria-hidden>
                      <Avatar userId={member.id} avatarUrl={member.avatarUrl} size={32} />
                    </span>
                    <span className="toolbox-roster-name">
                      {member.name}
                      {member.id === viewerId ? '（你）' : ''}
                    </span>
                    {isHost && member.id === viewerId && (
                      <span className="toolbox-roster-host">房主</span>
                    )}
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
      </NestedHeadings>
    </section>
  );
}
