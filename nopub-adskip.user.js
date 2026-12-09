// ==UserScript==
// @name         NoPub salta pubblicità
// @description  Toglie le pubblicità dal player di YouTube, anche dentro NoPub e SkipCut
// @version      2.0
// @match        *://www.youtube.com/*
// @match        *://m.youtube.com/*
// @match        *://www.youtube-nocookie.com/*
// @run-at       document-start
// @inject-into  page
// @grant        none
// ==/UserScript==
(function () {
  // 1. Come i filtri json-prune di uBlock Origin: il player riceve la risposta senza pubblicità
  const KEYS = ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams'];
  const clean = o => {
    if (!o || typeof o !== 'object') return o;
    for (const k of KEYS) if (k in o) delete o[k];
    if (o.playerResponse) clean(o.playerResponse);
    if (Array.isArray(o)) o.forEach(clean);
    return o;
  };
  const parse = JSON.parse;
  JSON.parse = function () { return clean(parse.apply(this, arguments)); };
  const rj = Response.prototype.json;
  Response.prototype.json = function () { return rj.call(this).then(clean); };
  let ipr;
  try { Object.defineProperty(window, 'ytInitialPlayerResponse', { configurable: true, get: () => ipr, set: v => { ipr = clean(v); } }); } catch {}

  // 2. Nasconde banner e riquadri pubblicitari
  const s = document.createElement('style');
  s.textContent = `.ytp-ad-overlay-container,.ytp-ad-image-overlay,.ytp-ad-text-overlay,.ytp-ad-module,
    ytd-ad-slot-renderer,ytd-in-feed-ad-layout-renderer,ytd-promoted-sparkles-web-renderer,ytd-banner-promo-renderer,
    #player-ads,#masthead-ad,ytm-promoted-sparkles-web-renderer,ad-slot-renderer{display:none!important}`;
  (document.head || document.documentElement).appendChild(s);

  // 3. Se uno spot passa lo stesso: muto, avanti veloce, clic su "Salta"
  setInterval(() => {
    const p = document.querySelector('.html5-video-player');
    const v = p && p.querySelector('video');
    if (!v) return;
    if (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting')) {
      v.muted = true; v.playbackRate = 16;
      if (isFinite(v.duration) && v.duration > 0) v.currentTime = v.duration - 0.1;
      p.querySelectorAll('.ytp-ad-skip-button,.ytp-ad-skip-button-modern,.ytp-skip-ad-button,button[id^="skip-button"]').forEach(b => b.click());
      v.dataset.nopub = '1';
    } else if (v.dataset.nopub) { v.muted = false; v.playbackRate = 1; delete v.dataset.nopub; }
  }, 150);
})();
