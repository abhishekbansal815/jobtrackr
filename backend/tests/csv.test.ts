import { describe, expect, it } from "vitest";
import { parseCsv, toCsv } from "../src/csv.js";

describe("toCsv", () => {
  it("quotes only the fields that need it", () => {
    expect(toCsv([["plain", "has,comma", 'has"quote', "has\nnewline", null, 7]]))
      .toBe('plain,"has,comma","has""quote","has\nnewline",,7');
  });

  it("separates rows with CRLF", () => {
    expect(toCsv([["a"], ["b"]])).toBe("a\r\nb");
  });
});

describe("parseCsv", () => {
  it("reads plain rows", () => {
    expect(parseCsv("a,b\n1,2")).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("keeps commas and newlines inside quoted fields", () => {
    expect(parseCsv('a,b\n"x,y","line1\nline2"')).toEqual([["a", "b"], ["x,y", "line1\nline2"]]);
  });

  it("turns a doubled quote into one literal quote", () => {
    expect(parseCsv('a\n"she said ""hi"""')).toEqual([["a"], ['she said "hi"']]);
  });

  it("handles CRLF endings and a byte-order mark", () => {
    expect(parseCsv("﻿a,b\r\n1,2\r\n")).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("drops blank records rather than inventing an empty row", () => {
    expect(parseCsv("a,b\n1,2\n\n")).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("keeps empty fields inside a row that has content", () => {
    expect(parseCsv("a,b,c\n1,,3")).toEqual([["a", "b", "c"], ["1", "", "3"]]);
  });

  it("refuses a quoted field that is never closed", () => {
    expect(() => parseCsv('a\n"never ends')).toThrow(/Unterminated/);
  });

  it("round-trips anything it writes", () => {
    const rows = [["company", "notes"], ["Acme, Inc", 'He said "soon"'], ["Globex", "line1\nline2"]];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
});
