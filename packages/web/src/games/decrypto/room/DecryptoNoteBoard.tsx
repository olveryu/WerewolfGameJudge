/**
 * The past-clue record board: four columns, one per code number, each headed by its number (and
 * the word, for the viewer's own team) with that team's revealed clues below, newest round first.
 * On the stage it is the screen's one scrolling region; the 「两队每轮」 drawer shows the other
 * team's board and both teams' rounds. Everything reads one derivation (`decryptoNotes.ts`).
 */

import {
  DECRYPTO_CODES,
  DECRYPTO_TEAMS,
  type DecryptoCode,
  type DecryptoGame,
  type DecryptoKeywords,
  type DecryptoKeywordSets,
  type DecryptoTeam,
} from '@game-judge/game-engine/games/decrypto/public';
import { type ReactNode, useState } from 'react';

import { BLOCK_SCROLLER_CLASS } from '@/components/blockScroller';
import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import { PanelDialog, PanelDialogTabBar } from '@/components/PanelDialog';
import { Pressable } from '@/components/Pressable';
import { PlacedHeading } from '@/components/SectionHeading';
import { SegmentedChoice, TabPanel, Tabs } from '@/components/Tabs';
import { useOverlayContent } from '@/components/useOverlayContent';
import { TESTIDS } from '@/testids';
import IconChevronForward from '~icons/ion/chevron-forward';

import {
  countDecryptoPastClues,
  type DecryptoCluesByNumber,
  decryptoCluesByNumber,
  type DecryptoPastClue,
  decryptoRoundRows,
} from '../model/decryptoNotes';
import {
  DECRYPTO_TEAM_NAMES,
  DECRYPTO_TEAM_TONES,
  type DecryptoCodeNumber,
  decryptoKeywordFor,
  otherTeam,
} from '../model/decryptoTask';

/** What heads the columns: plain labels, or the decode/intercept number keys. */
export type DecryptoNoteHeads =
  | { readonly kind: 'labels' }
  | {
      readonly kind: 'keys';
      /** The clue index the number already fills, or null. */
      readonly usedAt: (number: DecryptoCodeNumber) => number | null;
      readonly onPress: (number: DecryptoCodeNumber) => void;
    };

/** The board's accessible name, and the stage section heading: one string for both. */
function decryptoNoteLabel(team: DecryptoTeam): string {
  return `${DECRYPTO_TEAM_NAMES[team]}以往线索`;
}

/** The id of one column's clue list (or its empty line); a field or key describes itself by it. */
function decryptoNoteColumnId(idPrefix: string, number: DecryptoCodeNumber): string {
  return `${idPrefix}-${number}`;
}

/** Whether a board has lists: any revealed clue (each played round adds three). */
function hasPastClues(clues: DecryptoCluesByNumber): boolean {
  return DECRYPTO_CODES.some((number) => clues[number].length > 0);
}

/** Where the board describes a number's column, or null in round 1 when there are no lists. */
export function decryptoNoteColumnRef(
  clues: DecryptoCluesByNumber,
  idPrefix: string,
  number: DecryptoCodeNumber,
): string | null {
  return hasPastClues(clues) ? decryptoNoteColumnId(idPrefix, number) : null;
}

function NoteHead({
  number,
  word,
  heads,
  columnRef,
  idPrefix,
}: {
  readonly number: DecryptoCodeNumber;
  readonly word: string | null;
  readonly heads: DecryptoNoteHeads;
  readonly columnRef: string | null;
  readonly idPrefix: string;
}) {
  const face = (
    <>
      <span className="decrypto-note-number">{number}</span>
      {word !== null && (
        <span
          className="decrypto-note-word"
          data-testid={heads.kind === 'labels' ? TESTIDS.decryptoKeyword(number - 1) : undefined}
        >
          {word}
        </span>
      )}
    </>
  );
  if (heads.kind === 'labels')
    return (
      <div className="decrypto-note-head-slot">
        <span className="decrypto-note-head">{face}</span>
      </div>
    );
  const usedAt = heads.usedAt(number);
  const usedId = `${decryptoNoteColumnId(idPrefix, number)}-used`;
  const describedBy = [usedAt === null ? null : usedId, columnRef].filter((id) => id !== null);
  return (
    <div className="decrypto-note-head-slot" data-key>
      {/* A key that edits the guess from the board: its own fieldset with the draft's legend. */}
      <DraftFieldset legend="本轮猜号">
        <Pressable
          pressFeedback="face"
          fill
          focusRing="inset"
          aria-disabled={usedAt !== null || undefined}
          aria-label={word === null ? `${number} 号` : `${number} 号 ${word}`}
          aria-describedby={describedBy.length > 0 ? describedBy.join(' ') : undefined}
          data-testid={TESTIDS.decryptoNumberOption(number)}
          onClick={() => heads.onPress(number)}
        >
          <span className="decrypto-note-head" data-key>
            {face}
            {usedAt !== null && (
              <span id={usedId} className="visually-hidden">
                已用于第 {usedAt + 1} 条
              </span>
            )}
          </span>
        </Pressable>
      </DraftFieldset>
    </div>
  );
}

