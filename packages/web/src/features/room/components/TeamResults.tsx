import './TeamResults.css';

import type { TeamTone } from '@/theme/colors';

import { JournalFlag } from './JournalFlag';

export interface TeamScore {
  readonly flag: TeamTone;
  readonly label: string;
  readonly value: string;
  readonly description: string;
  readonly extra: string | null;
}

/** Settled scores in the game's fixed team order. */
export function TeamScores({ items }: { readonly items: readonly TeamScore[] }) {
  return (
    <ul role="list" className="team-results" aria-label="比分">
      {items.map(({ flag, label, value, description, extra }) => (
        <li key={flag}>
          <span className="visually-hidden">
            {description}
            {extra && `，${extra}`}
          </span>
          <strong aria-hidden>
            <JournalFlag tone={flag} />
            {label}
          </strong>
          <span aria-hidden>{value}</span>
          {extra && <span aria-hidden>{extra}</span>}
        </li>
      ))}
    </ul>
  );
}

/** Numbered words stay in their original positions, independent of clue order. */
export function NumberedWords({
  label,
  items,
  testId,
}: {
  readonly label: string;
  readonly items: readonly {
    readonly value: string;
    readonly number?: number;
    readonly tone?: string;
  }[];
  readonly testId?: (index: number) => string;
}) {
  return (
    <div className="team-words">
      <span>{label}</span>
      <ol role="list" aria-label={`${label}关键词`}>
        {items.map(({ number, value, tone }, index) => (
          <li key={index} data-tone={tone}>
            <strong aria-hidden>{number}</strong>
            <span className="visually-hidden">{number} 号</span>
            <span data-testid={testId?.(index)}>{value}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
