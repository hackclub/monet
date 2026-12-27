import type { NextConfig } from "next";

const config: NextConfig = {
  // A small folder with only what the server needs, for the Docker image.
  output: "standalone",
  // No other site may show Monet inside itself, so nobody can be tricked into pressing Confirm.
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "same-origin" },
      ],
    },
  ],
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default config;
