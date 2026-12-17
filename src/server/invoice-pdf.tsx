import "server-only";
import path from "node:path";
import {
  Document,
  Font,
  Image,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";
import { formatDate } from "@/lib/format";
import { formatPercentBp } from "@/lib/fx";
import { fill, messages } from "@/lib/i18n";
import { formatQty } from "@/lib/invoice";
import { formatMoney, type Currency } from "@/lib/money";
import type { InvoiceDetail } from "./invoices";

const t = messages.invoices;

/**
 * Text is in the built-in Helvetica. Helvetica has no ৳ (or Bangla letters), so the PDF falls back
 * to Noto Sans Bengali (SIL Open Font License, assets/fonts) glyph by glyph for those.
 */
const FONT_DIR = path.join(process.cwd(), "assets", "fonts");
Font.register({
  family: "NotoSansBengali",
  fonts: [
    { src: path.join(FONT_DIR, "NotoSansBengali-Regular.ttf"), fontWeight: 400 },
    { src: path.join(FONT_DIR, "NotoSansBengali-Bold.ttf"), fontWeight: 700 },
  ],
});
// Long Bangla words shouldn't be split with hyphens.
Font.registerHyphenationCallback((word) => [word]);

const SANS = ["Helvetica", "NotoSansBengali"];
const BOLD: { fontFamily: string[]; fontWeight: 700 } = {
  fontFamily: ["Helvetica-Bold", "NotoSansBengali"],
  fontWeight: 700,
};

function pdfMoney(minor: bigint | string, currency: Currency) {
  return formatMoney(BigInt(minor), currency);
}

const styles = StyleSheet.create({
  page: { padding: 48, fontSize: 10, fontFamily: SANS, color: "#111827", lineHeight: 1.4 },
  row: { flexDirection: "row", justifyContent: "space-between" },
  muted: { color: "#6b7280" },
  h1: { fontSize: 22, ...BOLD, lineHeight: 1.1, marginBottom: 6 },
  label: { fontSize: 8, color: "#6b7280", textTransform: "uppercase", marginBottom: 3 },
  bold: BOLD,
  logo: { maxWidth: 140, maxHeight: 56, objectFit: "contain", marginBottom: 8 },
  table: { marginTop: 28, borderTopWidth: 1, borderColor: "#e5e7eb" },
  th: {
    flexDirection: "row",
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderColor: "#e5e7eb",
    fontSize: 8,
    color: "#6b7280",
    textTransform: "uppercase",
  },
  tr: { flexDirection: "row", paddingVertical: 7, borderBottomWidth: 1, borderColor: "#f3f4f6" },
  colDesc: { flex: 1, paddingRight: 8 },
  colQty: { width: 48, textAlign: "right" },
  colUnit: { width: 90, textAlign: "right" },
  colAmt: { width: 96, textAlign: "right" },
  totals: { marginTop: 12, marginLeft: "auto", width: 230 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 3 },
  grand: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 6,
    marginTop: 4,
    borderTopWidth: 1,
    borderColor: "#111827",
    ...BOLD,
    fontSize: 12,
  },
  box: { marginTop: 28, padding: 12, backgroundColor: "#f9fafb", borderRadius: 4 },
  footer: {
    position: "absolute",
    bottom: 32,
    left: 48,
    right: 48,
    fontSize: 8,
    color: "#9ca3af",
    textAlign: "center",
  },
});

