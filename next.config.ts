import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // The v11 pages are HTML templates read from disk at request time.
  outputFileTracingIncludes: { "/trips": ["./src/ui/v11/*.html"], "/trips/**": ["./src/ui/v11/*.html"] },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
