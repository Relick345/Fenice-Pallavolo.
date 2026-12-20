#!/usr/bin/env node
/* Notifiche push di Fenice Roma Pallavolo — parte server, zero dipendenze npm.
 *
 *   node notifiche.mjs                    run completo: legge, confronta, invia, scrive
 *   node notifiche.mjs --dry-run          nessun invio e nessuna scrittura: stampa e basta
 *   node notifiche.mjs --generate-vapid   stampa una coppia VAPID da mettere nei secret
 *
 * Secret / variabili d'ambiente
 *   FIREBASE_SA_JSON     JSON dell'account di servizio Firebase (necessario per scrivere)
 *   VAPID_PUBLIC_KEY     chiave pubblica VAPID (base64url dei 65 byte raw, oppure PEM)
 *   VAPID_PRIVATE_KEY    chiave privata VAPID  (base64url dei 32 byte raw, oppure PEM PKCS#8)
 *   VAPID_SUBJECT        default mailto:riccardonicchi27@gmail.com
 *   FIREBASE_PROJECT_ID  default calendario-fenice
 *   SOLO_CALENDARIO=1    invia solo l'avviso "nuovo calendario" (trigger push)
 *   TEST_SUB_ONLY=1      invia solo alla subscription di pushCoda.soloPer / TEST_ENDPOINT_HASH
 *   TEST_TEXT            testo del messaggio di prova
 *   CALENDARIO_TESTO     testo dell'avviso "nuovo calendario" (default quello standard)
 *   MAX_SEND=400 · MAX_PER_SUB=6 · TTL=86400
 *
 * Lettura Firestore: con il token Admin si legge in bypass regole; senza token si usa la lettura
 * pubblica (partite e config/vista hanno allow read: if true), che basta al solo --dry-run.
 */

import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';

const leggiFile = p => readFileSync(p, 'utf8');

/* ─────────────────────────── 0. configurazione ─────────────────────────── */

const ARGS = process.argv.slice(2);
const DRY = ARGS.includes('--dry-run');
const env = process.env;
// aiuti per provare lo script senza secret e senza scrivere niente:
//   --snapshot-file <json>   snapshot precedente letto da file invece di pushStato/calcio
//   --subs-file <json>       subscription lette da file invece di pushSubs
//   --dump-snapshot <json>   scrive su file lo snapshot che sta per essere mandato in Firestore
//   --now <ISO>              finge che sia quell'ora (per finestre promemoria e fascia di silenzio)
const scava = nome => { const i = ARGS.indexOf(nome); return i >= 0 && ARGS[i + 1] ? ARGS[i + 1] : ''; };
const FILE_SNAPSHOT = scava('--snapshot-file'), FILE_SUBS = scava('--subs-file');
const FILE_DUMP = scava('--dump-snapshot'), ADESSO_FINTO = scava('--now');

const PROGETTO = env.FIREBASE_PROJECT_ID || 'calendario-fenice';
const FS_BASE = `https://firestore.googleapis.com/v1/projects/${PROGETTO}/databases/(default)/documents`;
const FIPAV_API = 'https://data.fipavonline.it/api/v2';
const COL_SUBS = 'pushSubs', COL_PARTITE = 'partite', COL_CODA = 'pushCoda', COL_PROVA = 'pushProva', COL_STORIA = 'pushStoria';
const DOC_STATO = 'pushStato/calcio', DOC_VISTA = 'config/vista';

const SUBJECT = env.VAPID_SUBJECT || 'mailto:riccardonicchi27@gmail.com';
const TTL = +env.TTL || 86400;
const MAX_SEND = +env.MAX_SEND || 400;
const MAX_PER_SUB = +env.MAX_PER_SUB || 6;
// Canale email (opzionale): lo script Google mail-google.gs spedisce da Gmail. Senza MAIL_URL/MAIL_TOKEN e' spento.
const MAIL_URL = String(env.MAIL_URL || '').trim(), MAIL_TOKEN = String(env.MAIL_TOKEN || '').trim();
const SITO = String(env.SITO_URL || '').trim() || 'https://relick345.github.io/Fenice-Pallavolo./';
const SENTINELLA_POSTA = '@posta';   // dentro pref.senza: cosi' le regole Firebase di pushSubs restano quelle gia' pubblicate
const MAX_POSTA_PER_SUB = 4;
const GIORNI_VISTO = 45, VISTO_MAX = 120;
const SILENZIO_INIZIO = 22 * 60 + 30, SILENZIO_FINE = 7 * 60 + 30;   // 22:30 -> 07:30
const SILENZIO_ATTIVO = env.SILENZIO !== '0';   // il workflow passa SILENZIO=0 durante i test; senza, la fascia notturna e' attiva
const SOLO_CAL = env.SOLO_CALENDARIO === '1';
const PROVA = env.TEST_SUB_ONLY === '1';
const PRIORITA = { admin: 0, spostata: 1, risultato: 2, promemoria: 3, calendario: 4 };

// fallback: solo se config/vista non contiene fipavCollegamenti
const FIPAV_DEFAULTS = [
  { cat: 'Under 15', gid: '64316', label: 'Under 15' },
  { cat: '2Div', gid: '64604', label: '2ª Divisione' },
  { cat: 'Under 14', gid: '64314', label: 'Under 14' },
  { cat: 'Serie D Regionale M', gid: '63671', label: 'Serie D' }
];

/* ─────────────────────────── 1. utilità ─────────────────────────── */

const b64u = b => Buffer.from(Buffer.isBuffer(b) ? b : (typeof b === 'string' ? b : JSON.stringify(b))).toString('base64url');
const S = v => (v == null ? '' : typeof v === 'string' ? v : String(v));
const N = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const pad = n => String(n).padStart(2, '0');
const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);
const riga = s => console.log(s);
const sha256hex = s => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
/** id documento di pushSubs: 40 caratteri esadecimali di SHA-256(endpoint). Stesso calcolo lato app. */
export const hashEndpoint = e => sha256hex(S(e)).slice(0, 40);

