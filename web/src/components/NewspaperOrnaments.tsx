import React from 'react';
import type { Difficulty } from '../types/puzzle';

/** 3x3 crossword woodblock seal glyph shared by the header and masthead */
const CrosswordSealGlyph: React.FC = () => (
  <>
    <rect
      x="1"
      y="1"
      width="30"
      height="30"
      rx="1.5"
      stroke="currentColor"
      strokeWidth="1.8"
      fill="var(--paper-bright)"
    />
    <rect x="4" y="4" width="24" height="24" stroke="currentColor" strokeWidth="1" />
    {/* Grid lines */}
    <line x1="12" y1="4" x2="12" y2="28" stroke="currentColor" strokeWidth="0.9" />
    <line x1="20" y1="4" x2="20" y2="28" stroke="currentColor" strokeWidth="0.9" />
    <line x1="4" y1="12" x2="28" y2="12" stroke="currentColor" strokeWidth="0.9" />
    <line x1="4" y1="20" x2="28" y2="20" stroke="currentColor" strokeWidth="0.9" />
    {/* Classic crossword black squares */}
    <rect x="4" y="4" width="8" height="8" fill="currentColor" />
    <rect x="20" y="20" width="8" height="8" fill="currentColor" />
    {/* Tiny R in center cell */}
    <text
      x="16"
      y="18.6"
      textAnchor="middle"
      fontSize="7.8"
      fontWeight="900"
      fontFamily="var(--font-news-title)"
      fill="currentColor"
    >
      R
    </text>
  </>
);

/** Standalone 3x3 crossword seal icon for page headers */
export const CrosswordSealIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    className={className}
    viewBox="0 0 32 32"
    width="32"
    height="32"
    fill="none"
    aria-hidden="true"
  >
    <CrosswordSealGlyph />
  </svg>
);

/** Grand heraldic newspaper crest with radiating sunburst, laurel sprigs, and crossword shield */
export const MastheadCrest: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    className={className}
    viewBox="0 0 280 56"
    width="240"
    height="48"
    fill="none"
    aria-hidden="true"
  >
    {/* Radiating vintage sunburst rays behind shield */}
    <g stroke="currentColor" strokeWidth="0.9" opacity="0.55">
      <line x1="140" y1="4" x2="140" y2="13" />
      <line x1="128" y1="6" x2="132" y2="15" />
      <line x1="152" y1="6" x2="148" y2="15" />
      <line x1="116" y1="10" x2="124" y2="18" />
      <line x1="164" y1="10" x2="156" y2="18" />
      <line x1="105" y1="17" x2="117" y2="23" />
      <line x1="175" y1="17" x2="163" y2="23" />
      <line x1="96" y1="26" x2="112" y2="29" />
      <line x1="184" y1="26" x2="168" y2="29" />
    </g>

    {/* Left & right ornamental tapered flourishes & laurel leaves */}
    <path
      d="M12 31 H106 M174 31 H268"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
    <path
      d="M28 26 C52 26, 74 29, 108 31 C74 33, 52 36, 28 36"
      stroke="currentColor"
      strokeWidth="1"
    />
    <path
      d="M252 26 C228 26, 206 29, 172 31 C206 33, 228 36, 252 36"
      stroke="currentColor"
      strokeWidth="1"
    />
    {/* Laurel sprigs flanking the shield */}
    <path
      d="M116 44 C102 41, 95 32, 97 22 C104 26, 111 33, 117 41"
      stroke="currentColor"
      strokeWidth="1.1"
      fill="var(--paper-bright)"
    />
    <path
      d="M164 44 C178 41, 185 32, 183 22 C176 26, 169 33, 163 41"
      stroke="currentColor"
      strokeWidth="1.1"
      fill="var(--paper-bright)"
    />
    {/* Small diamond finials */}
    <polygon points="12,31 16,27.5 20,31 16,34.5" fill="currentColor" />
    <polygon points="260,31 264,27.5 268,31 264,34.5" fill="currentColor" />
    <circle cx="56" cy="31" r="2.2" fill="currentColor" />
    <circle cx="224" cy="31" r="2.2" fill="currentColor" />

    {/* Crossed fountain nibs / quills behind shield */}
    <path
      d="M113 15 L167 48 M167 15 L113 48"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
    />

    {/* Center Heraldic Shield with 3x3 crossword motif */}
    <path
      d="M123 14 H157 V32 C157 42.5, 148 48.5, 140 51.5 C132 48.5, 123 42.5, 123 32 Z"
      fill="var(--paper-bright)"
      stroke="currentColor"
      strokeWidth="2"
    />
    <path
      d="M126.5 17.5 H153.5 V31.5 C153.5 39.5, 146.5 44.5, 140 47.2 C133.5 44.5, 126.5 39.5, 126.5 31.5 Z"
      stroke="currentColor"
      strokeWidth="0.9"
    />
    {/* Mini crossword squares inside shield */}
    <rect x="130" y="21" width="6.5" height="6.5" fill="currentColor" />
    <rect x="136.5" y="21" width="7" height="6.5" stroke="currentColor" strokeWidth="0.8" />
    <rect x="143.5" y="21" width="6.5" height="6.5" stroke="currentColor" strokeWidth="0.8" />
    <rect x="130" y="27.5" width="6.5" height="6.5" stroke="currentColor" strokeWidth="0.8" />
    <rect x="136.5" y="27.5" width="7" height="6.5" fill="var(--accent)" />
    <rect x="143.5" y="27.5" width="6.5" height="6.5" stroke="currentColor" strokeWidth="0.8" />
    <rect x="130" y="34" width="6.5" height="6.5" stroke="currentColor" strokeWidth="0.8" />
    <rect x="136.5" y="34" width="7" height="6.5" stroke="currentColor" strokeWidth="0.8" />
    <rect x="143.5" y="34" width="6.5" height="6.5" fill="currentColor" />
  </svg>
);

