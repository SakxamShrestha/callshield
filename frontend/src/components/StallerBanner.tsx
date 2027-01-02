"use client";

/**
 * The handoff control, and the indicator that the model has the call.
 *
 * The bars are an activity indicator, not a real waveform - they animate while
 * audio is playing rather than being driven by an analyser node. Calling them
 * a waveform would overstate what they show.
 */

import { PhoneForwarded } from "lucide-react";

import type { Mode } from "@/lib/protocol";

interface StallerBannerProps {
  mode: Mode;
  speaking: boolean;
  disabled: boolean;
  onHandOff: () => void;
}

const BAR_COUNT = 9;

export function StallerBanner({ mode, speaking, disabled, onHandOff }: StallerBannerProps) {
  if (mode === "MONITOR") {
    return (
      <button
        type="button"
        onClick={onHandOff}
        disabled={disabled}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-emerald-600 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500"
      >
        <PhoneForwarded className="h-4 w-4" aria-hidden />
        Hand off to AI staller
      </button>
    );
  }

  return (
    <div className="flex items-center gap-4 rounded-xl border border-emerald-800/60 bg-emerald-950/40 px-5 py-3.5">
      <ActivityBars active={speaking} />
      <div>
        <p className="text-sm font-semibold text-emerald-200">CallShield has the call</p>
        <p className="text-xs text-emerald-400/70">
          {speaking ? "Speaking to the caller now" : "Listening for their reply"}
        </p>
      </div>
    </div>
  );
}

function ActivityBars({ active }: { active: boolean }) {
  return (
    <div className="flex h-8 items-center gap-[3px]" aria-hidden>
      {Array.from({ length: BAR_COUNT }).map((_, index) => (
        <span
          key={index}
          className={`w-[3px] rounded-full bg-emerald-400 ${
            active ? "animate-pulse" : ""
          }`}
          style={{
            height: active ? `${28 - Math.abs(index - (BAR_COUNT - 1) / 2) * 5}px` : "4px",
            animationDelay: `${index * 90}ms`,
            animationDuration: "900ms",
            transition: "height 200ms ease-out",
          }}
        />
      ))}
    </div>
  );
}
