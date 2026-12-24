import './SpotmatchExample.css';

import { SPOTMATCH_RULES } from '../rules';

/** Two example cards, not a deal: only the circled four-point stars match. */
export function SpotmatchPair() {
  return (
    <svg
      className="spotmatch-pair"
      viewBox="0 0 260 114"
      aria-hidden
      fill="none"
      stroke="var(--color-text)"
      strokeWidth="2"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <g transform="rotate(-8 58 55)">
        <path fill="var(--color-border)" d="M12 13 108 10 110 100 12 102Z" />
        <path fill="var(--color-surface)" d="M10 8 106 6 107 96 10 98Z" />
        <path fill="var(--color-warning-a30)" d="m29 15 3 8 9 1-7 6 2 9-7-5-8 5 2-9-7-6 9-1Z" />
        <circle cx="60" cy="22" r="8" fill="var(--color-border)" />
        <path d="M83 18h15l-3 12-13 3ZM21 62l15-14m-14 0 14 14M56 87V71l-6 6m6-6 6 6" />
        <path fill="var(--color-success)" d="m18 86 10-15 9 15Z" />
        <path d="m81 76 9-7 10 7-4 12H85Z" fill="var(--color-primary-a15)" />
      </g>
      <g transform="rotate(7 201 55)">
        <path fill="var(--color-border)" d="M152 12 248 13 248 99 152 102Z" />
        <path fill="var(--color-surface)" d="M151 6 248 8 248 96 151 98Z" />
        <path d="M160 18h16v16h-16ZM190 20h17m-8-8v17M227 17q-3 15 13 11-15 15-13-11ZM218 52l8-6 6 6 8-6" />
        <path fill="var(--color-seal)" d="M165 78q-5-12 7-7 12-6 7 7l-7 8Z" />
        <path d="m192 80 8-10 9 10-9 9ZM221 75h17m-17 6h17" />
      </g>
      <path
        fill="var(--color-success-text)"
        d="M71 34Q73 51 89 53 73 55 71 72 68 55 52 53 68 51 71 34ZM184 32Q186 49 202 51 186 53 184 70 181 53 165 51 181 49 184 32Z"
      />
      <g stroke="var(--color-seal)" strokeWidth="2.5">
        <path d="M80 31C45 18 36 70 64 76S105 35 72 30M196 30C165 15 145 66 178 73S218 31 187 28" />
        <path d="M97 49Q125 29 155 45l-8-10M155 45l-12 3" strokeDasharray="5 5" />
      </g>
    </svg>
  );
}

/** The same example and rule at creation and in the public configuration. */
export function SpotmatchExample() {
  return (
    <div className="ink-note spotmatch-example">
      <SpotmatchPair />
      {SPOTMATCH_RULES.intro}
    </div>
  );
}
