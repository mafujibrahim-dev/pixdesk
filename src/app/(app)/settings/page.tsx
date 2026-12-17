import type { Metadata } from "next";
import { SectionPage } from "@/components/shell/section-page";

export const metadata: Metadata = { title: "Settings" };

export default function Page() {
  return <SectionPage section="settings" />;
}
