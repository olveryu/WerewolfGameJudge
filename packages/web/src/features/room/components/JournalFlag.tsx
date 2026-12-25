import './JournalFlag.css';

import type { TeamTone } from '@/theme/colors';

/** The adjacent team name or seat is the accessible label. */
export function JournalFlag({ tone }: { readonly tone: TeamTone | 'good' | 'evil' }) {
  return (
    <svg className="journal-flag" data-tone={tone} viewBox="0 0 68 66" aria-hidden="true">
      <path fill="var(--color-text)" d="M10 1 15 63 12 65 7 3Z" />
      <path fill="currentColor" d="M10 7Q21 0 36 9T67 10L56 23 66 38Q53 44 38 38T12 38Z" />
      <path
        stroke="var(--color-surface)"
        fill="none"
        d="M13 11Q22 5 36 13T60 15L52 23 60 36Q52 39 38 34T15 34Z"
      />
      <path fill="var(--color-surface)" d="M23 18 33 14 42 22 34 30Z" />
      <path fill="var(--color-warning-text)" d="M10 11Q3 10 1 23L6 17 11 16Z" />
    </svg>
  );
}
