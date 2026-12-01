"use client";

import { useId, useRef, useState } from "react";
import { FileText, UploadCloud, X } from "lucide-react";
import { cn } from "@/lib/utils";

export const DOC_ACCEPT = ".pdf,.doc,.docx,.rtf,.odt,.txt";
const DOC_EXT = /\.(pdf|docx?|rtf|odt|txt)$/i;
const MAX_BYTES = 10 * 1024 * 1024;

/**
 * Branded click-or-drop upload box for one document (résumé, cover letter). The file
 * stays in React state; the caller sends it with the form as multipart.
 */
export function FileDrop({
  label, file, onChange, required, error, hint = "PDF or Word, up to 10 MB",
}: {
  label: string;
  file: File | null;
  onChange: (f: File | null) => void;
  required?: boolean;
  error?: string;
  hint?: string;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [localError, setLocalError] = useState("");
  const shown = localError || error;

  function take(f: File | undefined) {
    if (!f) return;
    if (!DOC_EXT.test(f.name)) return setLocalError("Please choose a PDF, Word, RTF, ODT or text file.");
    if (f.size > MAX_BYTES) return setLocalError("That file is larger than 10 MB.");
    setLocalError("");
    onChange(f);
  }

  return (
    <div className="space-y-1.5 text-sm">
      <p id={`${id}-label`} className="font-medium">
        {label} {required ? <span className="text-destructive">*</span> : null}
      </p>
      {file ? (
        <div className="flex items-center gap-3 rounded-lg border bg-background px-3 py-3">
          <FileText className="h-5 w-5 shrink-0 text-gold" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{file.name}</p>
            <p className="text-xs text-muted-foreground">{Math.max(1, Math.round(file.size / 1024))} KB</p>
          </div>
          <button
            type="button"
            onClick={() => onChange(null)}
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label={`Remove ${label.toLowerCase()}`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          aria-labelledby={`${id}-label`}
          aria-describedby={`${id}-hint`}
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            take(e.dataTransfer.files?.[0]);
          }}
          className={cn(
            "flex w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed bg-background px-4 py-6 text-center transition",
            "hover:border-primary/50 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            over && "border-primary bg-primary/5",
            shown && "border-destructive/60",
          )}
        >
          <UploadCloud className="h-5 w-5 text-muted-foreground" aria-hidden />
          <span className="font-medium">Click or drop a file to upload</span>
          <span id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</span>
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept={DOC_ACCEPT}
        className="hidden"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          take(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {shown ? <p className="text-xs text-destructive">{shown}</p> : null}
    </div>
  );
}
