-- Yellow Bus (Admin Settings → Yellow Bus): every tool and service SIG runs on, what it's for,
-- where to log in and the login details, so the owner can reach everything if the person who
-- set it up is unavailable.
--
-- Passwords are AES-256-GCM encrypted by the app (lib/credentials/crypto.ts, CREDENTIALS_MASTER_KEY);
-- the database only holds ciphertext. Only Super Admins can reveal one, and every reveal is logged.
-- Server-only (service role). RLS on, no policies: the API route checks the caller.

create table if not exists public.yellow_bus_items (
  id                   uuid primary key default gen_random_uuid(),
  name                 text not null,
  category             text,
  description          text,
  login_url            text,
  username             text,
  two_factor           text,
  mcp_connector        text,
  notes                text,
  sort_order           integer not null default 0,
  archived_at          timestamptz,
  password_ciphertext  text,
  password_iv          text,
  password_auth_tag    text,
  password_key_version integer,
  created_by           uuid references public.profiles(id) on delete set null,
  updated_by           uuid references public.profiles(id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create index if not exists yellow_bus_items_order_idx on public.yellow_bus_items (sort_order, name);
alter table public.yellow_bus_items enable row level security;

create table if not exists public.yellow_bus_reveals (
  id          uuid primary key default gen_random_uuid(),
  item_id     uuid not null references public.yellow_bus_items(id) on delete cascade,
  profile_id  uuid references public.profiles(id) on delete set null,
  revealed_at timestamptz not null default now()
);

create index if not exists yellow_bus_reveals_item_idx on public.yellow_bus_reveals (item_id, revealed_at desc);
alter table public.yellow_bus_reveals enable row level security;

-- ── Starter list (only when the table is empty; passwords are added in the dashboard) ──
insert into public.yellow_bus_items (name, category, description, login_url, username, two_factor, mcp_connector, sort_order)
select * from (values
  ('SIG Dashboard', 'Web app & website', 'This dashboard and the public website (strategicincomegroup.com). Contacts, bookings, birthdays, plans, Cloud, email and texting all run here.', 'https://app.strategicincomegroup.com/login', 'jeremy@strategicincomegroup.com', null, 'https://app.strategicincomegroup.com/api/mcp', 10),
  ('Supabase', 'Database', 'Every Supabase project is a dedicated Postgres database. SIG''s dashboard keeps all of its data and sign-ins here: contacts, bookings, plans, settings and files. 100% portable with no vendor lock-in.', 'https://supabase.com/dashboard/sign-in', 'jeremy@strategicincomegroup.com', null, 'https://mcp.supabase.com/mcp', 20),
  ('Hostinger VPS', 'Hosting', 'The virtual private server the dashboard and website run on.', 'https://vps.sig360.com/login', 'jwaters@qallus.co', 'MS Authenticator', null, 30),
  ('Hostinger account (hPanel)', 'Hosting', 'Hostinger billing, the VPS plan, and domains or email bought through Hostinger.', 'https://hpanel.hostinger.com/', null, null, null, 40),
  ('Coolify', 'Hosting', 'Deploys the dashboard to the VPS, holds its environment variables (keys) and runs the scheduled tasks: Redtail sync, birthdays, reminders.', null, null, null, null, 50),
  ('GitHub', 'Code', 'Where the dashboard''s source code lives. Every change is committed and pushed here, and Coolify deploys from it.', 'https://github.com/login', null, null, null, 60),
  ('Microsoft 365', 'Microsoft 365', 'SIG''s email (Outlook), calendars, Teams, OneDrive and SharePoint.', 'https://www.microsoft365.com/', null, null, null, 70),
  ('Microsoft 365 admin center', 'Microsoft 365', 'Adds and removes staff, licenses, mailboxes and security settings for Microsoft 365.', 'https://admin.microsoft.com/', null, null, null, 80),
  ('Microsoft Entra admin center', 'Microsoft 365', 'The app registration that lets the dashboard use Outlook, calendars and the Cloud section (SharePoint / OneDrive).', 'https://entra.microsoft.com/', null, null, null, 90),
  ('SharePoint (SIG Files)', 'Microsoft 365', 'SIG''s shared files after the move from Dropbox. The dashboard''s Cloud section shows the same files.', 'https://www.office.com/launch/sharepoint', null, null, null, 100),
  ('Redtail CRM', 'CRM', 'SIG''s client database and the system of record for client details. The dashboard copies clients from Redtail every 30 minutes.', 'https://crm.redtailtechnology.com/', null, null, null, 110),
  ('Twilio', 'Communications', 'Texts and phone calls from the dashboard (birthday texts, reminders, the dialer). The SIG number is A2P 10DLC registered so US carriers deliver the texts.', 'https://www.twilio.com/login', null, null, null, 120),
  ('Resend', 'Communications', 'Sends the dashboard''s emails (confirmations, birthday emails, notifications) so they reach inboxes.', 'https://resend.com/login', null, null, null, 130),
  ('Finnhub', 'Data', 'Live market prices for the market strip on the website (Dow, S&P 500, gold and others shown through ETFs).', 'https://finnhub.io/login', null, null, null, 140),
  ('CoinGecko', 'Data', 'Bitcoin and Ethereum prices on the website. Free public feed, no account needed.', 'https://www.coingecko.com/', null, null, null, 150),
  ('Google Workspace / Google account', 'Google', 'The Google account that owns SIG''s Google services below.', 'https://admin.google.com/', null, null, null, 160),
  ('Google Cloud Console', 'Google', 'Projects, service accounts and API access for Google services the dashboard uses.', 'https://console.cloud.google.com/', null, null, null, 170),
  ('Google Analytics', 'Google', 'Website traffic and conversions (bookings, contact forms, job applications).', 'https://analytics.google.com/', null, null, null, 180),
  ('Google Tag Manager', 'Google', 'Loads Analytics and ad conversion tags on the website without a code change.', 'https://tagmanager.google.com/', null, null, null, 190),
  ('Google Ads', 'Google', 'Paid search ads for SIG.', 'https://ads.google.com/', null, null, null, 200),
  ('Meta Business Suite', 'Social', 'SIG''s Facebook and Instagram pages, and posting from the dashboard.', 'https://business.facebook.com/', null, null, null, 210),
  ('Meta for Developers', 'Social', 'The Meta app that lets the dashboard post to Facebook and Instagram.', 'https://developers.facebook.com/apps/', null, null, null, 220),
  ('LinkedIn Developers', 'Social', 'The LinkedIn app that lets the dashboard post to LinkedIn.', 'https://www.linkedin.com/developers/apps', null, null, null, 230),
  ('Anthropic Console (Claude)', 'AI', 'Claude, the AI behind Siggy (the website guide) and the dashboard''s AI tools.', 'https://console.anthropic.com/', null, null, null, 240),
  ('OpenAI Platform', 'AI', 'OpenAI models used by some dashboard AI features, and ChatGPT''s connection to the SIG MCP connector.', 'https://platform.openai.com/login', null, null, null, 250),
  ('xAI Console (Grok)', 'AI', 'Grok models, available as an alternative AI provider in the dashboard.', 'https://console.x.ai/', null, null, null, 260),
  ('OpenRouter', 'AI', 'One account that reaches many AI models; a fallback AI provider for the dashboard.', 'https://openrouter.ai/', null, null, null, 270),
  ('WordPress (old website)', 'Legacy', 'The previous strategicincomegroup.com website. Kept until it is fully retired; its media library still holds some images.', 'https://strategicincomegroup.com/wp-admin/', null, null, null, 280),
  ('Dropbox', 'Legacy', 'SIG''s old file storage. Moving to SharePoint (SIG Files); stays read-only for the retention window after cutover.', 'https://www.dropbox.com/login', null, null, null, 290)
) as seed(name, category, description, login_url, username, two_factor, mcp_connector, sort_order)
where not exists (select 1 from public.yellow_bus_items);