/** Classic Victorian printer's fleuron horizontal divider between broadsheet sections */
export const FleuronDivider: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    className={className}
    viewBox="0 0 600 22"
    width="100%"
    height="22"
    preserveAspectRatio="xMidYMid meet"
    fill="none"
    aria-hidden="true"
  >
    {/* Heavy & fine double printer rules */}
    <line x1="0" y1="9" x2="246" y2="9" stroke="currentColor" strokeWidth="1.8" />
    <line x1="0" y1="13" x2="254" y2="13" stroke="currentColor" strokeWidth="0.8" opacity="0.7" />
    <line x1="354" y1="9" x2="600" y2="9" stroke="currentColor" strokeWidth="1.8" />
    <line x1="346" y1="13" x2="600" y2="13" stroke="currentColor" strokeWidth="0.8" opacity="0.7" />

    {/* Flanking flourishes */}
    <path
      d="M258 11 C264 6, 272 6, 278 11 C272 16, 264 16, 258 11 Z"
      stroke="currentColor"
      strokeWidth="1.1"
    />
    <path
      d="M342 11 C336 6, 328 6, 322 11 C328 16, 336 16, 342 11 Z"
      stroke="currentColor"
      strokeWidth="1.1"
    />
    <circle cx="268" cy="11" r="1.8" fill="currentColor" />
    <circle cx="332" cy="11" r="1.8" fill="currentColor" />

    {/* Center Victorian diamond star rosette */}
    <polygon
      points="300,2 309,11 300,20 291,11"
      fill="var(--paper-newsprint)"
      stroke="currentColor"
      strokeWidth="1.5"
    />
    <polygon points="300,5.8 305.2,11 300,16.2 294.8,11" fill="var(--accent)" />
    <circle cx="284" cy="11" r="1.6" fill="currentColor" />
    <circle cx="316" cy="11" r="1.6" fill="currentColor" />
  </svg>
);

/** Mini illustrative crossword grid preview icon tailored to each difficulty */
export const DifficultyGridEmblem: React.FC<{
  difficulty: Difficulty;
  className?: string;
}> = ({ difficulty, className }) => {
  const patterns: Record<Difficulty, { size: number; blocks: [number, number][] }> = {
    easy: {
      size: 4,
      blocks: [
        [0, 3],
        [3, 0],
      ],
    },
    medium: {
      size: 5,
      blocks: [
        [0, 4],
        [1, 1],
        [2, 2],
        [3, 3],
        [4, 0],
      ],
    },
    hard: {
      size: 6,
      blocks: [
        [0, 2],
        [1, 5],
        [2, 1],
        [2, 4],
        [3, 1],
        [3, 4],
        [4, 0],
        [5, 3],
      ],
    },
  };

  const { size, blocks } = patterns[difficulty];
  const blockSet = new Set(blocks.map(([r, c]) => `${r},${c}`));
  const pad = 3;
  const board = 38;
  const cell = board / size;

  return (
    <svg
      className={className}
      viewBox="0 0 44 44"
      width="44"
      height="44"
      fill="none"
      aria-hidden="true"
    >
      <rect
        x="1"
        y="1"
        width="42"
        height="42"
        fill="var(--paper-bright)"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <rect
        x={pad}
        y={pad}
        width={board}
        height={board}
        fill="var(--paper-bright)"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      {Array.from({ length: size }).map((_, r) =>
        Array.from({ length: size }).map((__, c) => {
          const isBlock = blockSet.has(`${r},${c}`);
          return (
            <rect
              key={`${r}-${c}`}
              x={pad + c * cell}
              y={pad + r * cell}
              width={cell}
              height={cell}
              fill={isBlock ? 'currentColor' : 'transparent'}
              stroke="currentColor"
              strokeWidth="0.7"
            />
          );
        }),
      )}
    </svg>
  );
};

