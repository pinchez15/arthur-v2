import type { NextConfig } from "next";

const config: NextConfig = {
  reactStrictMode: true,
  turbopack: { root: import.meta.dirname },
  serverExternalPackages: ["@duckdb/node-api", "postgres", "@resvg/resvg-js"],
  // The server engine loads vendored extensions from disk (D31); ship them with the API functions.
  // The Linux binding loads libduckdb.so at runtime, which file tracing can't see.
  outputFileTracingIncludes: {
    "/api/**/*": ["./vendor/duckdb-ext/**/*", "./node_modules/.pnpm/@duckdb+node-bindings-linux-x64@*/node_modules/@duckdb/node-bindings-linux-x64/*"],
    // The MCP server renders with the same engine, and rasterizes with the app's fonts (lib/agent).
    "/mcp": [
      "./node_modules/.pnpm/@duckdb+node-bindings-linux-x64@*/node_modules/@duckdb/node-bindings-linux-x64/*",
      "./node_modules/geist/dist/fonts/geist-sans/*.ttf",
      "./node_modules/geist/dist/fonts/geist-mono/*.ttf",
      "./node_modules/.pnpm/@resvg+resvg-js-linux-x64-gnu@*/node_modules/@resvg/resvg-js-linux-x64-gnu/*",
    ],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default config;