function InvoicePdf({ inv, logo }: { inv: InvoiceDetail; logo: Buffer | null }) {
  const b = inv.business;
  const c = inv.currency;
  const balance = BigInt(inv.total) - BigInt(inv.paid);
  return (
    <Document title={`${t.invoice} ${inv.number}`} author={b.businessName}>
      <Page size="A4" style={styles.page}>
        <View style={styles.row}>
          <View style={{ maxWidth: 260 }}>
            {/* PDF images have no alt text. */}
            {/* eslint-disable-next-line jsx-a11y/alt-text */}
            {logo ? <Image src={logo} style={styles.logo} /> : null}
            <Text style={styles.bold}>{b.businessName}</Text>
            {b.businessAddress ? <Text style={styles.muted}>{b.businessAddress}</Text> : null}
            {b.businessEmail ? <Text style={styles.muted}>{b.businessEmail}</Text> : null}
            {b.businessWebsite ? (
              <Text style={styles.muted}>{b.businessWebsite.replace(/^https?:\/\//, "")}</Text>
            ) : null}
            {b.taxId ? <Text style={styles.muted}>{fill(t.taxId, { id: b.taxId })}</Text> : null}
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={styles.h1}>{t.invoice}</Text>
            <Text style={styles.bold}>{inv.number}</Text>
            <Text style={styles.muted}>
              {t.issued} {formatDate(inv.issueDate)}
            </Text>
            <Text style={styles.muted}>
              {t.due} {formatDate(inv.dueDate)}
            </Text>
            {inv.status === "void" ? (
              <Text style={[styles.bold, { color: "#b91c1c", marginTop: 4 }]}>
                {t.status.void.toUpperCase()}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={{ marginTop: 28 }}>
          <Text style={styles.label}>{t.billTo}</Text>
          <Text style={styles.bold}>{inv.client.company || inv.client.name}</Text>
          {inv.client.company ? <Text>{inv.client.name}</Text> : null}
          {inv.client.email ? <Text style={styles.muted}>{inv.client.email}</Text> : null}
          {inv.client.country ? <Text style={styles.muted}>{inv.client.country}</Text> : null}
        </View>

        <View style={styles.table}>
          <View style={styles.th}>
            <Text style={styles.colDesc}>{t.line.description}</Text>
            <Text style={styles.colQty}>{t.line.qty}</Text>
            <Text style={styles.colUnit}>{t.line.unit}</Text>
            <Text style={styles.colAmt}>{t.line.amount}</Text>
          </View>
          {inv.items.map((item) => (
            <View key={item.id} style={styles.tr} wrap={false}>
              <Text style={styles.colDesc}>{item.description}</Text>
              <Text style={styles.colQty}>{formatQty(item.qtyMilli)}</Text>
              <Text style={styles.colUnit}>{pdfMoney(item.unit, c)}</Text>
              <Text style={styles.colAmt}>{pdfMoney(item.amount, c)}</Text>
            </View>
          ))}
        </View>

        <View style={styles.totals} wrap={false}>
          <View style={styles.totalRow}>
            <Text style={styles.muted}>{t.subtotal}</Text>
            <Text>{pdfMoney(inv.subtotal, c)}</Text>
          </View>
          {inv.taxBp > 0 ? (
            <View style={styles.totalRow}>
              <Text style={styles.muted}>
                {fill(t.tax, {
                  label: inv.taxLabel ?? t.taxDefault,
                  percent: formatPercentBp(inv.taxBp),
                })}
              </Text>
              <Text>{pdfMoney(inv.tax, c)}</Text>
            </View>
          ) : null}
          <View style={styles.grand}>
            <Text>
              {t.total} ({c})
            </Text>
            <Text>{pdfMoney(inv.total, c)}</Text>
          </View>
          {BigInt(inv.paid) > 0n ? (
            <>
              <View style={styles.totalRow}>
                <Text style={styles.muted}>{t.paid}</Text>
                <Text>−{pdfMoney(inv.paid, c)}</Text>
              </View>
              <View style={[styles.totalRow, styles.bold]}>
                <Text>{t.balance}</Text>
                <Text>{pdfMoney(balance > 0n ? balance : 0n, c)}</Text>
              </View>
            </>
          ) : null}
        </View>

        {inv.notes ? (
          <View style={{ marginTop: 20 }} wrap={false}>
            <Text>{inv.notes}</Text>
          </View>
        ) : null}

        {inv.paymentProfile ? (
          <View style={styles.box} wrap={false}>
            <Text style={styles.label}>{t.payTo}</Text>
            <Text>{inv.paymentProfile.instructions}</Text>
          </View>
        ) : null}

        {b.invoiceFooter ? (
          <Text style={styles.footer} fixed>
            {b.invoiceFooter}
          </Text>
        ) : null}
      </Page>
    </Document>
  );
}

/** Fetches the logo for the PDF (PNG or JPEG only, 2 MB max, 4 s). A missing logo is skipped. */
async function loadLogo(url: string): Promise<Buffer | null> {
  if (!/^https?:\/\//i.test(url)) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !/image\/(png|jpe?g)/i.test(type)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length <= 2_000_000 ? buf : null;
  } catch {
    return null;
  }
}

export async function renderInvoicePdf(inv: InvoiceDetail): Promise<Buffer> {
  const logo = inv.business.logoUrl ? await loadLogo(inv.business.logoUrl) : null;
  return renderToBuffer(<InvoicePdf inv={inv} logo={logo} />);
}
