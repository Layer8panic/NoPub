'use strict';
/* NoPub — YouTube senza pubblicità. Solo client: Piped/Invidious per ricerca, embed YouTube o flusso nativo per la riproduzione. */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ico = n => `<svg><use href="#i-${n}"/></svg>`;
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- storage ---------- */
const S = {
  get(k, d) { try { const v = localStorage.getItem('np_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('np_' + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem('np_' + k); } catch {} }
};
const cfg = Object.assign({ sb: true, auto: true, resume: true, region: 'IT', native: true }, S.get('cfg', {}));
if (!cfg.v4) { delete cfg.noYT; delete cfg.player; cfg.v4 = 1; S.set('cfg', cfg); }
const saveCfg = () => S.set('cfg', cfg);
const SB = { sponsor: 'Sponsor', intro: 'Intro e sigle', outro: 'Finali e titoli di coda', selfpromo: 'Autopromozione', interaction: 'Richieste di iscrizione e like', preview: 'Anteprime e riassunti', music_offtopic: 'Parti senza musica nei video musicali', filler: 'Divagazioni e battute fuori tema' };
cfg.sbCats = Object.assign({ sponsor: true, intro: true, outro: true, selfpromo: true, interaction: true, preview: true, music_offtopic: true, filler: false }, cfg.sbCats || {});

/* cronologia video e ricerche */
const H = {
  list: () => S.get('hist', []),
  add(v) {
    const l = H.list().filter(x => x.id !== v.id);
    const old = H.list().find(x => x.id === v.id);
    l.unshift({ id: v.id, title: v.title, author: v.author, ch: v.ch, dur: v.dur, avatar: v.avatar, pos: old?.pos || 0, ts: Date.now() });
    S.set('hist', l.slice(0, 500));
  },
  patch(id, o) { const l = H.list(); const x = l.find(e => e.id === id); if (x) { Object.assign(x, o); S.set('hist', l); } },
  get: id => H.list().find(x => x.id === id),
  remove(id) { S.set('hist', H.list().filter(x => x.id !== id)); },
  qs: () => S.get('srch', []),
  addQ(q) { q = q.trim(); if (!q) return; S.set('srch', [q, ...H.qs().filter(x => x.toLowerCase() !== q.toLowerCase())].slice(0, 100)); },
  removeQ(q) { S.set('srch', H.qs().filter(x => x !== q)); }
};

/* ---------- formattazione ---------- */
const nf = new Intl.NumberFormat('it', { notation: 'compact', maximumFractionDigits: 1 });
const rtf = new Intl.RelativeTimeFormat('it', { numeric: 'auto' });
const views = n => n > 0 ? nf.format(n) + ' visualizzazioni' : '';
function dur(s) {
  if (!(s > 0)) return '';
  s = Math.round(s); const h = s / 3600 | 0, m = (s % 3600) / 60 | 0, x = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0');
}
function ago(ts, txt) {
  if (ts > 0) {
    const d = (ts - Date.now()) / 1000, a = Math.abs(d);
    const u = [[31536000, 'year'], [2592000, 'month'], [604800, 'week'], [86400, 'day'], [3600, 'hour'], [60, 'minute']];
    for (const [sec, unit] of u) if (a >= sec) return rtf.format(Math.round(d / sec), unit);
    return 'adesso';
  }
  if (!txt) return '';
  return txt.replace(/(\d+) (second|minute|hour|day|week|month|year)s? ago/, (_, n, u) => rtf.format(-n, u)).replace(/^Streamed /, 'Trasmesso ');
}
const thumb = id => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

/* ---------- API: Piped con Invidious di riserva ---------- */
const PIPED = ['https://api.piped.private.coffee', 'https://pipedapi.kavin.rocks', 'https://pipedapi.leptons.xyz', 'https://pipedapi.nosebs.ru',
  'https://pipedapi-libre.kavin.rocks', 'https://piped-api.privacy.com.de', 'https://pipedapi.adminforge.de', 'https://api.piped.yt',
  'https://pipedapi.drgns.space', 'https://pipedapi.owo.si', 'https://pipedapi.ducks.party', 'https://piped-api.codespace.cz',
  'https://pipedapi.reallyaweso.me', 'https://pipedapi.darkness.services', 'https://pipedapi.orangenet.cc', 'https://piped-api.lunar.icu'];
// siti Piped (player senza pubblicità) con il loro server
const PFRONT = [['https://piped.private.coffee', 'https://api.piped.private.coffee'], ['https://piped.ducks.party', 'https://pipedapi.ducks.party'],
  ['https://piped.video', 'https://pipedapi.kavin.rocks'], ['https://piped.adminforge.de', 'https://pipedapi.adminforge.de'],
  ['https://piped.leptons.xyz', 'https://pipedapi.leptons.xyz'], ['https://piped.nosebs.ru', 'https://pipedapi.nosebs.ru'],
  ['https://piped.reallyaweso.me', 'https://pipedapi.reallyaweso.me'], ['https://piped.orangenet.cc', 'https://pipedapi.orangenet.cc']];
let INV = ['https://yt.chocolatemoo53.com', 'https://inv.nadeko.net', 'https://invidious.nerdvpn.de'];

async function getJSON(url, ms = 8000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { signal: c.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    if (j && !Array.isArray(j) && j.error) throw new Error(j.message || j.error);
    return j;
  } finally { clearTimeout(t); }
}
const uniq = a => [...new Set(a.filter(Boolean))];
async function tryAll(bases, key, path, ms) {
  let err;
  for (const b of uniq([S.get(key), ...bases])) {
    try { const j = await getJSON(b + path, ms); S.set(key, b); return { j, base: b }; } catch (e) { err = e; }
  }
  throw err || new Error('nessuna istanza');
}
const piped = (p, ms) => tryAll(PIPED, 'piped', p, ms).then(r => r.j);
const inv = (p, ms) => tryAll(INV, 'inv', p, ms);

/* aggiorna l'elenco Invidious con le istanze che oggi hanno API e CORS */
getJSON('https://api.invidious.io/instances.json?sort_by=health', 6000).then(l => {
  const ok = l.filter(([, i]) => i.type === 'https' && i.api && i.cors).map(([, i]) => i.uri);
  if (ok.length) INV = uniq([...ok, ...INV]);
}).catch(() => {});

const cache = new Map(); // id -> video normalizzato
function normP(x) {
  const id = (x.url || '').split('v=')[1]?.split('&')[0];
  if (!id) return null;
  const v = { id, title: x.title, author: x.uploaderName, ch: (x.uploaderUrl || '').split('/channel/')[1], avatar: x.uploaderAvatar,
    dur: x.duration, views: x.views, ts: x.uploaded > 0 ? x.uploaded : 0, ago: ago(x.uploaded, x.uploadedDate), live: x.duration === -1 && !x.uploadedDate, short: x.isShort };
  cache.set(id, Object.assign(cache.get(id) || {}, v)); return v;
}
function normI(x) {
  if (x.type && x.type !== 'video') return null;
  const v = { id: x.videoId, title: x.title, author: x.author, ch: x.authorId, avatar: x.authorThumbnails?.at?.(-1)?.url,
    dur: x.lengthSeconds, views: x.viewCount, ts: x.published ? x.published * 1000 : 0, ago: ago(x.published * 1000), live: !!x.liveNow };
  cache.set(v.id, Object.assign(cache.get(v.id) || {}, v)); return v;
}
const vids = (arr, f) => (arr || []).filter(x => !x.type || x.type === 'stream' || x.type === 'video').map(f).filter(Boolean);

const API = {
  async search(q, next, f) {
    // filtri come su YouTube: ordine, data di caricamento, durata (indici di Invidious)
    if (f && (f.sort || f.date || f.dur)) {
      const page = next?.i || 1;
      try {
        const { j } = await inv(`/api/v1/search?q=${encodeURIComponent(q)}&type=video&page=${page}${f.sort ? '&sort_by=' + f.sort : ''}${f.date ? '&date=' + f.date : ''}${f.dur ? '&duration=' + f.dur : ''}`);
        return { items: vids(j, normI), next: j.length ? { i: page + 1 } : null };
      } catch {
        // ripiego: risultati normali filtrati e ordinati qui
        const r = await API.search(q, next?.p ? next : null);
        const day = 864e5, lim = { hour: 36e5, today: day, week: 7 * day, month: 31 * day, year: 366 * day }[f.date];
        let it = r.items.filter(v => (!lim || (v.ts && Date.now() - v.ts <= lim)) &&
          (!f.dur || (f.dur === 'short' ? v.dur < 240 : f.dur === 'medium' ? v.dur >= 240 && v.dur <= 1200 : v.dur > 1200)));
        if (f.sort === 'upload_date') it.sort((a, b) => (b.ts || 0) - (a.ts || 0));
        if (f.sort === 'view_count') it.sort((a, b) => (b.views || 0) - (a.views || 0));
        return { items: it, next: r.next };
      }
    }
    try {
      const j = next?.p ? await piped(`/nextpage/search?q=${encodeURIComponent(q)}&filter=videos&nextpage=${encodeURIComponent(next.p)}`)
        : await piped(`/search?q=${encodeURIComponent(q)}&filter=videos`);
      return { items: vids(j.items, normP), next: j.nextpage ? { p: j.nextpage } : null };
    } catch {
      const page = next?.i || 1;
      const { j } = await inv(`/api/v1/search?q=${encodeURIComponent(q)}&type=video&page=${page}`);
      return { items: vids(j, normI), next: j.length ? { i: page + 1 } : null };
    }
  },
  async trending() {
    try { return vids(await piped(`/trending?region=${cfg.region}`), normP); }
    catch { return vids((await inv(`/api/v1/trending?region=${cfg.region}`)).j, normI); }
  },
  async suggest(q) {
    try { return await piped(`/suggestions?query=${encodeURIComponent(q)}`, 3000); }
    catch { try { return (await inv(`/api/v1/search/suggestions?q=${encodeURIComponent(q)}`, 3000)).j.suggestions || []; } catch { return []; } }
  },
  async channel(id, next) {
    try {
      const j = next ? await piped(`/nextpage/channel/${id}?nextpage=${encodeURIComponent(next)}`) : await piped(`/channel/${id}`);
      let items = vids(j.relatedStreams, normP), np = j.nextpage;
      // alcuni server mettono i video solo nella pagina successiva
      for (let i = 0; i < 2 && !items.length && np; i++) {
        const k = await piped(`/nextpage/channel/${id}?nextpage=${encodeURIComponent(np)}`);
        items = vids(k.relatedStreams, normP); np = k.nextpage;
      }
      if (!items.length && !next) throw new Error('vuoto');
      items.sort((a, b) => (b.ts || 0) - (a.ts || 0));
      return { name: j.name, avatar: j.avatarUrl, banner: j.bannerUrl, subs: j.subscriberCount, items, next: np };
    } catch {
      const { j } = await inv(`/api/v1/channels/${id}/videos?sort_by=newest`);
      return { items: vids(j.videos || j, normI), next: null };
    }
  },
  /* flussi diretti (per player nativo e download). YouTube spesso li blocca alle istanze pubbliche: si prova e basta. */
  async streams(id) {
    const dead = S.get('deadStreams', 0);
    if (Date.now() - dead < 2 * 60e3) throw new Error('flussi non disponibili ora');
    const pip = Promise.any(uniq([S.get('pipedS'), ...PIPED]).map(b => getJSON(`${b}/streams/${id}`, 7000).then(j => (S.set('pipedS', b), j)))).then(j => {
      const out = API.fromPiped(j);
      if (!out.files.length && !out.hls) throw new Error('vuoto');
      return out;
    });
    const iv = Promise.any(INV.map(b => getJSON(`${b}/api/v1/videos/${id}?local=true`, 7000).then(j => ({ j, b })))).then(({ j, b }) => {
      const abs = u => u && u.startsWith('/') ? b + u : u;
      const out = { src: 'invidious', title: j.title, author: j.author, desc: j.description, hls: j.hlsUrl, related: (j.recommendedVideos || []).map(normI).filter(Boolean), files: [],
        subs: (j.captions || []).map(x => ({ url: abs(x.url), lang: x.language_code, name: x.label })) };
      for (const s of j.formatStreams || []) out.files.push({ url: abs(s.url), kind: 'av', q: s.qualityLabel || s.resolution, fmt: s.container, mime: s.type });
      for (const s of j.adaptiveFormats || []) {
        const a = (s.type || '').startsWith('audio');
        out.files.push({ url: abs(s.url), kind: a ? 'audio' : 'video', q: a ? Math.round(s.bitrate / 1000) + ' kbps' : s.qualityLabel, fmt: s.container, size: +s.clen, mime: s.type });
      }
      if (!out.files.length && !out.subs.length) throw new Error('vuoto');
      return out;
    });
    try { return await Promise.any([pip, iv]); }
    catch (e) { S.set('deadStreams', Date.now()); throw e; }
  },
  fromPiped(j) {
    const out = { src: 'piped', title: j.title, author: j.uploader, desc: j.description, hls: j.hls, related: vids(j.relatedStreams, normP), files: [],
      subs: (j.subtitles || []).map(x => ({ url: x.url, lang: x.code, name: x.name + (x.autoGenerated ? ' (automatici)' : '') })) };
    for (const s of j.videoStreams || []) out.files.push({ url: s.url, kind: s.videoOnly ? 'video' : 'av', q: s.quality, fmt: s.format || s.mimeType, size: s.contentLength, mime: s.mimeType });
    for (const s of j.audioStreams || []) out.files.push({ url: s.url, kind: 'audio', q: s.quality, fmt: s.format || s.mimeType, size: s.contentLength, mime: s.mimeType });
    return out;
  },
  async oembed(id) {
    try { const j = await getJSON(`https://noembed.com/embed?url=${encodeURIComponent('https://www.youtube.com/watch?v=' + id)}`, 5000); return { title: j.title, author: j.author_name }; }
    catch { return {}; }
  }
};

/* ---------- UI helpers ---------- */
let toastT;
function toast(msg, ms = 2200) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms); }
const avatar = v => v.avatar ? `<img class="ava" src="${esc(v.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'ava',textContent:'${esc((v.author || '?')[0])}'}))">`
  : `<span class="ava">${esc((v.author || '?')[0])}</span>`;
function badge(v) {
  if (v.live) return '<span class="badge live">LIVE</span>';
  return v.dur > 0 ? `<span class="badge">${dur(v.dur)}</span>` : '';
}
function progBar(v) {
  const h = H.get(v.id); if (!h?.pos || !(h.dur > 0)) return '';
  return `<span class="prog"><i style="width:${Math.min(100, h.pos / h.dur * 100)}%"></i></span>`;
}
const subline = v => [v.author, views(v.views), v.ago].filter(Boolean).map(esc).join(' · ');
const card = v => `<a class="card" href="#/watch?v=${v.id}">
  <div class="thumb"><img src="${thumb(v.id)}" alt="" loading="lazy">${badge(v)}${progBar(v)}</div>
  <div class="meta">${avatar(v)}<div><h3>${esc(v.title)}</h3><div class="sub">${subline(v)}</div></div></div></a>`;
const li = (v, x) => `<div class="li" data-id="${v.id}">
  <a class="thumb" href="#/watch?v=${v.id}"><img src="${thumb(v.id)}" alt="" loading="lazy">${badge(v)}${progBar(v)}</a>
  <a class="txt" href="#/watch?v=${v.id}"><h3>${esc(v.title)}</h3><div class="sub">${esc(v.author || '')}</div><div class="sub">${esc([views(v.views), v.ago].filter(Boolean).join(' · '))}</div></a>
  ${x ? `<button class="icon-btn x" data-del="${v.id}" aria-label="Rimuovi dalla cronologia">${ico('x')}</button>` : ''}</div>`;
const skel = n => `<div class="feed skel">${'<div class="card"><div class="thumb"></div><div class="meta"><span class="ava"></span><div style="flex:1"><h3>&nbsp;</h3><div class="sub" style="width:60%">&nbsp;</div></div></div></div>'.repeat(n)}</div>`;
const emptyBox = (i, t) => `<div class="empty">${ico(i)}<div>${t}</div></div>`;

function sheet(html) {
  $('#sheetBody').innerHTML = html; $('#sheet').hidden = false;
  return $('#sheetBody');
}
const closeSheet = () => { $('#sheet').hidden = true; };
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });

