/**
 * notepadSummary - formats the notepad as the notes of a notepad-analysis ask
 *
 * Pure function, no side effects. Reads WerewolfNotepadState + role tags and outputs the notes
 * only: the analyst instructions and the recorder's own seat and role are added by the Worker
 * (from its prompt and the viewer's context), never here.
 */

import {
  getRoleCard,
  WEREWOLF_ASSISTANT_NOTEPAD_MAX_LENGTH,
} from '@game-judge/game-engine/games/werewolf/public';

import type {
  NotepadSheriffCandidateStatus,
  NotepadSheriffCandidateStatuses,
  WerewolfNotepadState,
} from '@/games/werewolf/state/WerewolfNotepadState';

function getSheriffCandidateStatus(
  state: WerewolfNotepadState,
  sheriffCandidateStatuses: NotepadSheriffCandidateStatuses | undefined,
  seat: number,
): NotepadSheriffCandidateStatus | undefined {
  if (sheriffCandidateStatuses !== undefined) return sheriffCandidateStatuses[seat];
  return state.handStates[seat] === true ? 'registered' : undefined;
}

/**
 * Build the notepad into the notes text of a notepad-analysis ask.
 * Returns null for empty notepad.
 */
export function buildNotepadSummary(
  state: WerewolfNotepadState,
  playerCount: number,
  sheriffCandidateStatuses?: NotepadSheriffCandidateStatuses,
): string | null {
  const seatLines: string[] = [];
  const registeredSeats: number[] = [];
  const withdrawnSeats: number[] = [];

  for (let seat = 1; seat <= playerCount; seat++) {
    const note = state.playerNotes[seat]?.trim();
    const sheriffCandidateStatus = getSheriffCandidateStatus(state, sheriffCandidateStatuses, seat);
    const roleGuess = state.roleGuesses[seat];

    if (sheriffCandidateStatus !== undefined) registeredSeats.push(seat);
    if (sheriffCandidateStatus === 'withdrawn') withdrawnSeats.push(seat);

    // Skip seats with no information at all
    if (!note && sheriffCandidateStatus === undefined && !roleGuess) continue;

    // Seat number (1-based)
    let label = `${seat}号位`;

    // Role guess
    if (roleGuess) {
      label += `（猜测：${getRoleCard(roleGuess).displayName}）`;
    }

    // Sheriff-election status
    if (sheriffCandidateStatus === 'registered') {
      label += '[上警]';
    } else if (sheriffCandidateStatus === 'withdrawn') {
      label += '[退水]';
    }

    seatLines.push(note ? `- ${label}：${note}` : `- ${label}`);
  }

  const publicLeft = state.publicNoteLeft.trim();
  const publicRight = state.publicNoteRight.trim();

  // Check if there's any content at all
  if (seatLines.length === 0 && !publicLeft && !publicRight) {
    return null;
  }

  const sections: string[] = [];

  if (seatLines.length > 0) {
    sections.push('## 玩家笔记');
    if (registeredSeats.length > 0) {
      sections.push(`上警玩家：${registeredSeats.map((seat) => `${seat}号`).join('、')}`);
    }
    if (withdrawnSeats.length > 0) {
      sections.push(`退水玩家：${withdrawnSeats.map((seat) => `${seat}号`).join('、')}`);
    }
    sections.push(...seatLines, '');
  }

  if (publicLeft) {
    sections.push('## 自由记录', publicLeft, '');
  }
  if (publicRight) {
    sections.push('## 投票记录', publicRight, '');
  }

  let text = sections.filter(Boolean).join('\n');

  // Truncate if too long (trim from the end of public notes)
  if (text.length > WEREWOLF_ASSISTANT_NOTEPAD_MAX_LENGTH) {
    text = text.slice(0, WEREWOLF_ASSISTANT_NOTEPAD_MAX_LENGTH - 3) + '…';
  }

  return text;
}
