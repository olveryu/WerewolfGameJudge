/**
 * NotepadPanel — one card per seat: seat number (opens the role-guess picker) with the guessed
 * role badge, the sheriff-candidate tag, and an auto-growing speech note. The card tint follows
 * the guessed role's faction. Receives notepad state and callbacks; never persists.
 */
import './NotepadPanel.css';
import './faction.css';

import type { RoleId } from '@game-judge/game-engine/games/werewolf/public';
import { useState } from 'react';

import { Chip } from '@/components/Chip';
import { PickerSheet } from '@/components/PickerSheet';
import { Pressable } from '@/components/Pressable';
import { TextArea } from '@/components/TextArea';
import { useOverlayContent } from '@/components/useOverlayContent';
import { FACTION_COLOR_MAP } from '@/games/werewolf/screens/ConfigScreen/configHelpers';
import type {
  NotepadSheriffCandidateStatus,
  NotepadSheriffCandidateStatuses,
  RoleTagInfo,
  WerewolfNotepadState,
} from '@/games/werewolf/state/WerewolfNotepadState';
import IconCloseCircleOutline from '~icons/ion/close-circle-outline';

function sheriffStatusLabel(
  status: NotepadSheriffCandidateStatus | null,
  isAuthoritative: boolean,
): string {
  if (status === 'withdrawn') return '退水';
  if (isAuthoritative && status === null) return '未上警';
  return '上警';
}

function NotepadCard({
  seat,
  sheriffCandidateStatus,
  isSheriffCandidateStatusAuthoritative,
  selectedTag,
  noteText,
  onNoteChange,
  onToggleHand,
  onSeatPress,
}: {
  readonly seat: number;
  readonly sheriffCandidateStatus: NotepadSheriffCandidateStatus | null;
  readonly isSheriffCandidateStatusAuthoritative: boolean;
  readonly selectedTag: RoleTagInfo | null;
  readonly noteText: string;
  readonly onNoteChange: (seat: number, text: string) => void;
  readonly onToggleHand: (seat: number) => void;
  readonly onSeatPress: (seat: number) => void;
}) {
  const isRegistered = sheriffCandidateStatus === 'registered';
  const statusLabel = sheriffStatusLabel(
    sheriffCandidateStatus,
    isSheriffCandidateStatusAuthoritative,
  );

  return (
    <li
      className="notepad-card"
      data-faction={selectedTag === null ? undefined : FACTION_COLOR_MAP[selectedTag.faction]}
    >
      <div className="notepad-card-header">
        <Pressable
          aria-haspopup="dialog"
          aria-label={`${seat}号 角色猜测：${selectedTag?.shortName ?? '未选择'}`}
          onClick={() => onSeatPress(seat)}
        >
          <span className="notepad-seat-button">
            <span className="notepad-seat-number">{seat}</span>
            <span className="notepad-role-badge" data-empty={selectedTag === null}>
              {selectedTag?.shortName ?? '+'}
            </span>
          </span>
        </Pressable>
        {isSheriffCandidateStatusAuthoritative ? (
          <span className="notepad-hand-tag" data-active={isRegistered}>
            {statusLabel}
          </span>
        ) : (
          <Chip
            pressed={isRegistered}
            aria-label={`${seat}号上警`}
            onClick={() => onToggleHand(seat)}
          >
            {statusLabel}
          </Chip>
        )}
      </div>
      <div className="notepad-note">
        <TextArea
          height="auto"
          tone="quiet"
          rows={1}
          value={noteText}
          placeholder="发言"
          aria-label={`${seat}号发言`}
          onChange={(event) => onNoteChange(seat, event.target.value)}
        />
      </div>
    </li>
  );
}

function RolePickerSheet({
  open,
  onExitComplete,
  seat,
  selectedRoleId,
  roleTags,
  onSelect,
  onClose,
}: {
  readonly open: boolean;
  readonly onExitComplete: () => void;
  readonly seat: number;
  readonly selectedRoleId: RoleId | null;
  readonly roleTags: readonly RoleTagInfo[];
  readonly onSelect: (seat: number, roleId: RoleId | null) => void;
  readonly onClose: () => void;
}) {
  return (
    <PickerSheet
      open={open}
      title={`座位 ${seat} · 角色猜测`}
      onClose={onClose}
      onExitComplete={onExitComplete}
      header={{ description: null, closeLabel: '关闭角色猜测' }}
    >
      <div className="notepad-role-grid">
        {roleTags.map((tag) => (
          <Chip
            key={tag.roleId}
            tone={FACTION_COLOR_MAP[tag.faction]}
            pressed={selectedRoleId === tag.roleId}
            onClick={() => onSelect(seat, tag.roleId)}
          >
            {tag.shortName}
          </Chip>
        ))}
        <Chip aria-label="清除角色" onClick={() => onSelect(seat, null)}>
          <IconCloseCircleOutline aria-hidden />
        </Chip>
      </div>
    </PickerSheet>
  );
}

export function NotepadPanel({
  state,
  playerCount,
  roleTags,
  sheriffCandidateStatuses,
  isSheriffCandidateStatusAuthoritative,
  onNoteChange,
  onToggleHand,
  onSetRole,
  scroll,
}: {
  readonly state: WerewolfNotepadState;
  readonly playerCount: number;
  readonly roleTags: readonly RoleTagInfo[];
  readonly sheriffCandidateStatuses: NotepadSheriffCandidateStatuses;
  readonly isSheriffCandidateStatusAuthoritative: boolean;
  readonly onNoteChange: (seat: number, text: string) => void;
  readonly onToggleHand: (seat: number) => void;
  readonly onSetRole: (seat: number, roleId: RoleId | null) => void;
  /**
   * `self`: the seat list is the page's one scroller (the standalone page, its records pinned
   * below). `parent`: the list flows in a scrolling container (the room dialog's body).
   */
  readonly scroll: 'self' | 'parent';
}) {
  const [pickerSeat, setPickerSeat] = useState<number | null>(null);
  const picker = useOverlayContent(pickerSeat);
  const seats = Array.from({ length: playerCount }, (_, index) => index + 1);

  const findTag = (roleId: RoleId | null): RoleTagInfo | null =>
    roleId === null ? null : (roleTags.find((tag) => tag.roleId === roleId) ?? null);

  return (
    <div className="notepad-panel" data-scroll={scroll}>
      <ul className="notepad-list">
        {seats.map((seat) => (
          <NotepadCard
            key={seat}
            seat={seat}
            sheriffCandidateStatus={sheriffCandidateStatuses[seat] ?? null}
            isSheriffCandidateStatusAuthoritative={isSheriffCandidateStatusAuthoritative}
            selectedTag={findTag(state.roleGuesses[seat] ?? null)}
            noteText={state.playerNotes[seat] ?? ''}
            onNoteChange={onNoteChange}
            onToggleHand={onToggleHand}
            onSeatPress={setPickerSeat}
          />
        ))}
      </ul>
      {picker.content !== null && (
        <RolePickerSheet
          open={picker.open}
          onExitComplete={picker.onExitComplete}
          seat={picker.content}
          selectedRoleId={state.roleGuesses[picker.content] ?? null}
          roleTags={roleTags}
          onSelect={(seat, roleId) => {
            onSetRole(seat, roleId);
            setPickerSeat(null);
          }}
          onClose={() => setPickerSeat(null)}
        />
      )}
    </div>
  );
}