/* id da link YouTube incollato */
function ytId(s) {
  s = s.trim();
  const m = s.match(/(?:youtu\.be\/|v=|\/shorts\/|\/live\/|\/embed\/)([\w-]{11})/);
  if (m) return m[1];
  return /^[\w-]{11}$/.test(s) && /[\d_-]/.test(s) && /[A-Z]/.test(s) ? s : null;
}
function ytTime(s) { const m = String(s).match(/[?&]t=(\d+)/); return m ? +m[1] : 0; }

/* ---------- ricerca ---------- */
const layer = $('#searchLayer'), qIn = $('#q');
function openSearch(v = '') {
  layer.hidden = false; qIn.value = v; renderSugg(); $('#qClear').hidden = !v;
  requestAnimationFrame(() => qIn.focus());
}
function closeSearch() { layer.hidden = true; qIn.blur(); }
$('#searchOpen').onclick = $('#searchOpenM').onclick = () => openSearch(route().q || '');
$('#searchClose').onclick = closeSearch;
$('#qClear').onclick = () => { qIn.value = ''; $('#qClear').hidden = true; renderSugg(); qIn.focus(); };
let sugT, sugN = 0;
qIn.addEventListener('input', () => { $('#qClear').hidden = !qIn.value; clearTimeout(sugT); sugT = setTimeout(renderSugg, 180); });
async function renderSugg() {
  const q = qIn.value.trim(), n = ++sugN, ul = $('#sugg');
  const rec = H.qs().filter(x => !q || x.toLowerCase().includes(q.toLowerCase())).slice(0, q ? 4 : 12);
  const row = (t, recent) => `<li class="${recent ? 'recent' : ''}"><button data-q="${esc(t)}">${ico(recent ? 'clock' : 'search')}<span>${esc(t)}</span></button>
    ${recent ? `<button class="icon-btn" data-rm="${esc(t)}" aria-label="Rimuovi ricerca">${ico('x')}</button>` : `<button class="icon-btn" data-fill="${esc(t)}" aria-label="Completa">${ico('fill')}</button>`}</li>`;
  let html = (!q && rec.length ? '<li class="hdr">Ricerche recenti</li>' : '') + rec.map(t => row(t, true)).join('');
  if (!q && !rec.length) html = '<li class="hdr">Cerca un video, un canale o incolla un link YouTube.</li>';
  ul.innerHTML = html;
  if (q && !ytId(q)) {
    const s = await API.suggest(q);
    if (n !== sugN) return;
    ul.innerHTML = html + s.filter(x => !rec.includes(x)).slice(0, 10).map(t => row(t)).join('');
  }
}
$('#sugg').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.rm) { H.removeQ(b.dataset.rm); renderSugg(); return; }
  if (b.dataset.fill) { qIn.value = b.dataset.fill + ' '; qIn.focus(); renderSugg(); return; }
  if (b.dataset.q) doSearch(b.dataset.q);
});
$('#searchForm').addEventListener('submit', e => { e.preventDefault(); doSearch(qIn.value); });
function doSearch(q) {
  q = q.trim(); if (!q) return;
  closeSearch();
  const id = ytId(q);
  if (id) { go(`#/watch?v=${id}${ytTime(q) ? '&t=' + ytTime(q) : ''}`); return; }
  H.addQ(q); go('#/search?q=' + encodeURIComponent(q));
}

