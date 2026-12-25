import './JournalVerdict.css';

import { InkIcon } from '@/components/InkIcon';
import type { TeamTone } from '@/theme/colors';

export interface JournalVerdictModel {
  readonly number: number;
  readonly tone: TeamTone;
  readonly guess: string;
  readonly word: string;
  readonly mark: boolean | null;
}

/** One comparison, for both the live key face and the settled report. */
export function JournalVerdict({ number, tone, guess, word, mark }: JournalVerdictModel) {
  return (
    <span className="journal-verdict-row" data-tone={tone}>
      <span className="journal-verdict-number">{number}</span>
      <strong>{guess}</strong>
      <InkIcon name="next" />
      <span>
        <span className="visually-hidden">正确词：</span>
        {word}
      </span>
      {mark === null ? (
        <span className="journal-verdict-pending">待判</span>
      ) : (
        <span className="journal-verdict-mark" data-correct={mark}>
          {mark ? '对' : '错'}
        </span>
      )}
    </span>
  );
}
