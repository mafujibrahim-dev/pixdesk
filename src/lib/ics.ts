/**
 * A minimal iCalendar (RFC 5545) writer for the subscribable calendar feed. All-day items use
 * VALUE=DATE; timed items are written in UTC. Lines end in CRLF and fold at 75 bytes.
 */
export type IcsItem = {
  uid: string;
  /** All-day on a "YYYY-MM-DD" day, or a timed item from an instant. */
  start: { day: string } | { at: Date; minutes: number };
  summary: string;
  description?: string | null;
  url?: string | null;
};

export function icsEscape(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** Folds a content line to 75 octets per line (continuations start with a space). */
export function icsFold(line: string): string {
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let size = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch, "utf8");
    const limit = parts.length ? 74 : 75; // continuation lines lose one byte to the space
    if (size + n > limit) {
      parts.push(current);
      current = "";
      size = 0;
    }
    current += ch;
    size += n;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

const stamp = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
const dayStamp = (day: string) => day.replace(/-/g, "");

function nextDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

export function buildIcs(name: string, items: IcsItem[], now: Date = new Date()): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//PixDesk//Calendar feed//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsEscape(name)}`,
    "X-WR-TIMEZONE:Asia/Dhaka",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  for (const item of items) {
    lines.push("BEGIN:VEVENT", `UID:${item.uid}`, `DTSTAMP:${stamp(now)}`);
    if ("day" in item.start) {
      lines.push(
        `DTSTART;VALUE=DATE:${dayStamp(item.start.day)}`,
        `DTEND;VALUE=DATE:${dayStamp(nextDay(item.start.day))}`,
      );
    } else {
      const end = new Date(item.start.at.getTime() + item.start.minutes * 60_000);
      lines.push(`DTSTART:${stamp(item.start.at)}`, `DTEND:${stamp(end)}`);
    }
    lines.push(`SUMMARY:${icsEscape(item.summary)}`);
    if (item.description) lines.push(`DESCRIPTION:${icsEscape(item.description)}`);
    if (item.url) lines.push(`URL:${item.url}`);
    lines.push("TRANSP:TRANSPARENT", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(icsFold).join("\r\n")}\r\n`;
}
