export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details: Record<string, string> = {}) { super(message); }
}
/** Server nije dostupan. Lokalni unosi ostaju sačuvani. */
export class Offline extends Error { constructor() { super('Nema interneta. Pokušaj ponovo kad se veza vrati.'); } }

let onNet: (ok: boolean) => void = () => { }, onLogout: () => void = () => { };
export const hooks = (n: typeof onNet, l: typeof onLogout) => { onNet = n; onLogout = l; };

export async function call<T = any>(method: string, path: string, body?: unknown, timeout = 20000): Promise<T> {
  const c = new AbortController(), t = setTimeout(() => c.abort(), timeout);
  let r: Response, text: string;
  try {
    r = await fetch('/api/v1' + path, { method, signal: c.signal, headers: { 'X-Popis': '1', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) });
    text = await r.text();
  } catch { onNet(false); throw new Offline(); } finally { clearTimeout(t); }
  let j: any;
  // Odgovor koji nije od aplikacije (npr. stranica za prijavu na WiFi) računa se kao da interneta nema.
  try { j = JSON.parse(text); } catch { onNet(false); throw new Offline(); }
  onNet(true);
  if (r.ok) return j;
  if (r.status === 401 && j.error?.code === 'UNAUTHENTICATED') onLogout();
  throw new ApiError(r.status, j.error?.code ?? 'SERVER', j.error?.message ?? 'Došlo je do greške. Pokušaj ponovo.', j.error?.details);
}
export const get = <T = any>(p: string) => call<T>('GET', p), post = <T = any>(p: string, b: unknown = {}) => call<T>('POST', p, b), put = <T = any>(p: string, b: unknown = {}) => call<T>('PUT', p, b), del = <T = any>(p: string, b: unknown = {}) => call<T>('DELETE', p, b);
