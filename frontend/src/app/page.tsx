"use client";

/**
 * A deliberately plain harness for the audio engine.
 *
 * This is not the submission UI. It exists so the capture path, the socket,
 * the alerts, and the staller handoff can all be exercised end to end before
 * any time goes into visual design. The real call screen replaces it.
 */

import { useState } from "react";

import { useCallShield } from "@/hooks/useCallShield";

const SCENARIOS = [
  { id: "bank_otp", label: "Simulate Bank Fraud Call" },
  { id: "irs_warrant", label: "Simulate IRS Arrest Threat" },
  { id: "utility_shutoff", label: "Simulate Utility Shutoff" },
];

export default function Page() {
  const call = useCallShield();
  const [scenario, setScenario] = useState("bank_otp");

  const startScenario = (id: string) => {
    setScenario(id);
    void call.startCall({ kind: "scenario", url: `/scenarios/${id}.wav` }, id);
  };

  const startMicrophone = () => {
    void call.startCall({ kind: "microphone" }, scenario);
  };

  const live = call.status === "live";

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-8">
      <header>
        <h1 className="text-2xl font-semibold">CallShield</h1>
        <p className="text-sm text-zinc-400">
          Engine harness. Status: {call.status}
          {call.fakeMode ? " — FAKE MODE, no real inference" : ""}
        </p>
      </header>

      <section className="flex flex-wrap gap-2">
        {SCENARIOS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => startScenario(item.id)}
            className="rounded bg-zinc-800 px-3 py-2 text-sm hover:bg-zinc-700"
          >
            {item.label}
          </button>
        ))}
        <button
          type="button"
          onClick={startMicrophone}
          className="rounded bg-zinc-800 px-3 py-2 text-sm hover:bg-zinc-700"
        >
          Use Live Microphone
        </button>
      </section>

      <section className="flex items-center gap-3">
        <button
          type="button"
          disabled={!live || call.mode === "STALLER"}
          onClick={call.handOffToStaller}
          className="rounded bg-amber-600 px-4 py-2 text-sm font-medium disabled:opacity-40"
        >
          Hand Off to AI Staller
        </button>
        <button
          type="button"
          disabled={!live}
          onClick={() => void call.endCall()}
          className="rounded bg-zinc-800 px-4 py-2 text-sm disabled:opacity-40"
        >
          End Call
        </button>
        <span className="text-sm text-zinc-400">
          mode {call.mode} · risk {call.riskScore}
          {call.stallerSpeaking ? " · staller speaking" : ""}
        </span>
      </section>

      {call.error ? (
        <p className="rounded bg-red-950 p-3 text-sm text-red-200">{call.error}</p>
      ) : null}

      <section>
        <h2 className="mb-2 text-sm uppercase tracking-wide text-zinc-500">Alerts</h2>
        <ul className="flex flex-col gap-3">
          {call.alerts.map((alert, index) => (
            <li key={index} className="rounded border border-zinc-800 p-3">
              <p className="text-sm font-medium">
                [{alert.severity} {alert.risk_score}] {alert.tactic}
              </p>
              <p className="mt-1 text-sm text-zinc-300">{alert.debunk_summary}</p>
              <p className="mt-1 text-sm text-amber-300">{alert.do_not_say}</p>
              {alert.source_url ? (
                <a
                  href={alert.source_url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 block text-xs text-blue-400 underline"
                >
                  {alert.source_url}
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="mb-2 text-sm uppercase tracking-wide text-zinc-500">Transcript</h2>
        <ul className="flex flex-col gap-1 text-sm">
          {call.transcript.map((line, index) => (
            <li key={index} className="text-zinc-300">
              <span className="text-zinc-500">{line.speaker}: </span>
              {line.text}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
