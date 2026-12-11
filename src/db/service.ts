import { createClient } from "@supabase/supabase-js";

// A client holding the secret key. It BYPASSES row-level security, so it exists for one job:
// the pricing service, which writes live and estimate prices and run records that no browser
// session may write. Never import it from a component, a page or anything a browser can reach,
// and never pass it user input as an identity.
export function createServiceDb() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secretKey) throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY");
  return createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
}
