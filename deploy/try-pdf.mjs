// Makes a PDF with only the files inside a release, the way invoices are made: the PDF library
// loads its fonts by name at run time, which the build can't see (they were missing once).
// Run from the release's folder:  node --input-type=module - < try-pdf.mjs
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { createElement as h } from "react";
import { Document, Font, Page, renderToBuffer, Text } from "@react-pdf/renderer";

const fonts = readdirSync("assets/fonts").filter((f) => f.endsWith(".ttf"));
if (!fonts.length) throw new Error("no fonts in assets/fonts");
fonts.forEach((f, i) => Font.register({ family: `own${i}`, src: resolve("assets/fonts", f) }));
const families = [
  "Helvetica",
  "Helvetica-Bold",
  "Helvetica-Oblique",
  ...fonts.map((_, i) => `own${i}`),
];
const pdf = await renderToBuffer(
  h(
    Document,
    null,
    h(
      Page,
      null,
      families.map((f) => h(Text, { key: f, style: { fontFamily: f } }, "Invoice ৳ 100")),
    ),
  ),
);
if (pdf.subarray(0, 5).toString() !== "%PDF-") throw new Error("not a PDF");
console.log(`a PDF of ${pdf.length} bytes with ${families.length} fonts`);
