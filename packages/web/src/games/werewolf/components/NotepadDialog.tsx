/**
 * NotepadDialog — the werewolf notepad, opened from the room's 「笔记」 key: one card per seat, the
 * manual vote notes and free text. `useNotepad` owns the local persistence.
 */
import './NotepadDialog.css';
import '@/games/werewolf/components/faction.css';

import { Button } from '@/components/Button';
import { InkIcon } from '@/components/InkIcon';
import { PanelDialog } from '@/components/PanelDialog';
import { TextArea } from '@/components/TextArea';
import { confirmAction } from '@/features/room/confirm';
import { buildNotepadSummary } from '@/games/werewolf/assistant/notepadSummary';
import { askWerewolfAssistantToAnalyseNotes } from '@/games/werewolf/assistant/werewolfAssistant';
import { NotepadPanel } from '@/games/werewolf/components/NotepadPanel';
import { type ActiveWerewolfNotepadRoom, useNotepad } from '@/games/werewolf/hooks/useNotepad';
import { useAssistantAvailable } from '@/services/assistant/assistantBridge';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

export function NotepadDialog({
  isSeated,
  activeNotepadRoom,
  open,
  onClose,
  onExitComplete,
}: {
  readonly activeNotepadRoom: ActiveWerewolfNotepadRoom;
  readonly isSeated: boolean;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onExitComplete: () => void;
}) {
  const notepad = useNotepad(activeNotepadRoom);
  const canAnalyseNotes = useAssistantAvailable('werewolf') && isSeated;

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
      drawing: 'crossedBook',
      body: '所有玩家的备注、身份猜测、随记和票型都会被清除，且无法恢复。',
      tone: 'danger',
      confirmText: '清除',
      onConfirm: notepad.clearAll,
    });

  // AI analysis and clear: one row of equal-width keys, the same component and size (md: the keys
  // replace 44px controls), pinned under the editor in the dialog footer.
  const actions = (
    <div className="notepad-actions">
      {canAnalyseNotes && (
        <Button
          data-testid={TESTIDS.werewolfNotepadAnalyse}
          variant="outline"
          onClick={handleAIAnalysis}
        >
          <InkIcon name="spark" />
          AI分析
        </Button>
      )}
      <Button
        data-testid={TESTIDS.werewolfNotepadClear}
        variant="danger-outline"
        onClick={confirmClear}
      >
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
      titleIllustration="quill"
      onClose={onClose}
      onExitComplete={onExitComplete}
      footer={actions}
      footerInset="flush"
    >
      <div className="notepad-public">
        <label>
          全局随记
          <TextArea
            height="auto"
            tone="note"
            rows={1}
            value={notepad.state.publicNoteLeft}
            onChange={(event) => notepad.setPublicNoteLeft(event.target.value)}
            placeholder="例：1、2 号对跳"
            aria-label="自由记录"
          />
        </label>
        <label>
          手记票型
          <TextArea
            height="auto"
            tone="note"
            rows={1}
            value={notepad.state.publicNoteRight}
            onChange={(event) => notepad.setPublicNoteRight(event.target.value)}
            placeholder="例：3、5 投给1号"
            aria-label="投票记录"
            data-testid={TESTIDS.werewolfNotepadVoteNotes}
          />
        </label>
      </div>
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
    </PanelDialog>
  );
}
