"use client";

/**
 * The stack of warnings, newest first.
 *
 * The grounded source link is the thing that makes this more than an opinion,
 * so it is given real prominence rather than being tucked away as a footnote.
 */

import { ExternalLink } from "lucide-react";

import type { ThreatAlert } from "@/lib/protocol";
import { severityStyle, verificationLabel } from "@/lib/severity";

interface DebunkFeedProps {
  alerts: ThreatAlert[];
}

export function DebunkFeed({ alerts }: DebunkFeedProps) {
  if (alerts.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-zinc-800 p-6 text-sm text-zinc-500">
        Nothing flagged yet. Warnings appear here as the caller speaks.
      </p>
    );
  }

  return (
    <ul className="flex flex-col gap-3">
      {alerts.map((alert, index) => (
        <AlertCard key={`${alert.tactic}-${index}`} alert={alert} isLatest={index === 0} />
      ))}
    </ul>
  );
}

function AlertCard({ alert, isLatest }: { alert: ThreatAlert; isLatest: boolean }) {
  const style = severityStyle(alert.severity);

  return (
    <li
      className={`rounded-lg border p-4 ${style.border} ${style.background} ${
        isLatest ? "animate-in fade-in slide-in-from-top-2 duration-500" : ""
      }`}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3 className={`text-sm font-semibold ${style.text}`}>{alert.tactic}</h3>
        <span className="shrink-0 text-xs tabular-nums text-zinc-500">
          {alert.severity} · {alert.risk_score}
        </span>
      </div>

      <blockquote className="mt-2 border-l-2 border-zinc-700 pl-3 text-sm italic text-zinc-400">
        “{alert.caller_claim}”
      </blockquote>

      <p className="mt-3 text-sm leading-relaxed text-zinc-200">{alert.debunk_summary}</p>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span className="text-zinc-500">{verificationLabel(alert.verification_status)}</span>
        {alert.source_url ? (
          <a
            href={alert.source_url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-blue-400 underline underline-offset-2 hover:text-blue-300"
          >
            Source
            <ExternalLink className="h-3 w-3" aria-hidden />
          </a>
        ) : null}
      </div>
    </li>
  );
}
