export const br = (n: number | null | undefined) => n == null ? '–' : String(Math.round(n * 1000) / 1000).replace('.', ',');
/** Broj sa zarezom ili tačkom i najviše tri decimale, inače null. */
export const ubroj = (s: string) => { s = s.trim().replace(',', '.'); return /^\d{1,8}(\.\d{1,3})?$/.test(s) ? +s : null; };
export const mn = (n: number, a: string, b: string, c: string) => { const d = n % 10, s = n % 100; return d === 1 && s !== 11 ? a : d > 1 && d < 5 && (s < 12 || s > 14) ? b : c; };
export const datum = (x: string | Date = new Date()) => { const d = new Date(x); return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}.`; };
export const vreme = (x: string) => datum(x) + ' ' + new Date(x).toTimeString().slice(0, 5);
export const novId = (): string => crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (+c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> +c / 4).toString(16));

const CIR: Record<string, string> = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', ђ: 'dj', е: 'e', ж: 'z', з: 'z', и: 'i', ј: 'j', к: 'k', л: 'l', љ: 'lj', м: 'm', н: 'n', њ: 'nj', о: 'o', п: 'p', р: 'r', с: 's', т: 't', ћ: 'c', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'c', џ: 'dz', ш: 's' };
/** Mala slova bez kvačica, da pretraga radi i bez njih i na ćirilici. */
export const nema = (s: string) => s.toLowerCase().replace(/[\u0400-\u04ff]/g, c => CIR[c] ?? c).replace(/đ/g, 'dj').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** Kostur reči po izgovoru: „džek danijels“ i „Jack Daniel's“ daju isto. */
const zvuk = (s: string) => nema(s).replace(/['’]/g, '').split(/[^a-z0-9]+/).map(w => w.replace(/dz/g, 'J').replace(/^j/, 'J').replace(/sch|sh/g, 's').replace(/ph/g, 'f').replace(/qu/g, 'kv').replace(/ck|c|q/g, 'k').replace(/w/g, 'v').replace(/x/g, 'ks').replace(/[aeiouyj]/g, '').replace(/(.)\1+/g, '$1')).filter(Boolean).join(' ');

export interface Trazeno { name: string; code: string; barcode: string | null }
export function nadji<T extends Trazeno>(l: T[], q: string): T[] {
  const w = nema(q).replace(/[.!?]+$/, '').split(/\s+/).filter(Boolean);
  if (!w.length) return l;
  const r = l.filter(a => { const t = nema(`${a.name} ${a.code} ${a.barcode ?? ''}`); return w.every(x => t.includes(x)); });
  if (r.length) return r;
  const z = zvuk(q);
  return z.replace(/ /g, '').length < 2 ? [] : l.filter(a => { const t = ' ' + zvuk(a.name); return z.split(' ').every(x => t.includes(' ' + x)); });
}
/** UPC-A je EAN-13 bez vodeće nule, pa se porede oba oblika. */
export const poBarkodu = <T extends Trazeno>(l: T[], c: string) => { const n = (s: string) => s.replace(/^0+(?=\d{11,})/, ''); return l.find(a => a.barcode && n(a.barcode) === n(c)); };
