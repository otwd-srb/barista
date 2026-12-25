const env = process.env;
// Na cPanel-u je lakše uneti delove nego celu adresu baze, jer lozinka tada ne mora da se kodira.
const delovi = env.DB_NAME ? `postgres://${encodeURIComponent(env.DB_USER || '')}:${encodeURIComponent(env.DB_PASSWORD || '')}@${env.DB_HOST || 'localhost'}:${env.DB_PORT || 5432}/${encodeURIComponent(env.DB_NAME)}` : '';
export const config = {
  db: env.DATABASE_URL || delovi,
  url: (env.APP_URL || 'http://localhost:3000').replace(/\/$/, ''),
  prod: env.NODE_ENV === 'production',
  port: env.PORT || '3000',
  smtp: env.SMTP_HOST ? { host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 465), user: env.SMTP_USER || '', pass: env.SMTP_PASS || '', from: env.MAIL_FROM || env.SMTP_USER || '' } : null
};
