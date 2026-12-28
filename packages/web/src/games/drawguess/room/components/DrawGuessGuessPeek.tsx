/**
 * 一列排法作画布局的猜词摘要条：最近两条猜词 + 总条数，点开是完整猜词记录抽屉。
 * 摘要条本身是一个按钮；读屏用户由旁边的礼貌播报区听到最新一条。
 */

import { useState } from 'react';

import { SheetTitle } from '@/components/BottomSheet';
import { IconButton } from '@/components/IconButton';
import { InfoSheet } from '@/components/InfoSheet';
import { InkIcon } from '@/components/InkIcon';
import { Pressable } from '@/components/Pressable';
import { TESTIDS } from '@/testids';

import {
  DrawGuessGuessLog,
  type DrawGuessGuessMessage,
  getGuessMessageKind,
  GUESS_LOG_EMPTY_TEXT,
  GuessMessageContent,
} from './DrawGuessGuessLog';

const PEEK_MESSAGE_COUNT = 2;
const LOG_SHEET_TITLE = '猜词记录';

interface DrawGuessGuessPeekProps {
  readonly messages: readonly DrawGuessGuessMessage[];
  readonly viewerSeat: number | null;
}

/** Renders the last guesses in one strip and owns the full log sheet's open state. */
export function DrawGuessGuessPeek({ messages, viewerSeat }: DrawGuessGuessPeekProps) {
  const [isLogOpen, setIsLogOpen] = useState(false);
  const latest = messages.slice(-PEEK_MESSAGE_COUNT);
  const newest = messages.at(-1);
  return (
    <>
      <Pressable
        fullWidth
        aria-haspopup="dialog"
        aria-label={`查看全部${LOG_SHEET_TITLE}，共 ${messages.length} 条`}
        onClick={() => setIsLogOpen(true)}
        data-testid={TESTIDS.drawGuessGuessPeek}
      >
        <span className="drawguess-guess-peek">
          <span className="drawguess-guess-peek-lines">
            {latest.length === 0 ? (
              <span className="drawguess-message drawguess-guess-peek-line" data-kind="empty">
                {GUESS_LOG_EMPTY_TEXT}
              </span>
            ) : (
              latest.map((message) => (
                <span
                  key={`${message.seat}:${message.at}`}
                  className="drawguess-message drawguess-guess-peek-line"
                  data-kind={getGuessMessageKind(message, viewerSeat)}
                >
                  <GuessMessageContent message={message} viewerSeat={viewerSeat} />
                </span>
              ))
            )}
          </span>
          <span className="drawguess-guess-peek-count">
            {messages.length === 0 ? LOG_SHEET_TITLE : `${messages.length} 条`}
          </span>
          <InkIcon name="next" />
        </span>
      </Pressable>
      <p className="visually-hidden" aria-live="polite">
        {newest !== undefined && <GuessMessageContent message={newest} viewerSeat={viewerSeat} />}
      </p>
      <InfoSheet
        open={isLogOpen}
        title={LOG_SHEET_TITLE}
        onClose={() => setIsLogOpen(false)}
        testId={TESTIDS.drawGuessGuessLogSheet}
      >
        <header className="drawguess-log-sheet-header">
          <div className="drawguess-log-sheet-heading">
            <SheetTitle className="drawguess-log-sheet-title">{LOG_SHEET_TITLE}</SheetTitle>
            <span className="drawguess-log-sheet-count">{messages.length} 条</span>
          </div>
          <IconButton
            label={`关闭${LOG_SHEET_TITLE}`}
            icon={<InkIcon name="close" />}
            onClick={() => setIsLogOpen(false)}
          />
        </header>
        <div className="drawguess-log-sheet-body">
          <DrawGuessGuessLog messages={messages} viewerSeat={viewerSeat} />
        </div>
      </InfoSheet>
    </>
  );
}