const PARTI = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Rome', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
});
const PARTI_GIORNO = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', weekday: 'short' });
function partiRoma(instant) {
  const p = PARTI.formatToParts(new Date(instant)).reduce((o, x) => (o[x.type] = x.value, o), {});
  p.weekday = PARTI_GIORNO.format(new Date(instant)).replace('.', '').toLowerCase();
  return p;
}
function oraRoma(instant = Date.now()) {
  const p = partiRoma(instant), hh = +p.hour % 24, mm = +p.minute;
  return {
    hh, mm, minuti: hh * 60 + mm, epoch: Math.floor(instant / 1000),
    giorno: `${p.day}/${p.month}/${p.year}`,                        // gg/mm/aaaa, come il campo Giorno
    breve: `${p.weekday.toLowerCase()} ${+p.day}/${+p.month}`,      // "sab 14/12"
    orario: `${pad(hh)}:${pad(mm)}`, settimana: p.weekday.toLowerCase()
  };
}
/** gg/mm/aaaa + h[:mm] in ora di Roma -> epoch secondi, null se il formato non è riconoscibile */
export function epochDaGiornoOra(giorno, ora) {
  const g = S(giorno).trim();
  if (!/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(g)) return null;
  const [gg, me, aa] = g.split('/').map(Number);
  const t = S(ora).trim().replace('.', ':').split(':').map(Number);
  const hh = Number.isFinite(t[0]) ? t[0] : 0, mi = t.length > 1 && Number.isFinite(t[1]) ? t[1] : 0;
  if (hh > 23 || mi > 59 || me < 1 || me > 12 || gg < 1 || gg > 31) return null;
  const tentativo = Date.UTC(aa, me - 1, gg, hh, mi);
  const p = partiRoma(tentativo);
  const scarto = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute) - tentativo;
  return Math.round((tentativo - scarto) / 1000);
}
/** FIPAV scrive i nomi in MAIUSCOLO: la notifica vuole una forma leggibile */
const PICCOLE = new Set(['di', 'd', 'de', 'del', 'della', 'dei', 'degli', 'e', 'ed', 'a', 'ad', 'al', 'alla', 'da', 'in', 'su', 'con', 'per']);
export function nomeLeggibile(t) {
  const s = S(t).replace(/\s+/g, ' ').trim();
  if (!s || s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/(^|[\s(/.\-])([a-zàèéìòùç']+)/g, (_, sep, w) => {
    if (PICCOLE.has(w) && sep && sep !== '.' && sep !== '-') return sep + w;
    if (/^(snc|xls|px|km)$/.test(w) && sep) return sep + w;
    return sep + w.charAt(0).toUpperCase() + w.slice(1);
  }).replace(/\b(u1\d|u2\d|vbc|ssd|asd|usd|bcc|uisp|aics|csi|pgs|fipav|pvg|ing)\b/gi, m => m.toUpperCase());
}

/* ─────────────────────────── 2. token OAuth Firebase Admin ─────────────────────────── */

export async function mintToken(saJson) {
  let sa;
  try { sa = JSON.parse(String(saJson || env.FIREBASE_SA_JSON || '').trim()); }
  catch (e) { throw new Error('FIREBASE_SA_JSON non è JSON valido: ' + e.message); }
  if (!sa.private_key || !sa.client_email) throw new Error('FIREBASE_SA_JSON deve contenere private_key e client_email');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = [b64u({ alg: 'RS256', typ: 'JWT' }),
    b64u({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })].join('.');
  const assertion = unsigned + '.' + b64u(crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key.replace(/\\n/g, '\n')));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error('token OAuth rifiutato ' + r.status + ': ' + JSON.stringify(j).slice(0, 240));
  return j.access_token;
}

/* ─────────────────────────── 3. Firestore REST ─────────────────────────── */

let token = null;

function daFs(v) {
  if (!v || typeof v !== 'object') return v;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) { const t = Date.parse(v.timestampValue); return Number.isNaN(t) ? v.timestampValue : Math.round(t / 1000); }
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(daFs);
  if ('mapValue' in v) return campiFs(v.mapValue.fields);
  if ('referenceValue' in v) return v.referenceValue;
  if ('geoPointValue' in v) return v.geoPointValue;
  return null;
}
export const campiFs = f => Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, daFs(v)]));
export function aFs(v) {
  if (v === null || v === undefined) return { nullValue: true };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(aFs) } };
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, aFs(x)])) } };
  return { stringValue: String(v) };
}
async function fsChiama(path, init = {}) {
  const headers = Object.assign({}, init.headers);
  if (token) headers.Authorization = 'Bearer ' + token;
  return fetch(FS_BASE + '/' + path, Object.assign({}, init, { headers, signal: AbortSignal.timeout(25000) }));
}
export async function fsDoc(path) {
  const r = await fsChiama(path);
  if (r.status === 404) return null;
  const j = await r.json().catch(() => null);
  if (r.status === 403) return null;      // collezione inesistente o regole in lettura: per noi è "documento assente"
  if (!r.ok) throw new Error(`GET ${path} -> ${r.status} ${JSON.stringify(j).slice(0, 200)}`);
  return j && j.fields ? { id: path.split('/').pop(), data: campiFs(j.fields) } : null;
}
export async function fsColl(coll) {
  const r = await fsChiama(`${coll}?pageSize=10000`);
  if (r.status === 404 || r.status === 403) return [];        // collezione inesistente o illeggibile = vuota
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`GET ${coll} -> ${r.status} ${JSON.stringify(j).slice(0, 200)}`);
  return ((j && j.documents) || []).map(d => ({ id: d.name.split('/').pop(), data: campiFs(d.fields) }));
}
async function fsScrivi(path, campi, maschera) {
  const q = maschera ? '?' + maschera.map(f => 'updateMask.fieldPaths=' + f).join('&') : '';
  const r = await fsChiama(path + q, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(campi).map(([k, v]) => [k, aFs(v)])) })
  });
  if (!r.ok) throw new Error(`PATCH ${path} -> ${r.status} ${(await r.text()).slice(0, 200)}`);
}
async function fsElimina(path) {
  const r = await fsChiama(path, { method: 'DELETE' });
  if (!r.ok && r.status !== 404) throw new Error(`DELETE ${path} -> ${r.status}`);
}

/* ─────────────────────────── 4. calendario: FIPAV + correzioni ─────────────────────────── */

function giraIdFipav(url) {
  try {
    const u = new URL(S(url));
    const m = u.pathname.match(/^\/gironi\/(\d{1,12})(?:\/(?:classifica|calendario|risultati))?\/?$/);
    if (u.protocol !== 'https:' || !['public.fipavonline.it', 'app.fipavonline.it'].includes(u.hostname) || u.port || u.username || u.password || !m) return null;
    return m[1];
  } catch (e) { return null; }
}
/** come fipavConfigValida(): chiave "table:results" se i due link puntano a gironi diversi */
export function linkDaConfig(x) {
  const cat = S(x && x.cat).trim();
  if (!cat || cat.length > 100) return null;
  const t = giraIdFipav(x.classifica), r = giraIdFipav(x.risultati);
  if (!t && !r) return null;
  const tableGid = t || r, resultsGid = r || t;
  return { cat, label: S(x.label).trim() || cat, tableGid, resultsGid, key: tableGid === resultsGid ? tableGid : tableGid + ':' + resultsGid };
}
async function jsonFipav(url, tentativi = 2) {
  let err;
  for (let i = 0; i < tentativi; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'fenice-notifiche/1.0' }, signal: AbortSignal.timeout(25000) });
      if (!r.ok) { err = new Error('HTTP ' + r.status); continue; }
      return await r.json();
    } catch (e) { err = e; }
  }
  throw err || new Error('fetch fallita');
}
/** come fipavNormalizza(): restano solo le gare con FENICE in uno dei due campi squadra */
function normalizzaGirone(link, rawT, rawC) {
  const td = (Array.isArray(rawT) ? rawT[0] : rawT || {})?.data;
  const cd = (Array.isArray(rawC) ? rawC[0] : rawC || {})?.data;
  const matches = ((cd && cd.matches) || [])
    .filter(m => m && m.team1 && m.team2 && (/FENICE/i.test(S(m.team1.title)) || /FENICE/i.test(S(m.team2.title))))
    .map(m => ({
      id: m.id, ng: S(m.ng == null ? '' : m.ng), ts: +(m.ts_gara || 0), played: !!m.played,
      t1: S(m.team1.title), t2: S(m.team2.title), s1: m['team1-setwin'], s2: m['team2-setwin'], pa: m.pt_a || [], pb: m.pt_b || []
    }));
  return { key: link.key, cat: link.cat, label: link.label, titolo: S(td && td.title), matches };
}
/** giocata: lo dice FIPAV, o c'è un risultato scritto a mano dall'admin */
const garaFinita = p => !!p.played || !!p.risultatoOv;

/**
 * Ricostruisce ciò che l'app mostra: costruisciCalendario() + applicaFipav().
 * Ogni partita ha id = "{chiaveGirone}-{ng}", come rigaPartita().
 */
