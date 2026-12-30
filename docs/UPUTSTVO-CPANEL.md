# Postavljanje aplikacije Barelo na cPanel

Potrebno je oko 20 minuta. Nazivi dugmadi mogu malo da se razlikuju kod različitih hosting firmi.

## Pre početka
- Domen ili poddomen za aplikaciju, na primer `barelo.tvojdomen.rs`.
- **SSL mora da radi** (adresa počinje sa `https://`). U cPanelu otvori **SSL/TLS Status** i pokreni **Run AutoSSL**. Bez toga ne rade kamera, prijava i instalacija na telefon.
- Fajl `barelo-1.1.0.zip`.

## 1. Baza
1. Otvori **PostgreSQL Databases**.
2. Napravi bazu, na primer `barelo`.
3. Napravi korisnika sa jakom lozinkom i sačuvaj je.
4. U delu **Add User To Database** dodaj korisnika na bazu.
5. Zapiši puna imena. cPanel im obično dodaje tvoj prefiks, na primer `nalog_barelo`.

## 2. Fajlovi
1. Otvori **File Manager** i u početnom folderu (ne u `public_html`) napravi folder `barelo`.
2. Ubaci zip u taj folder i izaberi **Extract**.
3. Proveri da su `app.js` i `package.json` direktno u folderu `barelo`.

## 3. Aplikacija
Otvori **Setup Node.js App**, pa **Create Application**:

| Polje | Vrednost |
|---|---|
| Node.js version | 22 (ili 24; najmanje 20) |
| Application mode | Production |
| Application root | `barelo` |
| Application URL | tvoj domen ili poddomen |
| Application startup file | `app.js` |

U delu **Environment variables** dodaj:

| Naziv | Vrednost |
|---|---|
| `DB_NAME` | puno ime baze |
| `DB_USER` | puno ime korisnika baze |
| `DB_PASSWORD` | lozinka korisnika baze |
| `APP_URL` | puna adresa, na primer `https://barelo.tvojdomen.rs` |
| `NODE_ENV` | `production` |
| `ADMIN_EMAIL` | tvoj email, za super admin nalog |
| `ADMIN_PASSWORD` | lozinka za prvi ulazak |

Zatim **Create**, pa **Run NPM Install** (traje minut ili dva), pa **Restart**.
Tabele u bazi se prave same pri prvom pokretanju.

## 4. Prvi ulazak
1. Otvori svoju adresu i prijavi se kao super admin.
2. U **Nalog → Promeni lozinku** stavi novu lozinku.
3. U cPanelu obriši `ADMIN_PASSWORD` iz promenljivih i klikni **Restart**.
4. U aplikaciji izaberi **Firme → Nova firma** i pošalji vlasniku link.

## Nova verzija
Ako je aplikacija već postavljena pod imenom POPIS, folder, bazu i adresu ne moraš da menjaš.
1. Napravi kopiju baze (vidi ispod).
2. U folderu `barelo` obriši folder `dist`, ubaci nov zip i izaberi **Extract** preko postojećih fajlova.
3. **Setup Node.js App → Run NPM Install → Restart**.
Unosi koji čekaju na telefonima ostaju sačuvani.

## Kopija baze
Pre svake nove verzije i bar jednom dnevno. U cPanelu koristi **Backup**, ili u **Cron Jobs** dodaj (sa svojim podacima):

```
PGPASSWORD='lozinka' pg_dump -h localhost -U nalog_barelo nalog_barelo | gzip > ~/barelo-kopija-$(date +\%u).sql.gz
```
Tako uvek imaš kopije za poslednjih 7 dana. Povremeno jednu preuzmi na računar.

## Email, kasnije
Dok nema email servisa, pozivi i nove lozinke idu linkom koji kopiraš. Kada ga izabereš, dodaj promenljive `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` i `MAIL_FROM`, pa **Restart**. Novi korisnici tada potvrđuju i email.

## Ako nešto ne radi
- `tvoja-adresa/api/v1/health` treba da prikaže `{"ok":true}`.
- Poruka o grešci je u `stderr.log` u folderu `barelo`, ili u **Metrics → Errors**.
- „Nedostaju podaci za bazu“ ili „password authentication failed“: proveri `DB_NAME`, `DB_USER` i `DB_PASSWORD` sa prefiksom.
- „permission denied for schema public“: korisnik nema prava na bazu. Ponovi korak 1.4, a ako ne pomogne, traži od podrške hostinga da korisniku da `CREATE` pravo na šemu `public`.
- „APP_URL u produkciji mora da počinje sa https://“: ispravi `APP_URL`.
- Prijava uspe, pa te odmah vrati na prijavu: otvori aplikaciju preko iste adrese koja piše u `APP_URL`.
