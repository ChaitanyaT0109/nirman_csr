import "server-only";
import { createClient } from "@supabase/supabase-js";

/**
 * Service-role client for account management (creating people, deactivating them).
 * Bypasses RLS, so it is used ONLY inside server actions that have already confirmed the caller
 * is an admin. The key is a server-only environment variable (never NEXT_PUBLIC_) and the
 * "server-only" import makes the build fail if this file is ever pulled into browser code.
 */
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Account management needs SUPABASE_SERVICE_ROLE_KEY on the server.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
