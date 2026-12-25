export const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'dj').replace(/Đ/g, 'Dj').toLowerCase().trim();
export const toNumber = (s: string) => { const v = s.trim().replace(',', '.'); return /^\d{1,11}(\.\d{1,3})?$/.test(v) ? Number(v) : null; };

/** Čita CSV sa navodnicima, tačkom i zarezom ili zarezom kao separatorom. */
export function parseCsv(text: string): { line: number; cells: string[] }[] {
  text = text.replace(/^\ufeff/, '');
  const sep = text.split(/\r?\n/, 1)[0].includes(';') ? ';' : ',', out: { line: number; cells: string[] }[] = [];
  let row: string[] = [], cell = '', quoted = false, line = 1, start = 1;
  const endRow = () => { row.push(cell.trim()); if (row.some(Boolean)) out.push({ line: start, cells: row }); row = []; cell = ''; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\n') line++;
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (c === sep) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n') { endRow(); start = line; }
    else if (c !== '\r') cell += c;
  }
  endRow();
  return out;
}

/** Excel bi tekst koji počinje znakom formule izvršio, pa mu dodajemo apostrof. */
export const csvCell = (v: unknown) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
