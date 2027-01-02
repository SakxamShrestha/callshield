"use client";

/**
 * The risk gauge.
 *
 * An arc rather than a bar because it reads as an instrument - something
 * measuring the call - and because the numeral can sit inside it at a size
 * that survives being glanced at at arm's length, which is the actual viewing
 * condition for someone holding a phone to their ear.
 */

import { severityForScore, severityStyle } from "@/lib/severity";

const SIZE = 180;
const STROKE = 14;
const RADIUS = (SIZE - STROKE) / 2;
/** Semicircle: half of the full circumference. */
const ARC_LENGTH = Math.PI * RADIUS;

interface ThreatMeterProps {
  score: number;
  listening: boolean;
}

export function ThreatMeter({ score, listening }: ThreatMeterProps) {
  const clamped = Math.max(0, Math.min(100, score));
  const severity = severityForScore(clamped);
  const style = severityStyle(severity);
  const filled = (clamped / 100) * ARC_LENGTH;

  return (
    <div className="flex flex-col items-center">
      <svg
        width={SIZE}
        height={SIZE / 2 + STROKE}
        viewBox={`0 0 ${SIZE} ${SIZE / 2 + STROKE}`}
        role="img"
        aria-label={`Scam risk ${clamped} out of 100`}
      >
        <path
          d={arcPath()}
          fill="none"
          stroke="#27272a"
          strokeWidth={STROKE}
          strokeLinecap="round"
        />
        <path
          d={arcPath()}
          fill="none"
          stroke={style.stroke}
          strokeWidth={STROKE}
          strokeLinecap="round"
          strokeDasharray={`${filled} ${ARC_LENGTH}`}
          className="transition-[stroke-dasharray,stroke] duration-700 ease-out"
        />
      </svg>

      <div className="-mt-12 flex flex-col items-center">
        <span className={`text-5xl font-semibold tabular-nums ${style.text}`}>
          {clamped}
        </span>
        <span className="mt-1 text-xs uppercase tracking-[0.2em] text-zinc-500">
          {clamped === 0 && listening ? "Listening" : style.caption}
        </span>
      </div>
    </div>
  );
}

function arcPath(): string {
  const cx = SIZE / 2;
  const cy = SIZE / 2;
  return `M ${cx - RADIUS} ${cy} A ${RADIUS} ${RADIUS} 0 0 1 ${cx + RADIUS} ${cy}`;
}
