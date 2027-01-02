"use client";

/**
 * Running transcript of the call, with the staller's turns visually distinct.
 *
 * Auto-scrolls to the newest line, because during a live call nobody is going
 * to reach for a scrollbar.
 */

import { useEffect, useRef } from "react";

import type { TranscriptLine } from "@/lib/protocol";

interface LiveTranscriptProps {
  lines: TranscriptLine[];
}

export function LiveTranscript({ lines }: LiveTranscriptProps) {
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [lines.length]);

  if (lines.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-zinc-800 p-6 text-sm text-zinc-500">
        The transcript fills in as the call goes on.
      </p>
    );
  }

  return (
    <div className="max-h-80 overflow-y-auto pr-1">
      <ul className="flex flex-col gap-2">
        {lines.map((line, index) => (
          <li
            key={index}
            className={line.speaker === "STALLER" ? "flex justify-end" : "flex justify-start"}
          >
            <div
              className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm leading-relaxed ${
                line.speaker === "STALLER"
                  ? "rounded-br-sm bg-emerald-950/50 text-emerald-100"
                  : "rounded-bl-sm bg-zinc-800/80 text-zinc-200"
              } ${line.is_final ? "" : "opacity-60"}`}
            >
              <span className="mb-0.5 block text-[10px] uppercase tracking-[0.15em] text-zinc-500">
                {line.speaker === "STALLER" ? "CallShield" : "Caller"}
              </span>
              {line.text}
            </div>
          </li>
        ))}
      </ul>
      <div ref={endRef} />
    </div>
  );
}
