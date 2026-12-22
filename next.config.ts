import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  // Standalone output: the app with only the packages it needs, for the release package. Only
  // on in the GitHub build: on Windows it needs symlink rights that a normal user doesn't have.
  output: process.env.BUILD_STANDALONE === "1" ? "standalone" : undefined,
  // The e2e server builds into its own folder so it can run beside `pnpm dev`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  // No page uses next/image, so its optimizer stays off and its 19 MB library (the package's only
  // compiled file) stays out of the release.
  images: { unoptimized: true },
  // The PDF library picks these by name at run time, so the build doesn't see that it needs them.
  // deploy/try-pdf.mjs checks every release.
  outputFileTracingIncludes: { "/**": ["./node_modules/pdfkit/js/standard-fonts/**/*.cjs"] },
  outputFileTracingExcludes: { "*": ["**/node_modules/**/sharp/**", "**/node_modules/**/@img/**"] },
  // The PDF renderer runs as plain Node code, not bundled.
  serverExternalPackages: ["@react-pdf/renderer"],
  // CSV import sends up to 5,000 mapped rows to a Server Action (default limit: 1 MB).
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
