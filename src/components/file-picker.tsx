"use client";
import { Button } from "@cloudflare/kumo";
import { useRef } from "react";

/** A button that asks for a CSV file, with the name of the chosen one next to it. */
export function FilePicker({
  label,
  about,
  file,
  loading,
  onPick,
}: {
  label: string;
  /** What the file is, when a page asks for more than one. */
  about?: string;
  file?: string;
  loading?: boolean;
  onPick: (file: File) => unknown;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const name = about ? `${label}: ${about}` : label;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-3">
      <input
        ref={picker}
        type="file"
        accept=".csv,text/csv"
        aria-label={name}
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const chosen = event.target.files?.[0];
          if (chosen) void onPick(chosen);
          // Lets the same file be picked again after it was exported again.
          event.target.value = "";
        }}
      />
      <Button loading={loading} aria-label={name} onClick={() => picker.current?.click()}>
        {label}
      </Button>
      {file && <span className="min-w-0 truncate text-kumo-subtle">{file}</span>}
    </div>
  );
}
