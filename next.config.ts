import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  // Standalone output keeps the Docker image small. Only on in Docker: on Windows it needs
  // symlink rights that a normal user doesn't have.
  output: process.env.BUILD_STANDALONE === "1" ? "standalone" : undefined,
  // The e2e server builds into its own folder so it can run beside `pnpm dev`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  // The PDF renderer runs as plain Node code, not bundled.
  serverExternalPackages: ["@react-pdf/renderer"],
  // CSV import sends up to 5,000 mapped rows to a Server Action (default limit: 1 MB).
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
