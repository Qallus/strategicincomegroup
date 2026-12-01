// Client birthdays: plan upcoming birthdays, send emails/texts that are due (at or after the
// send hour set on Dashboard → Clients → Birthdays, Arizona time) and remind staff about gifts.
// Run by a Coolify scheduled task inside the app container, hourly:
//   node scripts/birthday-cron.mjs
// Safe to run any number of times: nothing is sent twice. Authenticates with CRON_SECRET.
const port = process.env.PORT || 3000;
const secret = process.env.CRON_SECRET;

if (!secret) {
  console.error("[birthdays] CRON_SECRET is not set in the container env.");
  process.exit(1);
}

try {
  const res = await fetch(`http://127.0.0.1:${port}/api/admin/birthdays`, {
    method: "POST",
    headers: { "x-cron-secret": secret, "content-type": "application/json" },
    body: JSON.stringify({ action: "run" }),
  });
  const text = await res.text();
  console.log(`[birthdays] ${res.status} ${text.slice(0, 1000)}`);
  if (!res.ok) process.exit(1);
} catch (err) {
  console.error("[birthdays] request failed:", err);
  process.exit(1);
}
