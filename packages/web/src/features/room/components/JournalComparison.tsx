import './JournalComparison.css';

import { useId } from 'react';

import { InkIcon } from '@/components/InkIcon';
import type { TeamTone } from '@/theme/colors';

import { JournalFlag } from './JournalFlag';

/** Each public column keeps its subject, reference value and answers together. */
export interface JournalComparisonModel {
  readonly title: string;
  readonly tone: TeamTone;
  readonly verdict: string;
  readonly passed: boolean;
  readonly subject: string;
  readonly reference: string;
  readonly answers: readonly string[];
  readonly columns: readonly {
    readonly subject: string;
    readonly reference: string;
    readonly answers: readonly { readonly value: string; readonly correct: boolean }[];
  }[];
}

/** Settled comparisons use the same column alignment in history, review and print. */
export function JournalComparison({ model }: { readonly model: JournalComparisonModel }) {
  const heading = useId();
  // Keep the heading in normal flow: the capture clone sizes tables without their captions.
  return (
    <div className="journal-comparison" data-tone={model.tone}>
      <span id={heading} className="journal-comparison-heading">
        <JournalFlag tone={model.tone} />
        {model.title}
        <span className="journal-comparison-verdict" data-passed={model.passed}>
          {model.verdict}
        </span>
      </span>
      <table aria-labelledby={heading}>
        <thead>
          <tr>
            <th scope="row">{model.subject}</th>
            {model.columns.map((column, index) => (
              <th scope="col" key={index}>
                {column.subject}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">{model.reference}</th>
            {model.columns.map((column, index) => (
              <td key={index}>
                <span className="journal-reference">{column.reference}</span>
              </td>
            ))}
          </tr>
          {model.answers.map((label, row) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              {model.columns.map((column, index) => {
                const answer = column.answers[row];
                if (!answer) throw new Error('[FAIL-FAST] Missing journal comparison answer');
                return (
                  <td key={index}>
                    <span className="journal-answer" data-correct={answer.correct}>
                      {answer.value}
                      <InkIcon name={answer.correct ? 'check' : 'close'} />
                      <span className="visually-hidden">{answer.correct ? '对' : '错'}</span>
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
