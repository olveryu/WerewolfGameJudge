import journalBook from '@/assets/journal/book.webp';

const drawings = {
  eye: (
    <>
      <path d="M5 50Q45 10 94 48Q48 90 5 50Z" stroke="#252821" fill="#fff6dc" strokeWidth="4" />
      <circle cx="49" cy="49" r="18" fill="#ae813e" stroke="#252821" strokeWidth="2.8" />
      <circle cx="49" cy="49" r="10" fill="#252821" stroke="none" strokeWidth="2" />
      <circle cx="44" cy="44" r="4" fill="#fff6dc" stroke="none" strokeWidth="2" />
      <path
        d="M15 34Q48 6 83 33M19 66Q49 87 78 67M49 3V15M27 11L31 19M69 19L75 9M48 83V95M26 87L30 80M68 80L74 88"
        stroke="#936533"
        fill="none"
        strokeWidth="2.8"
      />
    </>
  ),
  orb: (
    <>
      <circle cx="50" cy="46" r="35" fill="#c7d5ca" stroke="#252821" strokeWidth="2.5" />
      <path
        d="M17 54Q38 84 69 59Q82 48 79 29Q92 67 56 79Q26 84 17 54"
        stroke="#285a50"
        fill="#285a50"
        strokeWidth="1"
      />
      <path d="M22 43Q24 25 43 18M27 44Q28 39 31 35" stroke="#fff6dc" fill="none" strokeWidth="4" />
      <path
        d="M31 72L22 84Q17 92 46 91L80 89L69 73M27 83Q50 89 75 81M35 75L32 82M54 79V86"
        stroke="#252821"
        fill="#bb9054"
        strokeWidth="3"
      />
      <g transform="translate(24 20)scale(.52)">
        <path d="M5 50Q45 10 94 48Q48 90 5 50Z" stroke="#252821" fill="#fff6dc" strokeWidth="4" />
        <circle cx="49" cy="49" r="18" fill="#ae813e" stroke="#252821" strokeWidth="2.8" />
        <circle cx="49" cy="49" r="10" fill="#252821" stroke="none" strokeWidth="2" />
        <circle cx="44" cy="44" r="4" fill="#fff6dc" stroke="none" strokeWidth="2" />
        <path
          d="M15 34Q48 6 83 33M19 66Q49 87 78 67M49 3V15M27 11L31 19M69 19L75 9M48 83V95M26 87L30 80M68 80L74 88"
          stroke="#936533"
          fill="none"
          strokeWidth="2.8"
        />
      </g>
      <path
        d="M13 22v14M6 29h14M80 10v12M74 16h12M88 58v8M84 62h8"
        stroke="#936533"
        fill="none"
        strokeWidth="2"
      />
    </>
  ),
  claw: (
    <>
      <circle cx="48" cy="49" r="35" fill="#edcfb9" stroke="none" strokeWidth="2" />
      <path
        d="M14 65Q35 9 83 20M78 74Q40 102 15 77"
        stroke="#936533"
        fill="none"
        strokeWidth="1.5"
      />
      <path
        d="M17 82Q17 42 47 12L36 34L42 29Q21 57 17 82ZM34 88Q37 46 71 10L56 37L65 29Q47 53 34 88ZM53 87Q60 50 92 22L78 45L82 43Q60 70 53 87Z"
        stroke="#a53926"
        fill="#a53926"
        strokeWidth="1.4"
      />
      <path
        d="M10 68Q11 55 19 45M25 82L30 62M69 78L81 60M44 44L50 34"
        stroke="#252821"
        fill="none"
        strokeWidth="1.8"
      />
      <circle cx="82" cy="70" r="2" fill="#a53926" stroke="none" strokeWidth="2" />
      <circle cx="79" cy="78" r="1.3" fill="#a53926" stroke="none" strokeWidth="2" />
    </>
  ),
  weapon: (
    <>
      <circle cx="49" cy="51" r="37" fill="#e7d9b6" stroke="none" strokeWidth="2" />
      <path
        d="M10 47Q14 6 57 10M84 30Q101 66 64 87M22 74Q35 94 57 90"
        stroke="#936533"
        fill="none"
        strokeWidth="1.4"
      />
      <path
        d="M6 66L34 52L45 44L52 51L40 60L33 62L18 83Z"
        stroke="#252821"
        fill="#ac724a"
        strokeWidth="2.5"
      />
      <path d="M41 42L88 8L92 14L49 51Z" stroke="#252821" fill="#8b9890" strokeWidth="2.3" />
      <path
        d="M48 51L76 29L78 32L55 52ZM37 48L45 58M14 69L26 63M84 12L83 7M41 41L34 36L32 41M43 60Q50 69 56 53M49 55L48 60M9 65L19 83"
        stroke="#252821"
        fill="none"
        strokeWidth="2.5"
      />
      <path
        d="M61 67L66 63L77 78L71 82ZM73 60L78 57L89 71L84 76Z"
        stroke="#252821"
        fill="#c19544"
        strokeWidth="2"
      />
      <path d="M64 68L68 66M77 62L81 60" stroke="#fff6dc" fill="none" strokeWidth="2" />
      <path
        d="M13 22v14M6 29h14M80 10v12M74 16h12M88 58v8M84 62h8"
        stroke="#936533"
        fill="none"
        strokeWidth="2"
      />
    </>
  ),
  ban: (
    <>
      <path
        d="M17 30L77 85L71 75L85 83L32 32L40 44L11 21Z M11 75L87 15L78 25L90 20L31 72L42 60L15 83Z"
        stroke="#a53926"
        fill="#a53926"
        strokeWidth="1.5"
      />
    </>
  ),
  check: (
    <>
      <path
        d="M9 52L35 77Q64 30 94 15L80 31Q57 51 39 88L28 83Z"
        stroke="#285a50"
        fill="#285a50"
        strokeWidth="2"
      />
    </>
  ),
  tap: (
    <>
      <path
        d="M51 86L21 55Q18 43 28 47L40 55L34 18Q38 8 44 17L52 45Q55 37 61 43Q66 36 73 44Q83 39 84 53L83 72L77 87Z"
        stroke="#252821"
        fill="#fff6dc"
        strokeWidth="3"
      />
      <path
        d="M15 30L5 34M16 17L7 10M30 7L28 1M56 13L64 6M56 26L68 27"
        stroke="#a53926"
        fill="none"
        strokeWidth="4"
      />
      <path d="M49 78L76 77M58 44L59 51M70 43L70 50" stroke="#252821" fill="none" strokeWidth="2" />
    </>
  ),
  hold: (
    <>
      <circle cx="35" cy="28" r="23" fill="#ebddba" stroke="#936533" strokeWidth="2" />
      <path
        d="M7 30A28 28 0 0 1 64 30L69 22M64 30L57 23"
        stroke="#a53926"
        fill="none"
        strokeWidth="3"
      />
      <path
        d="M47 89L19 59Q15 49 27 51L40 60L33 28Q35 19 43 26L51 49Q57 42 63 49Q69 43 75 49Q84 47 84 58Q87 76 77 89Z"
        stroke="#252821"
        fill="#fff6dc"
        strokeWidth="3"
      />
      <path d="M46 81L76 80M57 49L58 56M69 48L69 55" stroke="#252821" fill="none" strokeWidth="2" />
    </>
  ),
  swap: (
    <>
      <path
        d="M10 36Q35 28 83 32L67 16M83 32L66 45M90 64Q55 70 16 65L32 82M16 65L33 51"
        stroke="currentColor"
        fill="none"
        strokeWidth="6"
      />
    </>
  ),
  cards: (
    <>
      <path
        d="M14 21L49 16L58 73L21 78ZM51 28L85 33L78 86L44 81Z"
        stroke="#252821"
        fill="#fff6dc"
        strokeWidth="2.8"
      />
      <path
        d="M20 38L44 34M24 47L45 43M26 56L41 54M59 49L75 53L63 65Z"
        stroke="#936533"
        fill="none"
        strokeWidth="2.5"
      />
      <path
        d="M18 87Q33 99 53 89L41 88M53 89L47 98M78 23Q66 5 44 8L53 1M44 8L54 14"
        stroke="#a53926"
        fill="none"
        strokeWidth="3.3"
      />
    </>
  ),
  lake: (
    <>
      <circle cx="50" cy="44" r="33" fill="#b4cbc3" stroke="#285a50" strokeWidth="3" />
      <circle cx="50" cy="44" r="27" fill="#fff6dc" stroke="#936533" strokeWidth="2" />
      <path
        d="M50 19C46 31 26 44 39 57C50 70 67 55 62 43Z"
        stroke="#285a50"
        fill="#6f9e90"
        strokeWidth="2.5"
      />
      <path d="M42 43Q37 52 47 55" stroke="#fff6dc" fill="none" strokeWidth="3" />
      <path
        d="M4 73Q20 66 38 73T74 73T97 74M11 82Q24 76 44 83T85 81M30 91L65 91"
        stroke="#285a50"
        fill="none"
        strokeWidth="3"
      />
      <path
        d="M13 22v14M6 29h14M80 10v12M74 16h12M88 58v8M84 62h8"
        stroke="#936533"
        fill="none"
        strokeWidth="2"
      />
    </>
  ),
  lens: (
    <>
      <path d="M26 9L80 15L72 85L18 80Z" stroke="#252821" fill="#f3e4bc" strokeWidth="2.4" />
      <path
        d="M33 22L69 26M33 31L55 33M27 69L57 72"
        stroke="#936533"
        fill="none"
        strokeWidth="2.5"
      />
      <circle cx="44" cy="49" r="23" fill="#d5ded0" stroke="#252821" strokeWidth="4" />
      <circle cx="45" cy="46" r="7" fill="#285a50" stroke="none" strokeWidth="2" />
      <path d="M31 61Q44 48 57 61" stroke="#285a50" fill="#285a50" strokeWidth="3" />
      <path
        d="M59 65L67 72M69 69L91 85L85 93L64 74Z"
        stroke="#252821"
        fill="#98552d"
        strokeWidth="4"
      />
      <path d="M28 46Q29 36 39 33" stroke="#fff6dc" fill="none" strokeWidth="3" />
    </>
  ),
  arrow: (
    <>
      <path d="M5 59Q38 40 90 49L68 29M90 49L68 71" stroke="#252821" fill="none" strokeWidth="5" />
      <path d="M10 65Q35 52 64 54" stroke="#936533" fill="none" strokeWidth="2" />
    </>
  ),
  paint: (
    <>
      <path
        d="M9 22L79 18L83 76L12 82ZM14 26L74 23L78 71L18 76Z"
        stroke="#252821"
        fill="#fff6dc"
        strokeWidth="2.5"
      />
      <circle cx="32" cy="40" r="7" fill="#cfa55d" stroke="none" strokeWidth="2" />
      <path
        d="M18 68L36 51L44 56L57 41L76 64L76 71L18 76Z"
        stroke="#285a50"
        fill="#9bb5a2"
        strokeWidth="2"
      />
      <path d="M48 75L84 12Q91 2 94 13L60 78Z" stroke="#252821" fill="#c19353" strokeWidth="2.8" />
      <path
        d="M47 73Q36 75 35 89L24 94Q49 99 57 80Z"
        stroke="#252821"
        fill="#252821"
        strokeWidth="2"
      />
      <path d="M53 64L63 71M56 59L66 66" stroke="#252821" fill="none" strokeWidth="3" />
      <path d="M10 12L18 7M33 5L35 11" stroke="#a53926" fill="none" strokeWidth="3" />
    </>
  ),
  antidote: (
    <>
      <path
        d="M38 15L62 15L62 33C103 65 73 91 50 89C13 88 9 54 38 33Z"
        stroke="#252821"
        fill="#fff6dc"
        strokeWidth="3"
      />
      <path
        d="M24 55Q35 48 51 54T77 52C91 95 12 96 24 55Z"
        stroke="#285a50"
        fill="#285a50"
        strokeWidth="1"
      />
      <path d="M35 11H65V24H35Z" stroke="#252821" fill="#bf9056" strokeWidth="3" />
      <path d="M34 28H67M28 49L37 38" stroke="#252821" fill="none" strokeWidth="2" />
      <path d="M41 68H60M50 59V77" stroke="#fff6dc" fill="none" strokeWidth="4" />
    </>
  ),
  poison: (
    <>
      <path
        d="M38 15L62 15L62 33C103 65 73 91 50 89C13 88 9 54 38 33Z"
        stroke="#252821"
        fill="#fff6dc"
        strokeWidth="3"
      />
      <path
        d="M24 55Q35 48 51 54T77 52C91 95 12 96 24 55Z"
        stroke="#784278"
        fill="#784278"
        strokeWidth="1"
      />
      <path d="M35 11H65V24H35Z" stroke="#252821" fill="#bf9056" strokeWidth="3" />
      <path d="M34 28H67M28 49L37 38" stroke="#252821" fill="none" strokeWidth="2" />
      <path d="M42 61L58 77M42 77L58 61" stroke="#fff6dc" fill="none" strokeWidth="4" />
    </>
  ),
  robot: (
    <>
      <circle cx="50" cy="50" r="49" fill="#e7dec6" stroke="none" strokeWidth="2" />
      <path d="M50 32V18" stroke="#252821" fill="none" strokeWidth="3" />
      <circle cx="50" cy="17" r="5" fill="#ad6544" stroke="#252821" strokeWidth="2" />
      <path
        d="M19 50H13V66H20M81 50H87V66H80M34 82L26 96H74L67 82"
        stroke="#252821"
        fill="#285a50"
        strokeWidth="3"
      />
      <path
        d="M19 44Q19 32 30 32L70 31Q81 32 81 44V72Q79 83 68 83H30Q19 82 19 70Z"
        stroke="#252821"
        fill="#fff6dc"
        strokeWidth="3"
      />
      <path
        d="M27 47Q46 42 73 46V67Q47 71 27 66Z"
        stroke="#252821"
        fill="#285a50"
        strokeWidth="2"
      />
      <path d="M38 53V60M62 53V60" stroke="#fff6dc" fill="none" strokeWidth="4" />
      <path d="M44 75Q50 79 56 75" stroke="#252821" fill="none" strokeWidth="2" />
    </>
  ),
  crossedBook: (
    <>
      <image href={journalBook} crossOrigin="anonymous" width="65" height="65" />
      <path
        d="M-3.9 31.4H68.9"
        transform="rotate(-39 32.5 31.4)"
        stroke="#ad3d2b"
        strokeWidth="3"
        strokeLinecap="butt"
      />
    </>
  ),
  book: (
    <>
      <path
        d="M12 76L27 31L52 25L81 33L90 79M12 76L48 66L90 79M52 25L48 66"
        stroke="#252821"
        fill="#f2dfb1"
        strokeWidth="3"
      />
      <path
        d="M49 15L49 87M30 11L34 20M66 11L62 21M23 45L39 40M21 55L38 50M61 41L75 44M61 50L76 54"
        stroke="#936533"
        fill="none"
        strokeWidth="3"
      />
    </>
  ),
  shield: (
    <>
      <circle cx="50" cy="50" r="39" fill="#e6d9bb" stroke="none" strokeWidth="2" />
      <path
        d="M14 23Q32 22 50 9Q67 22 85 22Q86 72 50 90Q13 72 14 23Z"
        stroke="#252821"
        fill="#285a50"
        strokeWidth="3"
      />
      <path
        d="M24 31L50 19L75 31Q71 64 50 79Q28 65 24 31Z"
        stroke="#fff6dc"
        fill="none"
        strokeWidth="2"
      />
      <path d="M34 48L46 62L68 37" stroke="#fff6dc" fill="none" strokeWidth="5" />
      <path
        d="M13 22v14M6 29h14M80 10v12M74 16h12M88 58v8M84 62h8"
        stroke="#936533"
        fill="none"
        strokeWidth="2"
      />
    </>
  ),
  heart: (
    <>
      <path
        d="M49 86C36 73 4 55 11 32Q24 4 50 32Q74 3 88 30C96 52 72 73 49 86Z"
        stroke="#252821"
        fill="#db9076"
        strokeWidth="3"
      />
      <path
        d="M6 75L92 14L88 30M92 14L75 13M10 62L18 67L23 82M18 56L25 61L30 73"
        stroke="#285a50"
        fill="none"
        strokeWidth="4"
      />
      <path d="M19 34L27 26" stroke="#fff6dc" fill="none" strokeWidth="4" />
    </>
  ),
  moon: (
    <>
      <circle cx="48" cy="50" r="40" fill="#c7d5ca" stroke="none" strokeWidth="2" />
      <path
        d="M72 15Q23 47 83 73C60 99 9 77 15 42Q29 4 72 15Z"
        stroke="#252821"
        fill="#e2bb70"
        strokeWidth="3"
      />
      <path
        d="M70 29L75 42L87 45L75 49L71 61L67 49L55 45L67 41Z"
        stroke="#285a50"
        fill="#fff6dc"
        strokeWidth="2"
      />
      <path
        d="M13 22v14M6 29h14M80 10v12M74 16h12M88 58v8M84 62h8"
        stroke="#936533"
        fill="none"
        strokeWidth="2"
      />
    </>
  ),
  mask: (
    <>
      <path
        d="M6 24Q35 12 50 35Q65 14 93 22L79 64L55 77L49 87L43 77L17 63Z"
        stroke="#252821"
        fill="#c8d3b7"
        strokeWidth="3"
      />
      <path
        d="M17 36Q35 34 42 53Q24 55 17 36ZM82 36Q67 34 57 53Q75 55 82 36Z"
        stroke="#252821"
        fill="#fff6dc"
        strokeWidth="3"
      />
      <path d="M50 36V66M25 63L40 70M75 63L60 70" stroke="#a53926" fill="none" strokeWidth="3" />
      <path
        d="M13 22v14M6 29h14M80 10v12M74 16h12M88 58v8M84 62h8"
        stroke="#936533"
        fill="none"
        strokeWidth="2"
      />
    </>
  ),
  seal: (
    <>
      <path d="M21 61L17 87L42 78L56 94L69 53" stroke="#252821" fill="#ac4933" strokeWidth="3" />
      <circle cx="49" cy="42" r="34" fill="#e7c77d" stroke="#252821" strokeWidth="3" />
      <circle cx="49" cy="42" r="27" fill="#fff6dc" stroke="#936533" strokeWidth="2" />
      <path
        d="M49 19L56 34L73 34L61 46L65 62L49 54L33 62L36 46L25 34L41 34Z"
        stroke="#936533"
        fill="#d3a353"
        strokeWidth="2"
      />
      <path
        d="M13 22v14M6 29h14M80 10v12M74 16h12M88 58v8M84 62h8"
        stroke="#936533"
        fill="none"
        strokeWidth="2"
      />
    </>
  ),
  ballot: (
    <>
      <path d="M10 47L78 44L91 59L88 89L13 91Z" stroke="#252821" fill="#c8d6c0" strokeWidth="3" />
      <path d="M13 62L91 59M23 53L72 51" stroke="#252821" fill="none" strokeWidth="3" />
      <path d="M27 52L20 16L62 7L70 51Z" stroke="#252821" fill="#fff6dc" strokeWidth="3" />
      <path d="M32 31L43 40L55 19" stroke="#a53926" fill="none" strokeWidth="4" />
      <path d="M34 70H67M38 79H62" stroke="#285a50" fill="none" strokeWidth="2" />
    </>
  ),
  quill: (
    <>
      <path d="M11 79L36 76L43 86L11 91Z" stroke="#252821" fill="#285a50" strokeWidth="3" />
      <path
        d="M24 76Q34 41 48 27L87 7L78 38L66 43L75 44Q69 65 24 76Z"
        stroke="#252821"
        fill="#ced8b8"
        strokeWidth="3"
      />
      <path
        d="M10 88L74 22M42 56L47 36M49 52L64 51"
        stroke="#252821"
        fill="none"
        strokeWidth="2.6"
      />
      <path d="M47 88Q68 82 90 86" stroke="#a53926" fill="none" strokeWidth="3" />
      <path
        d="M13 22v14M6 29h14M80 10v12M74 16h12M88 58v8M84 62h8"
        stroke="#936533"
        fill="none"
        strokeWidth="2"
      />
    </>
  ),
  sand: (
    <>
      <path
        d="M22 15L81 13Q78 41 57 51Q76 60 78 86H21Q24 61 44 51Q19 36 22 15Z"
        stroke="#252821"
        fill="#fff6dc"
        strokeWidth="3"
      />
      <path
        d="M31 31L71 29Q62 41 50 47ZM32 79L50 63L69 79Z"
        stroke="#936533"
        fill="#dda34e"
        strokeWidth="2"
      />
      <path d="M17 13L85 11M15 87L86 87" stroke="#285a50" fill="none" strokeWidth="7" />
      <path d="M50 48V54M50 58V59" stroke="#936533" fill="none" strokeWidth="2" />
    </>
  ),
  dice: (
    <>
      <path
        d="M10 30L45 8L89 21L84 73L50 92L10 76Z"
        stroke="#252821"
        fill="#fff6dc"
        strokeWidth="3"
      />
      <path
        d="M11 30L52 43L89 21L84 73L50 92L52 43Z"
        stroke="#252821"
        fill="#c4d6c6"
        strokeWidth="3"
      />
      <circle cx="49" cy="25" r="6" fill="#a53926" stroke="none" strokeWidth="2" />
      <circle cx="21" cy="44" r="4" fill="#252821" stroke="none" strokeWidth="2" />
      <circle cx="40" cy="71" r="4" fill="#252821" stroke="none" strokeWidth="2" />
      <circle cx="30" cy="57" r="4" fill="#252821" stroke="none" strokeWidth="2" />
      <circle cx="63" cy="48" r="4" fill="#252821" stroke="none" strokeWidth="2" />
      <circle cx="77" cy="40" r="4" fill="#252821" stroke="none" strokeWidth="2" />
      <circle cx="62" cy="73" r="4" fill="#252821" stroke="none" strokeWidth="2" />
      <circle cx="76" cy="65" r="4" fill="#252821" stroke="none" strokeWidth="2" />
    </>
  ),
  flute: (
    <>
      <path d="M8 74L78 12L90 26L20 88Z" stroke="#252821" fill="#e4bb78" strokeWidth="3" />
      <path
        d="M16 68L27 81M72 20L81 30M59 56V77Q46 72 47 84Q54 91 59 81V65L80 57V70Q67 66 70 77Q74 83 80 74V49L59 56Z"
        stroke="#285a50"
        fill="none"
        strokeWidth="3"
      />
      <circle cx="39" cy="59" r="2.5" fill="#252821" stroke="none" strokeWidth="2" />
      <circle cx="50" cy="49" r="2.5" fill="#252821" stroke="none" strokeWidth="2" />
      <circle cx="61" cy="39" r="2.5" fill="#252821" stroke="none" strokeWidth="2" />
      <path
        d="M13 22v14M6 29h14M80 10v12M74 16h12M88 58v8M84 62h8"
        stroke="#936533"
        fill="none"
        strokeWidth="2"
      />
    </>
  ),
  sword: (
    <>
      <path d="M24 62L71 12L91 8L85 30L39 74Z" stroke="#252821" fill="#d0d9ce" strokeWidth="3" />
      <path d="M33 64L81 17M13 86L31 66" stroke="#285a50" fill="none" strokeWidth="5" />
      <path d="M15 51L50 85M9 81L18 91" stroke="#936533" fill="none" strokeWidth="7" />
      <path
        d="M13 22v14M6 29h14M80 10v12M74 16h12M88 58v8M84 62h8"
        stroke="#936533"
        fill="none"
        strokeWidth="2"
      />
    </>
  ),
  vines: (
    <>
      <path
        d="M18 89Q72 64 63 10M37 76Q8 69 11 39Q39 40 37 76ZM53 56Q53 30 28 18Q19 54 53 56ZM60 42Q89 40 91 9Q59 17 60 42ZM47 71Q59 49 90 56Q73 85 47 71Z"
        stroke="#252821"
        fill="#87a88b"
        strokeWidth="3"
      />
      <path
        d="M13 22v14M6 29h14M80 10v12M74 16h12M88 58v8M84 62h8"
        stroke="#936533"
        fill="none"
        strokeWidth="2"
      />
    </>
  ),
  hush: (
    <>
      <circle cx="50" cy="50" r="37" fill="#edcfb9" stroke="none" strokeWidth="2" />
      <path
        d="M11 50Q38 25 50 35Q65 25 90 50Q53 89 11 50Z"
        stroke="#252821"
        fill="#fff6dc"
        strokeWidth="3"
      />
      <path d="M12 50Q50 58 89 50" stroke="#252821" fill="none" strokeWidth="3" />
      <path d="M21 82L81 16" stroke="#a53926" fill="none" strokeWidth="6" />
    </>
  ),
  target: (
    <>
      <circle cx="50" cy="50" r="36" fill="#fff6dc" stroke="#252821" strokeWidth="3" />
      <circle cx="50" cy="50" r="25" fill="#eccead" stroke="#936533" strokeWidth="2" />
      <circle cx="50" cy="50" r="11" fill="#a53926" stroke="#252821" strokeWidth="2" />
      <path d="M50 4V32M50 68V96M5 50H32M68 50H96" stroke="#285a50" fill="none" strokeWidth="4" />
    </>
  ),
  raven: (
    <>
      <path
        d="M4 42L24 31Q34 11 53 29L93 75L69 70L84 84Q44 80 31 64Q16 61 23 41Z"
        stroke="#252821"
        fill="#43534c"
        strokeWidth="3"
      />
      <path
        d="M37 42L68 65L45 57M38 72L34 86H24M51 76L48 85H41"
        stroke="#936533"
        fill="none"
        strokeWidth="3"
      />
      <circle cx="33" cy="33" r="3" fill="#fff6dc" stroke="none" strokeWidth="2" />
    </>
  ),
  lock: (
    <>
      <path
        d="M25 44V29C27 1 74 1 75 29V45H64V29C60 13 40 13 36 29V45Z"
        stroke="#252821"
        fill="#dca95e"
        strokeWidth="3"
      />
      <path d="M14 43L85 40L81 85L15 88Z" stroke="#252821" fill="#b2c9b5" strokeWidth="3" />
      <circle cx="50" cy="59" r="7" fill="#252821" stroke="none" strokeWidth="2" />
      <path d="M50 62V74" stroke="#252821" fill="none" strokeWidth="5" />
      <path
        d="M13 22v14M6 29h14M80 10v12M74 16h12M88 58v8M84 62h8"
        stroke="#936533"
        fill="none"
        strokeWidth="2"
      />
    </>
  ),
  speech: (
    <>
      <path
        d="M11 22L86 17L90 67L48 70L21 89L25 72L12 72Z"
        stroke="#252821"
        fill="#fff6dc"
        strokeWidth="3"
      />
      <path d="M25 38L74 34M25 51L60 49" stroke="#285a50" fill="none" strokeWidth="4" />
      <path
        d="M13 22v14M6 29h14M80 10v12M74 16h12M88 58v8M84 62h8"
        stroke="#936533"
        fill="none"
        strokeWidth="2"
      />
    </>
  ),
  mirror: (
    <>
      <path d="M34 58L14 88L22 93L45 65" stroke="#252821" fill="#ba9159" strokeWidth="4" />
      <circle cx="59" cy="39" r="32" fill="#e4c384" stroke="#252821" strokeWidth="3" />
      <circle cx="59" cy="39" r="26" fill="#c3dbd1" stroke="#285a50" strokeWidth="2" />
      <path d="M39 40L60 19M48 46L70 24M58 49L68 39" stroke="#fff6dc" fill="none" strokeWidth="4" />
      <path
        d="M13 22v14M6 29h14M80 10v12M74 16h12M88 58v8M84 62h8"
        stroke="#936533"
        fill="none"
        strokeWidth="2"
      />
    </>
  ),
};
export type ActionDrawing = keyof typeof drawings;

/** Decorative ink miniature. Its accompanying text must carry the entire instruction. */
export function ActionArt({
  name,
  className,
}: {
  readonly name: ActionDrawing;
  readonly className?: string;
}) {
  return (
    <svg
      className={className}
      viewBox={name === 'crossedBook' ? '4.5 0 56 65' : '0 0 100 100'}
      overflow={name === 'crossedBook' ? 'visible' : undefined}
      aria-hidden="true"
      focusable="false"
      width="1em"
      height={name === 'crossedBook' ? undefined : '1em'}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {drawings[name]}
    </svg>
  );
}