/** Serrated vintage starburst seal stamp for the front page lead */
export const EditionStamp: React.FC<{ label?: string; className?: string }> = ({
  label = 'EDIȚIE\nSPECIALĂ',
  className,
}) => {
  const [firstLine, secondLine] = label.split('\n');
  // 20-point retro starburst polygon (like vintage newspaper promo seals)
  const points: string[] = [];
  const spikes = 22;
  const outerR = 45;
  const innerR = 39;
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (Math.PI * i) / spikes - Math.PI / 2;
    const x = 48 + Math.cos(angle) * r;
    const y = 48 + Math.sin(angle) * r;
    points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }

  return (
    <svg
      className={className}
      viewBox="0 0 96 96"
      width="92"
      height="92"
      fill="none"
      aria-hidden="true"
    >
      <polygon
        points={points.join(' ')}
        fill="var(--accent)"
        stroke="var(--ink)"
        strokeWidth="1.2"
      />
      <circle
        cx="48"
        cy="48"
        r="34"
        fill="none"
        stroke="var(--paper-bright)"
        strokeWidth="1.2"
        strokeDasharray="2.5 2"
      />
      <circle
        cx="48"
        cy="48"
        r="30.5"
        fill="none"
        stroke="var(--paper-bright)"
        strokeWidth="0.7"
        opacity="0.75"
      />
      <text
        x="48"
        y={secondLine ? 32 : 38}
        textAnchor="middle"
        fontSize="7.5"
        fontWeight="700"
        letterSpacing="0.8"
        fontFamily="var(--font-condensed)"
        fill="var(--paper-bright)"
      >
        <tspan x="48">{firstLine}</tspan>
        {secondLine && (
          <tspan x="48" dy="8.5">
            {secondLine}
          </tspan>
        )}
      </text>
      <line x1="25" y1="45" x2="71" y2="45" stroke="var(--paper-bright)" strokeWidth="0.8" opacity="0.65" />
      <text
        x="48"
        y="59.5"
        textAnchor="middle"
        fontSize="14.5"
        fontWeight="900"
        fontFamily="var(--font-news-title)"
        fill="var(--paper-bright)"
      >
        RO
      </text>
      <text
        x="48"
        y="70"
        textAnchor="middle"
        fontSize="6.5"
        fontWeight="700"
        letterSpacing="0.6"
        fontFamily="var(--font-condensed)"
        fill="var(--paper-bright)"
      >
        ★ GRATUIT ★
      </text>
    </svg>
  );
};

/** Woodcut engraving: Vintage typewriter with Romanian diacritic keys & sunburst */
export const EngravingTypewriter: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    className={className}
    viewBox="0 0 220 118"
    width="220"
    height="118"
    fill="none"
    aria-hidden="true"
  >
    {/* Engraving sunburst background rays */}
    <g stroke="currentColor" strokeWidth="0.85" opacity="0.35">
      {Array.from({ length: 15 }).map((_, i) => {
        const angle = -Math.PI + (Math.PI * (i + 1)) / 16;
        const x1 = 110 + Math.cos(angle) * 26;
        const y1 = 76 + Math.sin(angle) * 26;
        const x2 = 110 + Math.cos(angle) * 98;
        const y2 = 76 + Math.sin(angle) * 98;
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />;
      })}
    </g>

    {/* Paper sticking out of carriage */}
    <path
      d="M74 16 H146 V52 H74 Z"
      fill="var(--paper-bright)"
      stroke="currentColor"
      strokeWidth="1.8"
    />
    {/* Printed lines & diacritic specimen on paper */}
    <text
      x="110"
      y="33"
      textAnchor="middle"
      fontSize="11.5"
      fontWeight="800"
      letterSpacing="1.6"
      fontFamily="var(--font-news-title)"
      fill="var(--accent)"
    >
      Ă Â Î Ș Ț
    </text>
    <line x1="84" y1="40" x2="136" y2="40" stroke="currentColor" strokeWidth="1" opacity="0.65" />
    <line x1="90" y1="45" x2="130" y2="45" stroke="currentColor" strokeWidth="0.9" opacity="0.45" />

    {/* Typewriter platen roller & carriage knobs */}
    <rect x="52" y="46" width="116" height="12" rx="3" fill="currentColor" />
    <rect x="44" y="49" width="8" height="6" rx="1.5" fill="var(--ink)" />
    <rect x="168" y="49" width="8" height="6" rx="1.5" fill="var(--ink)" />
    <line x1="58" y1="50" x2="162" y2="50" stroke="var(--paper-bright)" strokeWidth="0.9" opacity="0.45" />

    {/* Typewriter main body */}
    <path
      d="M54 58 H166 L178 96 C179 100, 176 104, 172 104 H48 C44 104, 41 100, 42 96 Z"
      fill="var(--ink)"
      stroke="currentColor"
      strokeWidth="1.8"
    />
    {/* Inner angled keybed */}
    <path
      d="M60 66 H160 L169 94 H51 Z"
      fill="var(--paper-newsprint)"
      stroke="currentColor"
      strokeWidth="1.2"
    />

    {/* Vintage round keys */}
    {[70, 86, 102, 118, 134, 150].map((cx) => (
      <circle
        key={`r1-${cx}`}
        cx={cx}
        cy="74"
        r="4.5"
        fill="var(--paper-bright)"
        stroke="currentColor"
        strokeWidth="1.3"
      />
    ))}
    {[64, 80, 96, 112, 128, 144, 156].map((cx) => (
      <circle
        key={`r2-${cx}`}
        cx={cx}
        cy="84"
        r="4.3"
        fill="var(--paper-bright)"
        stroke="currentColor"
        strokeWidth="1.3"
      />
    ))}
    {/* Space bar */}
    <rect x="84" y="90" width="52" height="3.2" rx="1.5" fill="currentColor" />

    {/* Engraved ground shadow lines */}
    <line x1="28" y1="108" x2="192" y2="108" stroke="currentColor" strokeWidth="1.5" />
    <line x1="48" y1="112" x2="172" y2="112" stroke="currentColor" strokeWidth="0.8" opacity="0.6" />
  </svg>
);

