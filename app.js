// Ulazna tačka za cPanel „Setup Node.js App“. Passenger učitava ovaj fajl preko require(), zato je uvoz dinamičan.
import('./dist/server/index.js').catch(e => { console.error(e); process.exit(1); });
