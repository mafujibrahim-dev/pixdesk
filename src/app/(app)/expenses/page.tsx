import type { Metadata } from "next";
import { SectionPage } from "@/components/shell/section-page";

export const metadata: Metadata = { title: "Expenses" };

export default function Page() {
  return <SectionPage section="expenses" />;
}
