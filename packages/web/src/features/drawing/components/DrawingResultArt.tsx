/** Ink drawings are decorative: the numbers and names beside them carry the result. */
export function PodiumStep({ place }: { readonly place: number }) {
  const fill = ['#ffe4a1', '#e0eced', '#ffd7b9'][place - 1];
  return (
    <svg
      className="drawing-step-paper"
      viewBox="0 0 110 82"
      preserveAspectRatio="none"
      aria-hidden="true"
      stroke="currentColor"
      strokeLinejoin="round"
    >
      <path d="M2 10 15 1 95 2 108 10 107 81 3 80Z" fill={fill} />
      <path d="M2 10 15 1 95 2 108 10Q49 8 2 10Z" fill="#fff4d5" />
      <path d="M12 6 20 2M17 6 26 2M87 3 94 7M91 3 98 7" opacity=".5" />
    </svg>
  );
}

export function Medal({ place }: { readonly place: number }) {
  const metal = ['#f6bf4e', '#adc7d4', '#e89765'][place - 1];
  return (
    <svg viewBox="0 0 72 66" aria-hidden="true" stroke="#553920" strokeLinejoin="round">
      <path d="M27 41 18 62l10-4 3 6 6-18 7 18 3-6 9 4-11-21" fill="#bd5031" />
      <path
        d="M34 13 38 11 42 14 47 14 49 18 54 21 54 26 57 30 55 35 55 40 51 43 49 48 44 49 40 52 35 51 30 53 26 50 21 49 19 44 15 41 16 36 13 32 16 27 16 22 21 19 23 15 28 15Z"
        fill={metal}
      />
      <circle cx="35" cy="32" r="16" fill="#fff4d9" />
      <path d="M21 29q3-11 15-11M49 35q-3 10-12 11" fill="none" stroke={metal} strokeWidth="2" />
      {place === 1 && <path d="M24 14 21 3l9 5 5-7 6 7 10-6-4 12Z" fill="#ffcc53" />}
      <path d="M6 9v10m-4-5h8m53 10v9m-4-4h8" stroke="#c48232" strokeWidth="2" />
      <text x="35" y="40" textAnchor="middle" fontSize="23" fill="#482e1c" stroke="none">
        {place}
      </text>
    </svg>
  );
}

export function Buoy({ index }: { readonly index: number }) {
  return (
    <svg viewBox="0 0 48 60" aria-hidden="true" stroke="#50341e" strokeLinejoin="round">
      <path d="M12 49Q-1 38 8 22L19 4Q22 0 25 7L41 30Q47 48 30 52Z" fill="#fff6de" />
      <circle cx="23" cy="32" r="19" fill="#e25830" />
      <path
        d="M19 13h8l-1 9h-6ZM4 28v8l10-1v-6Zm38 0v8l-10-1v-6ZM19 51h8l-1-9h-6Z"
        fill="#fff6de"
      />
      <circle cx="23" cy="32" r="13" fill="#fff9e6" />
      <text x="23" y="38" textAnchor="middle" fontSize="17" stroke="none" fill="#402b1c">
        {index}
      </text>
      <path
        d="M1 51q6-4 12 0t12 0t12 0t10 0M7 56q6-4 12 0t12 0t10 0"
        stroke="#478985"
        fill="none"
      />
    </svg>
  );
}

export function Fish() {
  return (
    <svg viewBox="0 0 32 20" aria-hidden="true" stroke="#603823" strokeLinejoin="round">
      <path d="M9 7 1 3l2 7-2 7 9-4q12 10 21-3Q24 0 18 4L13 1l1 4Z" fill="currentColor" />
      <path d="M19 5q-4 6 1 10M9 7l1 6M12 9l4 2" fill="none" />
      <circle cx="24" cy="8" r="1.5" fill="#272319" />
    </svg>
  );
}

export function Brush() {
  return (
    <svg
      viewBox="0 0 70 54"
      aria-hidden="true"
      stroke="#402e21"
      strokeLinejoin="round"
      strokeWidth="1.6"
    >
      <path d="M18 32 59 2Q67-1 64 6L26 41Z" fill="#e8a048" />
      <path d="M18 32 25 27l7 8-6 6Z" fill="#de6740" />
      <path d="M18 32Q10 33 9 44L1 48Q21 54 26 41Z" fill="#fff2ce" />
      <path d="M1 48 9 44 13 38 14 44 20 46Q14 52 1 48" fill="#24504a" />
      <path d="M30 27 59 5" stroke="#ffde86" />
    </svg>
  );
}

export function FishingBoat() {
  return (
    <svg
      viewBox="0 0 96 76"
      aria-hidden="true"
      stroke="#483425"
      strokeLinejoin="round"
      strokeWidth="1.5"
    >
      <path d="M44 4v45M41 9 12 43l29-1Z" fill="#ffcc72" />
      <path d="M48 14 73 43 48 41Z" fill="#f59154" />
      <path d="M7 47q34 6 78-1L71 62H24Z" fill="#e78043" />
      <path
        d="M1 63q8-5 16 0t16 0t16 0t16 0t16 0t14 0M8 69q8-5 16 0t16 0t16 0t16 0t16 0"
        fill="none"
        stroke="#46817c"
      />
      <path d="M76 10v10m-5-5h10M13 15v6m-3-3h6" stroke="#cf792d" />
    </svg>
  );
}