/** The four-column board of one team's past clues. */
function DecryptoNoteBoard({
  team,
  clues,
  words,
  heads,
  idle,
  placement,
  label,
  idPrefix,
}: {
  /** Whose clues. */
  readonly team: DecryptoTeam;
  readonly clues: DecryptoCluesByNumber;
  /** The viewer's own team's words; null draws number-only heads. */
  readonly words: DecryptoKeywords | null;
  readonly heads: DecryptoNoteHeads;
  /** Numbers outside this round's code (the encryptor's screen). */
  readonly idle: readonly DecryptoCodeNumber[];
  /** `stage`: the screen's one scroll area; `drawer`: scrolls with the drawer body. */
  readonly placement: 'stage' | 'drawer';
  readonly label: string;
  /** The caller's `useId()`; column ids derive from it. */
  readonly idPrefix: string;
}) {
  const hasLists = hasPastClues(clues);
  const columns = DECRYPTO_CODES.map((number) => {
    const list = clues[number];
    const columnId = decryptoNoteColumnId(idPrefix, number);
    return (
      <div
        key={number}
        className="decrypto-note-column"
        data-idle={idle.includes(number) || undefined}
      >
        <NoteHead
          number={number}
          word={words === null ? null : decryptoKeywordFor(words, number)}
          heads={heads}
          columnRef={hasLists ? columnId : null}
          idPrefix={idPrefix}
        />
        {hasLists &&
          (list.length > 0 ? (
            <ol className="decrypto-note-clues" id={columnId} aria-label={`${number} 号以往线索`}>
              {list.map(({ round, clue }) => (
                <li key={round}>{clue}</li>
              ))}
            </ol>
          ) : (
            <p className="decrypto-note-none" id={columnId}>
              <span aria-hidden>—</span>
              <span className="visually-hidden">{number} 号暂无以往线索</span>
            </p>
          ))}
      </div>
    );
  });
  // Only a stage board with lists scrolls (round 1 is one row of heads; a drawer board scrolls
  // with the drawer body), so only it fades and takes focus.
  return placement === 'stage' && hasLists ? (
    <div
      className={`decrypto-note-board ${BLOCK_SCROLLER_CLASS}`}
      data-team={team}
      data-placement={placement}
      data-words={words !== null || undefined}
      data-testid={TESTIDS.decryptoNoteBoard(team)}
      // eslint-disable-next-line no-restricted-syntax -- a focusable scroll container needs a name, and region carries it
      role="region"
      aria-label={label}
      tabIndex={0}
    >
      {columns}
    </div>
  ) : (
    <div
      className="decrypto-note-board"
      data-team={team}
      data-placement={placement}
      data-words={words !== null || undefined}
      data-testid={placement === 'stage' ? TESTIDS.decryptoNoteBoard(team) : undefined}
      role="group"
      aria-label={label}
    >
      {columns}
    </div>
  );
}

/** Three digits as 「3·1·2」 on screen and 「3、1、2」 to a screen reader. */
function CodeDigits({ code }: { readonly code: DecryptoCode }) {
  return (
    <>
      <span aria-hidden>{code.join('·')}</span>
      <span className="visually-hidden">{code.join('、')}</span>
    </>
  );
}