/* ---------- routing ---------- */
function route() {
  const h = location.hash.slice(1) || '/';
  const [path, qs] = h.split('?');
  return Object.assign({ path }, Object.fromEntries(new URLSearchParams(qs || '')));
}
const go = h => { if (location.hash === h) render(); else location.hash = h; };
const view = $('#view');
const scrollPos = {};
let lastKey = '';

async function render() {
  const r = route();
  closeSheet();
  if (!layer.hidden) closeSearch();
  scrollPos[lastKey] = scrollY;
  const key = location.hash;
  if (!scrollPos[key]) scrollTo(0, 0);
  document.body.classList.toggle('watching', r.path === '/watch');
  for (const a of document.querySelectorAll('#nav a')) a.classList.toggle('on', a.dataset.r === ({ '/': 'home', '/search': 'search', '/you': 'you' }[r.path] || ''));
  if (r.path === '/watch' && r.v) { await watchPage(r.v, +r.t || 0); }
  else {
    setMini(true);
    if (r.path === '/search') { if (!r.q) { if (!view.innerHTML) await homePage(); openSearch(); return; } await searchPage(r.q); }
    else if (r.path === '/you') youPage();
    else if (r.path === '/channel') await channelPage(r.id, r.n);
    else await homePage(r.cat);
  }
  lastKey = key;
  requestAnimationFrame(() => scrollTo(0, scrollPos[key] || 0));
}
window.addEventListener('hashchange', render);

/* player di SkipCut: il video si apre su skipcut.com; tornando indietro si ritrova NoPub */

// i video si guardano nel player di SkipCut; Indietro riporta a NoPub
function openSkipcut(id, keep) {
  const v = cache.get(id) || H.get(id) || { id };
  H.add(Object.assign({ id }, v));
  if (keep) {
    // dal pulsante: SkipCut in una nuova scheda, NoPub resta dov'è (video in pausa)
    P.pause();
    const w = window.open(`https://skipcut.com/?v=${id}&autoplay=1`, '_blank', 'noopener');
    if (w !== null || !navigator.userAgent.includes('Mobile')) return;
  }
  if (P.id) P.stop();
  if (!keep) history.replaceState(null, '', location.pathname + (lastKey && !lastKey.startsWith('#/watch') ? lastKey : '#/'));
  location.assign(`https://skipcut.com/?v=${id}&autoplay=1`);
}

/* ---------- pagine ---------- */
const CATS = [['Per te', ''], ['Scienze', 'lezione scienze spiegazione'], ['Matematica', 'matematica spiegazione lezione'], ['Storia', 'storia lezione documentario'],
  ['Italiano', 'letteratura italiana lezione'], ['Inglese', 'english lesson for italian students'], ['Informatica', 'informatica programmazione lezione'],
  ['Fisica', 'fisica spiegazione lezione'], ['Arte', 'storia dell arte lezione'], ['Geografia', 'geografia documentario'], ['Documentari', 'documentario completo italiano'], ['Musica', 'musica classica']];

async function homePage(cat = '') {
  const cont = H.list().filter(h => h.pos > 30 && h.dur > 0 && h.pos < h.dur - 20).slice(0, 12);
  view.innerHTML = `<div class="chips">${CATS.map(([n, q]) => `<button class="chip ${q === cat ? 'on' : ''}" data-cat="${esc(q)}">${n}</button>`).join('')}</div>
    ${!cat && cont.length ? `<h2 class="sec-title">Continua a guardare</h2><div class="row">${cont.map(card).join('')}</div>` : ''}
    <div id="hf">${skel(6)}</div>`;
  view.querySelector('.chips').onclick = e => { const c = e.target.closest('[data-cat]'); if (c) go('#/' + (c.dataset.cat ? '?cat=' + encodeURIComponent(c.dataset.cat) : '')); };
  const hf = $('#hf');
  try {
    let items;
    if (cat) items = (await API.search(cat)).items;
    else {
      // home personale: costruita sulle ultime ricerche, senza tendenze e trailer
      const qs = H.qs().slice(0, 3);
      if (!qs.length) qs.push('lezione spiegazione', 'documentario scienza', 'videolezione scuola');
      const parts = await Promise.allSettled(qs.map(q => API.search(q).then(r => r.items)));
      const lists = parts.filter(p => p.status === 'fulfilled').map(p => p.value);
      if (!lists.length) throw new Error();
      const seen = new Set(), watched = new Set(H.list().slice(0, 50).map(h => h.id));
      items = [];
      for (let i = 0; i < 40; i++) for (const l of lists) { const v = l[i]; if (v && !seen.has(v.id) && !watched.has(v.id) && !v.short && !(v.live && !(v.views > 50000))) { seen.add(v.id); items.push(v); } }
    }
    if (!hf.isConnected) return;
    hf.innerHTML = items.length ? `<div class="feed">${items.map(card).join('')}</div>` : emptyBox('search', 'Niente da mostrare. Prova a cercare qualcosa.');
  } catch { hf.innerHTML = netErr(); }
}
const netErr = () => `<div class="empty">${ico('x')}<div>Le istanze pubbliche non rispondono in questo momento.<br>Riprova tra poco.</div><button class="more" onclick="render()">Riprova</button></div>`;

const SFILT = [
  ['sort', [['', 'Pertinenza'], ['upload_date', 'Più recenti'], ['view_count', 'Più visti']]],
  ['date', [['', 'Sempre'], ['today', 'Oggi'], ['week', 'Settimana'], ['month', 'Mese'], ['year', 'Anno']]],
  ['dur', [['', 'Ogni durata'], ['short', 'Sotto 4 min'], ['medium', '4-20 min'], ['long', 'Oltre 20 min']]]];
async function searchPage(q, f = S.get('sfilt', {})) {
  view.innerHTML = `<div class="sfilt">${SFILT.map(([k, opts]) => `<select data-f="${k}" aria-label="${k}">${opts.map(([v, n]) => `<option value="${v}" ${(f[k] || '') === v ? 'selected' : ''}>${n}</option>`).join('')}</select>`).join('')}</div><div id="sf">${skel(6)}</div>`;
  view.querySelector('.sfilt').onchange = e => { const k = e.target.dataset.f; const nf = Object.assign({}, f, { [k]: e.target.value }); S.set('sfilt', nf); searchPage(q, nf); };
  try {
    let { items, next } = await API.search(q, null, f);
    const draw = () => {
      if (!$('#sf')) return;
      $('#sf').innerHTML = items.length ? `<div class="feed">${items.map(card).join('')}</div>${next ? '<button class="more" id="more">Altri risultati</button>' : ''}` : emptyBox('search', `Nessun risultato per “${esc(q)}” con questi filtri`);
      const m = $('#more'); if (m) m.onclick = async () => { m.textContent = 'Caricamento…'; try { const r = await API.search(q, next, f); items = items.concat(r.items.filter(v => !items.some(x => x.id === v.id))); next = r.next; draw(); } catch { m.textContent = 'Riprova'; } };
    };
    draw();
  } catch { $('#sf').innerHTML = netErr(); }
}

