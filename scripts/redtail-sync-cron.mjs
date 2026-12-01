// Redtail → SIG contact sync. Run by Coolify scheduled tasks inside the app container:
//   node scripts/redtail-sync-cron.mjs              (every 30 minutes: contacts changed since the last good run)
//   node scripts/redtail-sync-cron.mjs full         (nightly: every contact, the safety net)
// Authenticates with the shared CRON_SECRET (set once on the app). Read-only against Redtail.
const port = process.env.PORT || 3000;
const secret = process.env.CRON_SECRET;
const mode = process.argv[2] === "full" ? "full" : "incremental";

if (!secret) {
  console.error("[redtail-sync] CRON_SECRET is not set in the container env.");
  process.exit(1);
}

try {
  const res = await fetch(`http://127.0.0.1:${port}/api/admin/redtail/sync?mode=${mode}`, {
    method: "POST",
    headers: { "x-cron-secret": secret },
  });
  const text = await res.text();
  console.log(`[redtail-sync] ${mode} ${res.status} ${text.slice(0, 1000)}`);
  // 409 = a run is already in progress; not a failure.
  if (!res.ok && res.status !== 409) process.exit(1);
} catch (err) {
  console.error("[redtail-sync] request failed:", err);
  process.exit(1);
}
