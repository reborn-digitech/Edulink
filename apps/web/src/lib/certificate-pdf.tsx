import "server-only";
import path from "node:path";
import React from "react";
import { Document, Font, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { IssuedCertificateView } from "./certificate-types";
import { db } from "./db";
import { readStoredFile } from "./storage";
import { wordsFor } from "./certificate-rules";
import { paperKindOf } from "./certificates";
import { paragraphFont } from "./fonts";
import { pdfFamilyFor } from "./pdf-font-registry";
import { paperImages } from "./signatures";
import { signerLine } from "./signer-line";
import { dateKeyInZone } from "./dates";
import type { WordsLocale } from "./words";
import { dateInFigures } from "./words";

/**
 * A certificate as a PDF, in the language it was issued in, from the frozen
 * wording on the issued row. The same font as the report card (Mukta; see
 * report-card-pdf.tsx for why), Helvetica the fallback glyph by glyph.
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

const styles = StyleSheet.create({
  page: { paddingTop: 40, paddingBottom: 44, paddingHorizontal: 52, fontFamily: ["Mukta", "Helvetica"] as unknown as string, fontSize: 10.5, color: INK, lineHeight: 1.35 },
  header: { flexDirection: "row", alignItems: "center", gap: 14, borderBottomWidth: 2, paddingBottom: 9, marginBottom: 8 },
  logo: { width: 56, height: 56, objectFit: "contain" },
  // The two big lines have a line height of their own: the page's is worked out at its 10.5 points, so a name of two lines ran into
  // itself and into the address. The margins around them give what that takes, as a leaving paper's twenty-four rows just fill a page.
  schoolName: { fontSize: 19, fontWeight: 700, lineHeight: 1.2, marginBottom: 2 },
  small: { fontSize: 8.5, color: MUTED },
  serialRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 6, fontSize: 9, color: MUTED },
  title: { fontSize: 17, fontWeight: 700, lineHeight: 1.2, textAlign: "center", marginVertical: 6, textDecoration: "underline" },
  para: { marginBottom: 10, textAlign: "justify" },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: LINE, paddingVertical: 2.5 },
  num: { width: 22, color: MUTED, fontSize: 9 },
  label: { flex: 5, color: MUTED, paddingRight: 4 },
  value: { flex: 6, fontWeight: 700 },
  signatures: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginTop: 24, gap: 24 },
  signatureLine: { borderTopWidth: 0.75, borderTopColor: INK, paddingTop: 4, fontSize: 9, color: MUTED, textAlign: "center" },
  // Who signed the line above it, from what the paper stored (TA-326).
  signerLine: { marginTop: 1, fontSize: 7.5, color: MUTED, textAlign: "center" },
  signature: { flex: 1, borderTopWidth: 0.75, borderTopColor: INK, paddingTop: 4, fontSize: 9, color: MUTED, textAlign: "center" },
  footer: { position: "absolute", left: 52, right: 52, bottom: 24, fontSize: 7.5, color: MUTED, textAlign: "center" },
  revoked: { position: "absolute", top: 260, left: 52, right: 52, textAlign: "center", fontSize: 40, color: "#b03a2e", opacity: 0.35, fontWeight: 700 },
});

type Logo = { data: Buffer; format: "png" | "jpg" };

/**
 * "Issued on", as the body of the document says it: the frozen `issue.date`
 * the wording was filled from — the day of issue in the school's zone — never
 * the UTC slice of the instant, which is the day before for anything issued
 * before 05:30 in Kolkata. A row without the frozen value (none is issued
 * without one) falls back to the instant read in the school's zone.
 */
export async function issuedOnFor(cert: Pick<IssuedCertificateView, "id" | "issuedAt">): Promise<string> {
  const row = await db.issuedCertificate.findUnique({ where: { id: cert.id }, select: { dataJson: true, school: { select: { timezone: true } } } });
  try {
    const frozen = (JSON.parse(row?.dataJson ?? "{}") as Record<string, unknown>)["issue.date"];
    if (typeof frozen === "string" && frozen) return frozen;
  } catch {
    // an unreadable snapshot: the instant, below
  }
  return dateInFigures(dateKeyInZone(new Date(cert.issuedAt), row?.school.timezone ?? "UTC"));
}

type Pictures = Partial<Record<"LEFT" | "RIGHT" | "SEAL", Uint8Array>>;
export function CertificatePage({ cert, logo, verifyUrl, issuedOn, pictures, kind }: { cert: IssuedCertificateView; logo: Logo | null; verifyUrl: string; issuedOn: string; pictures: Pictures; kind?: string | null }) {
  const locale = cert.locale as WordsLocale;
  const words = wordsFor(locale, kind);
  const accent = cert.layout.useBrandColour && cert.school.brandPrimary ? cert.school.brandPrimary : INK;
  const address = [cert.school.addressLine, cert.school.city, cert.school.region, cert.school.postalCode].filter(Boolean).join(", ");
  const contact = [cert.school.contactPhone, cert.school.contactEmail].filter(Boolean).join(" · ");
  return (
    <Page size={cert.layout.paper === "LETTER" ? "LETTER" : "A4"} style={[styles.page, { fontFamily: pdfFamilyFor(cert.layout.font) as unknown as string }]}>
      <View style={[styles.header, { borderBottomColor: accent }]}>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- the renderer's Image has no alt; the logo is decoration beside the school's name */}
        {cert.layout.showLogo && logo ? <Image src={logo} style={styles.logo} /> : null}
        <View style={{ flex: 1 }}>
          <Text style={[styles.schoolName, { color: accent }]}>{cert.school.name}</Text>
          {cert.layout.showAddress && address ? <Text style={styles.small}>{address}</Text> : null}
          {cert.layout.showAddress && contact ? <Text style={styles.small}>{contact}</Text> : null}
        </View>
      </View>
      <View style={styles.serialRow}>
        <Text>
          {words("certificates.serial")}: {cert.serial}
        </Text>
        <Text>{words("certificates.issuedOn", { date: issuedOn })}</Text>
      </View>
      <Text style={styles.title}>{cert.title}</Text>
      {/* Each paragraph in its own face, where the template gave it one; the rest of the paper in the paper's. */}
      {cert.intro ? <Text style={[styles.para, { fontFamily: pdfFamilyFor(paragraphFont(cert.layout.introFont, cert.layout.font)) as unknown as string }]}>{cert.intro}</Text> : null}
      {cert.rows.length > 0 ? (
        <View style={{ marginVertical: 8 }}>
          {cert.rows.map((r, i) => (
            <View key={i} style={styles.row}>
              <Text style={styles.num}>{i + 1}.</Text>
              <Text style={styles.label}>{r.label}</Text>
              <Text style={styles.value}>{r.value}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {cert.outro ? <Text style={[styles.para, { marginTop: 10, fontFamily: pdfFamilyFor(paragraphFont(cert.layout.outroFont, cert.layout.font)) as unknown as string }]}>{cert.outro}</Text> : null}
      {/* The paper's own copy of each signature above its line, the seal between; a line that waits is printed bare. */}
      {/* eslint-disable jsx-a11y/alt-text -- a PDF's Image takes no alt; the line under it names the signer's office */}
      <View style={styles.signatures} wrap={false}>
        {(["LEFT", "SEAL", "RIGHT"] as const).map((slot) => {
          if (slot === "SEAL") return <View key={slot} style={{ width: 64, alignItems: "center", justifyContent: "flex-end" }}>{pictures.SEAL ? <Image src={{ data: Buffer.from(pictures.SEAL), format: "png" }} style={{ width: 60, height: 60, objectFit: "contain" }} /> : null}</View>;
          const picture = pictures[slot];
          // Who signed, in the paper's language, under the school's caption as typed (TA-326).
          const signer = signerLine(cert.signatures.find((s) => s.slot === slot), words);
          return (
            <View key={slot} style={{ flex: 1 }}>
              <View style={{ height: 40, alignItems: "center", justifyContent: "flex-end" }}>{picture ? <Image src={{ data: Buffer.from(picture), format: "png" }} style={{ maxHeight: 38, maxWidth: 150, objectFit: "contain" }} /> : null}</View>
              <Text style={styles.signatureLine}>{slot === "LEFT" ? cert.layout.signatureLeft : cert.layout.signatureRight}</Text>
              {signer ? <Text style={styles.signerLine}>{signer}</Text> : null}
            </View>
          );
        })}
      </View>
      {/* eslint-enable jsx-a11y/alt-text */}
      {cert.revokedAt ? <Text style={styles.revoked}>{words("certificates.revoke").toUpperCase()}</Text> : null}
      <Text style={styles.footer} fixed>
        {[cert.layout.footerNote, words("certificates.verifyLine", { url: verifyUrl, code: cert.code })].filter(Boolean).join("  ·  ")}
      </Text>
    </Page>
  );
}

export async function renderCertificatePdf(cert: IssuedCertificateView, verifyUrl: string): Promise<Buffer> {
  ensureFonts();
  const stored = cert.layout.showLogo && cert.school.logoPath ? await readStoredFile(cert.school.logoPath) : null;
  const format: Logo["format"] | null = stored?.mime === "image/png" ? "png" : stored?.mime === "image/jpeg" ? "jpg" : null;
  const logo: Logo | null = stored && format ? { data: stored.bytes, format } : null;
  const issuedOn = await issuedOnFor(cert);
  const pictures = await paperImages(cert);
  const doc = (
    <Document title={`${cert.title} · ${cert.serial}`} author={cert.school.name}>
      <CertificatePage cert={cert} logo={logo} verifyUrl={verifyUrl} issuedOn={issuedOn} pictures={pictures} kind={await paperKindOf(cert.id)} />
    </Document>
  );
  return Buffer.from(await renderToBuffer(doc));
}