async function channelPage(id, name) {
  view.innerHTML = `<div class="ch-head"><span class="ava">${esc((name || '?')[0])}</span><h1>${esc(name || '')}</h1></div><div id="cf">${skel(4)}</div>`;
  try {
    let c = await API.channel(id), items = c.items, next = c.next;
    view.querySelector('.ch-head').outerHTML = `${c.banner ? `<div class="banner" style="background-image:url('${esc(c.banner)}')"></div>` : ''}
      <div class="ch-head">${avatar({ avatar: c.avatar, author: c.name || name })}<div><h1>${esc(c.name || name)}</h1><div class="sub">${c.subs > 0 ? nf.format(c.subs) + ' iscritti' : ''}</div></div></div>`;
    const draw = () => {
      $('#cf').innerHTML = `<div class="feed">${items.map(card).join('')}</div>${next ? '<button class="more" id="more">Altri video</button>' : ''}`;
      const m = $('#more'); if (m) m.onclick = async () => { m.textContent = 'Caricamento…'; const r = await API.channel(id, next); items = items.concat(r.items); next = r.next; draw(); };
    };
    draw();
  } catch {
    if (name) { const r = await API.search(name).catch(() => null); $('#cf').innerHTML = r ? `<div class="feed">${r.items.filter(v => v.author === name).concat(r.items.filter(v => v.author !== name)).map(card).join('')}</div>` : netErr(); }
    else $('#cf').innerHTML = netErr();
  }
}

function youPage(tab = S.get('youTab', 'v')) {
  const hist = H.list(), qs = H.qs();
  const groups = {};
  const now = new Date(), d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  for (const h of hist) {
    const k = h.ts >= d0 ? 'Oggi' : h.ts >= d0 - 864e5 ? 'Ieri' : h.ts >= d0 - 6 * 864e5 ? 'Questa settimana' : h.ts >= d0 - 30 * 864e5 ? 'Questo mese' : 'Più vecchi';
    (groups[k] ||= []).push(h);
  }
  view.innerHTML = `<h2 class="sec-title">Tu</h2>
    <div class="tabs"><button class="chip ${tab === 'v' ? 'on' : ''}" data-tab="v">Video visti (${hist.length})</button><button class="chip ${tab === 'q' ? 'on' : ''}" data-tab="q">Ricerche (${qs.length})</button><button class="chip ${tab === 's' ? 'on' : ''}" data-tab="s">Impostazioni</button></div>
    <div id="yb"></div>
    <div class="burn-wrap"><button class="burn" id="burn" aria-label="Tieni premuto per cancellare cronologia e ricerche">${ico('flame')}<span>Tieni premuto per bruciare la cronologia</span><i></i></button></div>`;
  const yb = $('#yb');
  if (tab === 'v') yb.innerHTML = hist.length ? Object.entries(groups).map(([k, l]) => `<div class="dayhdr">${k}</div><div class="list">${l.map(v => li(v, 1)).join('')}</div>`).join('') : emptyBox('clock', 'I video che guardi compaiono qui. Restano solo su questo dispositivo.');
  else if (tab === 'q') yb.innerHTML = qs.length ? `<ul class="sugg" style="padding:0">${qs.map(t => `<li class="recent"><button data-q="${esc(t)}">${ico('clock')}<span>${esc(t)}</span></button><button class="icon-btn" data-rmq="${esc(t)}" aria-label="Rimuovi">${ico('x')}</button></li>`).join('')}</ul>` : emptyBox('search', 'Nessuna ricerca salvata.');
  else yb.innerHTML = `<div class="set" style="margin-top:8px">
      <label><span>Salto automatico (SponsorBlock)<small>Salta sponsor, intro, finali, autopromozioni e richieste di iscrizione. Le singole voci si scelgono da Altro, sotto il video.</small></span><input type="checkbox" class="sw" data-k="sb" ${cfg.sb ? 'checked' : ''}></label>
      <label><span>Riproduzione automatica<small>A fine video parte il prossimo</small></span><input type="checkbox" class="sw" data-k="auto" ${cfg.auto ? 'checked' : ''}></label>
      <label><span>Riprendi da dove eri rimasto</span><input type="checkbox" class="sw" data-k="resume" ${cfg.resume ? 'checked' : ''}></label>
      <div class="srow"><span>Blocco pubblicità per iPhone<small>Installa l'app gratuita Userscripts, attivala in Safari e apri questo script: salta gli spot dentro il player.</small></span><a class="act on" href="./nopub-adskip.user.js" target="_blank">Script</a></div>
      <div class="srow"><span>Come funziona NoPub<small>Il video usa lo stesso player di SkipCut. Cronologia e ricerche restano solo su questo dispositivo. Per cancellarle tieni premuto il pulsante con la fiamma.</small></span></div>
    </div>`;
  view.querySelector('.tabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) { S.set('youTab', b.dataset.tab); youPage(b.dataset.tab); } };
  yb.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.del) { e.preventDefault(); H.remove(b.dataset.del); youPage('v'); }
    if (b.dataset.rmq) { H.removeQ(b.dataset.rmq); youPage('q'); }
    if (b.dataset.q) { H.addQ(b.dataset.q); go('#/search?q=' + encodeURIComponent(b.dataset.q)); }
  };
  yb.onchange = e => { const k = e.target.dataset.k; if (k) { cfg[k] = e.target.checked; saveCfg(); } if (e.target.id === 'reg') { cfg.region = e.target.value; saveCfg(); } };
  holdToBurn($('#burn'));
}

