// Shapes shared by the Cloud API (lib/cloud/server.ts) and the browser (components/cloud).

export type CloudDrive = {
  id: string;
  name: string;
  webUrl: string | null;
  /** library = a document library on the SIG Files SharePoint site; onedrive = the person's own. */
  kind: "library" | "onedrive";
  /** The library that holds one folder per client. */
  isClients: boolean;
};

export type CloudItem = {
  id: string;
  driveId: string;
  name: string;
  isFolder: boolean;
  childCount: number | null;
  size: number | null;
  mimeType: string | null;
  modified: string | null;
  modifiedBy: string | null;
  created: string | null;
  createdBy: string | null;
  webUrl: string | null;
  parentId: string | null;
  /** Drive-relative path, e.g. "/Clients/Smith, John – 1234". */
  path: string;
};

export type ClientFolder = {
  contactId: string;
  driveId: string;
  itemId: string;
  name: string;
  webUrl: string | null;
  path: string | null;
};

export type FolderSuggestion = {
  folder: CloudItem;
  contactId: string;
  contactName: string;
  match: "redtail_id" | "name";
};

export type CloudStatus = {
  configured: boolean;
  missing: string[];
  connected: boolean;
  email: string | null;
  name: string | null;
  siteUrl: string | null;
  clientsLibrary: string;
  /** What this sign-in allows; a Cloud-only sign-in from before Outlook needs a reconnect. */
  features?: { files: boolean; calendar: boolean; mail: boolean };
  connectedAt?: string | null;
};

/** Upload chunk size: a multiple of 320 KiB, as Microsoft requires (5 MiB). */
export const UPLOAD_CHUNK = 327_680 * 16;

export function fileKind(item: Pick<CloudItem, "isFolder" | "name" | "mimeType">): string {
  if (item.isFolder) return "folder";
  const ext = item.name.split(".").pop()?.toLowerCase() ?? "";
  if (["doc", "docx", "rtf", "odt"].includes(ext)) return "word";
  if (["xls", "xlsx", "csv", "ods"].includes(ext)) return "excel";
  if (["ppt", "pptx", "odp"].includes(ext)) return "powerpoint";
  if (ext === "pdf") return "pdf";
  if (item.mimeType?.startsWith("image/") || ["png", "jpg", "jpeg", "gif", "webp", "heic", "svg"].includes(ext)) return "image";
  if (item.mimeType?.startsWith("video/") || ["mp4", "mov", "m4v", "avi"].includes(ext)) return "video";
  return "other";
}

export const FILE_KINDS: { value: string; label: string }[] = [
  { value: "folder", label: "Folders" },
  { value: "word", label: "Word" },
  { value: "excel", label: "Excel / CSV" },
  { value: "powerpoint", label: "PowerPoint" },
  { value: "pdf", label: "PDF" },
  { value: "image", label: "Images" },
  { value: "video", label: "Video" },
  { value: "other", label: "Other" },
];

export function formatBytes(n: number | null) {
  if (n == null) return "—";
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}
