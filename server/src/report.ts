import PDFDocument from 'pdfkit';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import type { detail } from './counts.js';
import { csvCell } from './csv.js';

type D = Awaited<ReturnType<typeof detail>>;
const fonts = dirname(createRequire(import.meta.url).resolve('dejavu-fonts-ttf/package.json')) + '/ttf/';
const day = (d: Date) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en', { timeZone: 'Europe/Belgrade', day: 'numeric', month: 'numeric', year: 'numeric' }).formatToParts(d).map(x => [x.type, x.value])); return `${p.day}.${p.month}.${p.year}.`; };
const num = (n: number) => String(n).replace('.', ',');
const lines = (d: D) => { const items = new Map(d.items.map(i => [i.id, i])); return d.locations.map(l => ({ l, rows: d.entries.filter(e => e.locId === l.id).map(e => ({ e, i: items.get(e.articleId)! })).sort((a, b) => a.i.name.localeCompare(b.i.name, 'sr', { numeric: true })) })); };

export function toCsv(d: D) {
  const out = [['Šifra', 'Barkod', 'Naziv', 'Jedinica mere', 'Količina', 'Datum', 'Lokal', 'Lokacija', 'Popisivač']];
  for (const { l, rows } of lines(d)) for (const { e, i } of rows) out.push([i.code, i.barcode ?? '', i.name, i.unit, num(e.quantity), day(d.completedAt), d.venueName, l.name, e.userName]);
  return '\ufeff' + out.map(r => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}

export function toPdf(d: D, company: string): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 42, bufferPages: true, info: { Title: d.name } }), chunks: Buffer[] = [];
  doc.registerFont('n', fonts + 'DejaVuSans.ttf').registerFont('b', fonts + 'DejaVuSans-Bold.ttf');
  const X = 42, W = doc.page.width - 84, cols = [64, 98, 212, 42, W - 416], bottom = doc.page.height - 60;
  const counted = new Set(d.entries.map(e => e.articleId)).size;
  let y = 42;
  doc.font('b').fontSize(17).text(d.name, X, y, { width: W * .62 });
  const left = doc.y;
  doc.font('n').fontSize(9).text(`${d.venueName}\n${day(d.completedAt)}`, X + W * .64, y + 3, { width: W * .36, align: 'right' });
  y = Math.max(left, doc.y) + 4;
  doc.fontSize(9).text(company, X, y);
  doc.text(`Status: ${d.status === 'LOCKED' ? 'Zaključan' : 'Završen'}. Popisano artikala: ${counted} od ${d.items.length}. Lokacija: ${d.locations.length}. Nepopisano: ${d.items.length - counted}.`, X, doc.y + 6, { width: W });
  doc.text(`Popisivači: ${[...new Set(d.locations.map(l => l.userName).filter(Boolean))].join(', ')}`, { width: W });
  y = doc.y + 10;
  const row = (c: string[], o: { bold?: boolean; fill?: string } = {}) => {
    doc.font(o.bold ? 'b' : 'n').fontSize(8.5);
    const one = c.length === 1, h = Math.max(...c.map((t, i) => doc.heightOfString(t || ' ', { width: (one ? W : cols[i]) - 8 }))) + 7;
    if (y + h + (o.fill ? 24 : 0) > bottom) { doc.addPage(); y = 42; if (!one || o.fill) head(); doc.font(o.bold ? 'b' : 'n').fontSize(8.5); }
    if (o.fill) doc.rect(X, y, W, h).fill(o.fill).fillColor('#000');
    let x = X;
    c.forEach((t, i) => { const w = one ? W : cols[i]; doc.text(t, x + 4, y + 4, { width: w - 8, align: i === 4 ? 'right' : 'left' }); doc.rect(x, y, w, h).lineWidth(.5).stroke('#888'); x += w; });
    y += h;
  };
  const head = () => row(['Šifra', 'Barkod', 'Artikal', 'JM', 'Količina'], { bold: true });
  head();
  for (const { l, rows } of lines(d)) {
    row([`${l.name}, ${l.userName ?? 'nije dodeljeno'}`], { bold: true, fill: '#eeeeee' });
    for (const { e, i } of rows) row([i.code, i.barcode ?? '', i.name + (e.comment ? `\n${e.comment}` : ''), i.unit, num(e.quantity)]);
    if (l.comment) row([`Komentar: ${l.comment}`]);
  }
  if (d.venueComment) row([`Komentar za lokal: ${d.venueComment}`]);
  if (y + 70 > bottom) { doc.addPage(); y = 42; }
  y += 52;
  doc.font('n').fontSize(9);
  ['Popisao', 'Odgovorno lice'].forEach((t, i) => { const x = X + i * (W / 2 + 15), w = W / 2 - 15; doc.moveTo(x, y).lineTo(x + w, y).stroke('#000'); doc.text(t, x, y + 5, { width: w }); });
  const n = doc.bufferedPageRange().count;
  for (let i = 0; i < n; i++) { doc.switchToPage(i); doc.page.margins.bottom = 0; doc.fontSize(8).text(`Strana ${i + 1} od ${n}`, X, doc.page.height - 34, { width: W, align: 'right' }); }
  return new Promise((ok, no) => { doc.on('data', c => chunks.push(c)).on('end', () => ok(Buffer.concat(chunks))).on('error', no); doc.end(); });
}
