import type { Metadata } from "next";
import { SectionPage } from "@/components/shell/section-page";

export const metadata: Metadata = { title: "Dashboard" };

export default function Page() {
  return <SectionPage section="dashboard" />;
}
