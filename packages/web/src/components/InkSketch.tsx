import { useId } from 'react';

/** Shortcut and page illustrations with hatched or ink-wash shading. */
export function InkSketch({
  motif,
  wash = false,
}: {
  readonly motif: 'dice' | 'pack' | 'letter' | 'identity' | 'trophy' | 'badge' | 'potion';
  readonly wash?: boolean;
}) {
  const id = useId();
  const hatch = `url(#${id})`;
  return (
    <svg
      viewBox="0 0 90 76"
      aria-hidden
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <defs>
        {wash ? (
          <linearGradient id={id} x2="20%" y2="100%">
            <stop stopColor="currentColor" stopOpacity=".04" />
            <stop offset=".7" stopColor="currentColor" stopOpacity=".28" />
            <stop offset="1" stopColor="currentColor" stopOpacity=".09" />
          </linearGradient>
        ) : (
          <pattern
            id={id}
            width="3.5"
            height="3.5"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(29)"
          >
            <path d="M0 0V4" strokeWidth="1" />
          </pattern>
        )}
      </defs>
      {motif === 'trophy' && (
        <g transform="translate(5)">
          <path
            fill="var(--color-warning-a30)"
            d="M20 11 60 9 56 37Q53 47 44 49L44 61 55 63 57 69 23 70 24 64 36 61 35 49Q22 45 21 31Z"
          />
          <path d="M21 17 8 17Q5 37 26 38M60 16 71 14Q76 31 55 37M22 16 58 14M25 19 28 35 33 41M35 49 45 49M26 65 54 64" />
          <path
            fill="var(--color-surface)"
            d="M40 18 43 26 52 26 45 32 47 41 40 36 33 41 35 32 28 26 37 26Z"
          />
          <path
            stroke="var(--color-seal)"
            d="M10 7 14 12M67 8l4-6M8 51l8-6m-1 8 4-4m43-6 8 5M15 73l39-1"
          />
        </g>
      )}
      {motif === 'badge' && (
        <g transform="translate(5)">
          <path
            fill="var(--color-warning-a30)"
            d="M10 15Q27 20 40 6 51 19 70 14 69 56 40 72 8 56 10 15Z"
          />
          <path d="M16 21Q31 23 40 13 51 23 64 19 61 54 40 64 17 51 16 21Z" />
          <path
            fill="var(--color-seal)"
            d="M39 21 44 33 57 33 47 41 50 54 40 47 29 54 32 41 22 33 35 33Z"
          />
          <path d="m5 18 1 19 6 12m51 6 8-14M27 9l8-5" />
        </g>
      )}
      {motif === 'potion' && (
        <g transform="translate(5)">
          <path fill="var(--color-warning-a30)" d="M31 6 48 5 46 19 33 18Z" />
          <path
            fill="var(--color-surface)"
            d="M28 16 51 15 51 21 47 22 47 29C76 38 67 72 42 73 10 75 6 40 33 29L33 22 28 22Z"
          />
          <path fill="var(--color-success)" d="M20 46Q29 41 40 47T61 44Q63 67 41 69 18 68 20 46Z" />
          <path d="M34 24 44 23M23 41 31 35M32 53h3m5 6h2M48 26Q64 18 59 34" />
          <path stroke="var(--color-seal)" d="M49 25 56 47M48 36 58 34 63 45 54 48Z" />
        </g>
      )}
      {motif === 'identity' && (
        <>
          <path fill={hatch} d="M7 54 61 46 85 60 31 71Z" stroke="none" />
          <path fill="var(--color-background)" d="M8 15 45 4 60 56 23 66Z" />
          <path d="M13 18 42 9 54 53 26 61Z" fill={hatch} />
          <g transform="rotate(9 54 36)">
            <path fill="var(--color-background)" d="M34 8 73 7 74 63 33 64Z" />
            <path d="M38 12 69 11 70 59 37 60ZM40 28Q46 23 54 29 62 23 67 28L64 41 54 46 44 41Z" />
            <path fill="currentColor" d="M45 32 51 35 47 36ZM63 32 57 35 61 36Z" />
            <path
              fill="var(--color-seal)"
              stroke="none"
              d="m54 14 3 4-3 4-3-4Zm0 35 3 4-3 4-3-4Z"
            />
          </g>
        </>
      )}
      {motif === 'dice' && (
        <>
          <path fill={hatch} stroke="none" d="M3 56L61 46L88 55L59 70L18 65Z" />
          <g transform="rotate(11 55 34)">
            <path fill="var(--color-background)" d="M30 14L56 5L81 16L79 44L54 56L30 42Z" />
            <path fill={hatch} d="M55 27L81 16L79 44L54 56Z" />
            <path d="M30 14L55 27L54 56M32 18L52 29M57 29L78 20" />
            <g fill="currentColor">
              <ellipse
                cx="56"
                cy="16"
                rx="4"
                ry="2.3"
                fill={wash ? 'var(--color-seal)' : 'currentColor'}
                stroke={wash ? 'none' : 'currentColor'}
              />
              <ellipse cx="62" cy="32" rx="2" ry="3" />
              <ellipse cx="73" cy="38" rx="2" ry="3" />
            </g>
          </g>
          <path fill="var(--color-background)" d="M9 32L30 21L53 31L55 57L35 68L11 60Z" />
          <path fill={hatch} d="M35 68L33 42L53 31L55 57Z" />
          <path d="M9 32L33 42L53 31M13 36L15 57L32 63M38 64L52 56" />
          <g fill="currentColor" stroke="none">
            <ellipse cx="23" cy="31" rx="3" ry="1.8" />
            <ellipse cx="37" cy="31" rx="3" ry="1.8" />
            <circle cx="19" cy="42" r="2.6" />
            <circle cx="24" cy="49" r="2.6" />
            <circle cx="29" cy="57" r="2.6" />
            <circle cx="44" cy="49" r="3" />
          </g>
          <path d="M17 18L13 13M12 23L6 21M25 14L24 8" />
        </>
      )}
      {motif === 'pack' && (
        <>
          <path d="M14 64L59 57L84 67L38 72Z" stroke="none" fill={hatch} />
          <path d="M13 16L51 7L64 57L27 68Z" fill="var(--color-border-light)" />
          <path d="M17 18L49 11L59 55L29 64Z" fill={hatch} />
          <g transform="rotate(8 48 36)">
            <path
              fill="var(--color-background)"
              d="M28 6L33 8L37 5L42 7L48 4L54 7L59 5L65 7L71 5L70 66L66 64L60 67L55 65L50 68L44 65L39 67L34 65L28 67Z"
            />
            <path d="M29 12H70M29 60H69M32 9V5M38 10V6M46 10V6M54 10V7M62 10V6M67 10V6M34 62V65M40 62V66M47 62V65M54 62V65M61 62V65M67 62V64" />
            <path d="M29 14L49 37L70 14M29 57L48 35L69 57M34 17H64L49 33Z" fill={hatch} />
            <path d="M32 22L33 48M66 22V51M37 55L47 44M61 55L52 44" />
            <path
              d="M43 41L39 55L45 51L48 54L50 42L57 55L58 50L63 52L55 39"
              fill="var(--color-seal)"
              stroke="var(--color-seal)"
            />
            <path
              d="M40 30Q42 25 48 26Q56 24 58 31Q64 39 55 44Q44 49 39 40Q36 35 40 30Z"
              stroke="var(--color-seal)"
              fill="var(--color-seal)"
            />
            <path
              d="M48 30L51 34L55 35L51 38L49 42L47 38L43 36L47 34Z"
              stroke="var(--color-surface)"
              strokeWidth="1"
            />
          </g>
        </>
      )}
      {motif === 'letter' && (
        <>
          <path d="M4 64L63 57L85 62L33 72Z" fill={hatch} stroke="none" />
          <path d="M15 20L61 15L66 56L21 62Z" fill="var(--color-surface-hover)" />
          <path d="M21 26L53 22M21 30L45 27M23 35L39 33" />
          <path d="M7 33L63 38L60 68L5 62Z" fill="var(--color-surface)" />
          <path d="M7 33L33 54L63 38M6 61L25 48M60 67L42 51M11 60L22 52M56 64L46 55" />
          <path d="M7 34L33 54L62 38Z" fill={hatch} />
          <circle cx="33" cy="52" r="5" stroke="var(--color-seal)" fill="var(--color-seal)" />
          <path
            fill="var(--color-background)"
            d="M46 47Q45 32 57 17L57 24Q60 8 85 4L78 20L71 24L77 23Q72 33 62 35L67 36L53 40Z"
          />
          <path d="M40 58Q59 27 81 9M49 42L51 32M54 36L55 26M60 28L64 16M65 23L69 12M68 22L75 18M62 29L72 26M57 34L66 31M49 43L57 40" />
        </>
      )}{' '}
    </svg>
  );
}
