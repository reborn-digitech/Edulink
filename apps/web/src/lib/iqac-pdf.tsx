import "server-only";
import path from "node:path";
import React from "react";
import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { FilingDocument, FilingSection } from "./iqac-filings";

/**
 * A NAAC or AICTE document as a PDF (the IQAC module, 4 October 2026), drawn
 * from the filing's frozen JSON (CollegeFiling.body) and nothing else: the
 * figures were cut from the rows when the filing was generated, so a second
 * download prints the same document. The words are the regulators' English
 * (contracts FILING_TEXT); Mukta from the bundled files so a Devanagari name
 * draws.
 */
const FONT_DIR = path.join(process.cwd(), "src", "lib", "pdf-fonts");
let registered = false;
function ensureFonts() {
  if (registered) return;
  Font.register({ family: "Mukta", fonts: [{ src: path.join(FONT_DIR, "Mukta-Regular.ttf") }, { src: path.join(FONT_DIR, "Mukta-Bold.ttf"), fontWeight: 700 }] });
  Font.registerHyphenationCallback((word) => [word]);
  registered = true;
}

const INK = "#1b1f2a";
const MUTED = "#5b6472";
const LINE = "#d6dce6";

const s = StyleSheet.create({
  page: { paddingTop: 40, paddingBottom: 48, paddingHorizontal: 44, fontFamily: ["Mukta", "Helvetica"] as unknown as string, fontSize: 9.5, color: INK },
  // A line height of their own: the one around them is worked out at 9.5 points, and the next line would run into them.
  title: { fontSize: 16, fontWeight: 700, lineHeight: 1.25 },
  sub: { fontSize: 9, color: MUTED, marginBottom: 10, lineHeight: 1.35 },
  // The line height stands here and never on the page: the layout library multiplies the page's by its letter size once more
  // on every page, so a footer that inherits it is not drawn, and past some twelve pages no PDF is made at all.
  section: { fontSize: 9.5, lineHeight: 1.35 },
  heading: { fontSize: 11.5, fontWeight: 700, lineHeight: 1.35, marginTop: 12, marginBottom: 4 },
  kv: { flexDirection: "row", paddingVertical: 1.5, borderBottomWidth: 0.4, borderBottomColor: LINE },
  k: { width: "42%", color: MUTED, paddingRight: 8 },
  v: { width: "58%" },
  head: { flexDirection: "row", backgroundColor: "#f1f4f8", paddingVertical: 3, paddingHorizontal: 3, fontSize: 8, color: MUTED },
  row: { flexDirection: "row", borderBottomWidth: 0.4, borderBottomColor: LINE, paddingVertical: 2.5, paddingHorizontal: 3, fontSize: 8.5 },
  cell: { flex: 1, paddingRight: 4 },
  wide: { flex: 3, paddingRight: 4 },
  para: { marginTop: 4 },
  hair: { fontSize: 0.1 },
  lead: { marginTop: 8, fontWeight: 700 },
  footer: { position: "absolute", left: 44, right: 44, bottom: 22, fontSize: 7, color: MUTED, textAlign: "center" },
});

const columnOf = (table: NonNullable<FilingSection["table"]>, at: number) => (table.widths ? { flex: table.widths[at] ?? 1, paddingRight: 4 } : [table.wide].flat().includes(at) ? s.wide : s.cell);

/** Points: a heading (31), a table's head of two lines (28) and a row of two lines (28). */
const HEAD_ROOM = 90;
/** The letters of a cell from which its row may be parted by a page's end. */
const LONG = 1500;
/** Whether a text may be higher than a page: by its letters, and by its lines, each of which takes one of the paper's however short it is. What is kept on one page and does not fit there is not printed. */
const long = (text: string) => text.length + 60 * (text.split("\n").length - 1) > LONG;

