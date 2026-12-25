const env = process.env;
export const config = {
  db: env.DATABASE_URL || '',
  url: (env.APP_URL || 'http://localhost:3000').replace(/\/$/, ''),
  prod: env.NODE_ENV === 'production',
  port: env.PORT || '3000',
  smtp: env.SMTP_HOST ? { host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 465), user: env.SMTP_USER || '', pass: env.SMTP_PASS || '', from: env.MAIL_FROM || env.SMTP_USER || '' } : null
};
