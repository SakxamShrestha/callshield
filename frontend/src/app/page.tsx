"use client";

/**
 * The CallShield call screen.
 *
 * Laid out on the assumption that the person using it is mid-call and
 * frightened: the instruction comes first, the evidence second, and the
 * transcript last. The risk gauge sits beside the instruction rather than
 * above it, because the number is context and the instruction is the action.
 */

import { useCallback, useState } from "react";

import { CallStarter } from "@/components/CallStarter";
import { DebunkFeed } from "@/components/DebunkFeed";
import { DoNotSayBanner } from "@/components/DoNotSayBanner";
import { LiveTranscript } from "@/components/LiveTranscript";
import { StallerBanner } from "@/components/StallerBanner";
import { VoicemailDrop } from "@/components/VoicemailDrop";
import { ThreatMeter } from "@/components/ThreatMeter";
import { useCallShield } from "@/hooks/useCallShield";

export default function CallScreen() {
  const call = useCallShield();
  const [scenarioId, setScenarioId] = useState("bank_otp");

  const startScenario = useCallback(
    (id: string) => {
      setScenarioId(id);
      void call.startCall({ kind: "scenario", url: `/scenarios/${id}.wav` }, id);
    },
    [call],
  );

  const startMicrophone = useCallback(() => {
    void call.startCall({ kind: "microphone" }, scenarioId);
  }, [call, scenarioId]);

  const startVoicemail = useCallback(
    (file: File) => {
      void call.startCall({ kind: "recording", file }, scenarioId);
    },
    [call, scenarioId],
  );

  const connecting = call.status === "connecting";
  const live = call.status === "live";
  const onCall = live || connecting;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-6 px-4 py-8 sm:px-6">
      <Header status={call.status} fakeMode={call.fakeMode} />

      {!onCall ? (
        <section className="flex flex-col gap-4">
          <p className="text-sm text-zinc-400">
            Start a call to see CallShield work. Each recording plays through your
            speakers while the identical audio stream goes to Gemini, so what you
            hear and what the model hears are the same call. Or skip the samples
            and check a real voicemail off your own phone.
          </p>
          <CallStarter
            busy={connecting}
            onStartScenario={startScenario}
            onStartMicrophone={startMicrophone}
          />

          <div className="flex items-center gap-3 py-1">
            <hr className="flex-1 border-zinc-900" />
            <span className="text-[11px] uppercase tracking-[0.15em] text-zinc-600">
              or use your own
            </span>
            <hr className="flex-1 border-zinc-900" />
          </div>

          <VoicemailDrop busy={connecting} onSubmit={startVoicemail} />
        </section>
      ) : null}

      {call.error ? (
        <p
          role="alert"
          className="rounded-lg border border-red-900/60 bg-red-950/40 p-4 text-sm text-red-200"
        >
          {call.error}
        </p>
      ) : null}

      {onCall ? (
        <>
          <section className="grid gap-5 sm:grid-cols-[auto_1fr] sm:items-center">
            <ThreatMeter score={call.riskScore} listening={live} />
            <div className="flex flex-col gap-3">
              <DoNotSayBanner alert={call.highestAlert} />
              <StallerBanner
                mode={call.mode}
                speaking={call.stallerSpeaking}
                disabled={!live}
                onHandOff={call.handOffToStaller}
              />
            </div>
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <section>
              <SectionHeading>What the caller claimed</SectionHeading>
              <DebunkFeed alerts={call.alerts} />
            </section>

            <section>
              <SectionHeading>Transcript</SectionHeading>
              <LiveTranscript lines={call.transcript} />
            </section>
          </div>

          <footer className="flex items-center justify-between border-t border-zinc-900 pt-4">
            <span className="text-xs text-zinc-600">
              {call.interactionStatus === "IN_PROGRESS"
                ? "Gemini is still working on this turn"
                : "Waiting for the caller"}
            </span>
            <button
              type="button"
              onClick={() => void call.endCall()}
              className="rounded-lg border border-zinc-800 px-4 py-2 text-xs text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200"
            >
              End call
            </button>
          </footer>
        </>
      ) : null}
    </main>
  );
}

function Header({ status, fakeMode }: { status: string; fakeMode: boolean }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3 border-b border-zinc-900 pb-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-50">CallShield</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Catches a phone scam while the call is still happening.
        </p>
      </div>
      <div className="flex items-center gap-2">
        {fakeMode ? (
          <span className="rounded-full border border-amber-700/60 bg-amber-950/50 px-3 py-1 text-[11px] font-medium text-amber-300">
            Fake mode — scripted, no live inference
          </span>
        ) : null}
        <span className="text-[11px] uppercase tracking-[0.15em] text-zinc-600">{status}</span>
      </div>
    </header>
  );
}

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-zinc-500">
      {children}
    </h2>
  );
}
