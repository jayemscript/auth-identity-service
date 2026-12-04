"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

export function CopyCurlButton({ command }: { command: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(command);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-3">
      <span aria-live="polite" className="text-xs text-white/70" role="status">
        {status === "copied"
          ? "cURL copied"
          : status === "failed"
            ? "Copy failed. Select the command and copy it manually."
            : ""}
      </span>
      <button
        className="inline-flex items-center gap-2 rounded-md border border-white/15 px-2.5 py-1.5 text-xs font-medium text-white/85 transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        onClick={copyCommand}
        type="button"
      >
        {status === "copied" ? (
          <Check aria-hidden="true" className="size-3.5" />
        ) : (
          <Copy aria-hidden="true" className="size-3.5" />
        )}
        {status === "copied" ? "Copied" : "Copy cURL"}
      </button>
    </div>
  );
}