/** Woodcut engraving: Vintage fountain pen & crossword drafting square */
export const EngravingFountainPen: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    className={className}
    viewBox="0 0 220 118"
    width="220"
    height="118"
    fill="none"
    aria-hidden="true"
  >
    {/* Engraving sunburst rays */}
    <g stroke="currentColor" strokeWidth="0.85" opacity="0.35">
      {Array.from({ length: 14 }).map((_, i) => {
        const angle = (Math.PI * 2 * i) / 14;
        const x1 = 110 + Math.cos(angle) * 24;
        const y1 = 58 + Math.sin(angle) * 18;
        const x2 = 110 + Math.cos(angle) * 88;
        const y2 = 58 + Math.sin(angle) * 52;
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />;
      })}
    </g>

    {/* Mini angled crossword card */}
    <g transform="translate(56, 20) rotate(-6)">
      <rect
        x="0"
        y="0"
        width="66"
        height="66"
        fill="var(--paper-bright)"
        stroke="currentColor"
        strokeWidth="2"
      />
      {[0, 1, 2, 3].map((i) => (
        <React.Fragment key={i}>
          <line x1={i * 16.5} y1="0" x2={i * 16.5} y2="66" stroke="currentColor" strokeWidth="0.9" />
          <line x1="0" y1={i * 16.5} x2="66" y2={i * 16.5} stroke="currentColor" strokeWidth="0.9" />
        </React.Fragment>
      ))}
      <rect x="0" y="0" width="16.5" height="16.5" fill="currentColor" />
      <rect x="49.5" y="16.5" width="16.5" height="16.5" fill="currentColor" />
      <rect x="16.5" y="49.5" width="16.5" height="16.5" fill="currentColor" />

    </g>

    {/* Vintage fountain pen diagonally across */}
    <g transform="translate(106, 86) rotate(-36)">
      {/* Pen barrel */}
      <rect x="18" y="-7" width="66" height="14" rx="5" fill="currentColor" />
      {/* Cap ring bands */}
      <rect x="34" y="-7.5" width="4" height="15" fill="var(--accent)" />
      <rect x="40" y="-7.5" width="2" height="15" fill="var(--paper-bright)" />
      {/* Highlight hatch on barrel */}
      <line x1="46" y1="-3" x2="76" y2="-3" stroke="var(--paper-bright)" strokeWidth="1" opacity="0.55" />
      {/* Grip section */}
      <path d="M4 -5 L18 -7 V7 L4 5 Z" fill="var(--ink-soft)" stroke="currentColor" strokeWidth="1" />
      {/* Nib */}
      <path d="M-16 0 L4 -4.5 V4.5 Z" fill="var(--paper-bright)" stroke="currentColor" strokeWidth="1.4" />
      <line x1="-15" y1="0" x2="-3" y2="0" stroke="currentColor" strokeWidth="1" />
      <circle cx="-2.5" cy="0" r="1.4" fill="currentColor" />
    </g>

    {/* Engraved ground shadow */}
    <line x1="28" y1="108" x2="192" y2="108" stroke="currentColor" strokeWidth="1.5" />
    <line x1="48" y1="112" x2="172" y2="112" stroke="currentColor" strokeWidth="0.8" opacity="0.6" />
  </svg>
);

