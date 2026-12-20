import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { demoSupabase } from "./demo-supabase";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();

export const isDemoMode = import.meta.env.DEV && import.meta.env.MODE === "demo";
export const isSupabaseConfigured = isDemoMode || Boolean(supabaseUrl && supabaseKey);

let client: SupabaseClient | undefined;

function getSupabaseClient(): SupabaseClient {
  if (isDemoMode) return demoSupabase;
  if (!supabaseUrl || !supabaseKey) {
    throw new Error("Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to use Supabase.");
  }

  client ??= createClient(supabaseUrl, supabaseKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  return client;
}

// Route modules can be evaluated during SSR before a client is needed.
export const supabase = new Proxy({} as SupabaseClient, {
  get(_target, property) {
    const instance = getSupabaseClient();
    const value = Reflect.get(instance, property, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});
