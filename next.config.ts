import type { NextConfig } from "next";

const config: NextConfig = {
  reactStrictMode: true,
  turbopack: { root: import.meta.dirname },
  serverExternalPackages: ["@duckdb/node-api", "postgres"],
  // The server engine loads vendored extensions from disk (D31); ship them with the API functions.
  outputFileTracingIncludes: { "/api/**/*": ["./vendor/duckdb-ext/**/*"] },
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
