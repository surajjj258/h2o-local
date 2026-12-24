// "Install app" help: Android/desktop Chrome get a real install button,
// iPhone Safari gets a short how-to (Safari has no install API).
import { $, icons } from './ui.js';

const DISMISS_KEY = 'h2o-install-dismissed';

function dismissed() {
  try { return localStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; }
}
function dismiss() {
  try { localStorage.setItem(DISMISS_KEY, '1'); } catch { /* ignore */ }
  $('#install-card').hidden = true;
}

export function setupInstall() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (standalone) return;

  const card = $('#install-card');
  const btn = $('#install-btn');
  card.querySelector('.install-close').addEventListener('click', dismiss);

  // Android Chrome, Edge, desktop Chrome
  let deferred = null;
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    btn.hidden = false;
    if (!dismissed()) {
      card.querySelector('.install-text').innerHTML = '<b>Install H2O.local</b><span>Add it to your home screen for one-tap access.</span>';
      card.querySelector('.install-action').hidden = false;
      card.hidden = false;
    }
  });
  const doInstall = async () => {
    if (!deferred) return;
    deferred.prompt();
    await deferred.userChoice.catch(() => null);
    deferred = null;
    btn.hidden = true;
    card.hidden = true;
  };
  btn.addEventListener('click', doInstall);
  card.querySelector('.install-action').addEventListener('click', doInstall);
  addEventListener('appinstalled', () => { btn.hidden = true; card.hidden = true; });

  // iPhone / iPad Safari
  const ua = navigator.userAgent;
  const iOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const safari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
  if (iOS && !dismissed()) {
    card.querySelector('.install-text').innerHTML = safari
      ? `<b>Install H2O.local</b><span>Tap <span class="inline-ic">${icons.share}</span> Share, then <b>Add to Home Screen</b>.</span>`
      : '<b>Install H2O.local</b><span>Open this page in Safari, then Share → Add to Home Screen.</span>';
    card.hidden = false;
  }
}
