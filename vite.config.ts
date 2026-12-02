import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const configured = loadEnv(mode, process.cwd(), "");
  const supabaseUrl = configured.SUPABASE_URL?.trim()
    || configured.VITE_SUPABASE_URL?.trim()
    || "";
  const publishableKey = configured.SUPABASE_PUBLISHABLE_KEY?.trim()
    || configured.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
    || configured.VITE_SUPABASE_ANON_KEY?.trim()
    || "";
  const siteUrl = configured.SITE_URL?.trim()
    || configured.VITE_SITE_URL?.trim()
    || "";

  return {
    plugins: [react()],
    define: {
      "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(supabaseUrl),
      "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(publishableKey),
      "import.meta.env.VITE_SITE_URL": JSON.stringify(siteUrl),
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes("node_modules/@tiptap/")) return "article-editor";
            if (id.includes("node_modules/@supabase/")) return "supabase";
            if (
              id.includes("node_modules/react/")
              || id.includes("node_modules/react-dom/")
              || id.includes("node_modules/react-router")
              || id.includes("node_modules/scheduler/")
            ) return "react-vendor";
            return undefined;
          },
        },
      },
    },
  };
});