function RoundRows({ team, game }: { readonly team: DecryptoTeam; readonly game: DecryptoGame }) {
  const rows = decryptoRoundRows(game.history[team]);
  const opponent = DECRYPTO_TEAM_NAMES[otherTeam(team)];
  return (
    <ol className="decrypto-round-rows" aria-label={`${DECRYPTO_TEAM_NAMES[team]}每轮`}>
      {rows.map((row) => (
        <li key={row.round} className="decrypto-round-row">
          <span className="decrypto-round-label">第 {row.round} 轮</span>
          <span className="decrypto-round-main">
            <span className="decrypto-round-clues">
              {row.clues.map(({ number, clue }, index) => (
                <span key={index} className="decrypto-round-clue">
                  <span className="decrypto-num-tile" data-size="xs" data-team={team} aria-hidden>
                    {number}
                  </span>
                  <span className="visually-hidden">{number} 号</span>
                  {clue}
                </span>
              ))}
            </span>
            <span className="decrypto-round-codes">
              解码 <CodeDigits code={row.decode} />
              {row.intercept !== null && (
                <>
                  {' · '}
                  {opponent}拦截 <CodeDigits code={row.intercept} />
                </>
              )}
            </span>
          </span>
          {(!row.marks.decodedRight || row.marks.intercepted) && (
            <span className="decrypto-round-tags">
              {!row.marks.decodedRight && <span className="decrypto-round-tag">误解</span>}
              {row.marks.intercepted && <span className="decrypto-round-tag">被拦截</span>}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

/** A tab value back to its team; the tabs carry only the two team values. */
function toDecryptoTeam(value: string): DecryptoTeam {
  const team = DECRYPTO_TEAMS.find((candidate) => candidate === value);
  if (team === undefined) throw new Error(`[FAIL-FAST] Decrypto note drawer tab ${value}`);
  return team;
}

/** The viewer's side of the game, for the drawer's tab names and which board carries words. */
export interface DecryptoNoteViewer {
  readonly game: DecryptoGame;
  readonly keywords: DecryptoKeywordSets;
  /** Null for a spectator: no 「我方」 and no words. */
  readonly myTeam: DecryptoTeam | null;
}

/** The words a board shows for `team`: the viewer's own team only. */
function decryptoNoteWords(
  viewer: DecryptoNoteViewer,
  team: DecryptoTeam,
): DecryptoKeywords | null {
  return team === viewer.myTeam ? viewer.keywords[team] : null;
}

/**
 * Both teams' rounds, and the other team's board. Opens on the face the stage board shows
 * (`onScreen`), whose board is already on the stage, so that face gives only its rounds.
 */
function DecryptoNoteDrawer({
  open,
  onClose,
  onExitComplete,
  viewer,
  onScreen,
  idPrefix,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onExitComplete: () => void;
  readonly viewer: DecryptoNoteViewer;
  readonly onScreen: DecryptoTeam;
  readonly idPrefix: string;
}) {
  // The drawer's own face, fresh on every opening (the caller mounts it per opening).
  const [face, setFace] = useState<DecryptoTeam>(onScreen);
  const items = DECRYPTO_TEAMS.map((team) => ({
    value: team,
    label:
      team === viewer.myTeam ? `${DECRYPTO_TEAM_NAMES[team]} · 我方` : DECRYPTO_TEAM_NAMES[team],
    tone: DECRYPTO_TEAM_TONES[team],
    testId: TESTIDS.decryptoNoteDrawerFace(team),
  }));
  return (
    <PanelDialog
      open={open}
      title="以往线索"
      height="expandable"
      unsavedChanges={null}
      onClose={onClose}
      onExitComplete={onExitComplete}
      closeLabel="关闭以往线索"
      footer={null}
    >
      <Tabs value={face} onValueChange={(value) => setFace(toDecryptoTeam(value))} fill>
        <PanelDialogTabBar label="以往线索" variant="segmented" items={items} />
        {DECRYPTO_TEAMS.map((team) => (
          <TabPanel key={team} value={team}>
            <div className="decrypto-note-drawer">
              {team !== onScreen && (
                <DecryptoNoteBoard
                  team={team}
                  clues={decryptoCluesByNumber(viewer.game.history[team])}
                  words={decryptoNoteWords(viewer, team)}
                  heads={{ kind: 'labels' }}
                  idle={[]}
                  placement="drawer"
                  label={decryptoNoteLabel(team)}
                  idPrefix={`${idPrefix}-drawer-${team}`}
                />
              )}
              <PlacedHeading className="decrypto-note-section-title">每轮</PlacedHeading>
              <RoundRows team={team} game={viewer.game} />
            </div>
          </TabPanel>
        ))}
      </Tabs>
    </PanelDialog>
  );
}

/** The drawer key and its drawer; absent in round 1, when neither team has past clues. */
function useNoteDrawer(viewer: DecryptoNoteViewer, onScreen: DecryptoTeam, idPrefix: string) {
  const [isOpen, setIsOpen] = useState(false);
  const drawer = useOverlayContent(isOpen ? onScreen : null);
  const available = viewer.game.history.blue.length + viewer.game.history.purple.length > 0;
  const open = () => setIsOpen(true);
  const element =
    drawer.content === null ? null : (
      <DecryptoNoteDrawer
        open={drawer.open}
        onClose={() => setIsOpen(false)}
        onExitComplete={drawer.onExitComplete}
        viewer={viewer}
        onScreen={drawer.content}
        idPrefix={idPrefix}
      />
    );
  return { available, open, element };
}

/**
 * A player's board section, as direct children of the stage body: the head row (team dot, the
 * heading, the clue count, 「两队每轮」), the board, and the drawer.
 */
export function DecryptoNoteSection({
  viewer,
  team,
  clues,
  heads,
  idle = [],
  idPrefix,
}: {
  readonly viewer: DecryptoNoteViewer;
  /** Whose clues the stage board shows. */
  readonly team: DecryptoTeam;
  /** `decryptoCluesByNumber(game.history[team])`, shared with the caller's fields. */
  readonly clues: DecryptoCluesByNumber;
  readonly heads: DecryptoNoteHeads;
  readonly idle?: readonly DecryptoCodeNumber[];
  readonly idPrefix: string;
}) {
  const label = decryptoNoteLabel(team);
  const drawer = useNoteDrawer(viewer, team, idPrefix);
  const count = countDecryptoPastClues(clues);
  return (
    <>
      <div className="decrypto-note-head-row" data-team={team}>
        <span className="decrypto-note-dot" aria-hidden />
        <PlacedHeading className="decrypto-note-title">{label}</PlacedHeading>
        <span className="decrypto-note-count">
          {count > 0 ? `${count} 条` : `第 ${viewer.game.round} 轮暂无`}
        </span>
        {drawer.available && <DrawerKey label="两队每轮" onPress={drawer.open} />}
      </div>
      <DecryptoNoteBoard
        team={team}
        clues={clues}
        words={decryptoNoteWords(viewer, team)}
        heads={heads}
        idle={idle}
        placement="stage"
        label={label}
        idPrefix={idPrefix}
      />
      {drawer.element}
    </>
  );
}

function DrawerKey({ label, onPress }: { readonly label: string; readonly onPress: () => void }) {
  return (
    <Button
      variant="text"
      size="sm"
      aria-haspopup="dialog"
      onClick={onPress}
      data-testid={TESTIDS.decryptoNoteDrawerKey}
    >
      {label}
      <IconChevronForward aria-hidden />
    </Button>
  );
}

/**
 * A spectator's board section: a team switch with 「每轮」, then the chosen team's board (numbers
 * only; a spectator sees no words). `face` lives in the caller, which outlives the steps.
 */
export function DecryptoSpectatorNotes({
  viewer,
  face,
  onFaceChange,
  idPrefix,
}: {
  readonly viewer: DecryptoNoteViewer;
  readonly face: DecryptoTeam;
  readonly onFaceChange: (team: DecryptoTeam) => void;
  readonly idPrefix: string;
}) {
  const drawer = useNoteDrawer(viewer, face, idPrefix);
  return (
    <>
      <div className="decrypto-note-head-row" data-variant="switch">
        <SegmentedChoice
          label="以往线索"
          value={face}
          options={DECRYPTO_TEAMS.map((team) => ({
            value: team,
            label: DECRYPTO_TEAM_NAMES[team],
            tone: DECRYPTO_TEAM_TONES[team],
            testId: TESTIDS.decryptoNoteFace(team),
          }))}
          onValueChange={onFaceChange}
        />
        {drawer.available && <DrawerKey label="每轮" onPress={drawer.open} />}
      </div>
      <DecryptoNoteBoard
        team={face}
        clues={decryptoCluesByNumber(viewer.game.history[face])}
        words={null}
        heads={{ kind: 'labels' }}
        idle={[]}
        placement="stage"
        label={decryptoNoteLabel(face)}
        idPrefix={idPrefix}
      />
      {drawer.element}
    </>
  );
}

/** Keyboard state: every past clue of the number being written, newest first, in one row. */
export function DecryptoPastClueStrip({
  clues,
}: {
  readonly clues: readonly DecryptoPastClue[];
}): ReactNode {
  return (
    <div className={`decrypto-past-clue-strip ${BLOCK_SCROLLER_CLASS}`}>
      {clues.length === 0 ? (
        <span className="decrypto-past-clue-none">暂无</span>
      ) : (
        clues.map(({ round, clue }) => (
          <span key={round} className="decrypto-past-clue">
            {clue}
          </span>
        ))
      )}
    </div>
  );
}
