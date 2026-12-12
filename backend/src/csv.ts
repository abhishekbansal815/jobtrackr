/**
 * A small RFC 4180 reader and writer.
 *
 * Hand-written rather than pulled in as a dependency: the grammar is tiny, and
 * the parts people get wrong — commas and newlines inside quoted fields,
 * doubled quotes, CRLF line endings, the byte-order mark Excel writes — are
 * each pinned down by a test. A dependency would hide those rather than
 * explain them.
 */

/** A field needs quoting if it contains a comma, a quote or a line break. */
function escapeField(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Rows to CSV text. CRLF line endings, which is what the spec says and what Excel expects. */
export function toCsv(rows: Array<Array<string | number | null | undefined>>): string {
  return rows.map((row) => row.map(escapeField).join(",")).join("\r\n");
}

/**
 * CSV text to rows. Records that are entirely empty are dropped, so a trailing
 * newline — which almost every file has — does not produce a phantom row.
 * Throws if a quoted field is never closed.
 */
export function parseCsv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  const endField = () => { row.push(field); field = ""; };
  const endRow = () => {
    endField();
    if (row.some((f) => f !== "")) rows.push(row);
    row = [];
  };

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') { field += c; continue; }
      if (src[i + 1] === '"') { field += '"'; i++; continue; }  // "" is one literal quote
      quoted = false;
      continue;
    }
    if (c === '"') { quoted = true; continue; }
    if (c === ",") { endField(); continue; }
    if (c === "\r") continue;                                    // CRLF: the LF ends the row
    if (c === "\n") { endRow(); continue; }
    field += c;
  }
  if (quoted) throw new Error("Unterminated quoted field");
  if (field !== "" || row.length > 0) endRow();
  return rows;
}
