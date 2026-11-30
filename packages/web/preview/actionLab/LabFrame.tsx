/** The phone every variant shares: meter, header, status and seats; a variant supplies the rest. */
import './actionLab.css';

import { type ReactNode, useState } from 'react';

import { AccountEntryButton } from '@/components/avatar/AccountAvatar';
import { Button } from '@/components/Button';
import { IconButton } from '@/components/IconButton';
import { OptionRow } from '@/components/OptionRow';
import { PickerSheet } from '@/components/PickerSheet';
import { Pressable } from '@/components/Pressable';
import { RoomCompactStatus } from '@/features/room/components/RoomCompactStatus';
import { showDismissAlert } from '@/utils/alertPresets';
import IconChevronBack from '~icons/ion/chevron-back';

import {
  LAB_HOST_TOOL_LABELS,
  LAB_OWN_SEAT,
  LAB_SEAT_COUNT,
  type LabScenario,
  listUtilityLabels,
} from './scenarios';
import { type LabSession, useLabMeter } from './useLabSession';

const SEATS = Array.from({ length: LAB_SEAT_COUNT }, (_, index) => index + 1);
const SEAT_COLUMNS = 4;

/** Names an entry the lab does not build, so pressing it still answers. */
export function openLabEntry(label: string): void {
  showDismissAlert(label, '这里会打开对应内容（示意入口）');
}

export interface LabSeatBoardProps {
  /** Seats that accept a tap now; null while no seat can be picked. */
  readonly eligible: readonly number[] | null;
  readonly selected: number | null;
  readonly onSeatTap: (seat: number) => void;
  /** Content anchored under one seat (the target-first variant's action). */
  readonly renderSeatPopover?: (seat: number) => ReactNode;
}

function LabSeatBoard({ eligible, selected, onSeatTap, renderSeatPopover }: LabSeatBoardProps) {
  return (
    <ul className="lab-seats" data-picking={eligible !== null}>
      {SEATS.map((seat) => {
        const isEligible = eligible?.includes(seat) ?? false;
        const column = (seat - 1) % SEAT_COLUMNS;
        const face = (
          <span className="lab-seat-content">
            <span className="lab-seat-face">
              <span className="lab-seat-number">{seat}</span>
            </span>
            <span className="lab-seat-name">玩家{seat}</span>
          </span>
        );
        return (
          <li
            key={seat}
            className="lab-seat"
            data-own={seat === LAB_OWN_SEAT}
            data-eligible={isEligible}
            data-selected={selected === seat}
            data-edge={column === 0 ? 'start' : column === SEAT_COLUMNS - 1 ? 'end' : 'center'}
          >
            {isEligible ? (
              <Pressable
                fullWidth
                aria-pressed={selected === seat}
                aria-label={`${seat}号`}
                onClick={() => onSeatTap(seat)}
              >
                {face}
              </Pressable>
            ) : (
              face
            )}
            {renderSeatPopover?.(seat)}
          </li>
        );
      })}
    </ul>
  );
}

function LabMeter() {
  const { taps, dialogs } = useLabMeter();
  return (
    <div className="lab-meter" data-lab-meter>
      <span>
        点击 <strong>{taps}</strong> 次 · 确认弹窗 <strong>{dialogs}</strong> 个
      </span>
      <Button variant="text" size="xs" onClick={() => window.location.reload()}>
        重来
      </Button>
    </div>
  );
}

interface LabMenuSection {
  readonly title: string;
  readonly labels: readonly string[];
}

/** The room menu's sections: read-only entries for everyone, then the host's tools. */
function listMenuSections(scenario: LabScenario): readonly LabMenuSection[] {
  return [
    { title: '本局', labels: listUtilityLabels(scenario) },
    ...(scenario.isHost ? [{ title: '主持', labels: LAB_HOST_TOOL_LABELS }] : []),
  ];
}

/**
 * Everything that is not the viewer's turn, behind one header key beside the account entry:
 * the same place stage rooms already keep their menu.
 */
export function LabHeaderMenu({ scenario }: { readonly scenario: LabScenario }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="sm" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        菜单
      </Button>
      <PickerSheet open={open} title="菜单" onClose={() => setOpen(false)}>
        <div className="lab-menu-list">
          {listMenuSections(scenario).map((section) => (
            <section key={section.title} className="lab-menu-section" aria-label={section.title}>
              <h3 className="lab-menu-heading">{section.title}</h3>
              {section.labels.map((label) => (
                <OptionRow
                  key={label}
                  label={label}
                  selected={false}
                  showCheck={false}
                  onPress={() => {
                    setOpen(false);
                    openLabEntry(label);
                  }}
                />
              ))}
            </section>
          ))}
        </div>
      </PickerSheet>
    </>
  );
}

export function LabFrame({
  session,
  seats,
  headerActions = null,
  cover = null,
  children,
}: {
  readonly session: LabSession;
  readonly seats: LabSeatBoardProps;
  readonly headerActions?: ReactNode;
  /** A layer over the seats and the bottom area (the takeover variant's screen). */
  readonly cover?: ReactNode;
  readonly children: ReactNode;
}) {
  const { scenario, outcome } = session;
  const message =
    outcome.kind === 'done' ? `已提交：${outcome.summary}，等待其他玩家` : scenario.instruction;
  return (
    <div className="lab-phone">
      <LabMeter />
      <header className="lab-header page-header-surface">
        <IconButton label="离开房间" icon={<IconChevronBack aria-hidden />} />
        <h1 className="lab-header-title">房间 1234</h1>
        <div className="lab-header-actions">
          {headerActions}
          <AccountEntryButton
            user={null}
            onPress={() => openLabEntry('设置')}
            testId="lab-account-entry"
          />
        </div>
      </header>
      <div className="lab-status">
        <RoomCompactStatus
          context={scenario.context}
          message={message}
          progress={scenario.progress}
          pendingSeats={null}
          icon={scenario.isLobby ? 'time-outline' : 'moon-outline'}
          notices={[]}
          tracks={[]}
          footnote={null}
          inline={false}
          statusTestId="lab-status"
        />
      </div>
      <div className="lab-body">
        <div className="lab-board">
          <LabSeatBoard
            eligible={seats.eligible}
            selected={seats.selected}
            onSeatTap={seats.onSeatTap}
            renderSeatPopover={seats.renderSeatPopover}
          />
        </div>
        {children}
        {cover}
      </div>
    </div>
  );
}

/** A private notice printed on the page with its one acknowledgement key. */
export function LabInlineNotice({
  kicker,
  text,
  onAcknowledge,
}: {
  readonly kicker: string;
  readonly text: string;
  readonly onAcknowledge: () => void;
}) {
  return (
    <>
      <p className="lab-kicker">{kicker}</p>
      <h2 className="lab-title">{text}</h2>
      <Button size="lg" fullWidth onClick={onAcknowledge}>
        知道了
      </Button>
    </>
  );
}
