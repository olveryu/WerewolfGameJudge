import type { DecryptoCode } from '@game-judge/game-engine/games/decrypto/public';

/**
 * Three non-interactive digits, with optional staggered reveal. `code: null` is a line not yet
 * revealed: three dashed 「?」 cells read as 待揭晓. Once the code is public, each missed
 * digit on a decode or interception line is read with 「错」.
 */
export function DecryptoCodeDisplay({
  code,
  label,
  animated = false,
  wrong = null,
  testId,
}: {
  readonly code: DecryptoCode | null;
  readonly label: string;
  readonly animated?: boolean;
  /** Per digit, whether it missed; null marks none. */
  readonly wrong?: readonly [boolean, boolean, boolean] | null;
  readonly testId?: string;
}) {
  if (code === null)
    return (
      <div
        className="decrypto-code-display"
        data-pending
        role="group"
        aria-label={`${label}：待揭晓`}
      >
        {[0, 1, 2].map((index) => (
          <span className="decrypto-code-digit" key={index} aria-hidden="true">
            ?
          </span>
        ))}
      </div>
    );
  const spoken = code.map((number, index) =>
    wrong?.[index] === true ? `${number}错` : `${number}`,
  );
  return (
    <div
      className="decrypto-code-display"
      role="group"
      aria-label={`${label}：${spoken.join('、')}`}
      data-animated={animated || undefined}
      data-testid={testId}
    >
      {code.map((number, index) => (
        <span
          className="decrypto-code-digit"
          key={index}
          aria-hidden="true"
          data-wrong={wrong?.[index] === true || undefined}
        >
          {number}
        </span>
      ))}
    </div>
  );
}
