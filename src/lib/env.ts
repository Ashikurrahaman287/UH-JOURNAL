export const env = {
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL?.trim() ?? "",
  supabaseAnonKey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
    || import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()
    || "",
  siteUrl: import.meta.env.VITE_SITE_URL?.trim().replace(/\/$/, "") ?? "",
} as const;

export const hasSupabaseConfig = Boolean(env.supabaseUrl && env.supabaseAnonKey);