import { z } from 'zod';
import type { Db } from './db.js';
import { config } from './config.js';
import { secret, sha, uid } from './core.js';
import { sendMail } from './mail.js';

const DAYS = { INVITE: 7, VERIFY: 2, RESET: 1 / 12 };
const PATHS = { INVITE: 'poziv', VERIFY: 'potvrda', RESET: 'nova-lozinka' };
export type Kind = keyof typeof DAYS;

/** Pravi jednokratni link. Raniji linkovi iste vrste prestaju da važe. */
export async function makeLink(db: Db, userId: string, kind: Kind) {
  const t = secret();
  await db.query('UPDATE tokens SET used_at = now() WHERE user_id = $1 AND kind = $2 AND used_at IS NULL', [userId, kind]);
  await db.query('INSERT INTO tokens (id, user_id, kind, token_hash, expires_at) VALUES ($1,$2,$3,$4,$5)', [uid(), userId, kind, sha(t), new Date(Date.now() + DAYS[kind] * 864e5)]);
  return `${config.url}/${PATHS[kind]}/${t}`;
}
const MAIL = {
  INVITE: ['Poziv u aplikaciju Barelo', 'Pozvan si da koristiš Barelo. Link važi 7 dana.', 'Prihvati poziv'],
  VERIFY: ['Potvrdi email za Barelo', 'Klikni na dugme da potvrdiš email adresu.', 'Potvrdi email'],
  RESET: ['Nova lozinka za Barelo', 'Klikni na dugme da napraviš novu lozinku. Link važi 2 sata.', 'Napravi lozinku']
};
export const mailLink = (to: string, kind: Kind, link: string) => sendMail(to, MAIL[kind][0], MAIL[kind][1], link, MAIL[kind][2]);

export const email = z.string({ error: 'Unesi email.' }).trim().toLowerCase().pipe(z.email('Unesi ispravan email.')).pipe(z.string().max(200));
