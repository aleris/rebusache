import React from 'react';
import type { Difficulty } from '../types/puzzle';

/** 3x3 crossword seal glyph shared by the masthead crest and standalone icon */
const CrosswordSealGlyph: React.FC = () => (
  <>
    <rect
      x="1"
      y="1"
      width="30"
      height="30"
      rx="2"
      stroke="currentColor"
      strokeWidth="1.4"
      fill="var(--paper-surface)"
    />
    <rect x="4" y="4" width="24" height="24" stroke="currentColor" strokeWidth="0.9" />
    {/* Grid lines */}
    <line x1="12" y1="4" x2="12" y2="28" stroke="currentColor" strokeWidth="0.8" />
    <line x1="20" y1="4" x2="20" y2="28" stroke="currentColor" strokeWidth="0.8" />
    <line x1="4" y1="12" x2="28" y2="12" stroke="currentColor" strokeWidth="0.8" />
    <line x1="4" y1="20" x2="28" y2="20" stroke="currentColor" strokeWidth="0.8" />
    {/* Classic crossword black squares */}
    <rect x="4" y="4" width="8" height="8" fill="currentColor" />
    <rect x="20" y="20" width="8" height="8" fill="currentColor" />
    {/* Tiny R in center cell */}
    <text
      x="16"
      y="18.3"
      textAnchor="middle"
      fontSize="7.2"
      fontWeight="800"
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

/** Ornamental newspaper crest placed above the Rebusache masthead */
export const MastheadCrest: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    className={className}
    viewBox="0 0 180 34"
    width="180"
    height="34"
    fill="none"
    aria-hidden="true"
  >
    {/* Left & right ornamental tapered flourishes */}
    <path
      d="M8 17 H64 M116 17 H172"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
    />
    <path
      d="M28 13.5 C42 13.5, 50 17, 64 17 C50 17, 42 20.5, 28 20.5"
      stroke="currentColor"
      strokeWidth="0.9"
    />
    <path
      d="M152 13.5 C138 13.5, 130 17, 116 17 C130 17, 138 20.5, 152 20.5"
      stroke="currentColor"
      strokeWidth="0.9"
    />
    <circle cx="14" cy="17" r="2" fill="currentColor" />
    <circle cx="166" cy="17" r="2" fill="currentColor" />

    {/* Center diamond-framed 3x3 crossword seal */}
    <g transform="translate(74, 2)">
      <CrosswordSealGlyph />
    </g>
  </svg>
);

/** Classic printer's fleuron horizontal divider between broadsheet sections */
export const FleuronDivider: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    className={className}
    viewBox="0 0 360 18"
    width="100%"
    height="18"
    preserveAspectRatio="xMidYMid meet"
    fill="none"
    aria-hidden="true"
  >
    <line x1="0" y1="9" x2="152" y2="9" stroke="currentColor" strokeWidth="1" opacity="0.45" />
    <line x1="208" y1="9" x2="360" y2="9" stroke="currentColor" strokeWidth="1" opacity="0.45" />
    <polygon points="180,2.5 186.5,9 180,15.5 173.5,9" stroke="currentColor" strokeWidth="1.2" />
    <polygon points="180,5.5 183.5,9 180,12.5 176.5,9" fill="currentColor" />
    <polygon points="164,6.5 167.5,9 164,11.5 160.5,9" fill="currentColor" opacity="0.7" />
    <polygon points="196,6.5 199.5,9 196,11.5 192.5,9" fill="currentColor" opacity="0.7" />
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
  const pad = 2;
  const board = 36;
  const cell = board / size;

  return (
    <svg
      className={className}
      viewBox="0 0 40 40"
      width="40"
      height="40"
      fill="none"
      aria-hidden="true"
    >
      <rect
        x={pad}
        y={pad}
        width={board}
        height={board}
        fill="var(--paper-surface)"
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
              strokeWidth="0.65"
            />
          );
        }),
      )}
    </svg>
  );
};

/** Circular rubber-ink vintage stamp for the front page lead */
export const EditionStamp: React.FC<{ label?: string; className?: string }> = ({
  label = 'EDIȚIE SPECIALĂ',
  className,
}) => {
  const [firstLine, secondLine] = label.split('\n');
  return (
    <svg
      className={className}
      viewBox="0 0 88 88"
      width="82"
      height="82"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="44" cy="44" r="40" stroke="currentColor" strokeWidth="1.8" strokeDasharray="3 2" />
      <circle cx="44" cy="44" r="35" stroke="currentColor" strokeWidth="1.1" />
      <circle cx="44" cy="44" r="24" stroke="currentColor" strokeWidth="0.8" opacity="0.6" />
      <path
        d="M19 44 H69"
        stroke="currentColor"
        strokeWidth="0.9"
        opacity="0.35"
      />
      <text
        x="44"
        y={secondLine ? 31 : 37}
        textAnchor="middle"
        fontSize="6.8"
        fontWeight="700"
        letterSpacing="0.35"
        fontFamily="var(--font-body)"
        fill="currentColor"
      >
        <tspan x="44">{firstLine}</tspan>
        {secondLine && (
          <tspan x="44" dy="7">
            {secondLine}
          </tspan>
        )}
      </text>
      <text
        x="44"
        y="50"
        textAnchor="middle"
        fontSize="11"
        fontWeight="900"
        fontFamily="var(--font-news-title)"
        fill="currentColor"
      >
        RO
      </text>
      <text
        x="44"
        y="61"
        textAnchor="middle"
        fontSize="5.8"
        fontWeight="700"
        letterSpacing="0.35"
        fontFamily="var(--font-body)"
        fill="currentColor"
      >
        ★ SĂPTĂMÂNAL ★
      </text>
    </svg>
  );
};