export async function costruisciCalendario(vista, correzioni, stato, scarica = true) {
  let collegamenti = Array.isArray(vista.fipavCollegamenti) && vista.fipavCollegamenti.length
    ? vista.fipavCollegamenti.map(linkDaConfig).filter(Boolean) : [];
  stato.sorgente = collegamenti.length ? DOC_VISTA + '.fipavCollegamenti' : 'FIPAV_DEFAULTS (fallback)';
  if (!collegamenti.length) {
    collegamenti = FIPAV_DEFAULTS.map(g => linkDaConfig({
      cat: g.cat, label: g.label,
      classifica: 'https://public.fipavonline.it/gironi/' + g.gid + '/classifica',
      risultati: 'https://public.fipavonline.it/gironi/' + g.gid
    })).filter(Boolean);
  }
  stato.collegamenti = collegamenti;

  const gironi = new Map();
  for (const link of collegamenti) {
    if (gironi.has(link.key)) continue;
    let t = null, c = null;
    if (scarica) {
      try { t = await jsonFipav(`${FIPAV_API}/tables/${link.tableGid}`); } catch (e) { stato.errori.push(`tables/${link.tableGid} (${link.cat}): ${e.message}`); }
      try { c = await jsonFipav(`${FIPAV_API}/calendar/0/${link.resultsGid}`); } catch (e) { stato.errori.push(`calendar/0/${link.resultsGid} (${link.cat}): ${e.message}`); }
    }
    const girone = normalizzaGirone(link, t, c);
    gironi.set(link.key, girone);
    stato.gironi.push({ key: link.key, cat: link.cat, label: link.label, gare: girone.matches.length, tabella: !!t, calendario: !!c });
  }

  const liste = [], giaViste = new Set();
  for (const girone of gironi.values()) {
    for (const m of girone.matches) {
      const id = girone.key + '-' + S(m.ng).trim();
      const ov = correzioni[id] || {};
      if (ov.ignorata) { stato.ignorati.push(id); continue; }          // index.html ~3088
      giaViste.add(id);
      const casa = /FENICE/i.test(m.t1);
      const fo = m.ts ? oraRoma(m.ts * 1000) : null;
      liste.push({
        id, girone: girone.key, manuale: false, campionato: S(ov.Campionato).trim() || girone.cat, ng: S(m.ng).trim(),
        giorno: S(ov.Giorno).trim() || (fo ? fo.giorno : ''),
        ora: S(ov.Ora).trim() || (fo ? fo.orario : ''),
        tsFipav: +m.ts || 0,
        luogo: S(ov.Luogo).trim() || (casa ? 'In casa' : 'Fuori casa'),
        avversario: S(ov.Avversario).trim() || (casa ? m.t2 : m.t1),
        t1: m.t1, t2: m.t2, casa, played: !!m.played, s1: N(m.s1), s2: N(m.s2),
        risultatoOv: S(ov.Risultato).trim(), via: S(ov.Via).trim(), setsOv: ov.sets || null
      });
    }
  }
  // partite che esistono solo in Firestore: documento scritto dall'app con manuale:true (~3093)
  for (const [id, ov] of Object.entries(correzioni)) {
    if (ov.ignorata || giaViste.has(id) || ov.manuale !== true || !S(ov.Avversario).trim()) continue;
    const fuori = S(ov.Luogo).trim() === 'Fuori casa', avv = S(ov.Avversario).trim();
    const girone = [...gironi.values()].find(g => g.cat === S(ov.Campionato).trim());
    liste.push({
      id, girone: girone ? girone.key : S(id).split('-')[0], manuale: true, campionato: S(ov.Campionato).trim(),
      ng: S(ov.Gara).trim(), giorno: S(ov.Giorno).trim(), ora: S(ov.Ora).trim(), tsFipav: 0,
      luogo: S(ov.Luogo).trim() || 'In casa', avversario: avv,
      t1: fuori ? avv : 'Fenice Roma Pallavolo', t2: fuori ? 'Fenice Roma Pallavolo' : avv, casa: !fuori,
      played: false, s1: 0, s2: 0, risultatoOv: S(ov.Risultato).trim(), via: S(ov.Via).trim(), setsOv: ov.sets || null
    });
  }

  for (const p of liste) {
    const ep = epochDaGiornoOra(p.giorno, p.ora);
    p.ts = ep != null ? ep : p.tsFipav;                  // la data effettiva è quella che l'utente legge
    if (!p.risultatoOv && p.setsOv && Array.isArray(p.setsOv.fp) && Array.isArray(p.setsOv.op) && p.setsOv.fp.length) {
      p.s1 = p.setsOv.fp.filter((x, i) => +x > +p.setsOv.op[i]).length;
      p.s2 = p.setsOv.op.filter((x, i) => +x > +p.setsOv.fp[i]).length;
    }
    if (p.manuale && p.risultatoOv) {
      const m = p.risultatoOv.match(/(\d+)\D+(\d+)/);
      if (m) { p.s1 = +m[1]; p.s2 = +m[2]; }
    }
  }
  return liste;
}
/** risultato come lo mostra l'app (risDi): prima la correzione, poi i set FIPAV */
export function risTesto(p) {
  if (p.risultatoOv) return p.risultatoOv;
  if (!garaFinita(p)) return '';
  return p.casa ? p.s1 + '-' + p.s2 : p.s2 + '-' + p.s1;
}

/* ─────────────────────────── 5. confronto con lo snapshot ─────────────────────────── */

const voceSnapshot = p => ({ ts: p.ts, played: garaFinita(p), s1: p.s1, s2: p.s2, Giorno: p.giorno, Ora: p.ora, Campionato: p.campionato });

export function confronta(snapshot, calendario, adesso) {
  const vecchie = (snapshot && snapshot.gare) || {};
  const eventi = [], nuove = [], tolte = [];
  const idsAdesso = new Set(calendario.map(p => p.id));

  for (const p of calendario) {
    const v = vecchie[p.id], nuova = !v;
    if (nuova) nuove.push(p);
    else if ((+v.ts || 0) !== p.ts || S(v.Giorno) !== p.giorno || S(v.Ora) !== p.ora) {
      if (p.ts > adesso.epoch) eventi.push({ tipo: 'spostata', p, da: { Giorno: S(v.Giorno), Ora: S(v.Ora) } });
    }
    const finita = garaFinita(p);
    // novità anche una gara appena inserita che risulta già giocata, ma solo se recente
    if (finita && (!v || !v.played || (+v.s1 || 0) !== p.s1 || (+v.s2 || 0) !== p.s2) && adesso.epoch - (p.ts || adesso.epoch) < 30 * 86400) {
      eventi.push({ tipo: 'risultato', p });
    }
    const delta = p.ts - adesso.epoch;
    if (!finita && p.ts && delta >= 22 * 3600 && delta <= 26 * 3600) eventi.push({ tipo: 'promemoria', p });
  }
  for (const id of Object.keys(vecchie)) if (!idsAdesso.has(id)) tolte.push({ id, campionato: S(vecchie[id].Campionato), giorno: S(vecchie[id].Giorno), ora: S(vecchie[id].Ora) });

  if (nuove.length || tolte.length) {
    const impronta = sha256hex(nuove.map(p => p.id).concat(tolte.map(t => t.id)).sort().join(',')).slice(0, 12);
    eventi.push({ tipo: 'calendario', impronta, nuove, tolte, p: nuove[0] || { id: 'rimozione-' + (tolte[0] && tolte[0].id || '*'), campionato: S(tolte[0] && tolte[0].campionato), ts: adesso.epoch, casa: true, t1: '', t2: '' } });
  }
  const gare = {};
  for (const p of calendario) gare[p.id] = voceSnapshot(p);
  return { eventi, gare, nuove, tolte };
}

/* ─────────────────────────── 6. testi in italiano ─────────────────────────── */

function quandoBreve(p, adesso) {
  if (!p.ts) return p.giorno || '';
  const g = oraRoma(p.ts * 1000), delta = p.ts - adesso.epoch;
  if (delta > 0 && delta <= 26 * 3600) {
    if (g.giorno === adesso.giorno) return 'oggi';
    if (g.giorno === oraRoma(adesso.epoch * 1000 + 86400000).giorno) return 'domani';
  }
  return g.breve;
}
function squadreDi(p) {
  const a = nomeLeggibile(p.t1), b = nomeLeggibile(p.t2);
  if (a && b) return a + ' vs ' + b;
  return p.casa ? 'Fenice vs ' + nomeLeggibile(p.avversario) : nomeLeggibile(p.avversario) + ' vs Fenice';
}
/** "Under 15" = "u15" = "UNDER15 🔥" = "Under 15 Pippo Baudo": le categorie sono scritte a mano,
    il confronto esatto perderebbe le partite. Stessa regola di normScore() dell'app. */