/* ---------- watch ---------- */
let W = null; // stato pagina corrente
async function watchPage(id, t) {
  const base = cache.get(id) || H.get(id) || { id };
  W = { id, v: Object.assign({}, base), related: [], sb: [] };
  const v = W.v;
  view.innerHTML = `<div class="watch"><div class="w-main"><div id="slot"></div>
    <div class="w-info"><h1 id="wTitle">${esc(v.title || 'Caricamento…')}</h1><div class="sub" id="wSub">${esc([views(v.views), v.ago].filter(Boolean).join(' · '))}</div>
      <a class="w-ch" id="wCh" href="${v.ch ? `#/channel?id=${v.ch}&n=${encodeURIComponent(v.author || '')}` : `#/search?q=${encodeURIComponent(v.author || '')}`}">${avatar(v)}<b>${esc(v.author || '')}</b></a>
      <div class="acts">
        <button class="act on" id="aSk">${ico('play')}SkipCut</button>
        <button class="act" id="aTr">${ico('doc')}Trascrizione</button>
        <button class="act" id="aDown">${ico('down')}Scarica</button>
        <button class="act" id="aShare">${ico('share')}Condividi</button>
        <button class="act" id="aPip">${ico('pip')}Finestra</button>
        <button class="act" id="aMore">${ico('more')}Altro</button>
      </div>
      <div class="desc" id="wDesc" hidden></div>
    </div></div>
    <aside class="w-side"><h2 class="sec-title" style="margin-left:14px">Prossimi</h2><div class="list" id="rel">${'<div class="li skel"><div class="thumb"></div><div class="txt"><h3>&nbsp;</h3></div></div>'.repeat(4)}</div></aside></div>`;
  $('#aDown').onclick = () => downloadSheet(id);
  $('#aPip').onclick = () => P.pip();
  $('#aShare').onclick = share;
  $('#aTr').onclick = () => transcriptSheet(id);
  $('#aMore').onclick = () => moreSheet(id);
  $('#aSk').onclick = () => openSkipcut(id, true);
  $('#wDesc').onclick = e => { if (!e.target.closest('a')) e.currentTarget.classList.toggle('open'); };

  setMini(false);
  const resumeAt = t || (cfg.resume && H.get(id)?.pos > 30 && H.get(id).pos < (H.get(id).dur || 1e9) - 20 ? H.get(id).pos : 0);
  if (P.id !== id) P.load(id, resumeAt, v).then(() => W?.id === id && P.info && (showDesc(P.info.desc), P.info.related?.length && loadRelated(id)));
  else if (t) P.seek(t);
  placePlayer();

  // dettagli mancanti
  if (!v.title) API.oembed(id).then(o => { if (W?.id === id && o.title && !v.title) { Object.assign(v, o); fillInfo(); loadRelated(id); } });
  if (P.info?.desc) showDesc(P.info.desc);
  loadRelated(id);
  fetch(`https://sponsor.ajay.app/api/skipSegments?videoID=${id}&categories=${encodeURIComponent(JSON.stringify(Object.keys(SB)))}`)
    .then(r => r.ok ? r.json() : []).then(s => { if (W?.id === id) W.sb = s.map(x => ({ a: x.segment[0], b: x.segment[1], c: x.category })); }).catch(() => {});
}
function fillInfo() {
  const v = W.v; if (!v) return;
  $('#wTitle') && ($('#wTitle').textContent = v.title || '');
  const ch = $('#wCh'); if (ch && v.author) { ch.querySelector('b').textContent = v.author; if (!v.ch) ch.href = '#/search?q=' + encodeURIComponent(v.author); const a = ch.querySelector('span.ava'); if (a) a.textContent = v.author[0]; }
  $('#miniTitle').textContent = v.title || ''; $('#miniAuthor').textContent = v.author || '';
  if (P.id === W.id) H.patch(P.id, { title: v.title, author: v.author });
  P.meta();
}
function showDesc(d) {
  const el = $('#wDesc'); if (!el || !d) return;
  const txt = d.replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '');
  el.innerHTML = esc(txt).replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
  el.hidden = false;
}
async function loadRelated(id) {
  let rel = P.info?.related || [];
  if (W?.id !== id) return;
  if (!rel.length) {
    const v = W.v, q = v.author || (v.title || '').split(/[|\-–(]/)[0];
    if (q) try { rel = (await API.search(q)).items; } catch {}
    if (rel.length < 8 && v.title) try { rel = rel.concat((await API.search(v.title.split(/[|(]/)[0])).items); } catch {}
  }
  if (W?.id !== id) return;
  const seen = new Set([id]);
  W.related = rel.filter(r => !seen.has(r.id) && seen.add(r.id) && !r.short);
  $('#rel').innerHTML = W.related.length ? W.related.slice(0, 30).map(r => li(r)).join('') : '<div class="sub" style="padding:8px 0">Nessun suggerimento disponibile.</div>';
}

function share() {
  const v = W?.v || {}, url = `${location.origin}${location.pathname}#/watch?v=${P.id}`;
  if (navigator.share) navigator.share({ title: v.title || 'NoPub', url }).catch(() => {});
  else navigator.clipboard?.writeText(url).then(() => toast('Link copiato'));
}

function spinMsg() { const m = $('#pmsg'); m.innerHTML = '<div class="spin" style="margin:0"></div>'; m.hidden = false; }


/* trascrizione: sottotitoli del video come testo, con tempi cliccabili */
function parseVTT(str) {
  const out = [];
  for (const b of str.replace(/\r/g, '').split(/\n\n+/)) {
    const m = b.match(/(?:(\d+):)?(\d+):(\d+)[.,]\d+\s*-->/); if (!m) continue;
    const t = (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3];
    let tx = b.split('\n').filter(l => l && !l.includes('-->') && !/^\d+$/.test(l) && !/^(WEBVTT|Kind:|Language:|NOTE)/.test(l)).join(' ')
      .replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
    const prev = out.at(-1)?.text || '';
    if (prev && tx.startsWith(prev)) tx = tx.slice(prev.length).trim();
    if (tx && tx !== prev) out.push({ t, text: tx });
  }
  return out;
}
function parseTTML(str) {
  const doc = new DOMParser().parseFromString(str, 'text/xml'), out = [];
  const sec = v => { if (!v) return 0; if (/s$/.test(v)) return parseFloat(v); if (/ms$/.test(v)) return parseFloat(v) / 1000; const p = v.split(':').map(parseFloat); return p.reduce((a, x) => a * 60 + x, 0); };
  for (const p of doc.getElementsByTagName('p')) {
    const begin = p.getAttribute('begin') ?? (p.getAttribute('t') != null ? (+p.getAttribute('t') / 1000) + 's' : null);
    const tx = (p.innerHTML.replace(/<br[^>]*>/g, ' ').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ')).trim();
    const prev = out.at(-1)?.text || '';
    if (tx && tx !== prev) out.push({ t: sec(begin), text: tx });
  }
  return out;
}
const parseSubs = str => /^\s*WEBVTT/.test(str) ? parseVTT(str) : /^\s*</.test(str) ? parseTTML(str) : parseVTT(str);
const mmss = t => { t = Math.floor(t); const h = t / 3600 | 0, m = (t % 3600) / 60 | 0, x = t % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
async function transcriptSheet(id) {
  const b = sheet(`<h2>Trascrizione</h2><p class="note">${esc(W?.v?.title || '')}</p><div id="trb"><div class="spin"></div></div>`);
  let info = P.info;
  if (!info?.subs?.length) { S.del('deadStreams'); info = await API.streams(id).catch(() => null); if (info && P.id === id && !P.info) P.info = info; }
  const box = $('#trb', b); if (!box) return;
  const subs = info?.subs || [];
  if (!subs.length) {
    box.innerHTML = `<p class="note">Non riesco a leggere i sottotitoli di questo video da qui. Puoi aprire la trascrizione completa su un sito esterno.</p>
      <a class="opt" href="https://youtubetotranscript.com/transcript?v=${id}" target="_blank" rel="noopener">${ico('doc')}Apri la trascrizione</a>
      <button class="opt" id="trRetry">${ico('loop')}Riprova</button>`;
    $('#trRetry', b).onclick = () => transcriptSheet(id);
    return;
  }
  const pick = subs.find(x => /^it/.test(x.lang) && !/automatic/.test(x.name)) || subs.find(x => /^it/.test(x.lang)) || subs.find(x => /^en/.test(x.lang)) || subs[0];
  const load = async sub => {
    box.innerHTML = '<div class="spin"></div>';
    let cues = [];
    try { const r = await fetch(sub.url); cues = parseSubs(await r.text()); } catch {}
    if (!cues.length && /fmt=ttml/.test(sub.url)) try { const r = await fetch(sub.url.replace('fmt=ttml', 'fmt=vtt')); cues = parseSubs(await r.text()); } catch {}
    const name = (W?.v?.title || id).replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 80) || id;
    const txtT = cues.map(c => `[${mmss(c.t)}] ${c.text}`).join('\n'), txt = cues.map(c => c.text).join(' ');
    const dl = (data, suffix) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'text/plain;charset=utf-8' })); a.download = `${name}${suffix}.txt`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
    box.innerHTML = `${subs.length > 1 ? `<div class="srow" style="padding:0 18px 8px"><select id="trLang" style="width:100%">${subs.map((x, i) => `<option value="${i}" ${x === sub ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>` : ''}
      <div class="acts" style="margin:0 0 8px;padding:0 18px"><button class="act" id="trDl">${ico('down')}Scarica con tempi</button><button class="act" id="trDl2">${ico('down')}Solo testo</button><button class="act" id="trCp">${ico('link')}Copia</button></div>
      ${cues.length ? `<div class="tr">${cues.map(c => `<button class="tr-row" data-t="${c.t}"><span>${mmss(c.t)}</span>${esc(c.text)}</button>`).join('')}</div>` : '<p class="note">Sottotitoli vuoti.</p>'}`;
    $('#trDl', b).onclick = () => dl(txtT, ' - trascrizione');
    $('#trDl2', b).onclick = () => dl(txt, ' - testo');
    $('#trCp', b).onclick = () => navigator.clipboard?.writeText(txtT).then(() => toast('Testo copiato'));
    const sel = $('#trLang', b); if (sel) sel.onchange = () => load(subs[+sel.value]);
    const tr = $('.tr', b); if (tr) tr.onclick = e => { const r = e.target.closest('[data-t]'); if (r && P.id === id) { P.seek(+r.dataset.t); P.play(); } };
  };
  load(pick);
}

/* scudo pubblicità: se nel player di YouTube parte uno spot (il tempo del video resta fermo mentre "suona"),
   lo copre con la copertina e toglie l'audio finché non riparte il video vero */
const AD = { t: -1, still: 0, on: false, muted: false, ok: 0 };
setInterval(() => {
  const y = P.yt;
  if (P.mode !== 'yt' || !y?.getPlayerState) return;
  const st = y.getPlayerState(), t = y.getCurrentTime?.() || 0, d = y.getDuration?.() || 0;
  AD.still = st === 1 && Math.abs(t - AD.t) < 0.05 ? AD.still + 250 : 0;
  AD.t = t;
  // durata attesa del video (dalla ricerca o dalla cronologia): se il player ne suona uno di durata diversa, è uno spot
  const exp = (W?.id === P.id && W.v?.dur) || H.get(P.id)?.dur || cache.get(P.id)?.dur || 0;
  const wrongDur = st === 1 && exp > 30 && d > 0 && Math.abs(d - exp) > 3;
  const isAd = wrongDur || AD.still >= 1000;
  const cover = $('#adCover');
  if (isAd) {
    AD.ok = 0;
    if (!AD.on) {
      AD.on = true;
      if (!y.isMuted()) { y.mute(); AD.muted = true; }
      cover.style.backgroundImage = `url(https://i.ytimg.com/vi/${P.id}/hqdefault.jpg)`; cover.hidden = false;
    }
  } else if (AD.on && st === 1 && ++AD.ok >= 3) {
    AD.on = false; AD.ok = 0; cover.hidden = true;
    if (AD.muted) { y.unMute(); AD.muted = false; }
  }
}, 250);

/* menu Altro: le funzioni meno usate, in un posto solo */
function moreSheet(id) {
  const b = sheet(`<h2>Altro</h2><div class="menu">
    <button data-m="timer">${ico('moon')}<span>Timer di spegnimento</span></button>
    <button data-m="sb">${ico('shield')}<span>Salta intro e sponsor<small>${cfg.sb ? 'attivo' : 'spento'}</small></span></button>
    <button data-m="loop">${ico('loop')}<span>Ripeti video<small>${P.loop ? 'attivo' : 'spento'}</small></span></button>
    <button data-m="sk">${ico('play')}<span>Apri con SkipCut</span></button>
    <a href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener">${ico('yt')}<span>Apri su YouTube</span></a></div>`);
  b.onclick = e => {
    const m = e.target.closest('[data-m]')?.dataset.m; if (!m) return;
    if (m === 'timer') timerSheet();
    if (m === 'sb') sbSheet();
    if (m === 'loop') { P.loop = !P.loop; closeSheet(); toast(P.loop ? 'Ripeti attivo' : 'Ripeti spento'); }
    if (m === 'sk') openSkipcut(id, true);
  };
}

