// Yellow Bus (Admin Settings → Yellow Bus): shapes shared by the API and the browser.
// A listing never carries its password; only the reveal endpoint returns one.

export type YellowBusItem = {
  id: string;
  name: string;
  category: string | null;
  description: string | null;
  login_url: string | null;
  username: string | null;
  two_factor: string | null;
  mcp_connector: string | null;
  notes: string | null;
  sort_order: number;
  archived_at: string | null;
  has_password: boolean;
  updated_at: string;
  updated_by_name: string | null;
  /** Super Admin view only: the most recent password reveal. */
  last_reveal: { by: string | null; at: string } | null;
};

export type YellowBusInput = {
  id?: string;
  name: string;
  category?: string | null;
  description?: string | null;
  login_url?: string | null;
  username?: string | null;
  two_factor?: string | null;
  mcp_connector?: string | null;
  notes?: string | null;
  sort_order?: number;
  /** New password. Absent or "" = keep the stored one. */
  password?: string;
  /** true = remove the stored password. */
  clear_password?: boolean;
};

export type YellowBusList = { items: YellowBusItem[]; canManage: boolean };