/** A word of more letters than this, a web address as a rule, may be wider than its box. */
const LONG_WORD = 30;
/**
 * The library breaks a line at a space alone (or at a hyphen it adds, which would change an address), and draws a longer
 * word on past the paper's edge. A space too small to see gives such a word places to break at; a word in another script is left whole.
 */
function breakable(text: string): React.ReactNode {
  return text.split(/(\S+)/).map((word, i) => {
    const parts = word.length > LONG_WORD && /^[\x21-\x7e]+$/.test(word) ? (word.match(/[^/\-_.?&=]{1,20}[/\-_.?&=]*|[/\-_.?&=]{1,20}/g) ?? [word]) : [word];
    return parts.length < 2 ? word : <React.Fragment key={i}>{parts.flatMap((part, j) => (j ? [<Text key={j} style={s.hair}>{" "}</Text>, part] : [part]))}</React.Fragment>;
  });
}

type Told = NonNullable<FilingDocument["sections"][number]["rows"]>[number];
const isLong = ([k, v]: Told) => long(k) || long(v);
/** A label and what is said of it, kept on one page as a table's row is. */
function told(row: Told, key: number) {
  return (
    <View key={key} style={s.kv} wrap={isLong(row)}>
      <Text style={s.k}>{row[0]}</Text>
      <Text style={s.v}>{breakable(row[1])}</Text>
    </View>
  );
}

export async function renderFilingPdf(doc: FilingDocument): Promise<Buffer> {
  ensureFonts();
  return renderToBuffer(
    <Document title={doc.title} author={doc.school} creator="Shalaghar">
      <Page size="A4" style={s.page}>
        <Text style={s.title}>{doc.title}</Text>
        <Text style={s.sub}>{doc.subtitle}</Text>
        {doc.sections.map((section, i) => (
          <React.Fragment key={i}>
          {/* Asks for room for the heading, the table's head and a first row, else the section begins on the next page. It is a
              view of its own as the library asks this only of a child with another before it, and not of one that is parted. */}
          <View minPresenceAhead={HEAD_ROOM} />
          <View wrap style={s.section}>
            {/* With its first row in one block: a row that goes to the next page whole would leave the heading behind. */}
            <View wrap={section.rows?.[0] === undefined || isLong(section.rows[0])}>
              <Text style={s.heading}>{section.heading}</Text>
              {section.rows?.slice(0, 1).map(told)}
            </View>
            {section.rows?.slice(1).map(told)}
            {section.table ? (
              <View>
                <View style={s.head} fixed>
                  {section.table.head.map((h, j) => (
                    <Text key={j} style={columnOf(section.table!, j)}>
                      {h}
                    </Text>
                  ))}
                </View>
                {section.table.rows.map((r, j) => (
                  // A row is kept on one page, but for one whose words may be longer than a page is high.
                  <View key={j} style={s.row} wrap={r.some((c) => long(String(c)))}>
                    {r.map((c, k) => (
                      <Text key={k} style={columnOf(section.table!, k)}>
                        {breakable(String(c))}
                      </Text>
                    ))}
                  </View>
                ))}
              </View>
            ) : null}
            {section.paragraphs?.map((p, j, all) => {
              const leads = (k: number) => section.leads?.includes(k) ?? false;
              // Already drawn with the line that heads it.
              if (leads(j - 1) && !leads(j)) return null;
              if (!leads(j))
                return (
                  <Text key={j} style={s.para}>
                    {breakable(p)}
                  </Text>
                );
              // With the line after it in one block, which no page break parts.
              return (
                <View key={j} wrap={false}>
                  <Text style={s.lead}>{p}</Text>
                  {all[j + 1] !== undefined && !leads(j + 1) ? <Text style={s.para}>{breakable(all[j + 1]!)}</Text> : null}
                </View>
              );
            })}
          </View>
          </React.Fragment>
        ))}
        <Text style={s.footer} fixed render={({ pageNumber, totalPages }) => `${doc.footer} · ${pageNumber}/${totalPages}`} />
      </Page>
    </Document>,
  );
}
