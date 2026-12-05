import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Gera um servidor Node enxuto para a imagem Docker da VPS.
  output: "standalone",
  // Raiz do monorepo, para o tracing incluir @opta/shared.
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    root: path.join(import.meta.dirname, "../.."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
