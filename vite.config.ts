import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: "src/frontend",
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "reader-only",
      generateBundle(_, bundle) {
        for (const output of Object.values(bundle)) {
          if (output.type !== "chunk") continue;
          for (const module of Object.keys(output.modules)) {
            const path = module.replaceAll("\\", "/");
            const local = path.split("/src/frontend/")[1];
            if (
              local &&
              !/^(main\.tsx|reader\/|components\/DictationButton\.tsx|utils\/api\.ts|index\.html)/.test(local)
            ) {
              this.error(`Retired user interface in ${output.fileName}: ${path}`);
            }
          }
        }
      },
    },
  ],
  build: {
    outDir: "../../dist",
    emptyOutDir: true,
  },
  server: {
    port: 5180,
    proxy: {
      "/api": {
        target: "http://localhost:8787",
        changeOrigin: true,
        // Let Wrangler supply its local PRIMER_DEV_USER fallback. Injecting
        // dev@localhost here overrode .dev.vars and failed the email allowlist.
      },
    },
  },
});
