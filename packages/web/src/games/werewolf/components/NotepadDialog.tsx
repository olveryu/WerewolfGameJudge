/**
 * NotepadDialog — the werewolf notepad, opened from the room's 「笔记」 key: one card per seat, the
 * shared public notes, and the faction legend. `useNotepad` owns the local persistence.
 */
import './NotepadDialog.css';
import '@/games/werewolf/components/faction.css';

import { getWerewolfUserSeat } from '@game-judge/game-engine/games/werewolf/public';

import { Button } from '@/components/Button';
import { InkIcon } from '@/components/InkIcon';
import { PanelDialog } from '@/components/PanelDialog';
import { PlacedHeading } from '@/components/SectionHeading';
import { TextArea } from '@/components/TextArea';
import { confirmAction } from '@/features/room/confirm';
import { buildNotepadSummary } from '@/games/werewolf/assistant/notepadSummary';
import { askWerewolfAssistantToAnalyseNotes } from '@/games/werewolf/assistant/werewolfAssistant';
import { NotepadPanel } from '@/games/werewolf/components/NotepadPanel';
import { type ActiveWerewolfNotepadRoom, useNotepad } from '@/games/werewolf/hooks/useNotepad';
import { useAssistantAvailable } from '@/services/assistant/assistantBridge';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

const LEGEND = [
  { faction: 'god', label: '神职' },
  { faction: 'villager', label: '平民' },
  { faction: 'wolf', label: '狼人' },
  { faction: 'third', label: '第三方' },
] as const;

export function NotepadDialog({
  activeNotepadRoom,
  open,
  onClose,
  onExitComplete,
}: {
  readonly activeNotepadRoom: ActiveWerewolfNotepadRoom;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onExitComplete: () => void;
}) {
  const notepad = useNotepad(activeNotepadRoom);
  const canAnalyseNotes =
    useAssistantAvailable('werewolf') &&
    getWerewolfUserSeat(activeNotepadRoom.gameState, activeNotepadRoom.userId) !== null;

  const handleAIAnalysis = () => {
    const notes = buildNotepadSummary(
      notepad.state,
      notepad.playerCount,
      notepad.sheriffCandidateStatuses,
    );
    if (notes === null) {
      showNoticeToast('笔记为空', '请先记录一些笔记再进行分析');
      return;
    }
    askWerewolfAssistantToAnalyseNotes(notes);
  };

  const confirmClear = () =>
    confirmAction({
      label: '清除本局笔记？',
      body: '所有座位的笔记和记录都会清空，不能撤销。',
      tone: 'danger',
      confirmText: '清除',
      onConfirm: notepad.clearAll,
    });

  // AI analysis and clear: one row of equal-width keys, the same component and size (md: the keys
  // replace 44px controls), pinned under the editor in the dialog footer.
  const actions = (
    <div className="notepad-actions">
      {canAnalyseNotes && (
        <Button variant="outline" onClick={handleAIAnalysis}>
          <InkIcon name="spark" />
          AI分析
        </Button>
      )}
      <Button variant="danger-outline" onClick={confirmClear}>
        <InkIcon name="trash" />
        清除笔记
      </Button>
    </div>
  );
  return (
    <PanelDialog
      height="full"
      unsavedChanges={null}
      open={open}
      title="笔记"
      onClose={onClose}
      onExitComplete={onExitComplete}
      footer={actions}
    >
      <NotepadPanel
        state={notepad.state}
        playerCount={notepad.playerCount}
        roleTags={notepad.roleTags}
        sheriffCandidateStatuses={notepad.sheriffCandidateStatuses}
        isSheriffCandidateStatusAuthoritative={notepad.isSheriffCandidateStatusAuthoritative}
        onNoteChange={notepad.setNote}
        onToggleHand={notepad.toggleHand}
        onSetRole={notepad.setRole}
      />

      <section className="notepad-public">
        <PlacedHeading className="notepad-public-label">
          <InkIcon name="pen" /> 记录
        </PlacedHeading>
        <div className="notepad-public-row">
          <TextArea
            rows={3}
            value={notepad.state.publicNoteLeft}
            onChange={(event) => notepad.setPublicNoteLeft(event.target.value)}
            placeholder="自由记录"
            aria-label="自由记录"
          />
          <TextArea
            rows={3}
            value={notepad.state.publicNoteRight}
            onChange={(event) => notepad.setPublicNoteRight(event.target.value)}
            placeholder="投票记录"
            aria-label="投票记录"
            data-testid={TESTIDS.werewolfNotepadVoteNotes}
          />
        </div>
      </section>

      <div className="notepad-legend">
        {LEGEND.map(({ faction, label }) => (
          <span key={faction} className="notepad-legend-item" data-faction={faction}>
            <span className="notepad-legend-dot" aria-hidden />
            {label}
          </span>
        ))}
      </div>
    </PanelDialog>
  );
}
