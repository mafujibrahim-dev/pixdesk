import type { Metadata } from "next";
import { SectionPage } from "@/components/shell/section-page";

export const metadata: Metadata = { title: "Invoices" };

export default function Page() {
  return <SectionPage section="invoices" />;
}
