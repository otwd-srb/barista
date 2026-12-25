import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AppError, auth, csrf, logError, notFound } from './core.js';
import { authRouter } from './auth.js';
import { companyRouter } from './company.js';
import { countsRouter } from './counts.js';
import { adminRouter } from './admin.js';
import { config } from './config.js';
import { pool } from './db.js';

export function createApp() {
  const app = express(), https = config.url.startsWith('https');
  app.set('trust proxy', 1);
  app.use(helmet({
    contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:', 'blob:'], mediaSrc: ["'self'", 'blob:'], connectSrc: ["'self'"], workerSrc: ["'self'"], objectSrc: ["'none'"], baseUri: ["'none'"], formAction: ["'self'"], frameAncestors: ["'none'"] } },
    strictTransportSecurity: https ? { maxAge: 15552000, includeSubDomains: false } : false, referrerPolicy: { policy: 'no-referrer' }
  }));
  app.use((_q, res, next) => { res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()'); next(); });

  const api = express.Router();
  api.use((_q, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  api.get('/health', async (_q, res) => { await pool.query('SELECT 1'); res.json({ ok: true }); });
  api.use(csrf, express.json({ limit: '6mb' }));
  api.use('/auth', authRouter);
  api.use(auth, companyRouter, countsRouter, adminRouter);
  api.use(() => { throw notFound(); });
  app.use('/api/v1', api);

  const web = ['../web/', '../../dist/web/'].map(p => fileURLToPath(new URL(p, import.meta.url))).find(p => existsSync(p + 'index.html'));
  if (web) {
    app.use(express.static(web, { index: false, setHeaders: (res, p) => res.setHeader('Cache-Control', p.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache') }));
    app.get(/.*/, (req, res) => { if (/\.\w+$/.test(req.path)) return void res.status(404).end(); res.setHeader('Cache-Control', 'no-cache'); res.sendFile(web + 'index.html'); });
  }
  app.use((e: any, req: Request, res: Response, _next: NextFunction) => {
    if (e.type === 'entity.too.large') e = new AppError(413, 'TOO_LARGE', 'Fajl je prevelik.');
    else if (e.type === 'entity.parse.failed') e = new AppError(400, 'BAD_JSON', 'Zahtev nije ispravan.');
    if (e instanceof AppError) return void res.status(e.status).json({ error: { code: e.code, message: e.message, details: e.details } });
    console.error(req.method, req.path, e);
    void logError(`${req.method} ${req.path.replace(/[A-Za-z0-9_-]{40,}/g, '…')}`, String(e?.message ?? e));
    res.status(500).json({ error: { code: 'SERVER', message: 'Došlo je do greške. Pokušaj ponovo.' } });
  });
  return app;
}
