# Barelo

Aplikacija za popis pića u ugostiteljstvu: Kompanija → Lokal → Lokacija → Artikal. Radi na telefonu i računaru, a popisivanje i bez interneta.

- `server/`: Express 5 + TypeScript, PostgreSQL (`server/migrations`), testovi u `server/test`
- `web/`: React 19 + Vite PWA; `web/src/rad.ts` je rad bez interneta i sinhronizacija
- `docs/UPUTSTVO-CPANEL.md`: postavljanje na hosting

## Razvoj
```
npm install
cp .env.example .env      # podaci za lokalni PostgreSQL
npm run dev               # server, port 3000
npm run dev:web           # web, port 5173
npm run typecheck
npm test                  # traži praznu bazu, TEST_DATABASE_URL čije ime se završava na _test; testovi je brišu
npm run paket             # release/barelo-<verzija>.zip za cPanel
```
