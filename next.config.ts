import type { NextConfig } from "next";

const config: NextConfig = {
  // A small folder with only what the server needs, for the Docker image.
  output: "standalone",
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default config;
