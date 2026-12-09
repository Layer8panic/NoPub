// ==UserScript==
// @name         NoPub salta pubblicità
// @description  Salta e nasconde le pubblicità nel player di YouTube, anche dentro NoPub e SkipCut
// @version      1.0
// @match        *://www.youtube.com/*
// @match        *://m.youtube.com/*
// @match        *://www.youtube-nocookie.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==
(function () {
  // nasconde banner e riquadri pubblicitari sopra il video
  const css = `.ytp-ad-overlay-container,.ytp-ad-image-overlay,.ytp-ad-text-overlay,.ytp-ad-module .ytp-ad-player-overlay-layout,
    ytd-ad-slot-renderer,ytd-in-feed-ad-layout-renderer,ytd-promoted-sparkles-web-renderer,ytd-banner-promo-renderer,
    #player-ads,#masthead-ad,ytm-promoted-sparkles-web-renderer,ad-slot-renderer{display:none!important}`;
  const st = document.createElement('style'); st.textContent = css;
  (document.head || document.documentElement).appendChild(st);

  // quando parte uno spot: muto, avanti veloce fino alla fine, clic su "Salta"
  setInterval(() => {
    const p = document.querySelector('.html5-video-player');
    const v = document.querySelector('video.html5-main-video, video');
    if (!p || !v) return;
    if (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting')) {
      v.muted = true;
      v.playbackRate = 16;
      if (isFinite(v.duration) && v.duration > 0) v.currentTime = v.duration - 0.1;
      document.querySelectorAll('.ytp-ad-skip-button,.ytp-ad-skip-button-modern,.ytp-skip-ad-button,button[id^="skip-button"]').forEach(b => b.click());
      v.dataset.nopub = '1';
    } else if (v.dataset.nopub) {
      v.muted = false; v.playbackRate = 1; delete v.dataset.nopub;
    }
  }, 200);
})();