/* cosa saltare in automatico (dati SponsorBlock) */
function sbSheet() {
  const n = W?.sb?.length || 0;
  const b = sheet(`<h2>Salta in automatico</h2><p class="note">${n ? `In questo video ci sono ${n} parti segnalate.` : 'Per questo video non ci sono ancora parti segnalate.'}</p>
    <div class="set" style="margin:8px 14px">
      <label><span><b>Salto automatico</b></span><input type="checkbox" class="sw" data-all ${cfg.sb ? 'checked' : ''}></label>
      ${Object.entries(SB).map(([k, t]) => `<label><span>${t}</span><input type="checkbox" class="sw" data-c="${k}" ${cfg.sbCats[k] ? 'checked' : ''}></label>`).join('')}
    </div>`);
  b.onchange = e => {
    if (e.target.dataset.all != null) cfg.sb = e.target.checked;
    if (e.target.dataset.c) cfg.sbCats[e.target.dataset.c] = e.target.checked;
    saveCfg();
  };
}

/* ---------- timer di spegnimento ---------- */
let sleepT = null, sleepEnd = 0;
function timerSheet() {
  const left = sleepEnd > Date.now() ? Math.ceil((sleepEnd - Date.now()) / 60e3) : 0;
  const b = sheet(`<h2>Timer di spegnimento</h2><p class="note">${left ? `Si ferma tra ${left} min.` : 'Mette in pausa il video dopo il tempo scelto.'}</p>
    ${[15, 30, 45, 60, 90].map(m => `<button class="opt" data-m="${m}">${ico('moon')}${m} minuti</button>`).join('')}
    <button class="opt" data-m="end">${ico('clock')}Alla fine del video</button>
    ${left || P.stopAtEnd ? `<button class="opt" data-m="0">${ico('x')}Disattiva timer</button>` : ''}`);
  b.onclick = e => {
    const m = e.target.closest('[data-m]')?.dataset.m; if (m == null) return;
    clearTimeout(sleepT); sleepEnd = 0; P.stopAtEnd = false;
    if (m === 'end') { P.stopAtEnd = true; toast('Si ferma alla fine del video'); }
    else if (+m) { sleepEnd = Date.now() + m * 60e3; sleepT = setTimeout(() => { P.pause(); sleepEnd = 0; toast('Timer scaduto: pausa'); }, m * 60e3); toast(`Timer: ${m} minuti`); }
    else toast('Timer disattivato');
    const tl = document.querySelector('#aTimer span'); if (tl) tl.textContent = sleepEnd || P.stopAtEnd ? 'Timer attivo' : 'Timer';
    closeSheet();
  };
}

