/**
 * NotepadScreen — the werewolf notepad page, opened from the room's 「笔记」 button: one card per
 * seat, the shared public notes, and the faction legend. Reads the active room snapshot;
 * `useNotepad` owns the local persistence.
 */
import './NotepadScreen.css';
import '@/games/werewolf/components/faction.css';

import { getRoleCard } from '@game-judge/game-engine/games/werewolf/public';
import { useParams } from 'react-router';

import { Button } from '@/components/Button';
import { IconButton } from '@/components/IconButton';
import { PanelDialog } from '@/components/PanelDialog';
import { ScreenHeader } from '@/components/ScreenHeader';
import { TextArea } from '@/components/TextArea';
import { confirmAction } from '@/features/room/confirm';
import { useRoomLinkSnapshot } from '@/features/room/controllers/useRoomLinkSnapshot';
import { roomPath } from '@/features/room/navigation/roomFlowNavigation';
import { buildNotepadSummary } from '@/games/werewolf/components/AIChatBubble/notepadSummary';
import { NotepadPanel } from '@/games/werewolf/components/NotepadPanel';
import { type ActiveWerewolfNotepadRoom, useNotepad } from '@/games/werewolf/hooks/useNotepad';
import type { WerewolfRoomSession } from '@/games/werewolf/model/WerewolfRoomSession';
import { parseWerewolfNotepadRouteParams } from '@/games/werewolf/navigation/werewolfGameNavigation';
import { requestAIChatMessage, useAIChatAvailable } from '@/games/werewolf/services/aiChatBridge';
import { getWerewolfUserSeat } from '@/games/werewolf/state/getWerewolfUserSeat';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';
import IconClipboardOutline from '~icons/ion/clipboard-outline';
import IconSparklesOutline from '~icons/ion/sparkles-outline';
import IconTrashOutline from '~icons/ion/trash-outline';

const LEGEND = [
  { faction: 'god', label: '神职' },
  { faction: 'villager', label: '平民' },
  { faction: 'wolf', label: '狼人' },
  { faction: 'third', label: '第三方' },
] as const;

export function NotepadScreen({ session }: { readonly session: WerewolfRoomSession }) {
  const { roomCode } = parseWerewolfNotepadRouteParams(useParams());
  const room = useRoomLinkSnapshot(session);
  const activeNotepadRoom =
    room.phase === 'ready' && room.identity.room.roomCode === roomCode
      ? {
          userId: room.identity.userId,
          roomId: room.identity.room.roomId,
          gameState: room.room.state,
        }
      : null;
  return (
    <WerewolfNotepad activeNotepadRoom={activeNotepadRoom} surface={{ kind: 'page', roomCode }} />
  );
}

/** Renders the same editor and storage controller in the full page or the room dialog. */
export function WerewolfNotepad({
  activeNotepadRoom,
  surface,
}: {
  readonly activeNotepadRoom: ActiveWerewolfNotepadRoom | null;
  readonly surface:
    | { readonly kind: 'page'; readonly roomCode: string }
    | {
        readonly kind: 'dialog';
        readonly open: boolean;
        readonly onClose: () => void;
        readonly onExitComplete: () => void;
      };
}) {
  const notepad = useNotepad(activeNotepadRoom);
  const isAIChatAvailable = useAIChatAvailable();

  const handleAIAnalysis = () => {
    const gameState = activeNotepadRoom?.gameState ?? null;
    // The recorder's own identity, from their seat.
    const mySeat = getWerewolfUserSeat(gameState, activeNotepadRoom?.userId ?? null);
    const myRole = mySeat !== null ? gameState?.players[mySeat]?.role : undefined;
    const myRoleInfo =
      mySeat !== null && myRole
        ? { seat: mySeat + 1, roleName: getRoleCard(myRole).displayName }
        : undefined;

    const summary = buildNotepadSummary(
      notepad.state,
      notepad.playerCount,
      myRoleInfo,
      notepad.sheriffCandidateStatuses,
    );
    if (!summary) {
      showNoticeToast('笔记为空', '请先记录一些笔记再进行分析');
      return;
    }

    confirmAction({
      label: '让 AI 分析笔记',
      body: '笔记将发送给 AI。',
      onConfirm: () => {
        requestAIChatMessage({
          fullText: summary,
          displayText: '分析我的笔记',
          maxTokens: 10000,
        });
      },
    });
  };

  const actions = (
    <>
      {isAIChatAvailable && (
        <Button variant="outline" size="sm" onClick={handleAIAnalysis}>
          <IconSparklesOutline aria-hidden />
          AI分析
        </Button>
      )}
      <IconButton
        label="清除笔记"
        icon={<IconTrashOutline aria-hidden />}
        onClick={notepad.clearAll}
      />
    </>
  );
  const editor = (
    <>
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

      <section className="notepad-public" aria-labelledby="notepad-public-label">
        <h2 id="notepad-public-label" className="notepad-public-label">
          <IconClipboardOutline aria-hidden /> 记录
        </h2>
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

      <footer className="notepad-legend">
        {LEGEND.map(({ faction, label }) => (
          <span key={faction} className="notepad-legend-item" data-faction={faction}>
            <span className="notepad-legend-dot" aria-hidden />
            {label}
          </span>
        ))}
      </footer>
    </>
  );
  return surface.kind === 'page' ? (
    <div className="notepad-page">
      <ScreenHeader title="笔记" parentPath={roomPath(surface.roomCode)}>
        {actions}
      </ScreenHeader>
      {editor}
    </div>
  ) : (
    <PanelDialog
      open={surface.open}
      title="笔记"
      onClose={surface.onClose}
      onExitComplete={surface.onExitComplete}
      dismissOnEscape
      footer={actions}
    >
      {editor}
    </PanelDialog>
  );
}