/** Woodcut engraving: Vintage gazette archive ledger & calendar ribbon */
export const EngravingArchiveLedger: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    className={className}
    viewBox="0 0 220 118"
    width="220"
    height="118"
    fill="none"
    aria-hidden="true"
  >
    {/* Vertical engraving hatch behind ledger */}
    <g stroke="currentColor" strokeWidth="0.8" opacity="0.3">
      {Array.from({ length: 19 }).map((_, i) => (
        <line key={i} x1={38 + i * 8} y1="12" x2={38 + i * 8} y2="102" />
      ))}
    </g>

    {/* Stacked bound gazette volume */}
    <rect
      x="56"
      y="20"
      width="108"
      height="78"
      rx="2"
      fill="var(--paper-bright)"
      stroke="currentColor"
      strokeWidth="2"
    />
    {/* Spine binding on left */}
    <rect x="56" y="20" width="16" height="78" fill="currentColor" />
    <line x1="59" y1="30" x2="69" y2="30" stroke="var(--paper-bright)" strokeWidth="1.2" />
    <line x1="59" y1="34" x2="69" y2="34" stroke="var(--paper-bright)" strokeWidth="0.8" />
    <line x1="59" y1="84" x2="69" y2="84" stroke="var(--paper-bright)" strokeWidth="1.2" />
    <line x1="59" y1="88" x2="69" y2="88" stroke="var(--paper-bright)" strokeWidth="0.8" />

    {/* Cover frame & title plaque */}
    <rect x="78" y="27" width="79" height="64" stroke="currentColor" strokeWidth="1.2" />
    <rect x="84" y="33" width="67" height="18" fill="var(--accent)" />
    <text
      x="117.5"
      y="45.5"
      textAnchor="middle"
      fontSize="9.5"
      fontWeight="700"
      letterSpacing="1.2"
      fontFamily="var(--font-condensed)"
      fill="var(--paper-bright)"
    >
      ARHIVĂ RO
    </text>

    {/* Weekend dates V · S · D stamped inside */}
    <text
      x="117.5"
      y="67"
      textAnchor="middle"
      fontSize="13"
      fontWeight="900"
      letterSpacing="2"
      fontFamily="var(--font-news-title)"
      fill="currentColor"
    >
      V · S · D
    </text>
    <line x1="88" y1="74" x2="147" y2="74" stroke="currentColor" strokeWidth="1" />
    <text
      x="117.5"
      y="84"
      textAnchor="middle"
      fontSize="7.2"
      fontWeight="700"
      letterSpacing="0.8"
      fontFamily="var(--font-condensed)"
      fill="var(--ink-soft)"
    >
      SALVAT LOCAL
    </text>

    {/* Bookmark ribbon sticking out bottom */}
    <path d="M138 98 V111 L144 106 L150 111 V98 Z" fill="var(--accent)" stroke="currentColor" strokeWidth="1.1" />

    {/* Engraved ground shadow */}
    <line x1="28" y1="108" x2="192" y2="108" stroke="currentColor" strokeWidth="1.5" />
    <line x1="48" y1="112" x2="172" y2="112" stroke="currentColor" strokeWidth="0.8" opacity="0.6" />
  </svg>
);