export const chiaveCat = (s) => String(s == null ? '' : s)
  .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2')
  .replace(/\bu (?=\d)/g, 'under ').replace(/\s+/g, '').trim();
export function stessaCat(a, b) {
  const x = chiaveCat(a), y = chiaveCat(b);
  if (!x || !y) return false;
  return x === y || (Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x)));
}
/** pref.senza = squadre a cui non fanno capo gli avvisi (assente o vuota = tutte). */
export function squadraEsclusa(senza, categoria) {
  if (!Array.isArray(senza) || !senza.length || !categoria) return false;
  return senza.some((s) => stessaCat(s, categoria));
}
/** payload della notifica: {tipo, titolo, corpo, url, tag, id, categoria, ts} */
export function messaggioPUSH(ev, adesso) {
  const p = ev.p, cat = 'Fenice ' + (p.campionato || 'Roma Pallavolo'), dove = p.via || p.luogo || '';
  const base = { id: p.id, categoria: p.campionato || '', ts: p.ts || adesso.epoch };
  if (ev.tipo === 'promemoria') {
    return Object.assign({ tipo: 'promemoria', titolo: `${cat} · ${quandoBreve(p, adesso)}${p.ora ? ' ore ' + p.ora : ''}`,
      corpo: `${squadreDi(p)}${dove ? ' — ' + dove : ''}`, url: '#gara/' + p.id, tag: 'promemoria:' + p.id }, base);
  }
  if (ev.tipo === 'spostata') {
    const prima = (S(ev.da.Giorno) + (ev.da.Ora ? ' ' + ev.da.Ora : '')).trim();
    return Object.assign({ tipo: 'spostata', titolo: `${cat} · partita spostata`,
      corpo: `${squadreDi(p)} — si gioca ${quandoBreve(p, adesso)}${p.ora ? ' alle ' + p.ora : ''}${prima ? ` (era ${prima})` : ''}${dove ? ' · ' + dove : ''}`,
      url: '#gara/' + p.id, tag: 'spostata:' + p.id }, base);
  }
  if (ev.tipo === 'risultato') {
    const r = risTesto(p);
    return Object.assign({ tipo: 'risultato', titolo: `${cat} · ${r ? 'finita ' + r : 'risultato disponibile'}`,
      corpo: `${squadreDi(p)}${r ? '  ' + r : ''}`, url: '#gara/' + p.id, tag: 'risultato:' + p.id }, base);
  }
  if (ev.tipo === 'calendario') {
    const pezzi = [];
    if (ev.nuove.length) pezzi.push(ev.nuove.length === 1 ? 'una partita nuova' : ev.nuove.length + ' partite nuove');
    if (ev.tolte.length) pezzi.push(ev.tolte.length === 1 ? 'una partita tolta' : ev.tolte.length + ' partite tolte');
    const prima = ev.nuove[0];
    return Object.assign({ tipo: 'calendario', titolo: 'Fenice · nuovo calendario',
      corpo: pezzi.join(' e ') + '.' + (prima ? ` ${prima.campionato}: ${squadreDi(prima)} ${quandoBreve(prima, adesso)}.` : ''),
      url: '#calendario', tag: 'calendario:' + (ev.impronta || p.id) }, base);
  }
  if (ev.tipo === 'deploy') {
    return { tipo: 'calendario', titolo: 'Fenice · nuovo calendario',
      corpo: S(env.CALENDARIO_TESTO).trim() || 'Calendario aggiornato: dai un’occhiata alle prossime partite.',
      url: '#calendario', tag: 'calendario:deploy-' + adesso.giorno, id: 'deploy', categoria: '', ts: adesso.epoch };
  }
  return null;
}

/* ─────────────────────────── 7. payload aes128gcm (RFC 8188 + RFC 8291) ─────────────────────────── */

const HMAC = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
export const hkdf = (ikm, salt, info, len) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from(info, 'ascii'), len));
/** HKDF-expand a mano: serve alla prova che confronta hkdf() con la forma esplicita */
export function hkdfExpand(prk, info, len) {
  let out = Buffer.alloc(0), t = Buffer.alloc(0), c = 0;
  while (out.length < len) {
    const cb = Buffer.alloc(1); cb.writeUIntBE(++c, 0, 1);
    t = HMAC(prk, Buffer.concat([t, Buffer.from(info, 'ascii'), cb]));
    out = Buffer.concat([out, t]);
  }
  return out.slice(0, len);
}
const nonceDi = (contro, base) => {
  const n = Buffer.from(base);
  const m = n.readUIntBE(n.length - 6, 6);
  const x = ((m ^ contro) & 0xffffff) + ((((m / 0x1000000) ^ (contro / 0x1000000)) & 0xffffff) * 0x1000000);
  n.writeUIntBE(x, n.length - 6, 6);
  return n;
};
const RS = 4096, TAG = 16, INFO_DH = Buffer.from('WebPush: info\0', 'ascii');
export const dH = (ecdh, altruiPub) => ecdh.computeSecret(altruiPub);
export const ikmWebPush = (dhSecret, auth, uaPub, asPub) =>
  hkdf(dhSecret, auth, Buffer.concat([INFO_DH, Buffer.from(uaPub), Buffer.from(asPub)]), 32);
export const derivaCekNonce = (ikm, salt) => ({
  chiave: hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'ascii'), 16),
  nonce: hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0', 'ascii'), 12)
});

/** Cifra il payload come web-push: header (salt|rs|idlen|keyid) + record AES-128-GCM. */
export function cifraPayload(sub, testo, chiaveServer) {
  const uaPub = Buffer.from(S(sub.p256dh), 'base64url'), auth = Buffer.from(S(sub.auth), 'base64url');
  if (uaPub.length !== 65) throw new Error('p256dh: servono 65 byte raw uncompressed, arrivano ' + uaPub.length);
  if (uaPub[0] !== 4) throw new Error('p256dh: il primo byte deve essere 0x04');
  if (auth.length !== 16) throw new Error('auth: servono 16 byte, arrivano ' + auth.length);
  const as = chiaveServer || (() => { const e = crypto.createECDH('prime256v1'); e.generateKeys(); return e; })();
  const asPub = as.getPublicKey();
  const ikm = ikmWebPush(dH(as, uaPub), auth, uaPub, asPub);
  const salt = crypto.randomBytes(16);
  const { chiave, nonce } = derivaCekNonce(ikm, salt);

  const chiaro = Buffer.from(String(testo), 'utf8');
  const intestazione = Buffer.concat([salt, (() => { const i = Buffer.alloc(5); i.writeUIntBE(RS, 0, 4); i.writeUIntBE(asPub.length, 4, 1); return i; })(), asPub]);
  const record = [];
  let inizio = 0, contro = 0;
  for (;;) {
    const fine = Math.min(inizio + RS - 1 - TAG, chiaro.length);
    const ultimo = fine >= chiaro.length;
    const pezzo = Buffer.concat([chiaro.slice(inizio, fine), Buffer.from([ultimo ? 2 : 1])]);   // 0x01 = non ultimo, 0x02 = ultimo
    const gcm = crypto.createCipheriv('aes-128-gcm', chiave, nonceDi(contro, nonce));
    record.push(Buffer.concat([gcm.update(pezzo), gcm.final(), gcm.getAuthTag()]));
    inizio = fine; contro++;
    if (ultimo) break;
  }
  return { body: Buffer.concat([intestazione, ...record]), salt, asPub, ikm, chiave, nonce, records: record.length };
}
/** inversa (usata dalla prova): chiave privata della subscription + la sua pubblica raw */
export function decifraPayload(ecdhRicevitore, uaPub, auth, body) {
  const salt = body.slice(0, 16), rs = body.readUIntBE(16, 4), idlen = body.readUIntBE(20, 1);
  const asPub = body.slice(21, 21 + idlen);
  if (idlen !== 65) throw new Error('keyid inatteso: ' + idlen + ' byte');
  let resto = body.slice(21 + idlen);
  const { chiave, nonce } = derivaCekNonce(ikmWebPush(dH(ecdhRicevitore, asPub), auth, uaPub, asPub), salt);
  const parti = [];
  let i = 0;
  while (resto.length) {
    const pezzo = resto.slice(0, rs); resto = resto.slice(rs);
    if (pezzo.length <= TAG) throw new Error('record troppo corto');
    const gcm = crypto.createDecipheriv('aes-128-gcm', chiave, nonceDi(i, nonce));
    gcm.setAuthTag(pezzo.slice(pezzo.length - TAG));
    const c = Buffer.concat([gcm.update(pezzo.slice(0, pezzo.length - TAG)), gcm.final()]);
    let j = c.length - 1;
    while (j >= 0 && c[j] === 0) j--;
    if (j < 0) throw new Error('padding tutto zeri');
    if (c[j] !== (resto.length ? 1 : 2)) throw new Error('delimitatore di padding errato: ' + c[j]);
    parti.push(c.slice(0, j));
    i++;
  }
  return Buffer.concat(parti).toString('utf8');
}

