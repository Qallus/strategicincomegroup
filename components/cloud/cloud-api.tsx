"use client";

import { useCallback } from "react";
import { File, FileImage, FileSpreadsheet, FileText, FileVideo, Folder, Presentation, type LucideIcon } from "lucide-react";
import { useDashboardActionToken } from "@/components/layout/dashboard-action-token";
import { UPLOAD_CHUNK, type CloudItem } from "@/lib/cloud/types";

export class CloudApiError extends Error {
  constructor(message: string, public code: string | null, public status: number) {
    super(message);
  }
}

/** GET/POST helpers for /api/cloud with the dashboard action token. */
export function useCloudApi() {
  const token = useDashboardActionToken();
  const get = useCallback(
    async <T,>(action: string, params: Record<string, string | null | undefined> = {}): Promise<T> => {
      const q = new URLSearchParams({ action });
      for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
      const res = await fetch(`/api/cloud?${q}`, { headers: { "x-sig-action-token": token }, cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new CloudApiError(json.error ?? "Something went wrong.", json.code ?? null, res.status);
      return json as T;
    },
    [token],
  );
  const post = useCallback(
    async <T,>(action: string, body: Record<string, unknown> = {}): Promise<T> => {
      const res = await fetch("/api/cloud", {
        method: "POST",
        headers: { "content-type": "application/json", "x-sig-action-token": token },
        body: JSON.stringify({ action, actionToken: token, ...body }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new CloudApiError(json.error ?? "Something went wrong.", json.code ?? null, res.status);
      return json as T;
    },
    [token],
  );
  return { get, post };
}

/**
 * Upload one file into a folder: the server opens an upload session as the signed-in person,
 * then the browser sends the bytes straight to Microsoft in 5 MiB chunks.
 */
export async function uploadFile(
  post: ReturnType<typeof useCloudApi>["post"],
  driveId: string,
  parentId: string | null,
  file: File,
  onProgress: (fraction: number) => void,
) {
  // Microsoft upload sessions refuse 0-byte files.
  if (file.size === 0) throw new Error(`${file.name} is empty, so there's nothing to upload.`);
  const { uploadUrl } = await post<{ uploadUrl: string }>("upload_session", { drive: driveId, parent: parentId, name: file.name });
  for (let start = 0; start < file.size; start += UPLOAD_CHUNK) {
    const end = Math.min(start + UPLOAD_CHUNK, file.size);
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", uploadUrl);
      xhr.setRequestHeader("Content-Range", `bytes ${start}-${end - 1}/${file.size}`);
      xhr.upload.onprogress = (e) => onProgress((start + e.loaded) / file.size);
      xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Upload of ${file.name} failed (HTTP ${xhr.status}).`)));
      xhr.onerror = () => reject(new Error(`Upload of ${file.name} failed. Check your connection.`));
      xhr.send(file.slice(start, end));
    });
  }
  onProgress(1);
}

const ICONS: Record<string, { icon: LucideIcon; className: string }> = {
  folder: { icon: Folder, className: "text-amber-500" },
  word: { icon: FileText, className: "text-blue-600" },
  excel: { icon: FileSpreadsheet, className: "text-green-700" },
  powerpoint: { icon: Presentation, className: "text-orange-600" },
  pdf: { icon: FileText, className: "text-red-600" },
  image: { icon: FileImage, className: "text-purple-600" },
  video: { icon: FileVideo, className: "text-pink-600" },
  other: { icon: File, className: "text-muted-foreground" },
};

export function KindIcon({ kind, className }: { kind: string; className?: string }) {
  const m = ICONS[kind] ?? ICONS.other;
  return <m.icon className={`${m.className} ${className ?? "h-4 w-4 shrink-0"}`} aria-hidden />;
}

export const downloadHref = (i: Pick<CloudItem, "driveId" | "id">) => `/api/cloud/download?drive=${encodeURIComponent(i.driveId)}&item=${encodeURIComponent(i.id)}`;

export const fmtWhen = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "—";
