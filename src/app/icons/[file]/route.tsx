import { ImageResponse } from "next/og";
import { AppIconMark } from "@/components/app-icon";

/** App icons for the manifest, drawn at build time: /icons/192.png, 512.png, maskable-512.png. */
const FILES = {
  "192.png": { size: 192, inset: 0.22, rounded: true },
  "512.png": { size: 512, inset: 0.22, rounded: true },
  "maskable-512.png": { size: 512, inset: 0.3, rounded: false },
} as const;

export const dynamic = "force-static";
export function generateStaticParams() {
  return Object.keys(FILES).map((file) => ({ file }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const spec = FILES[(await params).file as keyof typeof FILES];
  if (!spec) return new Response("Not found", { status: 404 });
  return new ImageResponse(<AppIconMark {...spec} />, { width: spec.size, height: spec.size });
}