/* ---------- download ---------- */
const sizeTxt = b => b > 0 ? (b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : (b / 1e6).toFixed(0) + ' MB') : '';
const fmtName = f => (/webm/i.test(f.mime || f.fmt) ? 'WEBM' : /mp4|m4a|mpeg_4/i.test(f.mime || f.fmt) ? (f.kind === 'audio' ? 'M4A' : 'MP4') : String(f.fmt || '').toUpperCase().slice(0, 5));
async function downloadSheet(id) {
  const yt = 'https://www.youtube.com/watch?v=' + id;
  const name = (W?.v?.title || id).replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 80) || id;
  const b = sheet(`<h2>Scarica</h2><p class="note">${esc(W?.v?.title || '')}</p><div id="dl"><div class="spin"></div></div>`);
  let info = P.info;
  if (!info?.files?.length) { S.del('deadStreams'); info = await API.streams(id).catch(() => null); }
  const dl = $('#dl', b); if (!dl) return;
  const opt = (url, tag, label, small, dlname) => `<a class="opt" href="${esc(url)}" ${dlname ? `download="${esc(dlname)}"` : ''} target="_blank" rel="noopener"><span class="tag">${tag}</span>${esc(label)}<small>${esc(small || '')}</small></a>`;
  let html = '';
  if (info?.files) info.files = info.files.filter(f => !/m3u8|hls/i.test(f.url + ' ' + f.fmt)).map(f => Object.assign(f, { q: String(f.q || '').replace('LBRY', 'Odysee') }));
  if (info?.files?.length) {
    const qn = f => parseInt(f.q) || 0;
    const av = info.files.filter(f => f.kind === 'av').sort((a, b) => qn(b) - qn(a));
    const au = info.files.filter(f => f.kind === 'audio').sort((a, b) => qn(b) - qn(a));
    const vo = info.files.filter(f => f.kind === 'video').sort((a, b) => qn(b) - qn(a));
    const ext = f => fmtName(f).toLowerCase();
    if (av.length) html += `<div class="grp">Video con audio</div>` + av.map(f => opt(f.url, fmtName(f), f.q, sizeTxt(f.size), `${name}.${ext(f)}`)).join('');
    if (au.length) html += `<div class="grp">Solo audio</div>` + au.map(f => opt(f.url, fmtName(f), f.q, sizeTxt(f.size), `${name}.${ext(f)}`)).join('');
    if (vo.length) html += `<div class="grp">Solo video (senza audio)</div>` + vo.slice(0, 10).map(f => opt(f.url, fmtName(f), f.q, sizeTxt(f.size), `${name}.${ext(f)}`)).join('');
    html += `<p class="note">Su iPhone il file si apre in una nuova scheda: tocca Condividi → Salva su File o Salva video.</p>`;
  } else html += `<p class="note">YouTube in questo momento non dà i file diretti alle istanze pubbliche. Usa Cobalt: il link viene copiato, scegli il formato lì.</p>`;
  {
    html += `<div class="grp">Tutte le qualità con Cobalt</div>
      <button class="opt" data-cobalt="auto"><span class="tag">MP4</span>Video (fino a 4K)<small>H.264 / VP9 / AV1</small></button>
      <button class="opt" data-cobalt="audio"><span class="tag">MP3</span>Solo audio<small>anche OGG, WAV, OPUS</small></button>
      <button class="opt" data-cobalt="mute"><span class="tag">MUTE</span>Video senza audio</button>`;
  }
  html += `<div class="grp">Immagine</div>${opt(`https://i.ytimg.com/vi/${id}/maxresdefault.jpg`, 'JPG', 'Miniatura HD', '1280×720')}
    <button class="opt" data-copy="${esc(yt)}">${ico('link')}Copia link YouTube</button>`;
  dl.innerHTML = html;
  b.onclick = async e => {
    const c = e.target.closest('[data-cobalt],[data-copy]'); if (!c) return;
    const url = c.dataset.copy || yt;
    if (!c.dataset.copy) window.open('https://cobalt.tools/#' + url, '_blank', 'noopener');
    navigator.clipboard?.writeText(url).catch(() => {});
    if (c.dataset.copy) { toast('Link copiato'); return; }
    toast('Link copiato: incollalo in Cobalt se non compare', 3500);
  };
}

/* ---------- player ---------- */
const box = $('#pbox'), vid = $('#vid');
let ytApi = null;
function loadYT() {
  if (ytApi) return ytApi;
  ytApi = new Promise(res => {
    window.onYouTubeIframeAPIReady = () => res(window.YT);
    const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; document.head.append(s);
  });
  return ytApi;
}

/* shaka-player (Google, open source): riproduce DASH con MediaSource, su iPhone con ManagedMediaSource */
let shakaP;
function loadShaka() {
  return shakaP ||= new Promise(r => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/shaka-player@4.12/dist/shaka-player.compiled.js';
    s.onload = () => { try { shaka.polyfill.installAll(); r(shaka.Player.isBrowserSupported() ? shaka : null); } catch { r(null); } };
    s.onerror = () => { shakaP = null; r(null); };
    document.head.append(s);
  });
}
const xa = u => String(u).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
function buildMpd(j) {
  const ok = x => x.url && x.initEnd > 0 && x.indexEnd > 0 && /mp4/.test(x.mimeType || '');
  const vs = (j.videoStreams || []).filter(x => x.videoOnly && ok(x) && /^avc1/.test(x.codec || ''));
  const as = (j.audioStreams || []).filter(x => ok(x) && (!x.audioTrackType || /ORIGINAL/i.test(x.audioTrackType)));
  if (!vs.length || !as.length || !(j.duration > 0)) return null;
  const rep = (x, i, t) => `<Representation id="${t}${i}" codecs="${xa(x.codec)}" bandwidth="${x.bitrate || 100000}"${t === 'v' ? ` width="${x.width || 0}" height="${x.height || 0}" frameRate="${x.fps || 30}"` : ''}><BaseURL>${xa(x.url)}</BaseURL><SegmentBase indexRange="${x.indexStart}-${x.indexEnd}"><Initialization range="${x.initStart}-${x.initEnd}"/></SegmentBase></Representation>`;
  return `<?xml version="1.0"?><MPD xmlns="urn:mpeg:dash:schema:mpd:2011" profiles="urn:mpeg:dash:profile:full:2011" minBufferTime="PT1.5S" type="static" mediaPresentationDuration="PT${j.duration}S"><Period>`
    + `<AdaptationSet mimeType="audio/mp4" contentType="audio" subsegmentAlignment="true">${as.map((x, i) => rep(x, i, 'a')).join('')}</AdaptationSet>`
    + `<AdaptationSet mimeType="video/mp4" contentType="video" subsegmentAlignment="true">${vs.map((x, i) => rep(x, i, 'v')).join('')}</AdaptationSet></Period></MPD>`;
}

const P = {
  id: null, mode: null, yt: null, info: null, loop: false, stopAtEnd: false, wantPlay: false, lastSave: 0,
  async load(id, start, v) {
    this.id = id; this.info = null; this.wantPlay = true; this.retried = false;
    box.hidden = false; $('#pmsg').hidden = true;
    try { this.yt?.stopVideo?.(); } catch {}
    vid.pause();
    $('#miniTitle').textContent = v.title || ''; $('#miniAuthor').textContent = v.author || '';
    H.add(Object.assign({ id }, v));
    if (this.yt) try { this.yt.getIframe().hidden = true; } catch {}
    vid.hidden = true; spinMsg();
    // Player come SkipCut: player ufficiale di YouTube creato una volta, poi loadVideoById
    this.ytPlay(id, start);
    // dati extra (trascrizione, download, descrizione) in background, senza bloccare il video
    return API.streams(id).then(i => { if (this.id === id) this.info = i; }).catch(() => {});
  },
  async ytPlay(id, start) {
    const YT = await loadYT(); if (this.id !== id) return;
    this.mode = 'yt'; $('#pmsg').hidden = true;
    vid.pause(); vid.removeAttribute('src'); vid.hidden = true;
    if ($('#pif')) { $('#pif').hidden = true; $('#pif').src = 'about:blank'; }
    this.sp?.unload().catch(() => {});
    if (!this.yt) await new Promise(r => {
      this.yt = new YT.Player('ytp', {
        height: '100%', width: '100%', videoId: '',
        playerVars: { autoplay: 1, mute: 0, playsinline: 1, rel: 0, modestbranding: 1, controls: 1, fs: 1, disablekb: 0, iv_load_policy: 3, cc_load_policy: 0, origin: location.origin, enablejsapi: 1 },
        events: { onReady: () => r(), onStateChange: e => this.onState(e.data), onError: e => this.ytErr(e.data) }
      });
    });
    if (this.id !== id) return;
    this.yt.getIframe().hidden = false;
    this.yt.loadVideoById({ videoId: id, startSeconds: start || 0 });
    this.meta();
  },
  ytErr(code) {
    // 101/150: l'autore non permette il video fuori da YouTube
    const id = this.id; if (!id) return;
    const m = $('#pmsg');
    m.innerHTML = `<div class="blk" style="background-image:url(https://i.ytimg.com/vi/${id}/hqdefault.jpg)"><div><p>${code === 101 || code === 150 ? 'YouTube non fa partire questo video qui' : 'Il video non parte'}</p><button class="act on" id="pSk">${ico('play')}Prova con SkipCut</button></div></div>`;
    m.hidden = false; $('#pSk').onclick = () => openSkipcut(id, true);
  },
  async dash(j, start) {
    const mpd = buildMpd(j); if (!mpd) return false;
    const sk = await loadShaka(); if (!sk) return false;
    if (!this.sp) { this.sp = new sk.Player(); await this.sp.attach(vid); this.sp.configure({ streaming: { bufferingGoal: 30, rebufferingGoal: 2 }, abr: { enabled: true } }); }
    if ($('#pif')) { $('#pif').hidden = true; $('#pif').src = 'about:blank'; }
    this.mode = 'native'; vid.hidden = false; vid.disableRemotePlayback = true;
    const url = URL.createObjectURL(new Blob([mpd], { type: 'application/dash+xml' }));
    await this.sp.load(url, start || 0, 'application/dash+xml');
    vid.play().catch(() => {});
    this.meta();
    return true;
  },
  piped(id, start) {
    this.sp?.unload().catch(() => {});
    this.mode = 'piped';
    vid.pause(); vid.removeAttribute('src'); vid.hidden = true;
    let f = $('#pif');
    if (!f) { f = document.createElement('iframe'); f.id = 'pif'; f.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen'); f.setAttribute('allowfullscreen', ''); box.prepend(f); }
    f.hidden = false;
    f.src = `${this.front}/embed/${id}?autoplay=1${start ? '&t=' + Math.floor(start) : ''}`;
    this.t0 = Date.now() - (start || 0) * 1000;
  },
  pickSrc(info) {
    const canHls = vid.canPlayType('application/vnd.apple.mpegurl');
    if (info.hls && canHls) return info.hls;
    const av = info.files.filter(f => f.kind === 'av' && /mp4/i.test(f.mime || f.fmt)).sort((a, b) => (parseInt(b.q) || 0) - (parseInt(a.q) || 0));
    return av[0]?.url;
  },
  native(src, start) {
    this.mode = 'native';
    if (this.yt) try { this.yt.stopVideo(); } catch {}
    if ($('#pif')) { $('#pif').hidden = true; $('#pif').src = 'about:blank'; } vid.hidden = false;
    vid.src = src; vid.loop = false;
    vid.addEventListener('loadedmetadata', () => { if (start) vid.currentTime = start; }, { once: true });
    vid.play().catch(() => {});
    this.meta();
  },
  onState(s) {
    // 0 fine, 1 play, 2 pausa
    if (s === 1) {
      this.wantPlay = true; this.syncBtn();
      const d = this.yt.getVideoData?.();
      if (W && W.id === this.id && d?.title && !W.v.title) { W.v.title = d.title; W.v.author = d.author; H.patch(this.id, { title: d.title, author: d.author }); fillInfo(); loadRelated(this.id); }
    }
    if (s === 2) this.syncBtn();
    if (s === 0) this.ended();
  },
  ended() {
    H.patch(this.id, { pos: 0 });
    if (this.loop) { this.seek(0); this.play(); return; }
    if (this.stopAtEnd) { this.stopAtEnd = false; toast('Timer: fine video'); return; }
    if (cfg.auto && W?.related?.length) go(`#/watch?v=${W.related[0].id}`);
  },
  play() { this.wantPlay = true; if (this.mode === 'native') vid.play().catch(() => {}); else this.yt?.playVideo?.(); },
  pause() { this.wantPlay = false; if (this.mode === 'native') vid.pause(); else this.yt?.pauseVideo?.(); },
  paused() { if (this.mode === 'piped') return false; return this.mode === 'native' ? vid.paused : this.yt?.getPlayerState?.() !== 1; },
  time() { if (this.mode === 'piped') return (Date.now() - this.t0) / 1000; return this.mode === 'native' ? vid.currentTime : this.yt?.getCurrentTime?.() || 0; },
  dur() { if (this.mode === 'piped') return W?.v?.dur || 0; return this.mode === 'native' ? vid.duration || 0 : this.yt?.getDuration?.() || 0; },
  seek(t) { if (this.mode === 'piped') return this.piped(this.id, t); if (this.mode === 'native') vid.currentTime = t; else this.yt?.seekTo?.(t, true); },
  stop() {
    this.pause(); if (this.yt) try { this.yt.stopVideo(); } catch {}
    vid.removeAttribute('src'); vid.load();
    if ($('#pif')) $('#pif').src = 'about:blank';
    this.sp?.unload().catch(() => {});
    this.id = null; box.hidden = true; setMini(true);
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
  },
  async pip() {
    if (this.mode === 'native') {
      try {
        if (vid.webkitSupportsPresentationMode?.('picture-in-picture')) vid.webkitSetPresentationMode(vid.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture');
        else if (document.pictureInPictureElement) await document.exitPictureInPicture();
        else await vid.requestPictureInPicture();
        return;
      } catch {}
    }
    sheet(`<h2>Guardare in una finestra</h2>
      <p class="note">La finestra la apre l'iPhone:</p>
      <div class="opt">${ico('play')}1. Avvia il video</div>
      <div class="opt">${ico('pip')}2. Tocca l'icona schermo intero nel player</div>
      <div class="opt">${ico('home')}3. Torna alla Home o apri un'altra app: il video resta in una finestra</div>
      <p class="note">Su Mac e PC: tasto destro due volte sul video, poi Picture in Picture.</p>`);
  },
  meta() {
    if (!('mediaSession' in navigator) || this.mode !== 'native') return;
    const v = W?.v || {};
    navigator.mediaSession.metadata = new MediaMetadata({ title: v.title || 'NoPub', artist: v.author || '', artwork: [{ src: thumb(this.id), sizes: '480x360', type: 'image/jpeg' }] });
    const ms = navigator.mediaSession, set = (a, f) => { try { ms.setActionHandler(a, f); } catch {} };
    set('play', () => this.play()); set('pause', () => this.pause());
    set('seekbackward', d => this.seek(Math.max(0, this.time() - (d.seekOffset || 10))));
    set('seekforward', d => this.seek(this.time() + (d.seekOffset || 10)));
    set('seekto', d => this.seek(d.seekTime));
    set('nexttrack', W?.related?.length ? () => go(`#/watch?v=${W.related[0].id}`) : null);
  },
  syncBtn() { $('#miniPlay use').setAttribute('href', this.paused() ? '#i-play' : '#i-pause'); }
};

