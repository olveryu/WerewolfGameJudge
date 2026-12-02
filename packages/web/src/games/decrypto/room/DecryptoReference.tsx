/**
 * Past clues as reference material: a folded 「参考」 area (by number, then by round) and the
 * viewer's own keyword strip. Replaces the former team and history tabs.
 */

import {
  DECRYPTO_CODES,
  type DecryptoHistoryEntry,
} from '@game-judge/game-engine/games/decrypto/public';
import { type ReactNode, useState } from 'react';

import { TESTIDS } from '@/testids';

/** Every past clue given for each number, oldest first. */
export function pastCluesByNumber(
  entries: readonly DecryptoHistoryEntry[],
): Readonly<Record<number, readonly string[]>> {
  const clues: Record<number, string[]> = { 1: [], 2: [], 3: [], 4: [] };
  for (const entry of entries)
    entry.code.forEach((number, index) => clues[number]?.push(entry.clues[index] ?? ''));
  return clues;
}

/** A folded area: a 44px summary row with 展开/收起, and its content. */
export function DecryptoFold({
  summary,
  children,
  testId,
}: {
  readonly summary: string;
  readonly children: ReactNode;
  readonly testId?: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <details
      className="decrypto-fold"
      open={isOpen}
      onToggle={(event) => setIsOpen(event.currentTarget.open)}
      data-testid={testId}
    >
      <summary className="decrypto-fold-summary">
        <span>{summary}</span>
        <span className="decrypto-fold-toggle" aria-hidden="true">
          {isOpen ? '收起' : '展开'}
        </span>
      </summary>
      <div className="decrypto-fold-body">{children}</div>
    </details>
  );
}

/** The folded reference: 「参考：我方以往线索 · 4 条」; a plain line while there is none. */
export function DecryptoReference({
  label,
  entries,
}: {
  readonly label: string;
  readonly entries: readonly DecryptoHistoryEntry[];
}) {
  const byNumber = pastCluesByNumber(entries);
  const count = entries.length * 3;
  if (count === 0) return <p className="decrypto-reference-empty">参考：{label} · 第 1 轮暂无</p>;
  return (
    <DecryptoFold summary={`参考：${label} · ${count} 条`}>
      <ul role="list" className="decrypto-reference-numbers" aria-label="按号码">
        {DECRYPTO_CODES.map((number) => (
          <li key={number}>
            <span className="decrypto-number-badge">{number}</span>
            <span>{byNumber[number]?.join('、') || '—'}</span>
          </li>
        ))}
      </ul>
      <ol role="list" className="decrypto-reference-rounds" aria-label="按轮次">
        {entries.map((entry) => (
          <li key={entry.round} data-testid={TESTIDS.decryptoHistoryEntry}>
            <span className="decrypto-reference-round">第 {entry.round} 轮</span>
            <span>{entry.clues.join(' / ')}</span>
            <span className="decrypto-reference-code">→ {entry.code.join('·')}</span>
          </li>
        ))}
      </ol>
    </DecryptoFold>
  );
}

/** This team's four words, numbered; shown to teammates while they wait. */
export function DecryptoKeywordStrip({
  words,
  isLoading,
}: {
  readonly words: readonly string[];
  readonly isLoading: boolean;
}) {
  return (
    <ol role="list" className="decrypto-keywords" aria-label="我方关键词" aria-busy={isLoading}>
      {words.map((word, index) => (
        <li className="decrypto-keyword" key={index}>
          <span className="decrypto-number-badge">{index + 1}</span>
          <strong data-testid={TESTIDS.decryptoKeyword(index)}>{isLoading ? '…' : word}</strong>
        </li>
      ))}
    </ol>
  );
}
