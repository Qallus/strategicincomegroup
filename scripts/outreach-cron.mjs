// Booking outreach: send booking requests and follow-ups that are due, stop for clients who booked,
// and hand clients back to their planner after three tries (Dashboard → Bookings → Outreach).
// Run by a Coolify scheduled task inside the app container, hourly:
//   node scripts/outreach-cron.mjs
// Safe to run any number of times: nothing is sent twice. Authenticates with CRON_SECRET.
const port = process.env.PORT || 3000;
const secret = process.env.CRON_SECRET;

if (!secret) {
  console.error("[outreach] CRON_SECRET is not set in the container env.");
  process.exit(1);
}

try {
  const res = await fetch(`http://127.0.0.1:${port}/api/booking/outreach`, {
    method: "POST",
    headers: { "x-cron-secret": secret, "content-type": "application/json" },
    body: JSON.stringify({ action: "run" }),
  });
  const text = await res.text();
  console.log(`[outreach] ${res.status} ${text.slice(0, 1000)}`);
  if (!res.ok) process.exit(1);
} catch (err) {
  console.error("[outreach] request failed:", err);
  process.exit(1);
}
