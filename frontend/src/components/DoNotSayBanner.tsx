"use client";

/**
 * The single most important thing on screen.
 *
 * Everything else here is explanation. This is the instruction, and it is
 * sized for someone who is frightened, mid-call, and not going to read a
 * paragraph. It only appears once there is something specific to say.
 */

import { ShieldAlert } from "lucide-react";

import type { ThreatAlert } from "@/lib/protocol";
import { severityStyle } from "@/lib/severity";

interface DoNotSayBannerProps {
  alert: ThreatAlert | null;
}

export function DoNotSayBanner({ alert }: DoNotSayBannerProps) {
  if (!alert) {
    return null;
  }

  const style = severityStyle(alert.severity);

  return (
    <div
      role="alert"
      aria-live="assertive"
      className={`flex items-start gap-4 rounded-xl border-2 p-5 ${style.border} ${style.background}`}
    >
      <ShieldAlert className={`mt-0.5 h-7 w-7 shrink-0 ${style.text}`} aria-hidden />
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-zinc-400">
          Do not say
        </p>
        <p className="mt-1 text-xl font-semibold leading-snug text-zinc-50">
          {alert.do_not_say}
        </p>
      </div>
    </div>
  );
}
