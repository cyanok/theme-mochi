import { fileURLToPath } from "node:url";

import { viteConfig } from "@halo-dev/ui-plugin-bundler-kit/vite";

export default viteConfig({
  provider: "theme",
  manifestPath: fileURLToPath(new URL("../theme.yaml", import.meta.url)),
  vite: {
    root: fileURLToPath(new URL(".", import.meta.url)),
    build: {
      rollupOptions: {
        input: fileURLToPath(new URL("./src/index.ts", import.meta.url)),
      },
    },
  },
});