/* ─────────────────────────── 8. VAPID (ES256) ─────────────────────────── */

const pubDaChiave = pub => { const j = pub.export({ format: 'jwk' }); return Buffer.concat([Buffer.from([4]), Buffer.from(j.x, 'base64url'), Buffer.from(j.y, 'base64url')]); };
/** chiave pubblica raw 65 byte partendo da una privata EC (KeyObject.publicKey non c'è ovunque) */
export const pubDaPriv = priv => pubDaChiave(crypto.createPublicKey(priv));
/* DER minimali: in Node una EC private key creata da JWK NON espone .publicKey, quindi
   costruisco un PKCS#8 (SEC1 ECPrivateKey con la pubblica dentro) e lo passo come DER. */
const derT = (tag, corpo) => {
  const n = corpo.length;
  const len = n < 128 ? Buffer.from([n]) : n < 256 ? Buffer.from([0x81, n]) : Buffer.from([0x82, (n >> 8) & 255, n & 255]);
  return Buffer.concat([Buffer.from([tag]), len, corpo]);
};
const OID_EC = Buffer.from([0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01]);      // 1.2.840.10045.2.1
const OID_P256 = Buffer.from([0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07]); // prime256v1
export function pemDaD(d) {
  const e = crypto.createECDH('prime256v1'); e.setPrivateKey(d);
  const q = e.getPublicKey();                                    // 65 byte: 0x04 || X || Y
  const sec1 = derT(0x30, Buffer.concat([
    derT(0x02, Buffer.from([1])),
    derT(0x04, Buffer.from(d)),
    derT(0xa0, OID_P256),
    derT(0xa1, derT(0x03, Buffer.concat([Buffer.from([0x00]), q])))
  ]));
  const p8 = derT(0x30, Buffer.concat([derT(0x02, Buffer.from([0])), derT(0x30, Buffer.concat([OID_EC, OID_P256])), derT(0x04, sec1)]));
  const chiave = crypto.createPrivateKey({ key: p8, format: 'der', type: 'pkcs8' });
  return { priv: chiave, pubRaw: Buffer.from(q) };
}
/** accetta PEM o le chiavi raw base64url che stampa `web-push generate-vapid-keys` */
export function chiaviVapid(obbligatorio = !DRY) {
  const pubS = S(env.VAPID_PUBLIC_KEY).trim(), privS = S(env.VAPID_PRIVATE_KEY).trim();
  let priv = null, pubRaw = null;
  try {
    if (privS) {
      if (/BEGIN/.test(privS)) { priv = crypto.createPrivateKey(privS); pubRaw = pubDaPriv(priv); }
      else { const p = pemDaD(Buffer.from(privS, 'base64url')); priv = p.priv; pubRaw = p.pubRaw; }
    }
    if (pubS) {
      const daPub = /BEGIN/.test(pubS) ? pubDaChiave(crypto.createPublicKey(pubS)) : Buffer.from(pubS, 'base64url');
      if (priv && !pubDaPriv(priv).equals(daPub)) throw new Error('VAPID_PUBLIC_KEY non corrisponde alla privata');
      pubRaw = daPub;
    }
    if (!priv || !pubRaw) throw new Error('chiavi VAPID non configurate');
  } catch (e) {
    if (obbligatorio) throw new Error('VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY: ' + e.message);
    const g = generaVapid();
    const p = pemDaD(Buffer.from(g.privato, 'base64url'));
    priv = p.priv; pubRaw = Buffer.from(g.pubblico, 'base64url');
    log('dry-run senza VAPID: uso una coppia temporanea, nessun invio parte davvero');
  }
  if (pubRaw.length !== 65 || pubRaw[0] !== 4) throw new Error('VAPID_PUBLIC_KEY deve essere 65 byte raw (0x04…) in base64url, o un PEM');
  return { priv, pubRaw };
}
export function vapidJwt(origin, chiavi, validita = 12 * 3600) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64u({ typ: 'JWT', alg: 'ES256' });
  const c = b64u({ aud: origin, exp: now + validita, sub: SUBJECT });
  const corpo = h + '.' + c;
  const firma = crypto.sign('sha256', Buffer.from(corpo, 'utf8'), { key: chiavi.priv, dsaEncoding: 'ieee-p1363' });
  return { token: corpo + '.' + b64u(firma), header: h, claim: c, firma, chiave: b64u(chiavi.pubRaw) };
}
export function generaVapid() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return { pubblico: b64u(pubDaChiave(publicKey)), privato: b64u(Buffer.from(privateKey.export({ format: 'jwk' }).d, 'base64url')) };
}

/* ─────────────────────────── 9. invio ─────────────────────────── */

const cronometro = { invii: 0, ok: 0, ko: 0, morti: 0 };

async function invia(sub, payload, chiavi) {
  if (DRY) return { stato: 201, dry: true };
  if (cronometro.invii >= MAX_SEND) return { stato: -1, errore: 'raggiunto MAX_SEND=' + MAX_SEND };
  cronometro.invii++;
  let origin;
  try { origin = new URL(S(sub.endpoint)).origin; } catch (e) { return { stato: -1, errore: 'endpoint non valido' }; }
  if (!/^https:\/\//.test(origin)) return { stato: -1, errore: 'endpoint non https: ' + origin };
  let body;
  try { body = cifraPayload(sub, JSON.stringify(payload)).body; } catch (e) { return { stato: -1, errore: 'cifratura: ' + e.message }; }
  const t = vapidJwt(origin, chiavi);
  const headers = {
    Authorization: 'vapid t=' + t.token + ', k=' + t.chiave,
    'Content-Type': 'application/octet-stream',
    'Content-Encoding': 'aes128gcm',
    TTL: String(TTL)
  };
  // Urgency high: Android in doze tiene a freno gli invii normali, e un avviso di calendario vuole
  // comparire subito. Sono poche notifiche al giorno, non una raffica: il canale non si intasa.
  headers.Urgency = 'high';
  try {
    const r = await fetch(sub.endpoint, { method: 'POST', headers, body, signal: AbortSignal.timeout(20000) });
    return { stato: r.status, errore: r.ok ? '' : (await r.text().catch(() => '')).slice(0, 180) };
  } catch (e) { return { stato: -1, errore: e.message }; }
}

/* ─────────────────────────── 9b. email (Apps Script) ─────────────────────────── */

export function corpoMail(p) {
  const link = SITO + (S(p.url).startsWith('#') ? p.url : '#calendario');
  return `${S(p.corpo)}\n\nApri il calendario: ${link}\n\n—\nFenice Roma Pallavolo. Ricevi questa email perche' hai attivato "Ricevi anche l'email" nelle Notifiche dell'app: per smettere, Menu → Notifiche → spegni quell'interruttore.`;
}
/** POST allo script Google (web app). Apps Script risponde con un 302: fetch lo segue e l'esecuzione e' gia' avvenuta. */
export async function inviaMail(a, oggetto, corpo, { url = MAIL_URL, token = MAIL_TOKEN, f = fetch } = {}) {
  if (!url || !token) return { ok: false, errore: 'canale email non configurato' };
  try {
    const r = await f(url, {
      method: 'POST', redirect: 'follow', signal: AbortSignal.timeout(25000),
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token, a, oggetto, corpo })
    });
    const t = await r.text();
    let j = null; try { j = JSON.parse(t); } catch { /* risposta non JSON */ }
    if (j && j.ok) return { ok: true };
    return { ok: false, errore: (j && j.errore) || `HTTP ${r.status} ${t.slice(0, 100).replace(/\s+/g, ' ')}` };
  } catch (e) { return { ok: false, errore: e.message }; }
}

