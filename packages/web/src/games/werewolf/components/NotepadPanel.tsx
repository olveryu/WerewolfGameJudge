/**
 * NotepadPanel — one card per seat: seat number, role picker with the guessed
 * role badge, the sheriff-candidate tag, and an auto-growing speech note. The badge tint follows
 * the guessed role's faction. Receives notepad state and callbacks; never persists.
 */
import './NotepadPanel.css';
import './faction.css';

import { getRoleCard, type RoleId } from '@game-judge/game-engine/games/werewolf/public';
import { useState } from 'react';

import { Button } from '@/components/Button';
import { PickerSheet } from '@/components/PickerSheet';
import { Pressable } from '@/components/Pressable';
import { RolePortrait } from '@/components/RolePortrait';
import { TextArea } from '@/components/TextArea';
import { useOverlayContent } from '@/components/useOverlayContent';
import { FACTION_COLOR_MAP } from '@/games/werewolf/screens/ConfigScreen/configHelpers';
import type {
  NotepadSheriffCandidateStatus,
  NotepadSheriffCandidateStatuses,
  RoleTagInfo,
  WerewolfNotepadState,
} from '@/games/werewolf/state/WerewolfNotepadState';

import { getRolePortrait } from '../assets/roleAvatars';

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
      <span className="notepad-seat-number">{seat}</span>
      <Pressable
        aria-haspopup="dialog"
        aria-label={`${seat}号 角色猜测：${selectedTag ? getRoleCard(selectedTag.roleId).displayName : '未选择'}`}
        onClick={() => onSeatPress(seat)}
      >
        <span className="notepad-seat-button">
          <span className="notepad-role-badge" data-empty={selectedTag === null}>
            {selectedTag ? getRoleCard(selectedTag.roleId).displayName : '＋'}
          </span>
        </span>
      </Pressable>
      {isSheriffCandidateStatusAuthoritative ? (
        <span className="notepad-hand-tag" data-active={isRegistered}>
          {statusLabel}
        </span>
      ) : (
        <Pressable
          aria-pressed={isRegistered}
          aria-label={`${seat}号上警`}
          onClick={() => onToggleHand(seat)}
        >
          <span className="notepad-hand-key">
            <span className="notepad-hand-tag" data-active={isRegistered}>
              {statusLabel}
            </span>
          </span>
        </Pressable>
      )}
      <div className="notepad-note">
        <TextArea
          height="auto"
          tone="note"
          rows={1}
          value={noteText}
          placeholder={seat === 1 ? '例：报 5 号金水' : ''}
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
      title={`${seat}号 · 猜身份`}
      onClose={onClose}
      onExitComplete={onExitComplete}
      header={{ description: null, closeLabel: '关闭角色猜测' }}
    >
      <div className="notepad-role-grid">
        {roleTags.map((tag) => (
          <Pressable
            key={tag.roleId}
            fill
            aria-pressed={selectedRoleId === tag.roleId}
            onClick={() => onSelect(seat, tag.roleId)}
          >
            <span className="notepad-role-option" data-faction={FACTION_COLOR_MAP[tag.faction]}>
              <span className="notepad-role-portrait">
                <RolePortrait image={getRolePortrait(tag.roleId)} size="fill" />
              </span>
              {getRoleCard(tag.roleId).displayName}
            </span>
          </Pressable>
        ))}
      </div>
      <Button fullWidth variant="secondary" onClick={() => onSelect(seat, null)}>
        清除角色猜测
      </Button>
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
}: {
  readonly state: WerewolfNotepadState;
  readonly playerCount: number;
  readonly roleTags: readonly RoleTagInfo[];
  readonly sheriffCandidateStatuses: NotepadSheriffCandidateStatuses;
  readonly isSheriffCandidateStatusAuthoritative: boolean;
  readonly onNoteChange: (seat: number, text: string) => void;
  readonly onToggleHand: (seat: number) => void;
  readonly onSetRole: (seat: number, roleId: RoleId | null) => void;
}) {
  const [pickerSeat, setPickerSeat] = useState<number | null>(null);
  const picker = useOverlayContent(pickerSeat);
  const seats = Array.from({ length: playerCount }, (_, index) => index + 1);

  const findTag = (roleId: RoleId | null): RoleTagInfo | null =>
    roleId === null ? null : (roleTags.find((tag) => tag.roleId === roleId) ?? null);

  return (
    <div className="notepad-panel">
      <div className="notepad-columns" aria-hidden="true">
        <span>座号</span>
        <span>猜身份</span>
        <span>上警</span>
        <span>个人备注</span>
      </div>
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
