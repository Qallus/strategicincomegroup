-- Every appointment a client books is a request until their financial planner approves it.
--
-- 1. New booking pages require approval by default, and every current page is switched on.
--    A planner can still turn it off for a page in Bookings → Booking pages.
-- 2. bookings.declined_at marks a request the planner turned down, so the client portal can
--    say "Not approved, please pick another time" instead of just "Canceled".
--
-- Safe to run more than once.

alter table public.booking_types alter column requires_approval set default true;
update public.booking_types set requires_approval = true where requires_approval is distinct from true;

alter table public.bookings add column if not exists declined_at timestamptz;
