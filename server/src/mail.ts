import nodemailer from 'nodemailer';
import { config } from './config.js';
import { logError } from './core.js';

const t = config.smtp && nodemailer.createTransport({ host: config.smtp.host, port: config.smtp.port, secure: config.smtp.port === 465, auth: { user: config.smtp.user, pass: config.smtp.pass } });
export const mailOn = !!t;
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Vraća true samo kada je server za email prihvatio poruku. */
export async function sendMail(to: string, subject: string, text: string, link: string, button: string) {
  if (!t) return false;
  try {
    await t.sendMail({ from: config.smtp!.from, to, subject, text: `${text}\n\n${link}`, html: `<div style="font:16px/1.5 Arial,sans-serif;color:#210812"><p style="font-size:24px;font-weight:bold;color:#5a1033">Barelo</p><p>${esc(text)}</p><p><a href="${esc(link)}" style="display:inline-block;background:#5a1033;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">${esc(button)}</a></p></div>` });
    return true;
  } catch (e) { await logError('email', (e as Error).message); return false; }
}
