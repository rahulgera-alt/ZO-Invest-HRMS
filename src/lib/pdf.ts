/**
 * Tiny text-only PDF writer (Helvetica, A4, word-wrapped, page numbers). Used to create the demo
 * policy documents without a PDF dependency. Text is encoded as WinAnsi, so keep to Latin text
 * (dashes, curly quotes and bullets are mapped; write "Rs." for the rupee sign).
 */
export type Block = { h1?: string; h2?: string; p?: string; b?: string; li?: string; note?: string };

const W = 595, H = 842, M = 56, CW = W - 2 * M;
const WIN: Record<string, string> = { "–": "\\226", "—": "\\227", "’": "\\222", "‘": "\\221", "“": "\\223", "”": "\\224", "•": "\\225", "₹": "Rs.", "→": "->", "⋮": "...", "…": "...", "·": "\\267" };
const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`).replace(/[–—’‘“”•₹→⋮…·]/g, (c) => WIN[c]).replace(/[^\x20-\x7e\\]/g, "");

function wrap(text: string, size: number, width: number) {
  const max = Math.floor(width / (size * 0.52));
  const out: string[] = [];
  let line = "";
  for (const w of text.split(/\s+/)) {
    if ((line + " " + w).trim().length > max) { if (line) out.push(line); line = w; } else line = (line + " " + w).trim();
  }
  if (line) out.push(line);
  return out;
}

export function makePdf(opts: { title: string; org: string; footer: string; blocks: Block[] }): Uint8Array {
  type Op = string;
  const pages: Op[][] = [];
  let ops: Op[] = [];
  let y = 0;
  const newPage = () => {
    ops = [];
    pages.push(ops);
    // header band
    ops.push("0.416 0.361 0.812 rg", `0 ${H - 70} ${W} 70 re f`);
    ops.push("1 1 1 rg", `BT /F2 10 Tf ${M} ${H - 30} Td (${esc(opts.org.toUpperCase())}) Tj ET`);
    ops.push(`BT /F1 9 Tf ${M} ${H - 48} Td (${esc(opts.title)}) Tj ET`);
    y = H - 110;
  };
  const text = (s: string, size: number, font: "F1" | "F2", x: number, color = "0.13 0.13 0.18") => {
    ops.push(`${color} rg`, `BT /${font} ${size} Tf ${x} ${y} Td (${esc(s)}) Tj ET`);
  };
  const need = (h: number) => { if (y - h < M + 30) newPage(); };
  newPage();
  for (const b of opts.blocks) {
    if (b.h1) { need(40); text(b.h1, 20, "F2", M, "0.16 0.13 0.35"); y -= 30; continue; }
    if (b.h2) { need(34); y -= 6; text(b.h2, 12.5, "F2", M, "0.29 0.24 0.62"); y -= 20; continue; }
    if (b.b) { need(22); text(b.b, 10.5, "F2", M); y -= 17; continue; }
    const isLi = !!b.li, isNote = !!b.note;
    const size = isNote ? 9 : 10.5, lh = size * 1.45;
    const indent = isLi ? 16 : 0;
    const lines = wrap((b.li ?? b.p ?? b.note)!, size, CW - indent);
    need(lines.length * lh + 6);
    lines.forEach((ln, i) => {
      if (isLi && i === 0) text("•", size, "F1", M + 4);
      text(ln, size, isNote ? "F1" : "F1", M + indent, isNote ? "0.45 0.45 0.52" : "0.13 0.13 0.18");
      y -= lh;
    });
    y -= isLi ? 2 : 8;
  }
  const n = pages.length;
  pages.forEach((p, i) => {
    p.push("0.55 0.55 0.6 rg", `BT /F1 8 Tf ${M} 32 Td (${esc(opts.footer)}) Tj ET`, `BT /F1 8 Tf ${W - M - 60} 32 Td (Page ${i + 1} of ${n}) Tj ET`);
  });

  // assemble objects: 1 catalog, 2 pages, 3 F1, 4 F2, then (content, page) pairs
  const objs: string[] = [];
  const kids = pages.map((_, i) => `${6 + i * 2} 0 R`).join(" ");
  objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objs[2] = `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`;
  objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objs[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  pages.forEach((p, i) => {
    const stream = p.join("\n");
    objs[5 + i * 2] = `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`;
    objs[6 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${5 + i * 2} 0 R >>`;
  });
  let out = "%PDF-1.4\n";
  const offs: number[] = [];
  for (let i = 1; i < objs.length; i++) {
    offs[i] = Buffer.byteLength(out, "latin1");
    out += `${i} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n${offs.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R /Info << /Title (${esc(opts.title)}) /Producer (ZOInvest HRMS) >> >>\nstartxref\n${xref}\n%%EOF\n`;
  // Octal escapes like \226 are already ASCII text in the stream, so latin1 is exact.
  return new Uint8Array(Buffer.from(out, "latin1"));
}
