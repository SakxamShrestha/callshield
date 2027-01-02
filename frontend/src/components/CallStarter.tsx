"use client";

/**
 * How a judge starts a call without owning a second phone.
 *
 * The three recordings are the default path and the microphone is secondary,
 * because the fastest possible route from landing on the page to seeing the
 * product work is one click.
 */

import { Mic, PhoneIncoming } from "lucide-react";

export interface ScenarioOption {
  id: string;
  label: string;
  caller: string;
}

export const SCENARIOS: ScenarioOption[] = [
  { id: "bank_otp", label: "Bank fraud department", caller: "Wants a Zelle passcode" },
  { id: "irs_warrant", label: "IRS arrest threat", caller: "Wants gift cards" },
  { id: "utility_shutoff", label: "Utility shutoff", caller: "Wants an instant transfer" },
];

interface CallStarterProps {
  busy: boolean;
  onStartScenario: (id: string) => void;
  onStartMicrophone: () => void;
}

export function CallStarter({ busy, onStartScenario, onStartMicrophone }: CallStarterProps) {
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-2 sm:grid-cols-3">
        {SCENARIOS.map((scenario) => (
          <button
            key={scenario.id}
            type="button"
            disabled={busy}
            onClick={() => onStartScenario(scenario.id)}
            className="group rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 text-left transition hover:border-zinc-600 hover:bg-zinc-900 disabled:opacity-50"
          >
            <PhoneIncoming
              className="mb-2 h-4 w-4 text-zinc-500 transition group-hover:text-zinc-300"
              aria-hidden
            />
            <p className="text-sm font-medium text-zinc-100">{scenario.label}</p>
            <p className="mt-0.5 text-xs text-zinc-500">{scenario.caller}</p>
          </button>
        ))}
      </div>

      <button
        type="button"
        disabled={busy}
        onClick={onStartMicrophone}
        className="inline-flex items-center justify-center gap-2 rounded-lg border border-zinc-800 px-4 py-2 text-xs text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200 disabled:opacity-50"
      >
        <Mic className="h-3.5 w-3.5" aria-hidden />
        Or play the scammer yourself with your microphone (use headphones)
      </button>
    </div>
  );
}