/* audio a schermo spento (player nativo): se iOS mette in pausa mentre la pagina è nascosta, riparte */
vid.addEventListener('pause', () => {
  P.syncBtn();
  if (document.hidden && P.wantPlay && !vid.ended) setTimeout(() => vid.play().catch(() => {}), 50);
});
vid.addEventListener('play', () => P.syncBtn());
vid.addEventListener('ended', () => P.ended());
vid.addEventListener('error', () => { if (P.mode === 'native' && P.id) P.piped(P.id, vid.currentTime || 0); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden && P.mode === 'yt' && P.wantPlay) [300, 900, 1800].forEach(t => setTimeout(() => { if (document.hidden && P.wantPlay) P.yt?.playVideo?.(); }, t));
  if (document.hidden && P.mode === 'native' && P.wantPlay && !document.pictureInPictureElement && vid.webkitPresentationMode !== 'picture-in-picture') {
    try { if (vid.webkitSupportsPresentationMode?.('picture-in-picture')) vid.webkitSetPresentationMode('picture-in-picture'); } catch {}
  }
});

/* ciclo: salva posizione, SponsorBlock, barra mini */
setInterval(() => {
  if (!P.id) return;
  const t = P.time(), d = P.dur();
  if (cfg.sb && P.mode !== 'piped' && W?.id === P.id) for (const g of W.sb) if (cfg.sbCats[g.c] && t >= g.a && t < g.b - 0.5) { P.seek(g.b); break; }
  if (d > 0) $('#miniProg').style.width = (t / d * 100) + '%';
  if (!AD.on && Date.now() - P.lastSave > 4000 && t > 0) { P.lastSave = Date.now(); H.patch(P.id, { pos: Math.floor(t), dur: H.get(P.id)?.dur || (d > 0 ? Math.floor(d) : undefined) }); }
}, 500);

/* posizione del player: sopra lo slot della pagina, oppure mini */
function setMini(on) {
  const has = !!P.id && on;
  document.body.classList.toggle('mini', has);
  document.body.classList.toggle('has-mini', has);
  $('#mini').hidden = !has;
  if (has) { box.style.cssText = ''; P.syncBtn(); $('#miniPlay').hidden = P.mode === 'piped'; }
  else placePlayer();
}
function placePlayer() {
  const s = $('#slot');
  if (!s || document.body.classList.contains('mini') || box.hidden) return;
  const r = s.getBoundingClientRect();
  box.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;border-radius:${getComputedStyle(s).borderRadius}`;
}
let rafP = 0;
const schedPlace = () => { cancelAnimationFrame(rafP); rafP = requestAnimationFrame(placePlayer); };
addEventListener('resize', schedPlace); addEventListener('scroll', schedPlace, { passive: true });
addEventListener('orientationchange', () => setTimeout(placePlayer, 300));
$('#miniOpen').onclick = () => P.id && go('#/watch?v=' + P.id);
$('#miniPlay').onclick = () => { P.paused() ? P.play() : P.pause(); setTimeout(() => P.syncBtn(), 300); };
$('#miniClose').onclick = () => P.stop();

/* ---------- reset con le fiamme ---------- */
function holdToBurn(btn) {
  let t;
  const start = e => { e.preventDefault(); btn.classList.add('hold'); t = setTimeout(() => { btn.classList.remove('hold'); burn(); }, 1200); };
  const end = () => { clearTimeout(t); btn.classList.remove('hold'); };
  btn.addEventListener('pointerdown', start);
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => btn.addEventListener(ev, end));
  btn.addEventListener('keydown', e => { if (e.key === 'Enter' && confirm('Cancellare cronologia e ricerche?')) burn(); });
  btn.addEventListener('contextmenu', e => e.preventDefault());
}
function wipe() { S.del('hist'); S.del('srch'); S.del('youTab'); cache.clear(); }
function burn() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { wipe(); youPage(); toast('Cronologia cancellata'); return; }
  const cv = $('#fire'), dpr = Math.min(2, devicePixelRatio || 1);
  const W0 = innerWidth, H0 = innerHeight;
  cv.width = W0 * dpr; cv.height = H0 * dpr; cv.hidden = false;
  const c = cv.getContext('2d'); c.scale(dpr, dpr);
  // sprite di fiamma pre-disegnato
  const sp = document.createElement('canvas'); sp.width = sp.height = 64;
  const g = sp.getContext('2d'), rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  rg.addColorStop(0, 'rgba(255,250,220,1)'); rg.addColorStop(.25, 'rgba(255,200,60,.9)'); rg.addColorStop(.55, 'rgba(255,90,10,.55)'); rg.addColorStop(1, 'rgba(120,0,0,0)');
  g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
  const parts = [], embers = [];
  const T = 2300, t0 = performance.now();
  let wiped = false;
  if (navigator.vibrate) navigator.vibrate([30, 40, 60]);
  (function frame(now) {
    const p = Math.min(1, (now - t0) / T);
    const line = H0 * (1.05 - p * 1.25); // il fronte del fuoco sale
    c.clearRect(0, 0, W0, H0);
    // cenere sotto il fronte
    const ash = c.createLinearGradient(0, line, 0, line + 140);
    ash.addColorStop(0, 'rgba(20,6,0,.0)'); ash.addColorStop(.35, 'rgba(15,5,2,.92)'); ash.addColorStop(1, '#0a0705');
    c.fillStyle = ash; c.fillRect(0, line, W0, H0 - line + 10);
    // bordo bruciato incandescente
    c.globalCompositeOperation = 'lighter';
    const n = p < 1 ? Math.ceil(W0 / 16) : 0;
    for (let i = 0; i < n; i++) parts.push({ x: Math.random() * W0, y: line + 10 + Math.random() * 40, vx: (Math.random() - .5) * 1.2, vy: -(2 + Math.random() * 4.5), s: 34 + Math.random() * 60, l: 0, m: 16 + Math.random() * 26 });
    if (p < 1 && Math.random() < .7) for (let i = 0; i < 6; i++) embers.push({ x: Math.random() * W0, y: line + Math.random() * 60, vx: (Math.random() - .5) * 3, vy: -(4 + Math.random() * 7), l: 0, m: 40 + Math.random() * 40 });
    for (let i = parts.length - 1; i >= 0; i--) {
      const q = parts[i]; q.l++; q.x += q.vx + Math.sin((q.y + now / 4) / 40) * .8; q.y += q.vy; q.s *= .985;
      const a = 1 - q.l / q.m; if (a <= 0) { parts.splice(i, 1); continue; }
      c.globalAlpha = a * .5; c.drawImage(sp, q.x - q.s / 2, q.y - q.s / 2, q.s, q.s * 1.4);
    }
    c.fillStyle = '#ffb347';
    for (let i = embers.length - 1; i >= 0; i--) {
      const q = embers[i]; q.l++; q.x += q.vx; q.y += q.vy; q.vy *= .99;
      const a = 1 - q.l / q.m; if (a <= 0) { embers.splice(i, 1); continue; }
      c.globalAlpha = a; c.fillRect(q.x, q.y, 2, 2);
    }
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    if (p > .85 && !wiped) { wiped = true; wipe(); if (route().path === '/you') youPage(); }
    if (p < 1 || parts.length || embers.length) requestAnimationFrame(frame);
    else {
      cv.style.transition = 'opacity .6s'; cv.style.opacity = '0';
      setTimeout(() => { cv.hidden = true; cv.style.cssText = ''; toast('Cronologia e ricerche bruciate'); }, 650);
    }
  })(t0);
}

/* ---------- avvio ---------- */
(function boot() {
  // compatibilità con link tipo ?v=ID (come skipcut) o link condivisi
  const u = new URLSearchParams(location.search);
  const id = u.get('v') || ytId(u.get('url') || u.get('text') || '');
  if (id) { history.replaceState(null, '', location.pathname + `#/watch?v=${id}${u.get('t') ? '&t=' + parseInt(u.get('t')) : ''}`); }
  $('#navSearch').addEventListener('click', e => { e.preventDefault(); openSearch(); });
  addEventListener('keydown', e => {
    if (e.key === '/' && layer.hidden && !/input|select|textarea/i.test(document.activeElement.tagName)) { e.preventDefault(); openSearch(); }
    if (e.key === 'Escape') { if (!layer.hidden) closeSearch(); else closeSheet(); }
  });
  render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
})();