/** Large front-page woodcut engraving: folded newspaper with crossword, coffee cup, fountain pen & spectacles */
export const EngravingMorningCrossword: React.FC<{
  className?: string;
  ariaLabel?: string;
}> = ({
  className,
  ariaLabel = 'Ilustrație tip gravură de gazetă: ziar împăturit cu rebus, stilou, ochelari și o ceașcă aburindă de cafea',
}) => {
  const gridCols = 7;
  const gridRows = 5;
  const cellW = 114 / gridCols;
  const cellH = 16;
  const blocks = new Set([
    '0,0',
    '0,4',
    '2,3',
    '4,2',
    '4,6',
  ]);

  return (
    <svg
      className={className}
      viewBox="0 0 460 302"
      width="460"
      height="302"
      fill="none"
      role="img"
      aria-label={ariaLabel}
    >
      <defs>
        <clipPath id="hero-plate-clip">
          <rect x="6" y="6" width="448" height="290" />
        </clipPath>
      </defs>

      <g clipPath="url(#hero-plate-clip)">
        {/* Subtle parchment background tint inside plate */}
        <rect x="6" y="6" width="448" height="290" fill="var(--paper-bright)" />

        {/* Radiating vintage woodcut sunburst rays behind scene */}
        <g stroke="currentColor" strokeWidth="0.95" opacity="0.24">
          {Array.from({ length: 27 }).map((_, i) => {
            const angle = -Math.PI + (Math.PI * (i + 0.5)) / 27;
            const cx = 218;
            const cy = 224;
            const x1 = cx + Math.cos(angle) * 42;
            const y1 = cy + Math.sin(angle) * 42;
            const x2 = cx + Math.cos(angle) * 290;
            const y2 = cy + Math.sin(angle) * 290;
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />;
          })}
        </g>

        {/* Engraved desk horizon band & horizontal ground lines */}
        <rect x="6" y="218" width="448" height="78" fill="var(--paper-newsprint)" opacity="0.6" />
        <line x1="6" y1="218" x2="454" y2="218" stroke="currentColor" strokeWidth="1.4" opacity="0.7" />
        <line x1="18" y1="224" x2="442" y2="224" stroke="currentColor" strokeWidth="0.75" opacity="0.35" />

        {/* Ground cast-shadow woodcut hatch strokes */}
        <g stroke="currentColor" strokeWidth="1.15" opacity="0.45">
          <line x1="34" y1="242" x2="320" y2="242" />
          <line x1="56" y1="247" x2="296" y2="247" />
          <line x1="88" y1="252" x2="262" y2="252" />
          <line x1="296" y1="168" x2="424" y2="168" />
          <line x1="312" y1="173" x2="412" y2="173" />
          <line x1="248" y1="274" x2="414" y2="274" />
          <line x1="270" y1="279" x2="394" y2="279" />
        </g>

        {/* ---------- Steaming Porcelain Coffee Cup & Saucer (Top-Right) ---------- */}
        <g transform="translate(294, 52)">
          {/* Curling woodcut steam wisps */}
          <path
            d="M44 40 C38 28, 52 22, 46 10 C43 4, 48 -1, 51 -4"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            opacity="0.72"
          />
          <path
            d="M58 38 C53 26, 68 20, 62 7 C59 1, 63 -4, 66 -6"
            stroke="var(--accent)"
            strokeWidth="1.4"
            strokeLinecap="round"
            opacity="0.82"
          />
          <path
            d="M72 41 C69 30, 79 25, 75 15"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
            opacity="0.55"
          />

          {/* Saucer outer & inner ellipses */}
          <ellipse
            cx="60"
            cy="102"
            rx="56"
            ry="15"
            fill="var(--paper-bright)"
            stroke="currentColor"
            strokeWidth="2.2"
          />
          <ellipse
            cx="60"
            cy="100"
            rx="44"
            ry="10"
            fill="var(--paper-newsprint)"
            stroke="currentColor"
            strokeWidth="1.1"
          />
          {/* Saucer underside hatch */}
          <path
            d="M12 106 C28 117, 92 117, 108 106"
            stroke="currentColor"
            strokeWidth="1.6"
          />

          {/* Cup handle */}
          <path
            d="M93 62 C114 60, 114 87, 89 89"
            fill="none"
            stroke="currentColor"
            strokeWidth="4.8"
            strokeLinecap="round"
          />
          <path
            d="M94 64 C109 63, 109 84, 90 86"
            fill="none"
            stroke="var(--paper-bright)"
            strokeWidth="1.8"
            strokeLinecap="round"
          />

          {/* Cup body */}
          <path
            d="M24 54 H96 L91 88 C89 98, 76 103, 60 103 C44 103, 31 98, 29 88 Z"
            fill="var(--paper-bright)"
            stroke="currentColor"
            strokeWidth="2.2"
          />
          {/* Decorative vintage terracotta stripe around cup */}
          <path
            d="M26.5 67 Q60 74 93.5 67 L92.6 73 Q60 80 27.4 73 Z"
            fill="var(--accent)"
            opacity="0.92"
          />
          {/* Woodcut vertical shading strokes on right side of cup */}
          <g stroke="currentColor" strokeWidth="1" opacity="0.55">
            <line x1="72" y1="62" x2="70" y2="99" />
            <line x1="77" y1="61" x2="75" y2="98" />
            <line x1="82" y1="60" x2="80" y2="96" />
            <line x1="87" y1="59" x2="85" y2="93" />
          </g>

          {/* Cup top rim & dark coffee */}
          <ellipse
            cx="60"
            cy="54"
            rx="36"
            ry="10"
            fill="var(--paper-bright)"
            stroke="currentColor"
            strokeWidth="2.1"
          />
          <ellipse cx="60" cy="54.5" rx="30" ry="7" fill="var(--ink)" />
          <path
            d="M40 53 C48 50, 72 50, 80 53"
            stroke="var(--paper-bright)"
            strokeWidth="1"
            opacity="0.45"
          />
        </g>

        {/* ---------- Folded Broadsheet Newspaper with Crossword (Left-Center) ---------- */}
        <g transform="translate(26, 72)">
          {/* Bottom stacked newsprint folds */}
          <path
            d="M12 134 L256 112 L274 156 L30 168 Z"
            fill="var(--paper-bg)"
            stroke="currentColor"
            strokeWidth="2"
          />
          <path
            d="M8 124 L258 102 L270 148 L22 161 Z"
            fill="var(--paper-newsprint)"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          {/* Spine edge hatch marks along bottom edge of folded paper */}
          <g stroke="currentColor" strokeWidth="1" opacity="0.65">
            <line x1="34" y1="158" x2="264" y2="145" />
            <line x1="38" y1="163" x2="268" y2="150" />
          </g>

          {/* Main folded front broadsheet surface */}
          <g transform="skewY(-7) rotate(2)">
            <rect
              x="16"
              y="18"
              width="244"
              height="146"
              fill="var(--paper-bright)"
              stroke="currentColor"
              strokeWidth="2.4"
            />
            {/* Inner broadsheet frame */}
            <rect
              x="22"
              y="24"
              width="232"
              height="134"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
            />

            {/* Mini newspaper masthead stripe on the folded sheet */}
            <rect x="28" y="29" width="220" height="14" fill="var(--ink)" />
            <text
              x="138"
              y="39.5"
              textAnchor="middle"
              fontSize="9"
              fontWeight="700"
              letterSpacing="2.4"
              fontFamily="var(--font-condensed)"
              fill="var(--paper-bright)"
            >
              ★ REBUSACHE · EDIȚIA DE WEEKEND ★
            </text>
            <line x1="28" y1="46.5" x2="248" y2="46.5" stroke="var(--accent)" strokeWidth="1.8" />

            {/* Left mini article column on newspaper */}
            <g stroke="currentColor" strokeWidth="1.35">
              <rect x="28" y="53" width="44" height="7" fill="currentColor" />
              <line x1="28" y1="67" x2="72" y2="67" opacity="0.65" />
              <line x1="28" y1="73" x2="68" y2="73" opacity="0.65" />
              <line x1="28" y1="79" x2="72" y2="79" opacity="0.65" />
              <line x1="28" y1="85" x2="66" y2="85" opacity="0.65" />
              <line x1="28" y1="91" x2="72" y2="91" opacity="0.65" />
              <line x1="28" y1="99" x2="72" y2="99" strokeWidth="1" opacity="0.4" />
              <rect x="28" y="105" width="44" height="5" fill="var(--accent)" stroke="none" />
              <line x1="28" y1="116" x2="70" y2="116" opacity="0.65" />
              <line x1="28" y1="122" x2="72" y2="122" opacity="0.65" />
              <line x1="28" y1="128" x2="64" y2="128" opacity="0.65" />
              <line x1="28" y1="134" x2="72" y2="134" opacity="0.65" />
              <line x1="28" y1="140" x2="68" y2="140" opacity="0.65" />
            </g>

            {/* Right mini clues column on newspaper */}
            <g stroke="currentColor" strokeWidth="1.35">
              <rect x="204" y="53" width="44" height="7" fill="currentColor" />
              <line x1="204" y1="67" x2="248" y2="67" opacity="0.65" />
              <line x1="204" y1="73" x2="244" y2="73" opacity="0.65" />
              <line x1="204" y1="79" x2="248" y2="79" opacity="0.65" />
              <line x1="204" y1="85" x2="240" y2="85" opacity="0.65" />
              <line x1="204" y1="91" x2="248" y2="91" opacity="0.65" />
              <line x1="204" y1="99" x2="248" y2="99" strokeWidth="1" opacity="0.4" />
              <rect x="204" y="105" width="44" height="5" fill="var(--accent)" stroke="none" />
              <line x1="204" y1="116" x2="248" y2="116" opacity="0.65" />
              <line x1="204" y1="122" x2="242" y2="122" opacity="0.65" />
              <line x1="204" y1="128" x2="248" y2="128" opacity="0.65" />
              <line x1="204" y1="134" x2="245" y2="134" opacity="0.65" />
              <line x1="204" y1="140" x2="238" y2="140" opacity="0.65" />
            </g>

            {/* Center 7x5 Empty Crossword Grid */}
            <g transform="translate(81, 53)">
              <rect
                x="0"
                y="0"
                width={gridCols * cellW}
                height={gridRows * cellH}
                fill="var(--paper-bright)"
                stroke="currentColor"
                strokeWidth="2.1"
              />
              {Array.from({ length: gridRows }).map((_, r) =>
                Array.from({ length: gridCols }).map((__, c) => {
                  const key = `${r},${c}`;
                  const isBlock = blocks.has(key);
                  return (
                    <rect
                      key={key}
                      x={c * cellW}
                      y={r * cellH}
                      width={cellW}
                      height={cellH}
                      fill={isBlock ? 'currentColor' : 'transparent'}
                      stroke="currentColor"
                      strokeWidth="0.95"
                    />
                  );
                }),
              )}
            </g>
            {/* Tiny footer rule inside folded newspaper */}
            <line x1="81" y1="141" x2="195" y2="141" stroke="currentColor" strokeWidth="1" opacity="0.55" />
            <text
              x="138"
              y="150"
              textAnchor="middle"
              fontSize="7"
              fontWeight="700"
              letterSpacing="1.2"
              fontFamily="var(--font-condensed)"
              fill="var(--ink-muted)"
            >
              ORIZONTAL · VERTICAL
            </text>
          </g>
        </g>

        {/* ---------- Classic Vintage Fountain Pen (Foreground Diagonal) ---------- */}
        <g transform="translate(232, 246) rotate(-28)">
          {/* Pen shadow */}
          <ellipse cx="64" cy="14" rx="76" ry="4.5" fill="currentColor" opacity="0.16" />
          {/* Barrel */}
          <path
            d="M28 -7.5 H118 C132 -7.5, 138 -3.5, 138 0 C138 3.5, 132 7.5, 118 7.5 H28 Z"
            fill="currentColor"
            stroke="currentColor"
            strokeWidth="1.4"
          />
          {/* Terracotta & cream vintage cap rings */}
          <rect x="46" y="-8" width="5.5" height="16" fill="var(--accent)" />
          <rect x="54" y="-8" width="2.5" height="16" fill="var(--paper-bright)" />
          {/* Engraved pocket clip */}
          <path
            d="M72 -7.5 H122 C126 -7.5, 128 -9.5, 124 -10.5 H78"
            fill="none"
            stroke="var(--paper-bright)"
            strokeWidth="1.3"
            opacity="0.85"
          />
          {/* Barrel woodcut specular line */}
          <line x1="62" y1="-2.5" x2="124" y2="-2.5" stroke="var(--paper-bright)" strokeWidth="1.2" opacity="0.55" />
          {/* Tapered grip */}
          <path
            d="M8 -5.5 L28 -7.5 V7.5 L8 5.5 Z"
            fill="var(--ink-soft)"
            stroke="currentColor"
            strokeWidth="1.3"
          />
          {/* Engraved metallic nib */}
          <path
            d="M-19 0 L8 -5 V5 Z"
            fill="var(--paper-bright)"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          <line x1="-18" y1="0" x2="-3" y2="0" stroke="currentColor" strokeWidth="1.1" />
          <circle cx="-2.5" cy="0" r="1.7" fill="var(--accent)" />
        </g>

        {/* ---------- Round Vintage Reading Spectacles (Bottom-Right) ---------- */}
        <g transform="translate(300, 212) rotate(12)">
          {/* Folded arms behind lenses */}
          <path
            d="M28 6 C42 -12, 74 -18, 108 -10"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M82 14 C94 -2, 114 -4, 128 6"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            fill="none"
          />

          {/* Left round lens */}
          <circle
            cx="26"
            cy="32"
            r="23"
            fill="var(--paper-bright)"
            fillOpacity="0.72"
            stroke="currentColor"
            strokeWidth="3.2"
          />
          <circle cx="26" cy="32" r="19.5" stroke="currentColor" strokeWidth="0.9" opacity="0.65" />
          {/* Subtle glass glint lines */}
          <line x1="15" y1="24" x2="23" y2="16" stroke="currentColor" strokeWidth="1.2" opacity="0.45" />
          <line x1="18" y1="30" x2="28" y2="20" stroke="currentColor" strokeWidth="0.9" opacity="0.35" />

          {/* Curved nose bridge */}
          <path
            d="M49 29 C54 21, 64 21, 69 29"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
            fill="none"
          />

          {/* Right round lens */}
          <circle
            cx="92"
            cy="32"
            r="23"
            fill="var(--paper-bright)"
            fillOpacity="0.72"
            stroke="currentColor"
            strokeWidth="3.2"
          />
          <circle cx="92" cy="32" r="19.5" stroke="currentColor" strokeWidth="0.9" opacity="0.65" />
          {/* Glass glint lines */}
          <line x1="81" y1="24" x2="89" y2="16" stroke="currentColor" strokeWidth="1.2" opacity="0.45" />
          <line x1="84" y1="30" x2="94" y2="20" stroke="currentColor" strokeWidth="0.9" opacity="0.35" />
        </g>

        {/* Crisp engraving plate corner ticks inside frame */}
        <g stroke="currentColor" strokeWidth="1.2" opacity="0.55">
          <path d="M14 22 V14 H22" />
          <path d="M446 22 V14 H438" />
          <path d="M14 280 V288 H22" />
          <path d="M446 280 V288 H438" />
        </g>
      </g>
    </svg>
  );
};
