import './stil.css';
import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Outlet as Izlaz, Route, Routes, useLocation } from 'react-router-dom';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { ApiError, get, hooks, post } from './api';
import { Cekaj, JaCtx, Poruke, type Ja } from './ui';
import { kvDel, kvGet, kvSet, pokreni, veza, zaustavi } from './rad';
import { Lozinka, Potvrda, Prijava, PrvaLista, Zaborav } from './ulaz';
import { Istorija, Kolicina, Lokacija, MojUnos, Pocetna, Sinhronizacija, Skener } from './popisivanje';
import { NoviPopis, Popis, Popisi, Pregled, Stampa } from './popisi';
import { Artikli, ArtikalStr, Grupe, Jedinice, Liste, ListaStr, Raspored, Uvoz } from './katalog';
import { Firma, Jos, Korisnici, Korisnik, Lokali, LokalStr, Nalog, Obavestenja, ORasporedu, Pozovi, PromenaLozinke, Utisak } from './firma';
import { AFirma, Analitika, APregled, Dnevnik, Firme, NovaFirma, Podesavanja, Utisci } from './admin';

const RAD = [['/rad/:c/:l', <Lokacija />], ['/rad/:c/:l/skeniranje', <Skener />], ['/rad/:c/:l/artikal/:a', <Kolicina />], ['/sinhronizacija', <Sinhronizacija />], ['/utisak', <Utisak />]] as const;
const VODI = [['/', <Pregled />], ['/popisi', <Popisi />], ['/popisi/nov', <NoviPopis />], ['/popisi/:id', <Popis />], ['/popisi/:id/stampa', <Stampa />], ['/artikli', <Artikli />], ['/artikli/nov', <ArtikalStr />], ['/artikli/:id', <ArtikalStr />], ['/grupe', <Grupe />], ['/jedinice', <Jedinice />], ['/uvoz', <Uvoz />], ['/liste', <Liste />], ['/liste/:id', <ListaStr />], ['/lokali', <Lokali />], ['/lokali/:id', <LokalStr />], ['/korisnici', <Korisnici />], ['/korisnici/pozovi', <Pozovi />], ['/korisnici/:id', <Korisnik />], ['/obavestenja', <Obavestenja />], ['/jos', <Jos />]] as const;
const PUT = {
  WAITER: [['/', <Pocetna />], ['/istorija', <Istorija />], ['/istorija/:id', <MojUnos />], ...RAD], MANAGER: [...VODI, ...RAD], OWNER: [...VODI, ['/firma', <Firma />], ['/raspored', <Raspored />], ['/o-rasporedu', <ORasporedu />], ...RAD],
  SUPER_ADMIN: [['/', <APregled />], ['/firme', <Firme />], ['/firme/nova', <NovaFirma />], ['/firme/:id', <AFirma />], ['/analitika', <Analitika />], ['/utisci', <Utisci />], ['/dnevnik', <Dnevnik />], ['/podesavanja', <Podesavanja />], ['/jos', <Jos />]]
} as const;

function Aplikacija() {
  const [ja, setJa] = useState<Ja | null | undefined>(undefined), [err, setErr] = useState(''), { pathname } = useLocation();
  const izadji = useCallback(() => { zaustavi(); setJa(null); void kvDel('ja').catch(() => { }); }, []);
  const osveziJa = useCallback(async () => {
    const x = await get<Ja>('/auth/me');
    if (x.role !== 'SUPER_ADMIN') void pokreni(x.id); else zaustavi();
    setJa(x); setErr(''); void kvSet('ja', x).catch(() => { });
  }, []);
  const ucitaj = useCallback(async () => {
    try { await osveziJa(); } catch (e) {
      if (e instanceof ApiError && e.status === 401) return;
      // Bez interneta se nastavlja sa poslednjim prijavljenim korisnikom.
      const x = await kvGet<Ja>('ja').catch(() => undefined);
      if (x) { if (x.role !== 'SUPER_ADMIN') void pokreni(x.id); setJa(x); } else setErr((e as Error).message);
    }
  }, [osveziJa]);
  useEffect(() => { hooks(veza, izadji); void ucitaj(); }, [ucitaj, izadji]);
  useEffect(() => { document.querySelector('.body')?.scrollTo(0, 0); if (ja && !pathname.startsWith('/rad')) void osveziJa().catch(() => { }); }, [pathname]);
  const odjavi = async () => { await post('/auth/logout'); izadji(); };
  return <Routes>
    <Route path="/poziv/:token" element={<Lozinka vrsta="INVITE" key="p" />} /><Route path="/nova-lozinka/:token" element={<Lozinka vrsta="RESET" key="n" />} /><Route path="/potvrda/:token" element={<Potvrda />} />
    {ja === undefined ? <Route path="*" element={<Cekaj err={err} load={ucitaj} />} /> : !ja ? <><Route path="/zaboravljena-lozinka" element={<Zaborav />} /><Route path="*" element={<Prijava usao={osveziJa} />} /></>
      : ja.role === 'OWNER' && !ja.company.onboarded ? <Route path="*" element={<PrvaLista gotovo={osveziJa} />} />
        : <Route element={<JaCtx.Provider value={{ ja, osveziJa, odjavi }}><Izlaz /></JaCtx.Provider>}>{PUT[ja.role].map(([p, e]) => <Route key={p} path={p} element={e} />)}<Route path="/nalog" element={<Nalog />} /><Route path="/lozinka" element={<PromenaLozinke />} /><Route path="*" element={<Navigate to="/" replace />} /></Route>}
  </Routes>;
}
function NovaVerzija() {
  const { needRefresh: [ima], updateServiceWorker } = useRegisterSW({ onRegisteredSW(_u, r) { if (r) setInterval(() => void r.update().catch(() => { }), 36e5); } });
  return ima ? <button className="off" style={{ position: 'fixed', inset: 'auto 0 0', zIndex: 7, justifyContent: 'center', minHeight: 48 }} onClick={() => updateServiceWorker(true)}>Dostupna je nova verzija. Dodirni da osvežiš.</button> : null;
}
try { const t = localStorage.getItem('tema'); if (t) document.documentElement.dataset.theme = t; } catch { /* podrazumevana tema */ }
createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter><Aplikacija /></BrowserRouter><Poruke /><NovaVerzija /></StrictMode>);
