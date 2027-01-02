"use client";

/**
 * The input that makes CallShield usable without a call in progress.
 *
 * Most people reading this already have a scam voicemail sitting on their
 * phone. Both iOS and Android can share voicemail audio out as a file, so this
 * needs no permission, no carrier and no setup — which is the whole point. It
 * is also the one path a judge can run against their own real data.
 */

import { useCallback, useRef, useState } from "react";
import { Upload } from "lucide-react";

/** What phones actually export voicemail as. */
const ACCEPTED = "audio/*,.m4a,.mp3,.wav,.amr,.aac,.ogg,.caf";

/** Long enough for any voicemail; guards against a dropped album. */
const MAX_BYTES = 25 * 1024 * 1024;

interface VoicemailDropProps {
  busy: boolean;
  onSubmit: (file: File) => void;
}

export function VoicemailDrop({ busy, onSubmit }: VoicemailDropProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const accept = useCallback(
    (file: File | undefined) => {
      setProblem(null);

      if (!file) {
        return;
      }
      if (file.size > MAX_BYTES) {
        setProblem("That file is over 25 MB. A voicemail should be far smaller.");
        return;
      }
      if (file.size === 0) {
        setProblem("That file is empty.");
        return;
      }

      onSubmit(file);
    },
    [onSubmit],
  );

  return (
    <div className="flex flex-col gap-2">
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          accept(event.dataTransfer.files[0]);
        }}
        className={`rounded-xl border-2 border-dashed p-6 text-center transition ${
          dragging ? "border-emerald-600 bg-emerald-950/20" : "border-zinc-800 bg-zinc-900/40"
        }`}
      >
        <Upload className="mx-auto mb-3 h-5 w-5 text-zinc-500" aria-hidden />
        <p className="text-sm font-medium text-zinc-200">Check a voicemail you already have</p>
        <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-zinc-500">
          Share the voicemail out of your phone’s Phone app and drop the file here.
          Nothing is stored — the audio streams straight to Gemini and the warnings
          come back the same way they would on a live call.
        </p>

        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="mt-4 rounded-lg border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 disabled:opacity-50"
        >
          Choose an audio file
        </button>

        <input
          ref={inputRef}
          id="voicemail-file"
          type="file"
          accept={ACCEPTED}
          className="hidden"
          onChange={(event) => {
            accept(event.target.files?.[0]);
            // Clear it so choosing the same file twice fires again.
            event.target.value = "";
          }}
        />
      </div>

      {problem ? (
        <p role="alert" className="text-xs text-red-300">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