/* ─────────────────────────── 10. run ─────────────────────────── */

async function main() {
  const finto = ADESSO_FINTO ? Date.parse(ADESSO_FINTO) : NaN;
  if (ADESSO_FINTO && Number.isNaN(finto)) throw new Error('--now non è una data ISO valida: ' + ADESSO_FINTO);
  const t0 = Date.now(), adesso = oraRoma(Number.isFinite(finto) ? finto : Date.now());
  const finge = Number.isFinite(finto) && finto !== Math.floor(Date.now() / 1000) * 1000;

  if (ARGS.includes('--generate-vapid')) {
    const k = generaVapid();
    riga('GitHub → Settings → Secrets and variables → Actions → New repository secret');
    riga('  VAPID_PUBLIC_KEY  = ' + k.pubblico);
    riga('  VAPID_PRIVATE_KEY = ' + k.privato);
    return;
  }

  riga(`Notifiche Fenice · ${adesso.settimana} ${adesso.giorno} ${adesso.orario} ora di Roma${DRY ? ' · DRY-RUN' : ''}${SOLO_CAL ? ' · solo calendario' : ''}${PROVA ? ' · prova' : ''}${finge ? ' · orologio finto ' + ADESSO_FINTO : ''}`);
  try { token = await mintToken(); } catch (e) {
    if (!DRY && !env.SENZA_SA) throw e;
    log(DRY ? 'senza token Admin (' + e.message + ') leggo Firestore in pubblico, che al dry-run basta'
            : 'senza token Admin (' + e.message + ') · SENZA_SA=1: spedisco comunque, nessuna scrittura su Firestore');
  }
  riga(`Firestore: ${token ? 'account di servizio (letture+scritture Admin)' : 'sola lettura pubblica'}${!DRY && !token ? ' → scritture impossibili' : ''}`);

  const [iscrittiFirestore, docsCorrezioni, vista, docsCoda, docsProva] = await Promise.all([
    fsColl(COL_SUBS), fsColl(COL_PARTITE), fsDoc(DOC_VISTA), fsColl(COL_CODA), fsColl(COL_PROVA)
  ]);
  const iscritti = FILE_SUBS
    ? JSON.parse(leggiFile(FILE_SUBS)).map(d => (d && d.data ? d : { id: d && d.id || hashEndpoint(d && d.endpoint), data: d }))
    : iscrittiFirestore;
  if (FILE_SUBS) log(`${iscritti.length} subscription lette da ${FILE_SUBS} (invece di ${COL_SUBS})`);
  const cfg = (vista && vista.data) || {};
  const correzioni = Object.fromEntries(docsCorrezioni.map(d => [d.id, d.data]));
  const nascoste = Array.isArray(cfg.nascoste) ? cfg.nascoste.map(String) : [];

  const stato = { gironi: [], errori: [], ignorati: [], sorgente: '' };
  const snapshot = FILE_SNAPSHOT
    ? { id: 'calcio', data: JSON.parse(leggiFile(FILE_SNAPSHOT)) }
    : await fsDoc(DOC_STATO);
  if (FILE_SNAPSHOT) log(`snapshot precedente letto da ${FILE_SNAPSHOT} (invece di ${DOC_STATO})`);
  const primaVolta = !snapshot || !snapshot.data || !snapshot.data.gare || !Object.keys(snapshot.data.gare).length;
  // Giro veloce: il battito ora passa ogni ~30 s per far arrivare le prove in fretta. Interrogare
  // FIPAV a ogni giro lo farebbe arrabbiare: se lo snapshot ha meno di 4 minuti si salta il download
  // e si guardano solo coda e prove. Il calendario pieno resta ogni ~4 minuti.
  const giroVeloce = !SOLO_CAL && !FILE_SNAPSHOT && !primaVolta && !!snapshot && !!snapshot.data && (adesso.epoch - N(snapshot.data.syncedAt, 0)) < 240;
  const calendario = giroVeloce ? [] : await costruisciCalendario(cfg, correzioni, stato);
  if (giroVeloce) stato.sorgente = 'giro veloce (FIPAV non interrogato)';

  riga(`Gironi da ${stato.sorgente}: ${stato.gironi.map(g => `${g.cat} #${g.key} (${g.gare} gare${g.tabella && g.calendario ? '' : ', dati parziali'})`).join(' · ') || 'nessuno'}`);
  for (const e of stato.errori) riga('  ! FIPAV ' + e);
  const perCat = {};
  for (const p of calendario) { const k = p.campionato || '(senza campionato)'; perCat[k] = (perCat[k] || 0) + 1; }
  riga(`Calendario: ${calendario.length} partite Fenice (${Object.entries(perCat).map(([k, v]) => k + ' ' + v).join(' · ')})` +
    (Object.keys(correzioni).length ? ` · ${Object.keys(correzioni).length} documenti in ${COL_PARTITE}` : ' · nessuna correzione in ' + COL_PARTITE) +
    (Object.values(correzioni).filter(o => o.manuale === true).length ? ` di cui ${Object.values(correzioni).filter(o => o.manuale === true).length} manuali` : '') +
    (stato.ignorati.length ? ` · ${stato.ignorati.length} ignorate` : '') +
    (nascoste.length ? ` · nascoste: ${nascoste.join(' + ')}` : ''));
  const vistoStato = snapshot && snapshot.data && snapshot.data.syncedAt ? oraRoma(snapshot.data.syncedAt * 1000) : null;
  riga(`Iscritti ${COL_SUBS}: ${iscritti.length} · coda ${COL_CODA}: ${docsCoda.length} · prove ${COL_PROVA}: ${docsProva.length} · snapshot ${DOC_STATO}: ${primaVolta ? 'ASSENTE' : 'del ' + (vistoStato ? vistoStato.giorno + ' ' + vistoStato.orario : '?')}`);

  // Solo nei giri a secco (--dry-run, lanciati a mano): stato di ogni dispositivo senza dati personali
  // (niente endpoint, chiavi, email): serve a capire se il telefono ha ricevuto o se l'avviso si perde dopo FCM.
  if (DRY) {
    for (const d of iscritti) {
      const s = d.data || {}, visti = Object.values(s.visto || {}).map(N).filter(Boolean);
      log('DIAG ' + JSON.stringify({
        hash: hashEndpoint(s.endpoint).slice(0, 8), dispositivo: s.dispositivo, installata: s.installata,
        creato: s.creatoAt, aggiornato: s.aggiornatoAt, ultimoInviato: visti.length ? Math.max(...visti) : 0,
        ricevuto: s.ricevuto, diag: s.diag, pref: s.pref
      }));
    }
    for (const p of docsProva) log('DIAG prova in coda per ' + p.id.slice(0, 8) + ' creata ' + JSON.stringify(p.data.creatoAt));
  }

  const diff = confronta(snapshot && snapshot.data, calendario, adesso);
  const eventi = (primaVolta || giroVeloce) ? [] : diff.eventi;
  if (primaVolta) {
    riga(`Prima esecuzione: ${diff.nuove.length} partite senza storico. NON mando niente (altrimenti ${diff.nuove.length} avvisi tutti insieme), scrivo solo lo snapshot con ${Object.keys(diff.gare).length} partite.`);
  } else if (giroVeloce) {
    riga('Giro veloce: guardo solo coda e prove, il calendario pieno torna al giro successivo.');
  } else if (eventi.length) {
    const c = {};
    for (const e of eventi) c[e.tipo] = (c[e.tipo] || 0) + 1;
    riga(`Novità: ${['spostata', 'risultato', 'promemoria', 'calendario'].filter(t => c[t]).map(t => `${t} ${c[t]}`).join(' · ')}` +
      (diff.nuove.length ? ` — nuove: ${diff.nuove.map(p => p.id).join(', ')}` : '') +
      (diff.tolte.length ? ` — tolte: ${diff.tolte.map(t => t.id).join(', ')}` : ''));
    for (const e of eventi.slice(0, 20)) {
      const m = messaggioPUSH(e, adesso);
      riga(`  · ${m.tag} → «${m.titolo}» ${m.corpo} [${m.url}]`);
    }
    if (eventi.length > 20) riga(`  … e altre ${eventi.length - 20}`);
  } else riga('Novità: nessuna, il calendario coincide con lo snapshot.');

  const silenzio = SILENZIO_ATTIVO && (adesso.minuti >= SILENZIO_INIZIO || adesso.minuti < SILENZIO_FINE);
  const chiavi = chiaviVapid(!DRY && (iscritti.length > 0 || docsCoda.length > 0 || docsProva.length > 0));
  const conti = { inviate: 0, fallite: 0, cancellate: 0, codaScaricata: 0, posta: 0, postaKo: 0, postaSpenta: 0, saltate: { preferenza: 0, squadra: 0, nascosta: 0, silenzio: 0, giaVista: 0, quota: 0, limite: 0 } };

  // avvisi dell'admin (pushCoda) + prove chieste dal singolo dispositivo (pushProva, id = hash dell'iscritto)
  const daCoda = docsCoda
    .map(d => ({
      doc: d.id, col: COL_CODA, creato: N(d.data.creatoAt, adesso.epoch), soloPer: S(d.data.soloPer).trim(), mittente: S(d.data.mittente).trim(),
      payload: { tipo: 'admin', titolo: 'Fenice · Avviso', corpo: S(d.data.testo).trim(), url: '#calendario', tag: 'avviso-' + d.id, id: d.id, categoria: '', ts: N(d.data.creatoAt, adesso.epoch) }
    })).filter(a => a.payload.corpo);
  const daProva = docsProva
    .map(d => ({
      doc: d.id, col: COL_PROVA, creato: N(d.data.creatoAt, adesso.epoch), soloPer: S(d.id).trim(), mittente: 'prova',
      payload: { tipo: 'admin', titolo: 'Fenice · Prova', corpo: S(d.data.testo).trim(), url: '#calendario', tag: 'prova-' + N(d.data.creatoAt, adesso.epoch), id: d.id, categoria: '', ts: N(d.data.creatoAt, adesso.epoch) }
    })).filter(a => /^[0-9a-f]{40}$/.test(a.soloPer) && a.payload.corpo);
  const avvisi = daCoda.concat(daProva).sort((a, b) => a.creato - b.creato);
  if (PROVA) {
    const hashRichiesto = S(env.TEST_ENDPOINT_HASH).trim();
    const telefonoDi = (s) => /android|iphone|ipad/i.test(S(s.data.dispositivo));
    const scelta = iscritti.find(telefonoDi) || iscritti[0];
    const primo = scelta ? hashEndpoint(scelta.data.endpoint) : '';
    const indirizzata = iscritti.some(s => hashEndpoint(s.data.endpoint) === hashRichiesto) ? hashRichiesto : primo;
    if (hashRichiesto && !indirizzata) log(`nessun iscritto con hash ${hashRichiesto.slice(0, 12)}… e la collezione ${COL_SUBS} è vuota: niente da inviare`);
    else if (hashRichiesto && indirizzata !== hashRichiesto) log(`nessun iscritto con hash ${hashRichiesto.slice(0, 12)}…: la prova va al primo disponibile`);
    avvisi.length = 0;
    avvisi.push(...daProva, { doc: '', col: '', creato: adesso.epoch, soloPer: indirizzata, mittente: 'prova',
      payload: { tipo: 'admin', titolo: 'Fenice · Avviso', corpo: S(env.TEST_TEXT).trim() || 'Notifiche Fenice: se leggi questo, il canale funziona.', url: '#calendario', tag: 'avviso-' + adesso.epoch, id: 'prova', categoria: '', ts: adesso.epoch } });
  }
  const raggiunti = new Set();
  // Storia degli avvisi partiti: la legge l'app per completare il centro notifiche anche
  // quando il push non passa (telefono con Chrome limitato, iOS senza Home Screen, ecc.)
  const storiaVista = new Map();

  for (const doc of iscritti) {
    const sub = doc.data, hash = hashEndpoint(sub.endpoint);
    const pref = (sub.pref && typeof sub.pref === 'object') ? sub.pref : {};
    const visto = (sub.visto && typeof sub.visto === 'object') ? sub.visto : {};
    const marcate = [];
    let quota = 0, morta = false;

    const salvaVisto = async () => {
      if (!marcate.length) return;
      for (const k of marcate) visto[k] = adesso.epoch;
      const ripuliti = Object.entries(visto)
        .filter(([, v]) => N(v) > adesso.epoch - GIORNI_VISTO * 86400)
        .sort((a, b) => N(b[1]) - N(a[1])).slice(0, VISTO_MAX);
      if (DRY || !token) return;
      try { await fsScrivi(`${COL_SUBS}/${doc.id}`, { visto: Object.fromEntries(ripuliti) }, ['visto']); }
      catch (e) { log('visto non salvato per ' + hash.slice(0, 8) + ': ' + e.message); }
    };
    const mandaPush = async (payload, chiave, urgente) => {
      if (visto[chiave] !== undefined) { conti.saltate.giaVista++; return false; }
      if (!urgente && cronometro.invii >= MAX_SEND) { conti.saltate.limite++; return false; }
      if (!urgente && quota >= MAX_PER_SUB) { conti.saltate.quota++; return false; }
      quota++;
      const r = await invia(sub, payload, chiavi);
      if (r.dry) { conti.inviate++; log(`dry → ${hash.slice(0, 8)} ${payload.tipo} «${payload.titolo}» · ${payload.corpo} · ${payload.url} · tag ${payload.tag}`); marcate.push(chiave); storiaVista.set(payload.tag, payload); return true; }
      if (r.stato === 404 || r.stato === 410) {
        morta = true; conti.cancellate++; cronometro.morti++;
        log(`subscription ${hash.slice(0, 8)} non più valida (${r.stato}): documento eliminato`);
        return false;
      }
      if (r.stato >= 200 && r.stato < 300) { cronometro.ok++; conti.inviate++; marcate.push(chiave); storiaVista.set(payload.tag, payload); return true; }
      cronometro.ko++; conti.fallite++;
      log(`invio fallito (${r.stato || 'rete'}) ${hash.slice(0, 8)} ${payload.tipo}: ${r.errore}`);
      return false;
    };

    // Email: chi l'ha chiesta (interruttore nell'app, con accesso Google) la riceve in piu' del push, anche se il
    // telefono nasconde le notifiche del sito. Dedupe suo (posta:<chiave>): non dipende dall'esito del push.
    const vuolePosta = !!S(sub.email).trim() && Array.isArray(pref.senza) && pref.senza.includes(SENTINELLA_POSTA);
    let postaN = 0;
    const mandaPosta = async (payload, chiave) => {
      const k = 'posta:' + chiave;
      if (visto[k] !== undefined || postaN >= MAX_POSTA_PER_SUB) return;
      if (!DRY && (!MAIL_URL || !MAIL_TOKEN)) { conti.postaSpenta++; return; }
      postaN++;
      if (DRY) { log(`dry → posta ${hash.slice(0, 8)} «${payload.titolo}» · ${payload.corpo}`); return; }
      const r = await inviaMail(sub.email, payload.titolo, corpoMail(payload));
      if (r.ok) { conti.posta++; marcate.push(k); } else { conti.postaKo++; log(`posta non inviata (${hash.slice(0, 8)}): ${r.errore}`); }
    };
    const manda = async (payload, chiave, urgente) => {
      const esito = await mandaPush(payload, chiave, urgente);
      if (vuolePosta) await mandaPosta(payload, chiave);
      return esito;
    };

    // a) avvisi dell'admin: arrivano a tutti, ignorano preferenze e fasce di silenzio
    const suoi = avvisi.filter(a => a.soloPer === hash);
    const pubblici = PROVA ? [] : avvisi.filter(a => !a.soloPer);
    for (const a of suoi.concat(pubblici)) {
      const ok = await manda(a.payload, `admin:${a.doc}:${a.creato}`, true);
      if (ok && a.doc) raggiunti.add(a.doc);
      if (morta) break;
    }
    if (morta) { if (!DRY && token) await fsElimina(`${COL_SUBS}/${doc.id}`).catch(e => log('cancellazione fallita: ' + e.message)); continue; }
    if (PROVA) { await salvaVisto(); continue; }

    // b) novità del calendario
    const lista = SOLO_CAL ? [{ tipo: 'deploy', p: { id: 'deploy', campionato: '', ts: adesso.epoch } }] : eventi;
    const ordinati = lista.slice().sort((a, b) => (PRIORITA[a.tipo] ?? 9) - (PRIORITA[b.tipo] ?? 9));
    for (const ev of ordinati) {
      const tipo = ev.tipo === 'deploy' ? 'calendario' : ev.tipo;
      const m = messaggioPUSH(ev, adesso);
      if (!m) continue;
      if (pref[tipo] === false) { conti.saltate.preferenza++; continue; }
      if (ev.tipo !== 'deploy' && squadraEsclusa(pref.senza, m.categoria)) { conti.saltate.squadra++; continue; }
      if (ev.tipo !== 'deploy' && m.categoria && nascoste.includes(m.categoria)) { conti.saltate.nascosta++; continue; }
      if (silenzio) { conti.saltate.silenzio++; continue; }        // niente "visto": ci riprova al run successivo
      await manda(m, ev.tipo === 'deploy' ? 'calendario:deploy:' + adesso.giorno : (ev.impronta ? `calendario:${ev.impronta}` : m.tag));
      if (morta) break;
    }
    if (morta) { if (!DRY && token) await fsElimina(`${COL_SUBS}/${doc.id}`).catch(() => {}); continue; }
    await salvaVisto();
  }

  // Storia sul server: un documento per avviso partito (id = tag). L'app la legge e completa il
  // centro notifiche anche sui telefoni dove il push non passa (Chrome limitato, iOS senza Home
  // Screen). Se ne tengono 60, le piu' vecchie si cancellano da sole.
  if (!DRY && token && storiaVista.size) {
    for (const [tag, p] of storiaVista) {
      try {
        await fsScrivi(`${COL_STORIA}/${tag}`, { titolo: p.titolo, corpo: p.corpo, url: p.url, tipo: p.tipo, tag, ts: p.ts || adesso.epoch });
      } catch (e) { log(`storia non scritta (${tag.slice(0, 16)}): ${e.message}`); }
    }
    try {
      const sn = await fsColl(COL_STORIA);
      const vecchi = sn.slice().sort((a, b) => N(b.data.ts, 0) - N(a.data.ts, 0)).slice(60);
      for (const v of vecchi) await fsElimina(`${COL_STORIA}/${v.id}`);
      if (vecchi.length) log(`storia: tolte ${vecchi.length} voci vecchie`);
    } catch (e) { log('storia: pulizia non riuscita: ' + e.message); }
  }

  // coda: un documento si scarica quando è stato consegnato (o se era per tutti e di iscritti non ce ne sono)
  for (const a of avvisi) {
    if (PROVA && !a.doc) continue;
    const scaduta = a.col === COL_PROVA && adesso.epoch - a.creato > 86400;   // una prova vecchia non ha più senso
    if (a.soloPer && !raggiunti.has(a.doc) && !scaduta) { log(`avviso ${a.doc}: nessuno iscritto con hash ${a.soloPer.slice(0, 12)}… resta in coda`); continue; }
    if (!raggiunti.has(a.doc) && !iscritti.length) log(`avviso ${a.doc}: nessun iscritto, lo scarico lo stesso`);
    if (DRY) { conti.codaScaricata++; continue; }
    if (!token) continue;
    try { await fsElimina(`${a.col}/${a.doc}`); conti.codaScaricata++; } catch (e) { log('coda non scaricata (' + a.doc + '): ' + e.message); }
  }

  if (FILE_DUMP) {
    writeFileSync(FILE_DUMP, JSON.stringify({ gare: diff.gare, syncedAt: adesso.epoch }, null, 1));
    log(`snapshot di prova scritto in ${FILE_DUMP} (${Object.keys(diff.gare).length} partite)`);
  }
  if (DRY) log(`dry-run: ${DOC_STATO} NON scritto (in memoria ${Object.keys(diff.gare).length} partite)`);
  else if (PROVA) log(`prova: ${DOC_STATO} non toccato`);
  else if (!token) log('ATTENZIONE: snapshot non scritto, manca FIREBASE_SA_JSON');
  else if (giroVeloce) log(`giro veloce: ${DOC_STATO} non toccato`);
  else { await fsScrivi(DOC_STATO, { gare: diff.gare, syncedAt: adesso.epoch }); log(`${DOC_STATO} aggiornato: ${Object.keys(diff.gare).length} partite`); }

  // Battito: l'app lo legge per dire, quando una prova non arriva, se il server ha girato o no.
  if (!DRY && token) {
    try { await fsScrivi('pushStato/battito', { ts: adesso.epoch, inviate: conti.inviate, ok: cronometro.ok, ko: cronometro.ko, veloce: giroVeloce }); }
    catch (e) { log('battito non scritto: ' + e.message); }
  }

  const salta = Object.entries(conti.saltate).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(' · ');
  riga('─'.repeat(68));
  riga(`Riepilogo · ${((Date.now() - t0) / 1000).toFixed(1)}s · ${iscritti.length} iscritt${iscritti.length === 1 ? 'o' : 'i'}`);
  riga(`  ${DRY ? 'partirebbero' : 'inviate'} ${conti.inviate}${DRY ? '' : ` (ok ${cronometro.ok} · fallite ${conti.fallite})`}${conti.cancellate ? ` · ${conti.cancellate} subscription cancellate` : ''}${avvisi.length ? ` · avvisi admin ${avvisi.length} (scaricati ${conti.codaScaricata})` : ''}${conti.posta || conti.postaKo ? ` · email ${conti.posta} (fallite ${conti.postaKo})` : ''}${conti.postaSpenta ? ` · ${conti.postaSpenta} email non inviate: canale non configurato (MAIL_URL/MAIL_TOKEN)` : ''}`);
  if (salta) riga('  saltate per: ' + salta);
  if (silenzio && !primaVolta) riga('  fascia di silenzio 22:30-07:30 attiva: le novità restano per il prossimo run utile');
  if (stato.errori.length) riga(`  da controllare: ${stato.errori.length} risposte FIPAV mancanti`);
  if (DRY) riga('  dry-run: nessuna scrittura su Firestore, nessun POST al push service.');
  else if (!token) { riga('  Configura il secret FIREBASE_SA_JSON: senza non posso scrivere lo snapshot.'); process.exitCode = 1; }
}

const eseguitoDirettamente = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (eseguitoDirettamente) main().catch(e => { console.error('ERRORE:', (e && e.stack) || e); process.exitCode = 1; });
