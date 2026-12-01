// Cloud (Dashboard → Cloud): SIG's SharePoint files and the caller's OneDrive, read-only.
// Runs as the caller's own Microsoft 365 sign-in (lib/microsoft/graph.ts), so it can only see
// what Microsoft 365 lets that person see; they connect once in the dashboard (Cloud page).
// Uploading, moving and deleting are deliberately not exposed here.
import { clientFolder, listChildren, listDrives, searchDrive } from "@/lib/cloud/server";
import type { CloudItem } from "@/lib/cloud/types";
import { id, need, obj, s, str, type McpTool } from "./types";

const present = (i: CloudItem) => ({
  name: i.name,
  type: i.isFolder ? "folder" : "file",
  path: i.path,
  size_bytes: i.isFolder ? null : i.size,
  items: i.isFolder ? i.childCount : undefined,
  modified: i.modified,
  modified_by: i.modifiedBy,
  url: i.webUrl,
  drive_id: i.driveId,
  item_id: i.id,
});

async function pickDrive(profileId: string, which: string) {
  const drives = await listDrives(profileId);
  if (!which) return { drives, list: drives };
  const w = which.toLowerCase();
  const d = drives.find((x) => x.id === which || x.name.toLowerCase() === w);
  if (!d) throw new Error(`No library called "${which}". Libraries you can open: ${drives.map((x) => x.name).join(", ") || "none"}.`);
  return { drives, list: [d] };
}

export function cloudTools(): McpTool[] {
  return [
    {
      name: "sig_cloud_search",
      title: "Search SIG's files (SharePoint / OneDrive)",
      description:
        "Search file and folder names and contents in SIG's SharePoint libraries (e.g. Clients, Operations, Compliance) and the caller's OneDrive. " +
        "`library` limits it to one library by name. Returns names, paths, who changed them and a link to open each in SharePoint. " +
        "Needs the caller to have connected Microsoft 365 once on the dashboard's Cloud page.",
      risk: "read",
      area: "contacts",
      inputSchema: obj({ q: str("What to look for"), library: str("Library name, e.g. 'Clients' (optional)") }, ["q"]),
      run: async (a, caller) => {
        const q = need(a, "q", "q");
        const { list } = await pickDrive(caller.profile.id, s(a.library));
        const results = [];
        for (const d of list) {
          const items = await searchDrive(caller.profile.id, d.id, q).catch(() => []);
          results.push(...items.slice(0, 25).map((i) => ({ library: d.name, ...present(i) })));
        }
        return { result: { query: q, count: results.length, results: results.slice(0, 60) }, summary: `Cloud search "${q}": ${results.length} result(s)` };
      },
    },
    {
      name: "sig_cloud_list",
      title: "List a folder in SIG's files",
      description:
        "List the libraries you can open (no arguments), or the contents of one folder: `library` by name plus an optional `path` such as '/Smith, John – 1234'.",
      risk: "read",
      area: "contacts",
      inputSchema: obj({ library: str("Library name, e.g. 'Clients'"), path: str("Folder path inside the library, e.g. '/2026/Q4' (default: the top)") }),
      run: async (a, caller) => {
        if (!s(a.library)) {
          const drives = await listDrives(caller.profile.id);
          return { result: { libraries: drives.map((d) => ({ name: d.name, kind: d.kind, holds_client_folders: d.isClients, url: d.webUrl })) } };
        }
        const { list } = await pickDrive(caller.profile.id, s(a.library));
        const out = await listChildren(caller.profile.id, list[0].id, null, s(a.path) || null);
        return {
          result: { library: list[0].name, folder: out.folder.path || "/", url: out.folder.webUrl, items: out.items.map(present) },
          summary: `Listed ${list[0].name}${out.folder.path || "/"} (${out.items.length} items)`,
        };
      },
    },
    {
      name: "sig_client_folder_get",
      title: "A client's SharePoint folder",
      description: "The SharePoint folder linked to a contact (Contacts → client folder) and what's in it. Use sig_contacts_search to find the contact id.",
      risk: "read",
      area: "contacts",
      inputSchema: obj({ contact_id: id("Contact") }, ["contact_id"]),
      run: async (a, caller) => {
        const r = await clientFolder(caller.profile.id, need(a, "contact_id", "contact_id"));
        return {
          result: r.link
            ? { linked: true, folder: r.link.name, url: r.link.webUrl, missing: Boolean(r.missing), items: r.items.map(present) }
            : { linked: false, suggested_folder_name: r.suggestedName, note: "No folder linked yet. Create or link one from the contact in the dashboard." },
          entity: "contact",
          recordId: s(a.contact_id),
        };
      },
    },
  ];
}
