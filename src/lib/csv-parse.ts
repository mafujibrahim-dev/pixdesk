/**
 * Reads a CSV file (the reverse of toCsv in backup-format.ts): RFC 4180 quotes, CRLF or LF,
 * Excel's BOM, and the separator Excel uses in your region (comma, semicolon or tab).
 * Empty lines are dropped; short rows are padded so every row has the header's length.
 */
export function detectSeparator(firstLine: string): "," | ";" | "\t" {
  const count = (ch: string) => {
    let n = 0;
    let quoted = false;
    for (const c of firstLine) {
      if (c === '"') quoted = !quoted;
      else if (c === ch && !quoted) n++;
    }
    return n;
  };
  const counts = { ",": count(","), ";": count(";"), "\t": count("\t") } as const;
  return (Object.entries(counts).sort((a, b) => b[1] - a[1])[0]![0] as "," | ";" | "\t") ?? ",";
}

export function parseCsv(input: string): { header: string[]; rows: string[][] } {
  const text = input.replace(/^\uFEFF/, "");
  const sep = detectSeparator(text.slice(0, text.search(/\r?\n/) >>> 0 || text.length));
  const lines: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === sep) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      lines.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    lines.push(row);
  }
  const nonEmpty = lines.filter((r) => r.some((x) => x.trim() !== ""));
  const header = (nonEmpty[0] ?? []).map((h) => h.trim());
  const rows = nonEmpty.slice(1).map((r) => {
    const out = r.map((x) => x.trim());
    while (out.length < header.length) out.push("");
    return out.slice(0, Math.max(header.length, 1));
  });
  return { header, rows };
}
