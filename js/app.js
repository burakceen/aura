import { BleLink, DemoLink, describeError, isCancelError, needsTap } from './ble.js';
import {
  CMD, MODE_BY_ID, MODE_GROUPS, PARAMS, PARAM_COLORS, SHADOW_PALETTES, defaultParam, paramName, modeLook,
  hexToRgb, rgbToHex, buildRaw, isSafeFrame, FLOW_STRIPS, FLOW_PATTERNS, flowPattern,
} from './protocol.js';
import { CarViz } from './viz.js';
import { PRESET_GROUPS, PRESET_BY_ID, FEATURED, LIVE_ANIMS, liveColors, showLength } from './presets.js';
import { AURA_FX, FX_ORDER, fxState } from './fx.js';
import { MUSIC_FX, MUSIC_ORDER, MusicBrain, MusicInput, micError } from './music.js';
import { explore, runProbes, PROBES } from './discovery.js';
import { CITIES, DEFAULT_AUTOMATION, schedule, sunTimes, fmtTime, describeTrigger } from './automation.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clone = (o) => JSON.parse(JSON.stringify(o));
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));

// ------------------------------------------------------------------ kalıcı durum
// Parlaklıklar yüzde (0-100). mode: kutudaki efekt numarası ve ayarları.
const STORE_KEY = 'aura.v2';
const DEFAULTS = {
  power: 1,
  bri: { all: 80, z1: 80, z2: 80 }, briSplit: false,
  color: { all: '#36c5ff', z1: '#36c5ff', z2: '#8a5cff' }, colorZone: 'all', colorUniform: true,
  mode: { id: 12, param: 0, speed: 5, sens: 4, mode1: 0 },
  settings: { keepAwake: true, accentFollow: true },
  favorites: ['#ff2d55', '#ff8a00', '#36c5ff', '#8a5cff'],
  scenes: [],          // benim presetlerim
  live: null,          // çalışan renk geçişi { id }
  show: null,          // çalışan şov { id }
  fx: null,            // çalışan Aura efekti { key, id }
  activePreset: null,  // son uygulanan preset (vurgulamak için)
  // Akış yönü: flowBase = kutunun montaj ayarı (kutudan okunur), flowPattern = kullanıcının seçtiği desen,
  // flowDirty = şov yönleri geçici olarak değiştirdi (bağlanınca geri alınır)
  flowBase: null, flowPattern: 'fwd', flowDirty: false,
  automation: clone(DEFAULT_AUTOMATION),
  deviceId: null,
  demo: false,
};

// Kayıtlı ayarları varsayılanların üzerine yazar (yeni sürümde eklenen alanlar varsayılanla gelir).
function merge(base, add) {
  if (add === undefined) return base;
  if (add === null || typeof add !== 'object' || Array.isArray(add)) return add;
  if (base === null || typeof base !== 'object' || Array.isArray(base)) return add;
  const out = { ...base };
  for (const k of Object.keys(add)) out[k] = merge(base[k], add[k]);
  return out;
}
// Önceki sürümün (0-9 kademe, eski kutu efektleri) ayarlarından taşınabilenleri al
function migrateV1(old) {
  const pct = (l) => clampN((Number(l) + 1) * 10, 10, 100);
  const s = {};
  if (Array.isArray(old.favorites)) s.favorites = old.favorites.filter((c) => /^#[0-9a-f]{6}$/i.test(c));
  if (old.color && typeof old.color === 'object') s.color = old.color;
  if (old.automation && Array.isArray(old.automation.rules)) {
    s.automation = clone(old.automation);
    s.automation.rules = old.automation.rules.map((r) => ({
      ...r, action: { ...r.action, brightness: r.action?.brightness == null || r.action.brightness === '' ? null : pct(r.action.brightness), effect: null },
    }));
  }
  if (Array.isArray(old.scenes)) {
    s.scenes = old.scenes.filter((sc) => sc && sc.a && sc.a.color).map((sc) => ({ id: sc.id, name: sc.name, a: { power: 1, bri: pct(sc.a.bri ?? 9), color: sc.a.color } }));
  }
  if (old.settings) s.settings = { keepAwake: old.settings.keepAwake !== false, accentFollow: old.settings.accentFollow !== false };
  s.demo = !!old.demo;
  return s;
}
function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (saved && typeof saved === 'object') return merge(clone(DEFAULTS), saved);
    const v1 = JSON.parse(localStorage.getItem('aura.v1') || 'null');
    if (v1 && typeof v1 === 'object') return merge(clone(DEFAULTS), migrateV1(v1));
  } catch { /* bozuk kayıt */ }
  return clone(DEFAULTS);
}
let S = load();
let saveTimer;
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch { /* dolu/özel mod */ } }, 250); }

// ------------------------------------------------------------------ küçük yardımcılar
let toastTimer;
function toast(msg, ms = 2200) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
function paintRange(input) {
  const min = +input.min || 0, max = +input.max || 100;
  input.style.setProperty('--fill', `${((+input.value - min) / (max - min)) * 100}%`);
}
function setSeg(seg, value) { $$('button', seg).forEach((b) => b.classList.toggle('on', b.dataset.v === String(value))); }
function onSeg(seg, fn) { seg.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && seg.contains(b)) fn(b.dataset.v); }); }

// Efekt stili → önizleme kutucuğu animasyonu (css .p-*)
const PREVIEW = {
  rainbow: 'rainbow', shimmer: 'shimmer', breathe: 'breathe', flow: 'flow', openclose: 'close', curtain: 'curtain',
  wave: 'wave', stack: 'stack', chase: 'chase', magic: 'magic', meteor: 'meteor', pulse: 'pulse', pulse2: 'pulse',
  spectrum: 'spectrum', snap: 'spectrum', beam: 'spectrum', stretch: 'spectrum', phantom: 'breathe', static: 'static',
  strobe: 'strobe', auto: 'auto', palette: 'palette',
};
function preview(look, extraCls = '') {
  const p = PREVIEW[look.style] || 'flow';
  const d = el('div', `fxprev p-${p} ${extraCls}`);
  if (p === 'pulse' || p === 'spectrum') d.innerHTML = '<i></i>'.repeat(6);
  if (p === 'palette' && look.palette) d.style.backgroundImage = `linear-gradient(90deg, ${[...look.palette, look.palette[0]].join(', ')})`;
  if (p === 'static' && look.color) d.style.background = look.color;
  // Tek renkli çeşitler (ör. "Mavi Nefes"): renk döndürme animasyonu olmadan o renkte göster
  if (look.tint) {
    if (p === 'breathe') { d.style.background = look.tint; d.style.animation = 'breathe 2.6s ease-in-out infinite'; }
    else if (p === 'strobe') { d.style.background = look.tint; d.style.animation = 'strobe 0.35s steps(1) infinite'; }
    else if (p === 'meteor') d.style.backgroundImage = `linear-gradient(90deg, transparent 0 30%, ${look.tint}26 40%, ${look.tint} 58%, #fff 60%, transparent 61%)`;
    else if (p === 'pulse') $$('i', d).forEach((i) => { i.style.background = look.tint; });
  }
  return d;
}

// ------------------------------------------------------------------ bağlantı
let link;
let pendingAuto = false;
let lastNotConnectedToast = 0;
let lastNackToast = 0;
const LOG = [];

function makeLink() {
  if (link) { try { link.disconnect(); } catch { /* yoksay */ } }
  link = S.demo ? new DemoLink() : new BleLink();
  link.addEventListener('state', (e) => onState(e.detail));
  link.addEventListener('frame', (e) => onFrame(e.detail));
  link.addEventListener('log', (e) => addLog(e.detail.dir, e.detail.text));
  link.addEventListener('nack', (e) => onNack(e.detail));
  link.addEventListener('retry', (e) => { renderConn(); if (e.detail.inMs >= 8000) setBanner('Işıklara ulaşılamıyor; araç çalışınca kendiliğinden bağlanacak.'); });
  renderConn();
}

function send(bytes, key) {
  if (!link || link.state !== 'connected') {
    if (Date.now() - lastNotConnectedToast > 4000) { lastNotConnectedToast = Date.now(); toast('Önce ışıklara bağlan — önizleme güncellendi'); }
    return false;
  }
  return link.send(bytes, key);
}

// Kutuya giden üç ayar paketi; her biri tam durumu taşır
function sendLight() {
  const split = S.briSplit;
  return send(CMD.light({ on: !!S.power, uniform: !split, b1: split ? S.bri.z1 : S.bri.all, b2: split ? S.bri.z2 : S.bri.all }), 'light');
}
function sendColor() {
  return send(CMD.color({ uniform: S.colorUniform, c1: S.colorUniform ? S.color.all : S.color.z1, c2: S.colorUniform ? S.color.all : S.color.z2 }), 'color');
}
function sendMode() {
  const m = S.mode;
  return send(CMD.mode({ mode: m.id, param: m.param, speed: m.speed, sens: m.sens, mode1: m.mode1 }), 'mode');
}

async function connect(showAll = false) {
  if (S.demo) { await link.choose(); return; }
  if (!BleLink.supported) { openSheet('#helpSheet'); return; }
  try {
    const dev = await link.choose(showAll);
    S.deviceId = dev.id; save();
    setBanner(null);
    toast(`${link.deviceName} bağlandı`);
  } catch (e) {
    if (isCancelError(e)) {
      addLog('info', showAll ? 'Tüm cihazlar listesi kapatıldı' : 'Arama listesi kapatıldı (Pocket Link seçilmedi)');
      if (!showAll) showNotFound(); else toast('Cihaz seçilmedi');
      return;
    }
    addLog('err', 'Bağlantı hatası: ' + describeError(e));
    let avail = null;
    try { avail = navigator.bluetooth.getAvailability ? await navigator.bluetooth.getAvailability() : null; } catch { /* yoksay */ }
    if (avail === false) addLog('err', 'Bluetooth erişilemiyor (kapalı ya da izin yok)');
    showBtProblem(e, avail);
  }
}

// ------------------------------------------------------------------ açılışta kendiliğinden bağlanma
// 1) Daha önce bağlanılan kutuyu liste açmadan bulmayı dener (tarayıcı izin veriyorsa hiç dokunmadan bağlanır).
// 2) Olmazsa kutu listesini hemen açmayı dener (bazı tarayıcılar dokunuş beklemeden açar; kutuyu seçmek yeter).
// 3) Tarayıcı önce bir dokunuş isterse: ekranda herhangi bir yere ilk dokunuşta liste açılır.
const TAP_HINT = 'Işıklara bağlanmak için sağ üstteki “Bağlan”a dokun.';
let tapConnect = null;
function disarmTapConnect() {
  if (tapConnect) { document.removeEventListener('click', tapConnect, true); tapConnect = null; }
}
function armTapConnect() {
  if (tapConnect) return;
  setBanner('Işıklara bağlanmak için ekranda herhangi bir yere dokun.');
  tapConnect = (ev) => {
    disarmTapConnect();
    if (S.demo || !link || link.state !== 'disconnected') return;
    if (ev.target?.closest?.('#connBtn, #connectBtn2')) return; // o düğme zaten bağlanıyor
    autoChoose({ armOnTap: false });
  };
  document.addEventListener('click', tapConnect, true);
}
async function autoChoose({ armOnTap }) {
  try {
    const dev = await link.choose(false);
    S.deviceId = dev.id; save();
    setBanner(null);
    toast(`${link.deviceName} bağlandı`);
  } catch (e) {
    if (needsTap(e) && armOnTap) { armTapConnect(); return; }
    if (!isCancelError(e) && !needsTap(e)) addLog('err', 'Bağlantı hatası: ' + describeError(e));
    else addLog('info', isCancelError(e) ? 'Kutu listesi kapatıldı' : 'Kutu listesi dokunmadan açılamıyor');
    setBanner(TAP_HINT);
  }
}
async function autoConnect() {
  if (S.demo || !BleLink.supported || !link || link.state !== 'disconnected') return;
  if (S.deviceId) {
    const dev = await link.findKnown(S.deviceId);
    if (dev) { link.attach(dev).catch(() => link.scheduleRetry()); return; }
  }
  // İlk seferde ekrana dokunmayı beklemeyiz; daha önce bağlanıldıysa ilk dokunuş bağlar.
  await autoChoose({ armOnTap: !!S.deviceId });
}

// Arama listesi kutu seçilmeden kapatıldıysa: büyük ihtimalle kutu listede görünmedi
function showNotFound() {
  const sh = el('div', 'sheet');
  sh.innerHTML = `<div class="sheet-panel">
    <button class="sheet-x" data-close type="button" aria-label="Kapat"><svg><use href="#i-x"/></svg></button>
    <h3>Pocket Link listede yok muydu?</h3>
    <ol class="steps">
      <li><b>LAMP&amp;FRGN</b>'i tamamen kapat: uygulama değiştiricide yukarı kaydır. O uygulama kutuya bağlıyken kutu başka uygulamaya görünmez.</li>
      <li>Aracın kontağı açık olsun; kutuya elektrik gitmeli (ışıklar yanıyor olmalı).</li>
      <li>Olmazsa iPhone'da Bluetooth'u kapatıp aç, sonra yeniden ara.</li>
      <li>Hâlâ yoksa <b>Tüm cihazları göster</b>: listede adı <b>PocketLink</b> ya da <b>Pocket Link…</b> olanı seç. Anlamsız sayı-harf adlı cihazları atla.</li>
    </ol>
    <div class="btn-row"><button class="btn ghost" data-again type="button">Yeniden ara</button><button class="btn" data-all type="button">Tüm cihazları göster</button></div>
  </div>`;
  document.body.appendChild(sh);
  sh.addEventListener('click', (ev) => {
    if (ev.target === sh || ev.target.closest('[data-close]')) sh.remove();
    else if (ev.target.closest('[data-all]')) { sh.remove(); connect(true); }
    else if (ev.target.closest('[data-again]')) { sh.remove(); connect(false); }
  });
}

// Arama başlamazsa ya da yanlış cihaz seçilirse ne yapılacağını anlatan alt sayfa
function showBtProblem(e, avail) {
  const wrong = e && e.name === 'WrongDevice';
  const lead = wrong
    ? 'Seçtiğin cihaz Pocket Link ışık kutusu değil gibi görünüyor. Listeden adı <b>Pocket</b> ile başlayan cihazı seç. Doğru cihazı seçtiysen “Bu cihazı keşfet” ile yapısını inceleyelim.'
    : avail === false
      ? 'Bluefy Bluetooth’a erişemiyor: iPhone’un Bluetooth’u kapalı ya da Bluefy’ın Bluetooth izni yok.'
      : 'Bluefy cihaz aramasını başlatamadı. En sık sebep, Bluefy’ın Bluetooth izninin kapalı olması.';
  const sh = el('div', 'sheet');
  sh.innerHTML = `<div class="sheet-panel">
    <button class="sheet-x" data-close type="button" aria-label="Kapat"><svg><use href="#i-x"/></svg></button>
    <h3>${wrong ? 'Bu cihaz ışık kutusu değil' : 'Cihaz araması başlamadı'}</h3>
    <p>${lead}</p>
    ${wrong ? '' : `<ol class="steps">
      <li>iPhone <b>Ayarlar → Gizlilik ve Güvenlik → Bluetooth</b> bölümünde <b>Bluefy</b>'ı aç.</li>
      <li>Bluefy'ı uygulama değiştiriciden tamamen kapatıp yeniden aç, bu sayfayı yenile.</li>
      <li><b>LAMP&amp;FRGN</b> uygulamasını kapat; ışıklar aynı anda tek uygulamaya bağlanır.</li>
      <li>iPhone'un Bluetooth ayarlarından eşleme yapma; bağlantıyı bu uygulama kurar.</li>
    </ol>`}
    <p class="hint">Hata: ${esc(describeError(e))}${avail === false ? ' · Bluetooth erişilemiyor' : ''}</p>
    <div class="btn-row">${wrong ? '<button class="btn ghost" data-probe type="button">Bu cihazı keşfet</button><button class="btn" data-again type="button">Yeniden seç</button>' : '<button class="btn ghost" data-close type="button">Kapat</button><button class="btn" data-all type="button">Tüm cihazları göster</button>'}</div>
  </div>`;
  document.body.appendChild(sh);
  sh.addEventListener('click', (ev) => {
    if (ev.target === sh || ev.target.closest('[data-close]')) sh.remove();
    else if (ev.target.closest('[data-all]')) { sh.remove(); connect(true); }
    else if (ev.target.closest('[data-again]')) { sh.remove(); connect(false); }
    else if (ev.target.closest('[data-probe]')) {
      sh.remove();
      showTab('settings');
      $('#probeCard').open = true;
      $('#probeCard').scrollIntoView({ block: 'start' });
      startProbe(false, link.device || null);
    }
  });
}

function onState(st) {
  renderConn();
  if (st === 'connected') {
    disarmTapConnect();
    setBanner(S.demo ? 'demo' : null);
    pendingAuto = true;
    // Durum yanıtı gelmezse otomasyonu yine de uygula
    setTimeout(() => { if (pendingAuto) { pendingAuto = false; runAutomation(true); } }, 2500);
    updateWakeLock();
    // Canlı preset sürüyorsa: başlat + durum paketlerinden sonra kutuyu yeniden Tek Renk moduna al, renkleri göndermeye devam et
    if (live) {
      live.guard = performance.now() + LIVE_GUARD_MS; live.sent = '';
      setTimeout(() => { if (live && link.state === 'connected') { S.mode.id = 0; S.mode.param = 0; sendMode(); } }, 0);
    }
    // Şov sürüyorsa: kutunun yönü bilinmiyor; o anki adımı (efekt + yön) yeniden gönder
    flowCur = null;
    if (show) {
      show.guard = performance.now() + LIVE_GUARD_MS;
      setTimeout(() => { if (show && link.state === 'connected') applyStep(show.steps[Math.max(0, show.i)]); }, 0);
    }
    // Aura efekti sürüyorsa: bir sonraki adımda efekt, yön ve parlaklık baştan gönderilir
    if (fx) { fx.guard = performance.now() + LIVE_GUARD_MS; fx.sent = {}; }
  } else if (st === 'disconnected') {
    pendingAuto = false;
  }
}

const inRange = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

// Kutudan gelen durum (sorgu yanıtı ya da kutunun kendi düğmesiyle yapılan değişiklik)
function onFrame(f) {
  const guarded = live && performance.now() < live.guard;
  const showGuarded = show && performance.now() < show.guard;
  const fxGuarded = fx && performance.now() < fx.guard;
  if (f.kind === 'params') { onFlowReport(f); return; }
  if (f.kind === 'light') {
    S.power = f.on ? 1 : 0;
    if (live && !f.on && !guarded) stopLive(); // ışıklar kutunun düğmesiyle kapatıldı
    if (show && !f.on && !showGuarded) stopShow();
    if (fx && !f.on && !fxGuarded) stopFx({ restore: false });
    // Aura efekti parlaklığı kendisi değiştiriyor: kutunun bildirdiği anlık değer kullanıcının ayarı değil
    if (!fx && inRange(f.b1, 0, 100) && inRange(f.b2, 0, 100)) {
      // Orijinal uygulama gibi: tek parlaklık = iki bölgenin büyüğü
      S.briSplit = !f.uniform;
      S.bri.all = Math.max(f.b1, f.b2);
      if (f.uniform) S.bri.z1 = S.bri.z2 = S.bri.all;
      else { S.bri.z1 = f.b1; S.bri.z2 = f.b2; }
    }
  } else if (f.kind === 'color') {
    if (live) return; // canlı preset renkleri kendisi gönderiyor; kutunun bildirdiği eski rengi yoksay
    const black = (c) => c === '#000000';
    if (f.uniform) { if (!black(f.c1)) { S.color.all = S.color.z1 = S.color.z2 = f.c1; } }
    else { if (!black(f.c1)) S.color.z1 = f.c1; if (!black(f.c2)) S.color.z2 = f.c2; S.color.all = S.color.z1; }
    S.colorUniform = !!f.uniform;
  } else if (f.kind === 'mode') {
    if ((live && (guarded || f.mode === 0)) || show || fx) {
      S.mode.mode1 = f.mode1; // canlı preset / şov / Aura efekti sürüyor: efekti Aura yönetiyor (ya da eski bildirim)
    } else {
      if (live) stopLive(); // efekt kutunun düğmesiyle değiştirildi
      if (f.mode !== S.mode.id || f.param !== S.mode.param) S.activePreset = null;
      S.mode = {
        id: f.mode,
        param: f.param,
        speed: inRange(f.speed, 1, 10) ? f.speed : clampN(f.speed, 1, 10),
        sens: inRange(f.sens, 0, 7) ? f.sens : 4,
        mode1: f.mode1,
      };
    }
    if (pendingAuto) { pendingAuto = false; setTimeout(() => runAutomation(true), 300); }
  } else return;
  save(); renderAll();
}

function onNack({ bytes, reason }) {
  if (live && bytes[3] === 0x01) return; // canlı presette tek tük reddedilen renk karesi önemsiz
  if (fx && (bytes[3] === 0x00 || bytes[3] === 0x07)) return; // Aura efektinde arada kaçan parlaklık/yön karesi önemsiz
  if (bytes[1] === 0x90) return; // kutunun desteklemediği sorgu (ör. akış yönü olmayan modeller)
  if (Date.now() - lastNackToast < 3000) return;
  lastNackToast = Date.now();
  const isMode = bytes[1] === 0x8d && bytes[3] === 0x02;
  toast(isMode && reason === 'desteklenmiyor' ? 'Bu kutu bu efekti desteklemiyor' : `Kutu komutu kabul etmedi (${reason})`, 3000);
}

function addLog(dir, text) {
  const time = new Date().toLocaleTimeString('tr-TR', { hour12: false });
  LOG.push({ dir, text, time });
  if (LOG.length > 200) LOG.shift();
  const box = $('#log');
  if (box && box.closest('details')?.open) renderLog();
}
function renderLog() {
  const box = $('#log');
  const arrow = { tx: '→', rx: '←', err: '!', info: '·' };
  box.innerHTML = LOG.slice(-90).map((l) => `<div class="${l.dir}">${l.time} ${arrow[l.dir] || ''} ${esc(l.text)}</div>`).join('');
  box.scrollTop = box.scrollHeight;
}

function setBanner(kind, text) {
  const b = $('#banner');
  if (kind === 'demo') {
    b.innerHTML = 'Demo modundasın — gerçek ışıklar kontrol edilmiyor. <button type="button" id="bannerExitDemo">Demodan çık</button>';
    b.hidden = false;
    $('#bannerExitDemo').onclick = () => { S.demo = false; save(); makeLink(); renderAll(); setBanner(null); checkSupport(); };
  } else if (kind === 'nobt') {
    b.innerHTML = 'Bu tarayıcı Bluetooth desteklemiyor. <button type="button" id="bannerHelp">Nasıl açarım?</button>';
    b.hidden = false;
    $('#bannerHelp').onclick = () => openSheet('#helpSheet');
  } else if (kind) {
    b.textContent = kind;
    b.hidden = false;
  } else {
    b.hidden = true;
  }
  if (text) b.textContent = text;
}
function checkSupport() {
  if (S.demo) setBanner('demo');
  else if (!BleLink.supported) setBanner('nobt');
  else setBanner(null);
}

// ------------------------------------------------------------------ sekmeler
function showTab(name) {
  $$('.tab').forEach((t) => { t.hidden = t.dataset.tab !== name; });
  $$('#tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  window.scrollTo(0, 0);
  if (name === 'auto') renderAutomation();
  if (name === 'color') drawWheelThumb();
  if (name === 'presets') renderPresets();
}
$('#tabbar').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) showTab(b.dataset.tab); });

// ------------------------------------------------------------------ sheet
function openSheet(sel) { $(sel).hidden = false; }
function closeSheet(sel) { $(sel).hidden = true; }
$$('.sheet').forEach((sh) => sh.addEventListener('click', (e) => { if (e.target === sh || e.target.closest('[data-close]')) sh.hidden = true; }));

function ask(title, { input = false, value = '', placeholder = '', okText = 'Tamam', danger = false } = {}) {
  return new Promise((resolve) => {
    const sh = el('div', 'sheet');
    sh.innerHTML = `<div class="sheet-panel"><h3>${esc(title)}</h3>${input ? `<label class="field"><input type="text" maxlength="24" value="${esc(value)}" placeholder="${esc(placeholder)}"></label>` : ''}
      <div class="btn-row"><button class="btn ghost" data-a="no" type="button">Vazgeç</button><button class="btn ${danger ? 'danger ghost' : ''}" data-a="ok" type="button">${esc(okText)}</button></div></div>`;
    document.body.appendChild(sh);
    const inp = $('input', sh);
    if (inp) setTimeout(() => inp.focus(), 50);
    const done = (v) => { sh.remove(); resolve(v); };
    sh.addEventListener('click', (e) => {
      if (e.target === sh) return done(null);
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'no') done(null);
      if (a === 'ok') done(inp ? inp.value.trim() || null : true);
    });
    inp?.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(inp.value.trim() || null); });
  });
}

// ------------------------------------------------------------------ önizleme & vurgu rengi
const viz = new CarViz($('#viz'));
const isColorMode = () => S.mode.id === 0;

function modeName(id = S.mode.id, param = S.mode.param) {
  const m = MODE_BY_ID.get(id);
  if (!m) return `Efekt #${id}`;
  const p = paramName(id, param);
  return p && p !== 'Renkli' ? `${m.name} · ${p}` : m.name;
}
function modeLabel() {
  if (!S.power) return 'Işıklar kapalı';
  if (live) return `Canlı · ${live.name}`;
  if (show) return `Şov · ${show.name}`;
  if (fx) return `Aura · ${fx.name}`;
  if (isColorMode()) return 'Tek renk';
  return `${modeName()} · Hız ${S.mode.speed}`;
}
function syncViz() {
  const look = modeLook(S.mode.id, S.mode.param);
  const z1 = S.colorUniform ? S.color.all : S.color.z1, z2 = S.colorUniform ? S.color.all : S.color.z2;
  viz.set({
    power: S.power ? 1 : 0,
    bri: fx ? fxVizBri() : { all: S.bri.all, z1: S.briSplit ? S.bri.z1 : S.bri.all, z2: S.briSplit ? S.bri.z2 : S.bri.all },
    partition: 0, lightMode: isColorMode() ? 'color' : 'sym', colors: { z1, z2 },
    symStyle: look.style, symSpeed: 0.6 + S.mode.speed * 0.45, rgbStyle: 'sync',
    // akış yönü önizlemesi: her şerit kendi yönünde (geri = hepsi ters, ayna = sağ taraf ters, çapraz…)
    flowMask: (FLOW_PATTERNS[curFlowDir()] || FLOW_PATTERNS.fwd).d1,
    tint: look.tint || null, palette: look.palette || null,
  });
  $('#vizChip').textContent = modeLabel();
  updateAccent();
}
function updateAccent() {
  let hex = '#36c5ff';
  if (S.settings.accentFollow) {
    if (isColorMode()) hex = S.colorUniform ? S.color.all : (S.color[S.colorZone] || S.color.z1);
    else { const look = modeLook(S.mode.id, S.mode.param); hex = look.tint || (look.palette ? look.palette[1] || look.palette[0] : '#36c5ff'); }
  }
  let [r, g, b] = hexToRgb(hex);
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  if (lum < 0.35) { const k = 0.35 / Math.max(lum, 0.05); [r, g, b] = [r, g, b].map((v) => Math.min(255, Math.round(v * Math.min(k, 3) + 40))); }
  const root = document.documentElement.style;
  root.setProperty('--accent', rgbToHex([r, g, b]));
  root.setProperty('--accent-rgb', `${r}, ${g}, ${b}`);
}

// ------------------------------------------------------------------ ANA SAYFA
function setPower(v) {
  S.power = v ? 1 : 0;
  if (!S.power) stopAll();
  sendLight();
  save(); renderHome(); syncViz();
}
$('#powerBtn').addEventListener('click', () => { cancelFade(); setPower(!S.power); });

function setAllBrightness(v, { silent = false } = {}) {
  S.bri.all = S.bri.z1 = S.bri.z2 = clampN(v, 0, 100);
  S.briSplit = false;
  if (!silent) sendLight();
  save(); renderBrightness(); syncViz();
}
$('#briAll').addEventListener('input', (e) => { cancelFade(); setAllBrightness(e.target.value); });
[['#briZ1', 'z1'], ['#briZ2', 'z2']].forEach(([sel, zone]) => {
  $(sel).addEventListener('input', (e) => {
    cancelFade();
    if (!S.briSplit) { S.bri.z1 = S.bri.z2 = S.bri.all; S.briSplit = true; }
    S.bri[zone] = clampN(e.target.value, 0, 100);
    S.bri.all = Math.max(S.bri.z1, S.bri.z2);
    sendLight();
    save(); renderBrightness(); syncViz();
  });
});

function renderBrightness() {
  $('#briAll').value = Math.max(1, S.bri.all); paintRange($('#briAll'));
  $('#briValue').textContent = S.briSplit ? `%${S.bri.z1} · %${S.bri.z2}` : `%${S.bri.all}`;
  [['Z1', 'z1'], ['Z2', 'z2']].forEach(([k, z]) => {
    const v = S.briSplit ? S.bri[z] : S.bri.all;
    const r = $('#bri' + k); r.value = v; paintRange(r);
    $('#val' + k).textContent = '%' + v;
  });
}

function setMode(id, { param, speed, sens } = {}) {
  const same = S.mode.id === id;
  S.mode.id = id;
  S.mode.param = param != null ? param : (same ? S.mode.param : defaultParam(id));
  if (speed != null) S.mode.speed = clampN(speed, 1, 10);
  if (sens != null) S.mode.sens = clampN(sens, 0, 7);
  sendMode();
}

// ------------------------------------------------------------------ PRESETLER
const presetById = (id) => PRESET_BY_ID.get(id) || S.scenes.find((s) => s.id === id) || null;

// Preset önizlemesi: canlıysa animasyonun paleti, değilse kutuya gidecek renkler ya da efektin görünümü
function presetBg(a = {}) {
  if (a.fx && AURA_FX[a.fx]) return { bg: fxBg(AURA_FX[a.fx]), anim: true };
  if (a.show) {
    // şovun adımlarındaki efektlerin renklerinden bir şerit
    const cols = [];
    for (const s of a.show) {
      const look = modeLook(s.m, s.p ?? defaultParam(s.m));
      const add = look.palette ? look.palette.slice(0, 2) : look.tint ? [look.tint] : ['#ff2bd6', '#36c5ff'];
      for (const c of add) if (!cols.includes(c)) cols.push(c);
    }
    const pal = cols.slice(0, 7);
    return { bg: `linear-gradient(90deg, ${[...pal, pal[0]].join(', ')})`, anim: true };
  }
  if (a.live) { const pal = LIVE_ANIMS[a.live]?.palette || ['#36c5ff', '#8a5cff']; return { bg: `linear-gradient(90deg, ${[...pal, pal[0]].join(', ')})`, anim: true }; }
  if (a.colors) return { bg: `linear-gradient(90deg, ${a.colors[0]} 0 50%, ${a.colors[1]} 50% 100%)`, anim: false };
  if (a.color) return { bg: `linear-gradient(135deg, ${a.color}, ${a.color}aa)`, anim: false };
  if (a.mode == null) return { bg: 'linear-gradient(90deg, #36c5ff, #8a5cff)', anim: false };
  const look = modeLook(a.mode, a.param ?? defaultParam(a.mode));
  if (look.palette) return { bg: `linear-gradient(90deg, ${[...look.palette, look.palette[0]].join(', ')})`, anim: true };
  if (look.tint) return { bg: `linear-gradient(90deg, #0c0e14, ${look.tint}, #0c0e14)`, anim: true };
  if (['spectrum', 'pulse', 'pulse2', 'beam', 'snap'].includes(look.style)) return { bg: 'linear-gradient(90deg, #4b5bff, #c13bff, #ff2bd6, #ffe600, #4b5bff)', anim: true };
  return { bg: 'linear-gradient(90deg, #ff004c, #ff8a00, #ffe600, #2bff7a, #00d9ff, #4b5bff, #c13bff, #ff004c)', anim: true };
}
function describePreset(a = {}) {
  if (a.fx) return `Aura efekti · %${a.bri ?? S.bri.all}`;
  if (a.show) return `${a.show.length} adımlı şov · %${a.bri ?? S.bri.all}`;
  if (a.live) return `Renk geçişi · %${a.bri ?? S.bri.all}`;
  if (a.colors) return `İki bölge renk · %${a.bri ?? S.bri.all}`;
  if (a.color) return `Tek renk · %${a.bri ?? S.bri.all}`;
  return `${modeName(a.mode, a.param ?? defaultParam(a.mode))} · %${a.bri ?? S.bri.all}`;
}

// Canlı preset motoru: her karede iki bölgenin rengini hesaplar ve tek renk paketiyle gönderir.
let live = null; // { id, name, key, anim, t0, timer, guard, sent }
const LIVE_GUARD_MS = 3000; // başladıktan / bağlandıktan hemen sonra kutunun eski durum bildirimlerini yoksay

function startLive(p, { resumed = false } = {}) {
  const key = p.a.live, anim = LIVE_ANIMS[key];
  if (!anim) return;
  stopLive({ keep: true });
  const now = performance.now();
  live = { id: p.id, name: p.name, key, anim, t0: now, guard: now + LIVE_GUARD_MS, sent: '', timer: null };
  S.live = { id: p.id };
  S.mode.id = 0; S.mode.param = 0;
  if (link?.state === 'connected') sendMode(); // renkler görünsün diye kutu Tek Renk modunda olmalı
  tickLive();
  live.timer = setInterval(tickLive, Math.round(1000 / (anim.fps || 8)));
  if (!resumed) save();
  renderLiveUi();
}
function stopLive({ keep = false } = {}) {
  if (live) { clearInterval(live.timer); live = null; renderLiveUi(); }
  if (!keep && S.live) { S.live = null; save(); }
}
function tickLive() {
  if (!live) return;
  const t = (performance.now() - live.t0) / 1000;
  const [a, b] = liveColors(live.key, t);
  const c1 = rgbToHex(a), c2 = rgbToHex(b);
  S.color.z1 = c1; S.color.z2 = c2; S.color.all = c1; S.colorUniform = false;
  if (link?.state === 'connected' && c1 + c2 !== live.sent) {
    live.sent = c1 + c2;
    link.send(CMD.color({ uniform: false, c1, c2 }), 'color');
  }
  viz.set({ lightMode: 'color', colors: { z1: c1, z2: c2 } });
  if (!$('#tab-presets').hidden) $('#liveNowPv').style.background = `linear-gradient(90deg, ${c1}, ${c2})`;
  if (live.anim.duration && t >= live.anim.duration) {
    const name = live.name;
    stopLive();
    toast(`${name} tamamlandı`);
  }
}
// ------------------------------------------------------------------ ŞOV MOTORU
// Kutunun şerit üzerinde akan efektlerini adım adım oynatır: her adımda efekt + renk + hız ve akış yönü değişir.
let show = null; // { id, name, steps, loop, i, timer, guard, dir }

function startShow(p, { resumed = false } = {}) {
  const steps = p.a.show;
  if (!Array.isArray(steps) || !steps.length) return;
  stopLive();
  stopShow({ restore: false, keep: true });
  show = { id: p.id, name: p.name, steps, loop: p.a.loop !== false, i: -1, timer: null, guard: performance.now() + LIVE_GUARD_MS, dir: 'fwd' };
  S.show = { id: p.id };
  if (!resumed) save();
  nextStep();
}
function nextStep() {
  if (!show) return;
  show.i++;
  if (show.i >= show.steps.length) {
    if (!show.loop) { finishShow(); return; }
    show.i = 0;
  }
  const st = show.steps[show.i];
  applyStep(st);
  if (st.d > 0) show.timer = setTimeout(nextStep, st.d * 1000);
  else finishShow(); // süre 0: son adım, kutu bu efektte kalır
}
function applyStep(st) {
  if (!st) return;
  S.mode.id = st.m;
  S.mode.param = st.p ?? defaultParam(st.m);
  if (st.s) S.mode.speed = clampN(st.s, 1, 10);
  if (st.sens != null) S.mode.sens = clampN(st.sens, 0, 7);
  if (show) show.dir = st.dir || 'fwd';
  if (link?.state === 'connected') {
    sendMode();
    setFlowDir(st.dir || 'fwd');
  }
  renderNowCard(); renderHome(); syncViz();
  if (!$('#tab-fx').hidden) renderFx();
}
// Tek seferlik şov bitti: kutu son efektte kalır; yön, son adımın yönünde kalır ve yeni seçim olur
function finishShow() {
  if (!show) return;
  const name = show.name, dir = show.dir;
  clearTimeout(show.timer);
  show = null; S.show = null;
  S.flowPattern = dir; S.flowDirty = false;
  save(); renderNowCard(); markPresets(); renderHome(); syncViz(); renderFlow();
  toast(`${name} tamamlandı`);
}
function stopShow({ restore = true, keep = false } = {}) {
  if (show) {
    clearTimeout(show.timer);
    show = null;
    if (restore) setFlowDir(S.flowPattern); // şovdan önceki yön düzenine dön
    renderNowCard(); markPresets(); syncViz();
  }
  if (!keep && S.show) { S.show = null; save(); }
}
function stopAll() { stopLive(); stopShow(); stopFx(); }

// ------------------------------------------------------------------ AURA EFEKTLERİ
// Kutunun efektlerinden kurulan yeni efektler (js/fx.js): efekt, hız, akış yönü ve iki bölgenin parlaklığı
// saniyede 10 kez yeniden hesaplanır; kutuya yalnızca değişen paketler gider.
let fx = null; // { key, id, name, def, t0, timer, guard, sent, shown, dir, k, pausedAt }
const FX_TICK_MS = 100;

function startFx(key, { id = 'fx-' + key, resumed = false } = {}) {
  const def = AURA_FX[key];
  if (!def) return;
  stopLive();
  stopShow({ restore: false });
  stopFx({ restore: false, keep: true });
  const now = performance.now();
  fx = { key, id, name: def.name, def, t0: now, guard: now + LIVE_GUARD_MS, sent: {}, shown: '', dir: 'fwd', k: [1, 1], timer: null, pausedAt: null };
  S.fx = { key, id };
  S.power = 1;
  tickFx();
  fx.timer = setInterval(tickFx, FX_TICK_MS);
  if (!resumed) save();
  renderLiveUi();
}
// Efektin parlaklık çarpanlarını kullanıcının parlaklığına uygular (yüzde, iki bölge)
function fxLevels(k = fx ? fx.k : [1, 1]) {
  const base = S.bri.all;
  return k.map((v) => (v <= 0 ? 0 : Math.max(1, Math.round(base * v))));
}
function fxVizBri() { const [b1, b2] = fxLevels(); return { all: Math.max(b1, b2), z1: b1, z2: b2 }; }

function tickFx() {
  if (!fx) return;
  const music = fx.music;
  const t = music ? performance.now() / 1000 : (performance.now() - fx.t0) / 1000;
  if (!music && fx.def.len && t >= fx.def.len) { finishFx(); return; }
  const st = music ? music.brain.state(t) : fxState(fx.key, t);
  if (music) renderMicMeter(st, music.input.level);
  fx.dir = st.dir; fx.k = st.k;
  S.mode.id = st.m; S.mode.param = st.p; S.mode.speed = st.s;
  if (link?.state === 'connected') {
    const mk = `${st.m}|${st.p}|${st.s}`;
    if (fx.sent.mode !== mk) { fx.sent.mode = mk; sendMode(); }
    setFlowDir(st.dir); // aynıysa göndermez; kutunun ayarı henüz okunmadıysa hiçbir şey yazmaz
    const [b1, b2] = fxLevels(st.k);
    const last = fx.sent.light;
    const diff = last ? Math.max(Math.abs(last[0] - b1), Math.abs(last[1] - b2)) : 99;
    const edge = b1 === b2 && (b1 >= S.bri.all || b1 <= 2); // tam parlak ve en loş değerler mutlaka gitsin
    if (diff >= 2 || (diff >= 1 && edge)) {
      fx.sent.light = [b1, b2];
      link.send(CMD.light({ on: true, uniform: b1 === b2, b1, b2 }), 'light');
    }
  }
  viz.set({ bri: fxVizBri() });
  const shown = `${st.m}|${st.p}|${st.s}|${st.dir}` + (music ? `|${st.silent}|${Math.round((st.bpm || 0) / 3)}` : '');
  if (shown !== fx.shown) { fx.shown = shown; syncViz(); renderFxNow(); }
}
// Tek seferlik efekt bitti (ör. Uykuya Dalış): kutu son hâlinde kalır, son parlaklık yeni ayar olur
function finishFx() {
  if (!fx) return;
  const { name, key, def } = fx;
  const [b1] = fxLevels(fxState(key, def.len).k);
  clearInterval(fx.timer);
  fx = null; S.fx = null;
  S.bri.all = S.bri.z1 = S.bri.z2 = Math.max(1, b1); S.briSplit = false;
  if (link?.state === 'connected') { setFlowDir(S.flowPattern); sendLight(); }
  save(); renderLiveUi(); renderFx(); renderFlow();
  toast(`${name} tamamlandı`);
}
function stopFx({ restore = true, keep = false } = {}) {
  if (fx) {
    clearInterval(fx.timer);
    fx.music?.input.stop(); // mikrofonu bırak
    fx = null;
    // kullanıcının akış yönüne ve parlaklığına dön (efekt onları geçici olarak değiştiriyordu)
    if (restore && link?.state === 'connected') { setFlowDir(S.flowPattern); sendLight(); }
    renderLiveUi();
    if (!$('#tab-fx').hidden) renderFx();
  }
  if (!keep && S.fx) { S.fx = null; save(); }
}
// Efektin o anki adımı: Efekt sekmesindeki ve Preset sekmesindeki "şu an" kartları
function renderFxNow() {
  if (!fx) return;
  let line = `${modeName()} · hız ${S.mode.speed} · ${(FLOW_PATTERNS[fx.dir] || FLOW_PATTERNS.fwd).name}`;
  if (fx.music) { const b = fx.music.brain; line = (b.silent ? 'Müzik bekleniyor · ' : b.bpm ? `${b.bpm} BPM · ` : 'Dinliyor · ') + line; }
  $('#fxNowDesc').textContent = line;
  if (!$('#tab-presets').hidden) $('#liveNowSub').textContent = `Aura efekti · ${line}`;
}
// Sayfa arka plana geçince efekt durur (zamanlayıcılar yavaşlar): kutu kullanıcının parlaklığında kalsın,
// sayfa yeniden görününce efekt kaldığı yerden sürsün.
document.addEventListener('visibilitychange', () => {
  if (!fx) return;
  // Müzik efekti: sayfa arka plana geçince mikrofon kapanır (iPhone zaten durdurur); yeniden başlatmak dokunuş ister
  if (fx.music && document.hidden) { stopFx(); S.activePreset = null; save(); return; }
  if (document.hidden) {
    clearInterval(fx.timer); fx.timer = null; fx.pausedAt = performance.now();
    if (link?.state === 'connected') { sendLight(); fx.sent.light = null; }
  } else if (!fx.timer) {
    if (fx.pausedAt) fx.t0 += performance.now() - fx.pausedAt;
    fx.pausedAt = null;
    tickFx();
    fx.timer = setInterval(tickFx, FX_TICK_MS);
  }
});

// ------------------------------------------------------------------ AKIŞ YÖNÜ
let flowCur = null; // kutuya en son gönderilen desen (bağlanınca bilinmez)
const curFlowDir = () => (fx ? fx.dir : show ? show.dir : S.flowPattern) || 'fwd';

// Deseni kutuya uygular (kutunun montaj ayarı = taban korunur). Taban henüz okunmadıysa hiçbir şey yazmaz.
function setFlowDir(pattern) {
  if (!S.flowBase || link?.state !== 'connected') return;
  if (flowCur === pattern) return;
  flowCur = pattern;
  link.send(CMD.params(flowPattern(S.flowBase, pattern)), 'flow');
  S.flowDirty = !!(show || fx) && pattern !== S.flowPattern;
}
// Kutu akış yönü ayarını bildirdi
function onFlowReport(f) {
  const dev = { d1: f.d1, d2: f.d2, d3: f.d3 };
  if (!S.flowBase) {
    S.flowBase = dev; // ilk kez: kutunun mevcut ayarı taban olur
    S.flowPattern = 'fwd';
    flowCur = 'fwd';
  } else {
    S.flowBase.d2 = dev.d2; // sesli asistan ayarları kutudaki gibi kalsın
    const running = show || fx;
    const now = performance.now();
    if ((show && now < show.guard) || (fx && now < fx.guard)) {
      flowCur = null; // bağlanınca gelen eski bildirim; şov / efekt kendi yönünü yeniden gönderecek
      setFlowDir(curFlowDir());
    } else if (!running && S.flowDirty) {
      flowCur = null; setFlowDir(S.flowPattern); S.flowDirty = false; // yarıda kalan şovun / efektin yönlerini geri al
    } else if (!running) {
      // kutudaki ayar başka uygulamayla değiştirildiyse onu yeni taban kabul et
      const want = flowPattern(S.flowBase, S.flowPattern);
      if (want.d1 !== dev.d1 || want.d3 !== dev.d3) { S.flowBase = flowPattern(dev, S.flowPattern); }
      flowCur = S.flowPattern;
    }
  }
  save(); renderFlow(); syncViz();
}

// Efekt sekmesindeki akış yönü kartı
function renderFlow() {
  const known = !!S.flowBase;
  $('#flowHint').textContent = known
    ? 'Işığın şeritte hangi uçtan başlayıp nereye akacağı. Ayna: iki yan karşılıklı akar.'
    : 'Bağlanınca kutudaki ayar okunur; sonra buradan değiştirebilirsin.';
  $$('#flowSeg button').forEach((b) => { b.disabled = !known; });
  setSeg($('#flowSeg'), curFlowDir());
  const box = $('#flowStrips');
  if (!box.children.length) {
    FLOW_STRIPS.forEach((s) => {
      const row = el('label', 'switch-row');
      row.innerHTML = `<span>${esc(s.name)}<small>Ters akış</small></span>`;
      const tg = el('input', 'toggle'); tg.type = 'checkbox'; tg.dataset.bit = s.bit;
      tg.addEventListener('change', () => {
        if (!S.flowBase) return;
        stopShow(); stopFx();
        S.flowBase.d1 = tg.checked ? S.flowBase.d1 | (1 << s.bit) : S.flowBase.d1 & ~(1 << s.bit);
        flowCur = null; setFlowDir(S.flowPattern); save(); renderFlow();
      });
      row.appendChild(tg);
      box.appendChild(row);
    });
  }
  $$('#flowStrips .toggle').forEach((tg) => {
    tg.disabled = !known;
    tg.checked = known && !!(S.flowBase.d1 & (1 << +tg.dataset.bit));
  });
}
onSeg($('#flowSeg'), (v) => {
  if (!S.flowBase) { toast('Önce ışıklara bağlan'); return; }
  stopShow({ restore: false });
  if (fx) { stopFx({ restore: false }); if (link?.state === 'connected') sendLight(); }
  S.flowPattern = v; S.flowDirty = false;
  setFlowDir(v); save(); renderFlow(); syncViz();
  toast(`Akış yönü: ${FLOW_PATTERNS[v].name}`);
});

// "Şu an" kartı: çalışan renk geçişi ya da şov
function renderNowCard() {
  const cur = live || show || fx;
  $('#liveNow').hidden = !cur;
  if (!cur) return;
  $('#liveNowName').textContent = cur.name;
  if (fx) {
    const pv = $('#liveNowPv');
    pv.style.background = ''; pv.style.backgroundImage = fxBg(fx.def); pv.style.backgroundSize = '200% 100%'; pv.classList.add('anim');
    $('#liveNowSub').textContent = `Aura efekti · ${modeName()} · ${(FLOW_PATTERNS[fx.dir] || FLOW_PATTERNS.fwd).name}`;
  } else if (show) {
    const st = show.steps[Math.max(0, show.i)];
    $('#liveNowSub').textContent = `Şov · adım ${show.i + 1}/${show.steps.length} · ${modeName(st.m, st.p ?? defaultParam(st.m))} · ${FLOW_PATTERNS[st.dir || 'fwd'].name}`;
    const { bg } = presetBg({ show: [st] });
    const pv = $('#liveNowPv');
    pv.style.background = ''; pv.style.backgroundImage = bg; pv.style.backgroundSize = '200% 100%'; pv.classList.add('anim');
  } else {
    $('#liveNowSub').textContent = 'Renk geçişi çalışıyor';
    $('#liveNowPv').classList.remove('anim');
  }
}
function renderLiveUi() {
  renderNowCard();
  markPresets();
  renderHome();
  syncViz();
}
function markPresets() {
  const cur = live ? live.id : show ? show.id : fx ? fx.id : S.activePreset;
  $$('#presetGroups .pcard, #myPresets .pcard').forEach((c) => c.classList.toggle('on', c.dataset.id === cur));
}

function applyPreset(p, { skipBri = false, quiet = false } = {}) {
  const a = p.a || {};
  cancelFade();
  stopLive();
  const ownDir = !!(a.show || (a.fx && AURA_FX[a.fx])); // yeni şov / efekt kendi yönlerini gönderecek
  stopShow({ restore: !ownDir });
  stopFx({ restore: false }); // parlaklık aşağıda yeniden gönderiliyor
  if (!ownDir && link?.state === 'connected') setFlowDir(S.flowPattern);
  S.power = 1;
  if (a.bri != null && !skipBri) { S.bri.all = S.bri.z1 = S.bri.z2 = clampN(a.bri, 1, 100); S.briSplit = false; }
  sendLight();
  S.activePreset = p.id;
  if (a.fx && AURA_FX[a.fx]) startFx(a.fx, { id: p.id });
  else if (a.show) startShow(p);
  else if (a.live) startLive(p);
  else if (a.colors) {
    S.color.z1 = a.colors[0]; S.color.z2 = a.colors[1]; S.color.all = a.colors[0]; S.colorUniform = false; S.colorZone = 'all';
    sendColor(); setMode(0, { param: 0 });
  } else if (a.color) {
    S.color.all = S.color.z1 = S.color.z2 = a.color; S.colorUniform = true; S.colorZone = 'all';
    sendColor(); setMode(0, { param: 0 });
  } else if (a.mode != null) setMode(a.mode, { param: a.param ?? defaultParam(a.mode), speed: a.speed, sens: a.sens });
  save(); renderAll();
  if (!quiet) toast(`“${p.name}” ${a.fx ? 'başladı · Aura efekti' : a.show ? `başladı · ${a.show.length} adımlı şov` : a.live ? 'uygulandı · renk geçişi' : 'uygulandı'}`);
}
// Aura efektinin önizleme şeridi (paletinden)
const fxBg = (def) => `linear-gradient(90deg, ${[...def.palette, def.palette[0]].join(', ')})`;

function presetCard(p, { mine = false } = {}) {
  const b = el('button', 'pcard'); b.type = 'button'; b.dataset.id = p.id;
  const { bg, anim } = presetBg(p.a);
  const pv = el('div', 'pv' + (anim ? ' anim' : ''));
  pv.style.backgroundImage = bg; pv.style.backgroundSize = anim ? '200% 100%' : '100% 100%';
  b.appendChild(pv);
  const kind = p.a?.fx ? ['aura', 'AURA'] : p.a?.show ? ['show', 'ŞOV'] : p.a?.live ? ['live', 'GEÇİŞ'] : ['box', 'KUTUDA'];
  if (p.a?.fx && AURA_FX[p.a.fx]?.park) b.appendChild(el('span', 'park', 'P'));
  b.appendChild(el('span', `tag ${kind[0]}`, kind[1]));
  b.appendChild(el('strong', '', esc(p.name)));
  b.appendChild(el('small', '', esc(p.desc || describePreset(p.a))));
  b.addEventListener('click', (e) => { if (!e.target.closest('.del')) applyPreset(p); });
  if (mine) {
    const d = el('button', 'del', '<svg><use href="#i-x"/></svg>');
    d.type = 'button'; d.setAttribute('aria-label', 'Preseti sil');
    d.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (await ask(`“${p.name}” silinsin mi?`, { okText: 'Sil', danger: true })) {
        S.scenes = S.scenes.filter((x) => x.id !== p.id);
        if (S.activePreset === p.id) S.activePreset = null;
        save(); renderPresets(); renderPresetRow();
      }
    });
    b.appendChild(d);
  }
  return b;
}

function renderPresets() {
  const box = $('#presetGroups');
  if (!box.children.length) {
    PRESET_GROUPS.forEach((g) => {
      const card = el('div', 'card' + (g.id === 'trip' ? ' trip-card' : g.id === 'fx' ? ' aura-card' : ''));
      card.appendChild(el('div', 'card-head', `<h2>${esc(g.title)}</h2>`));
      card.appendChild(el('p', 'group-desc', esc(g.desc)));
      const grid = el('div', 'pgrid');
      g.items.forEach((p) => grid.appendChild(presetCard(p)));
      card.appendChild(grid);
      box.appendChild(card);
    });
  }
  const mine = $('#myPresets');
  mine.innerHTML = '';
  S.scenes.forEach((p) => mine.appendChild(presetCard(p, { mine: true })));
  renderNowCard();
  markPresets();
}

// Ana sayfadaki kısa liste: benim presetlerim + öne çıkanlar
function renderPresetRow() {
  const row = $('#sceneRow');
  row.innerHTML = '';
  [...S.scenes, ...FEATURED.map((id) => PRESET_BY_ID.get(id)).filter(Boolean)].forEach((p) => {
    const b = el('button', 'scene'); b.type = 'button';
    const { bg, anim } = presetBg(p.a);
    const sw = el('div', 'sw');
    sw.style.backgroundImage = bg; sw.style.backgroundSize = anim ? '200% 100%' : '100% 100%';
    if (!anim) sw.style.animation = 'none';
    b.appendChild(sw);
    b.appendChild(el('span', '', esc(p.name)));
    b.appendChild(el('small', '', p.a?.fx ? '<b class="live-dot">✦</b> aura' : p.a?.show ? '<b class="live-dot">▶</b> şov' : p.a?.live ? '<b class="live-dot">●</b> geçiş' : `%${p.a?.bri ?? S.bri.all}${p.id.startsWith('u-') ? ' · senin' : ''}`));
    b.addEventListener('click', () => applyPreset(p));
    row.appendChild(b);
  });
}
$('#allPresetsBtn').addEventListener('click', () => showTab('presets'));
function stopRunning() {
  const msg = fx?.music ? 'Müzik efekti durduruldu · mikrofon kapandı, parlaklık ve akış yönü geri alındı'
    : fx ? 'Aura efekti durduruldu · kutu son efektte kaldı, parlaklık ve akış yönü geri alındı'
    : show ? 'Şov durduruldu · kutu son efektte kaldı, akış yönü geri alındı'
      : 'Renk geçişi durduruldu · ışıklar son renkte kaldı';
  stopAll(); S.activePreset = null; save(); markPresets(); renderHome(); renderFlow(); renderFx();
  toast(msg);
}
$('#liveStopBtn').addEventListener('click', stopRunning);
$('#fxStopBtn').addEventListener('click', stopRunning);
$('#saveSceneBtn').addEventListener('click', async () => {
  const name = await ask('Şu anki ışığı preset olarak kaydet', { input: true, placeholder: 'ör. Akşam yolculuğu', okText: 'Kaydet' });
  if (!name) return;
  const a = { bri: S.bri.all };
  if (fx && !fx.music) a.fx = fx.key;
  else if (show) { a.show = show.steps; a.loop = show.loop; }
  else if (live) a.live = live.key;
  else if (isColorMode()) { if (S.colorUniform) a.color = S.color.all; else a.colors = [S.color.z1, S.color.z2]; }
  else { a.mode = S.mode.id; a.param = S.mode.param; a.speed = S.mode.speed; a.sens = S.mode.sens; }
  const p = { id: 'u-' + Date.now(), name, a };
  S.scenes.unshift(p);
  if (!live) S.activePreset = p.id;
  save(); renderPresets(); renderPresetRow(); toast('Preset kaydedildi');
});

function renderHome() {
  $('#powerBtn').classList.toggle('on', !!S.power);
  $('#powerTitle').textContent = S.power ? 'Işıklar açık' : 'Işıklar kapalı';
  $('#powerSub').textContent = S.power ? `${live ? 'Geçiş · ' + live.name : show ? 'Şov · ' + show.name : fx ? 'Aura · ' + fx.name : isColorMode() ? 'Tek renk' : modeName()} · kapatmak için dokun` : 'Açmak için dokun';
  renderBrightness();
  renderAutoSummary();
}
$('#autoCard').addEventListener('click', () => showTab('auto'));

// ------------------------------------------------------------------ RENK
const SWATCHES = ['#ff0000', '#ff4000', '#ff8000', '#ffc800', '#ffff00', '#80ff00', '#00ff40', '#00ffbf', '#00ffff', '#0080ff', '#0000ff', '#5a00ff', '#a000ff', '#ff00ff', '#ff0080', '#ffffff'];

function hsvToHex(h, s, v) {
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return rgbToHex([f(5), f(3), f(1)].map((x) => Math.round(x * 255)));
}
function hexToHsv(hex) {
  const [r, g, b] = hexToRgb(hex).map((x) => x / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: mx ? d / mx : 0, v: mx };
}
function zoneColor() { return S.colorZone === 'all' ? S.color.all : S.color[S.colorZone]; }

function drawWheel() {
  const c = $('#wheel'), g = c.getContext('2d');
  const n = c.width, r = n / 2;
  const img = g.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = x - r, dy = y - r, d = Math.hypot(dx, dy);
    const i = (y * n + x) * 4;
    if (d > r) { img.data[i + 3] = 0; continue; }
    const h = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
    const [R, G, B] = hexToRgb(hsvToHex(h, Math.min(1, d / r), 1));
    img.data[i] = R; img.data[i + 1] = G; img.data[i + 2] = B;
    img.data[i + 3] = d > r - 1.5 ? Math.round(255 * (r - d) / 1.5) : 255;
  }
  g.putImageData(img, 0, 0);
}
function drawWheelThumb() {
  const hex = zoneColor();
  const { h, s } = hexToHsv(hex);
  const wrap = $('.wheel-wrap');
  const R = wrap.clientWidth / 2;
  const a = h * Math.PI / 180;
  const th = $('#wheelThumb');
  th.style.left = (R + Math.cos(a) * s * R) + 'px';
  th.style.top = (R + Math.sin(a) * s * R) + 'px';
  th.style.background = hex;
  $('#wheelCenter').style.background = `radial-gradient(circle, ${hex}55, #0b0d13 70%)`;
  $('#hexLabel').textContent = hex.toUpperCase();
}
// Renk seçilince kutu "Tek Renk" moduna alınır; yoksa çalan efekt rengi gizler.
function pickColor(hex, { fromWheel = false } = {}) {
  stopAll();
  S.activePreset = null;
  const zone = S.colorZone;
  if (zone === 'all') { S.color.all = S.color.z1 = S.color.z2 = hex; S.colorUniform = true; }
  else {
    if (S.colorUniform) { S.color.z1 = S.color.z2 = S.color.all; }
    S.color[zone] = hex; S.colorUniform = false; S.color.all = S.color.z1;
  }
  sendColor();
  if (!isColorMode()) setMode(0, { param: 0 });
  save();
  drawWheelThumb();
  if (!fromWheel) renderColor(); else markSwatches();
  syncViz();
  renderFx();
}
(function wheelInput() {
  const wrap = $('.wheel-wrap');
  let dragging = false;
  const handle = (e) => {
    const r = wrap.getBoundingClientRect();
    const R = r.width / 2;
    const dx = e.clientX - r.left - R, dy = e.clientY - r.top - R;
    const d = Math.min(1, Math.hypot(dx, dy) / R);
    const h = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
    pickColor(hsvToHex(h, d < 0.06 ? 0 : d, 1), { fromWheel: true });
  };
  wrap.addEventListener('pointerdown', (e) => { dragging = true; wrap.setPointerCapture(e.pointerId); handle(e); });
  wrap.addEventListener('pointermove', (e) => { if (dragging) handle(e); });
  wrap.addEventListener('pointerup', () => { dragging = false; });
  wrap.addEventListener('pointercancel', () => { dragging = false; });
})();

onSeg($('#zoneSeg'), (v) => { S.colorZone = v; save(); renderColor(); updateAccent(); });

function longPress(node, fn, ms = 650) {
  let t;
  node.addEventListener('pointerdown', () => { t = setTimeout(() => { t = null; fn(); }, ms); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => node.addEventListener(ev, () => clearTimeout(t)));
  return () => t === null;
}

function markSwatches() {
  const cur = (zoneColor() || '').toLowerCase();
  $$('#swatches .swatch, #favorites .swatch').forEach((s) => s.classList.toggle('sel', s.dataset.c === cur));
}
function renderSwatches() {
  const box = $('#swatches');
  if (!box.children.length) {
    SWATCHES.forEach((c) => {
      const b = el('button', 'swatch'); b.type = 'button'; b.style.background = c; b.dataset.c = c; b.setAttribute('aria-label', c);
      b.addEventListener('click', () => pickColor(c));
      box.appendChild(b);
    });
  }
  const fav = $('#favorites');
  fav.innerHTML = '';
  S.favorites.forEach((c) => {
    const b = el('button', 'swatch'); b.type = 'button'; b.style.background = c; b.dataset.c = c.toLowerCase(); b.title = 'Uygula · basılı tut: sil';
    const fired = longPress(b, async () => {
      if (await ask('Bu favori silinsin mi?', { okText: 'Sil', danger: true })) { S.favorites = S.favorites.filter((x) => x !== c); save(); renderSwatches(); }
    });
    b.addEventListener('click', () => { if (!fired()) pickColor(c); });
    fav.appendChild(b);
  });
  markSwatches();
}
$('#addFavBtn').addEventListener('click', () => {
  const c = (zoneColor() || S.color.all).toLowerCase();
  if (S.favorites.includes(c)) return toast('Bu renk zaten favorilerde');
  S.favorites = [c, ...S.favorites].slice(0, 16);
  save(); renderSwatches(); toast('Favorilere eklendi');
});

function renderColor() {
  setSeg($('#zoneSeg'), S.colorZone);
  drawWheelThumb();
  renderSwatches();
  $('#colorHint').textContent = live ? `Canlı preset “${live.name}” çalışıyor. Renk seçersen durur.` : isColorMode()
    ? (S.colorUniform ? 'Tek Renk modu · iki bölge aynı renkte' : 'Tek Renk modu · bölgeler ayrı renkte')
    : `Şu an “${modeName()}” efekti çalışıyor. Renk seçince ışıklar Tek Renk moduna geçer.`;
}

// ------------------------------------------------------------------ EFEKTLER
// Aura efekti kutucuğu önizlemesi: efektin paleti + konusuna göre hareket (css .q-*)
function fxPreview(def, extraCls = '') {
  const d = el('div', `fxprev q-${def.tile} ${extraCls}`);
  d.style.backgroundImage = fxBg(def);
  return d;
}
function renderAuraFx() {
  const grid = $('#auraFxGrid');
  if (!grid.children.length) {
    FX_ORDER.forEach((key) => {
      const def = AURA_FX[key];
      const b = el('button', 'fx aura'); b.type = 'button'; b.dataset.key = key;
      b.appendChild(fxPreview(def));
      b.appendChild(el('span', '', esc(def.name)));
      if (def.park) { const pk = el('span', 'park', 'P'); pk.title = 'Yanıp sönen efekt: araç park halindeyken kullan'; b.appendChild(pk); }
      b.addEventListener('click', () => {
        cancelFade();
        S.activePreset = null;
        if (!S.power) { S.power = 1; }
        startFx(key);
        save(); renderFx(); renderHome(); markPresets();
        toast(`“${def.name}” başladı · Aura efekti${def.park ? ' · park halindeyken kullan' : ''}`);
      });
      grid.appendChild(b);
    });
  }
  $$('#auraFxGrid .fx').forEach((b) => b.classList.toggle('on', !!fx && !fx.music && fx.key === b.dataset.key));
}

// ------------------------------------------------------------------ MÜZİĞE GÖRE
// Telefonun mikrofonu arabadaki müziği dinler (js/music.js); ışıklar Aura efekt motoruyla sürülür.
function renderMusicFx() {
  const grid = $('#musicFxGrid');
  if (!grid.children.length) {
    MUSIC_ORDER.forEach((key) => {
      const def = MUSIC_FX[key];
      const b = el('button', 'fx aura'); b.type = 'button'; b.dataset.key = key;
      b.appendChild(fxPreview(def));
      b.appendChild(el('span', '', esc(def.name)));
      if (def.park) { const pk = el('span', 'park', 'P'); pk.title = 'Vuruşla yanıp sönen efekt: araç park halindeyken kullan'; b.appendChild(pk); }
      b.addEventListener('click', () => startMusicFx(key));
      grid.appendChild(b);
    });
  }
  $$('#musicFxGrid .fx').forEach((b) => b.classList.toggle('on', !!fx?.music && fx.key === b.dataset.key));
  $('#micRow').hidden = !fx?.music;
}
let musicStarting = false;
// Dokunuşun içinden çağrılır: iPhone mikrofonu ve ses motorunu ancak dokunuşla açar
async function startMusicFx(key) {
  const def = MUSIC_FX[key];
  if (!def || musicStarting) return;
  if (fx?.music && fx.key === key) return;
  if (S.demo ? !MusicInput.audioSupported : !MusicInput.supported) { toast('Bu tarayıcı mikrofonu açamıyor', 3500); return; }
  const input = new MusicInput();
  musicStarting = true;
  const starting = input.start({ demo: S.demo }); // senkron kısmı dokunuş anında çalışır
  if (!S.demo) toast('Mikrofon açılıyor…');
  try { await starting; }
  catch (e) {
    input.stop();
    const msg = micError(e);
    addLog('err', 'Mikrofon: ' + msg);
    toast(msg, 6000);
    return;
  } finally { musicStarting = false; }
  cancelFade();
  stopLive();
  stopShow({ restore: false });
  stopFx({ restore: false });
  const brain = new MusicBrain(key);
  const now = performance.now();
  fx = { key, id: 'music-' + key, name: def.name, def, t0: now, guard: now + LIVE_GUARD_MS, sent: {}, shown: '', dir: 'fwd', k: [1, 1], timer: null, pausedAt: null, music: { brain, input } };
  input.onFeatures = (f, t) => { if (brain.feed(f, t) && fx?.music?.brain === brain) tickFx(); }; // vuruşta beklemeden gönder
  S.activePreset = null; S.power = 1;
  tickFx();
  fx.timer = setInterval(tickFx, FX_TICK_MS);
  save(); renderLiveUi(); renderFx();
  toast(`“${def.name}” başladı · ${S.demo ? 'demo: örnek ritim' : 'mikrofon müziği dinliyor'}${def.park ? ' · park halindeyken kullan' : ''}`, 3500);
}
function renderMicMeter(st, level) {
  if ($('#tab-fx').hidden) return;
  const bar = $('#micLevel');
  bar.style.width = `${Math.round(Math.min(1, Math.sqrt(level * 12)) * 100)}%`;
  bar.classList.toggle('beat', !!st.beat);
  $('#micInfo').textContent = st.silent ? 'Müzik bekleniyor…' : `${st.bpm ? st.bpm + ' BPM · ' : ''}coşku %${Math.round(st.energy * 100)}`;
}

function renderFxLists() {
  const box = $('#fxGroups');
  if (box.children.length) return;
  MODE_GROUPS.forEach((g) => {
    const card = el('div', 'card');
    card.appendChild(el('div', 'card-head', `<h2>${esc(g.title)}</h2>`));
    const grid = el('div', 'fx-grid');
    g.items.forEach((m) => {
      const b = el('button', 'fx'); b.type = 'button'; b.dataset.id = m.id;
      const look = m.id === 0 ? { style: 'static', color: S.color.all } : modeLook(m.id, defaultParam(m.id));
      b.appendChild(preview(look));
      b.appendChild(el('span', '', esc(m.name)));
      if (m.music) b.appendChild(el('span', '', '<svg class="mus"><use href="#i-music"/></svg>'));
      b.addEventListener('click', () => {
        stopAll(); S.activePreset = null;
        if (m.id === 0) { setMode(0, { param: 0 }); sendColor(); }
        else setMode(m.id);
        save(); renderFx(); syncViz(); renderHome();
      });
      grid.appendChild(b);
    });
    card.appendChild(grid);
    box.appendChild(card);
  });
}

function renderParams() {
  const m = MODE_BY_ID.get(S.mode.id);
  const list = m && PARAMS[m.params];
  $('#paramBox').hidden = !list;
  if (!list) return;
  $('#paramTitle').textContent = m.params === 'shadow' ? 'Tema' : 'Renk';
  const box = $('#paramChips');
  box.innerHTML = '';
  list.forEach(([v, name]) => {
    const c = el('button', 'chip' + (S.mode.param === v ? ' on' : ''));
    c.type = 'button';
    const dot = el('i');
    if (m.params === 'shadow') dot.style.background = `linear-gradient(135deg, ${SHADOW_PALETTES[v].join(',')})`;
    else dot.style.background = PARAM_COLORS[name] || 'conic-gradient(#ff004c, #ffe600, #2bff7a, #00d9ff, #c13bff, #ff004c)';
    c.appendChild(dot);
    c.appendChild(document.createTextNode(name));
    c.addEventListener('click', () => { stopShow(); stopFx(); S.mode.param = v; S.activePreset = null; sendMode(); save(); renderFx(); syncViz(); renderHome(); });
    box.appendChild(c);
  });
}

$('#fxSpeed').addEventListener('input', (e) => { S.mode.speed = clampN(e.target.value, 1, 10); $('#fxSpeedVal').textContent = S.mode.speed; sendMode(); save(); syncViz(); });
$('#fxSens').addEventListener('input', (e) => { S.mode.sens = clampN(e.target.value, 0, 7); $('#fxSensVal').textContent = S.mode.sens; sendMode(); save(); });

function renderFx() {
  renderAuraFx();
  renderMusicFx();
  renderFxLists();
  $$('#fxGroups .fx').forEach((b) => b.classList.toggle('on', !fx && +b.dataset.id === S.mode.id));
  const zeroTile = $('#fxGroups .fx[data-id="0"] .fxprev');
  if (zeroTile) zeroTile.style.background = S.colorUniform ? S.color.all : `linear-gradient(90deg, ${S.color.z1} 50%, ${S.color.z2} 50%)`;
  const m = MODE_BY_ID.get(S.mode.id);
  const prevBox = $('#fxNowPrev');
  prevBox.innerHTML = '';
  const look = isColorMode() ? { style: 'static', color: S.colorUniform ? S.color.all : S.color.z1 } : modeLook(S.mode.id, S.mode.param);
  prevBox.appendChild(fx ? fxPreview(fx.def, 'fx-now-prev') : preview(look, 'fx-now-prev'));
  prevBox.firstChild.style.width = '100%'; prevBox.firstChild.style.height = '100%'; prevBox.firstChild.style.borderRadius = '14px';
  // Aura efekti çalışırken hız / renk ayarlarını efekt yönetir; kart efektin o anki adımını gösterir
  $('#fxStopBtn').hidden = !fx;
  $('#fxNowDesc').hidden = !fx;
  $('#fxCtlCard').hidden = !!fx;
  if (fx) {
    $('#fxNowGroup').textContent = fx.music ? 'Müziğe göre efekt çalışıyor' : 'Aura efekti çalışıyor';
    $('#fxNowName').textContent = fx.name;
    renderFxNow();
    return;
  }
  $('#fxNowGroup').textContent = m ? `Şu anki efekt · ${m.group}` : 'Şu anki efekt';
  $('#fxNowName').textContent = modeName();
  renderParams();
  $('#fxSpeed').value = S.mode.speed; paintRange($('#fxSpeed')); $('#fxSpeedVal').textContent = S.mode.speed;
  $('#fxSens').value = S.mode.sens; paintRange($('#fxSens')); $('#fxSensVal').textContent = S.mode.sens;
  $('#sensRow').classList.toggle('off', !(m && m.music));
}

// ------------------------------------------------------------------ OTOMASYON
let fadeTimer = null;
function cancelFade() { clearInterval(fadeTimer); fadeTimer = null; }
function fadeBrightness(target) {
  cancelFade();
  target = clampN(target, 1, 100);
  if (!S.automation.smooth) { setAllBrightness(target); return; }
  const step = Math.max(2, Math.round(Math.abs(target - S.bri.all) / 12));
  fadeTimer = setInterval(() => {
    const cur = S.bri.all;
    if (cur === target) { cancelFade(); return; }
    setAllBrightness(cur < target ? Math.min(target, cur + step) : Math.max(target, cur - step));
  }, 420);
}

let lastAppliedKey = null;
function applyRule(rule, auto = false) {
  const a = rule.action || {};
  if (a.power === 'off') { cancelFade(); setPower(0); if (auto) toast(`Otomasyon: ${rule.name} — ışıklar kapatıldı`); return; }
  const hasBri = a.brightness != null && a.brightness !== '';
  const preset = a.preset ? presetById(a.preset) : null;
  if (preset) applyPreset(preset, { skipBri: hasBri, quiet: true }); // kuralın parlaklığı presetinkine üstün gelir
  else {
    if (a.power === 'on' && !S.power) setPower(1);
    if (a.color) { S.colorZone = 'all'; pickColor(a.color); }
    if (a.effect != null && a.effect !== '' && MODE_BY_ID.has(+a.effect)) { stopAll(); S.activePreset = null; setMode(+a.effect); }
  }
  if (hasBri) fadeBrightness(a.brightness);
  save(); renderAll();
  if (auto) toast(`Otomasyon: ${rule.name}${preset ? ' · ' + preset.name : ''} (%${a.brightness ?? S.bri.all})`);
}
// onConnect: ışıklar yeni bağlandı. Değilse yalnızca kural sınırı geçildiğinde uygular,
// böylece elle yapılan değişiklikler bir sonraki kurala kadar korunur.
function runAutomation(onConnect = false) {
  renderAutoSummary();
  if (!S.automation.enabled || !link || link.state !== 'connected') return;
  const sch = schedule(S.automation);
  if (!sch.active) return;
  const key = sch.active.rule.id + '@' + sch.active.at.getTime();
  if (onConnect) {
    if (!S.automation.applyOnConnect) { lastAppliedKey = key; return; }
  } else if (key === lastAppliedKey) return;
  lastAppliedKey = key;
  applyRule(sch.active.rule, true);
}
setInterval(() => runAutomation(false), 20000);

function renderAutoSummary() {
  const a = S.automation;
  if (!a.enabled) { $('#autoNow').textContent = 'Zamanlayıcı kapalı'; $('#autoNext').textContent = 'Saate göre parlaklık için dokun'; return; }
  const sch = schedule(a);
  if (!sch.active) { $('#autoNow').textContent = 'Zamanlayıcı açık'; $('#autoNext').textContent = 'Kural ekle'; return; }
  const r = sch.active.rule;
  $('#autoNow').textContent = `Şu an: ${r.name}${r.action.power === 'off' ? ' · kapalı' : ` · %${r.action.brightness ?? S.bri.all}`}`;
  $('#autoNext').textContent = sch.next ? `Sonraki: ${sch.next.rule.name} ${fmtTime(sch.next.at)}` : '';
}

function renderTimeline() {
  const tl = $('#timeline');
  tl.innerHTML = '';
  const sch = schedule(S.automation);
  const today = sch.today;
  const day0 = new Date(); day0.setHours(0, 0, 0, 0);
  const pct = (d) => Math.max(0, Math.min(100, ((d - day0) / 864e5) * 100));
  if (today.length) {
    const lastPrev = today[today.length - 1];
    const segs = [{ from: 0, rule: lastPrev.rule }, ...today.map((o) => ({ from: pct(o.at), rule: o.rule }))];
    segs.forEach((s, i) => {
      const to = i + 1 < segs.length ? segs[i + 1].from : 100;
      if (to - s.from <= 0) return;
      const a = s.rule.action;
      const lv = a.power === 'off' ? -1 : (a.brightness ?? 100);
      const seg = el('div', 'seg-b');
      seg.style.left = s.from + '%'; seg.style.width = (to - s.from) + '%';
      seg.style.opacity = lv < 0 ? 0.05 : (0.12 + 0.88 * lv / 100).toFixed(2);
      if (a.preset && presetById(a.preset)) seg.style.background = presetBg(presetById(a.preset).a).bg;
      else if (a.color) seg.style.background = a.color;
      tl.appendChild(seg);
      if (i > 0) { const m = el('div', 'mark'); m.style.left = s.from + '%'; tl.appendChild(m); }
      if (to - s.from > 13) { const l = el('div', 'lbl', esc(s.rule.name)); l.style.left = s.from + '%'; tl.appendChild(l); }
    });
  }
  const now = el('div', 'now'); now.style.left = pct(new Date()) + '%'; tl.appendChild(now);
  const loc = S.automation.location;
  const st = sunTimes(new Date(), loc.lat, loc.lng);
  $('#sunLine').innerHTML = `<span>Gün doğumu <b>${fmtTime(st.sunrise)}</b></span><span>Gün batımı <b>${fmtTime(st.sunset)}</b></span><span>${esc(loc.label)}</span>`;
}

function renderRules() {
  const box = $('#rules');
  box.innerHTML = '';
  const sch = schedule(S.automation);
  const order = sch.today.map((o) => o.rule.id);
  const rules = [...S.automation.rules].sort((a, b) => {
    const ia = order.indexOf(a.id), ib = order.indexOf(b.id);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  rules.forEach((r) => {
    const a = r.action;
    const row = el('div', 'rule' + (sch.active?.rule.id === r.id && S.automation.enabled ? ' active' : ''));
    const night = (a.brightness ?? 100) < 70 || a.power === 'off';
    row.innerHTML = `<div class="rule-ico ${night ? 'night' : ''}"><svg><use href="#${night ? 'i-moon' : 'i-sun'}"/></svg></div>`;
    const main = el('button', 'rule-main'); main.type = 'button';
    const badges = [];
    if (a.power === 'off') badges.push('<span class="badge">Kapat</span>');
    else {
      if (a.brightness != null) badges.push(`<span class="badge">%${a.brightness}</span>`);
      if (a.power === 'on') badges.push('<span class="badge">Aç</span>');
      if (a.preset) badges.push(`<span class="badge">${esc(presetById(a.preset)?.name || 'Preset')}</span>`);
      if (a.color) badges.push(`<span class="badge"><i style="background:${a.color}"></i>Renk</span>`);
      if (a.effect != null && a.effect !== '') badges.push(`<span class="badge">${esc(MODE_BY_ID.get(+a.effect)?.name || 'Efekt')}</span>`);
    }
    main.innerHTML = `<strong>${esc(r.name)}</strong><small>${esc(describeTrigger(r, S.automation.location))}</small><div class="badges">${badges.join('')}</div>`;
    main.addEventListener('click', () => openRule(r.id));
    row.appendChild(main);
    const tg = el('input', 'toggle'); tg.type = 'checkbox'; tg.checked = r.enabled; tg.setAttribute('aria-label', 'Kuralı aç/kapat');
    tg.addEventListener('change', () => { r.enabled = tg.checked; lastAppliedKey = null; save(); renderAutomation(); runAutomation(false); });
    row.appendChild(tg);
    box.appendChild(row);
  });
}

function renderAutomation() {
  const a = S.automation;
  $('#autoEnabled').checked = a.enabled;
  $('#applyOnConnect').checked = a.applyOnConnect;
  $('#smoothFade').checked = a.smooth;
  const sel = $('#citySelect');
  if (!sel.options.length) {
    CITIES.forEach(([n]) => sel.appendChild(new Option(n, n)));
    sel.appendChild(new Option('Konumum (GPS)', '__gps'));
  }
  sel.value = a.location.mode === 'gps' ? '__gps' : a.location.label;
  renderTimeline();
  renderRules();
  renderAutoSummary();
}
$('#autoEnabled').addEventListener('change', (e) => { S.automation.enabled = e.target.checked; lastAppliedKey = null; save(); renderAutomation(); runAutomation(false); });
$('#applyOnConnect').addEventListener('change', (e) => { S.automation.applyOnConnect = e.target.checked; save(); });
$('#smoothFade').addEventListener('change', (e) => { S.automation.smooth = e.target.checked; save(); });
$('#citySelect').addEventListener('change', (e) => {
  if (e.target.value === '__gps') { useGps(); return; }
  const c = CITIES.find(([n]) => n === e.target.value);
  if (c) { S.automation.location = { mode: 'city', label: c[0], lat: c[1], lng: c[2] }; lastAppliedKey = null; save(); renderAutomation(); }
});
function useGps() {
  if (!navigator.geolocation) { toast('Konum desteklenmiyor'); renderAutomation(); return; }
  toast('Konum alınıyor…');
  navigator.geolocation.getCurrentPosition(
    (p) => { S.automation.location = { mode: 'gps', label: 'Konumum', lat: +p.coords.latitude.toFixed(3), lng: +p.coords.longitude.toFixed(3) }; lastAppliedKey = null; save(); renderAutomation(); toast('Konum güncellendi'); },
    () => { toast('Konum izni verilmedi'); renderAutomation(); },
    { timeout: 10000, maximumAge: 3600e3 },
  );
}
$('#gpsBtn').addEventListener('click', useGps);

// Kural düzenleyici
let editing = null;
const RULE_COLORS = ['#ffffff', '#ffe2b8', '#ff5a1f', '#ff1030', '#ff00aa', '#7b3cff', '#0050ff', '#00c8ff', '#00ff80'];
(function initRuleSheet() {
  const box = $('#rColors');
  const none = el('button', 'swatch none'); none.type = 'button'; none.dataset.c = ''; none.title = 'Renk değiştirme';
  box.appendChild(none);
  RULE_COLORS.forEach((c) => { const b = el('button', 'swatch'); b.type = 'button'; b.style.background = c; b.dataset.c = c; box.appendChild(b); });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('.swatch'); if (!b || !editing) return;
    editing.action.color = b.dataset.c || null;
    if (editing.action.color) { editing.action.effect = null; editing.action.preset = null; } // renk = Tek Renk modu
    syncRuleSheet();
  });
  $('#rPreset').addEventListener('change', (e) => {
    editing.action.preset = e.target.value || null;
    if (editing.action.preset) { editing.action.color = null; editing.action.effect = null; }
    syncRuleSheet();
  });
  const sel = $('#rEffect');
  sel.appendChild(new Option('Efekt değiştirme', ''));
  MODE_GROUPS.forEach((g) => {
    const og = document.createElement('optgroup'); og.label = g.title;
    g.items.filter((m) => m.id !== 0).forEach((m) => og.appendChild(new Option(m.name, String(m.id))));
    sel.appendChild(og);
  });
  sel.addEventListener('change', () => { editing.action.effect = sel.value === '' ? null : +sel.value; if (editing.action.effect != null) { editing.action.color = null; editing.action.preset = null; } syncRuleSheet(); });
  onSeg($('#rTrigSeg'), (v) => { editing.trigger.type = v; syncRuleSheet(); });
  onSeg($('#rPowerSeg'), (v) => { editing.action.power = v || null; syncRuleSheet(); });
  $('#rName').addEventListener('input', (e) => { editing.name = e.target.value; });
  $('#rTime').addEventListener('input', (e) => { editing.trigger.at = e.target.value || '00:00'; });
  $('#rOffset').addEventListener('input', (e) => { editing.trigger.offset = +e.target.value; syncRuleSheet(); });
  $('#rBri').addEventListener('input', (e) => { editing.action.brightness = +e.target.value; syncRuleSheet(); });
  $('#rSave').addEventListener('click', () => {
    if (!editing.name.trim()) editing.name = 'Kural';
    const i = S.automation.rules.findIndex((r) => r.id === editing.id);
    if (i >= 0) S.automation.rules[i] = editing; else S.automation.rules.push(editing);
    lastAppliedKey = null; save(); closeSheet('#ruleSheet'); renderAutomation(); runAutomation(false);
    toast('Kural kaydedildi');
  });
  $('#rDelete').addEventListener('click', async () => {
    if (!(await ask(`“${editing.name}” silinsin mi?`, { okText: 'Sil', danger: true }))) return;
    S.automation.rules = S.automation.rules.filter((r) => r.id !== editing.id);
    lastAppliedKey = null; save(); closeSheet('#ruleSheet'); renderAutomation();
  });
})();
function syncRuleSheet() {
  const r = editing;
  $('#rName').value = r.name;
  setSeg($('#rTrigSeg'), r.trigger.type);
  $('#rTimeField').hidden = r.trigger.type !== 'time';
  $('#rOffsetField').hidden = r.trigger.type === 'time';
  $('#rTime').value = r.trigger.at || '07:00';
  $('#rOffset').value = r.trigger.offset || 0; paintRange($('#rOffset'));
  const off = +r.trigger.offset || 0;
  $('#rOffsetVal').textContent = off ? `${off > 0 ? '+' : '−'}${Math.abs(off)} dk` : '0 dk';
  const bri = r.action.brightness ?? 100;
  $('#rBri').value = bri; paintRange($('#rBri')); $('#rBriVal').textContent = '%' + bri;
  setSeg($('#rPowerSeg'), r.action.power || '');
  $$('#rColors .swatch').forEach((b) => b.classList.toggle('sel', (b.dataset.c || null) === (r.action.color || null)));
  $('#rEffect').value = r.action.effect == null ? '' : String(r.action.effect);
  $('#rPreset').value = r.action.preset && presetById(r.action.preset) ? r.action.preset : '';
}
// Preset listesi kural açılırken yeniden kurulur (benim presetlerim değişmiş olabilir)
function fillPresetSelect() {
  const sel = $('#rPreset');
  sel.innerHTML = '';
  sel.appendChild(new Option('Preset seçme', ''));
  const groups = [...(S.scenes.length ? [{ title: 'Benim presetlerim', items: S.scenes }] : []), ...PRESET_GROUPS];
  groups.forEach((g) => {
    const og = document.createElement('optgroup'); og.label = g.title;
    g.items.forEach((p) => og.appendChild(new Option(p.name, p.id)));
    sel.appendChild(og);
  });
}
function openRule(id) {
  const ex = S.automation.rules.find((r) => r.id === id);
  fillPresetSelect();
  editing = ex ? clone(ex) : { id: 'r-' + Date.now(), name: 'Yeni kural', enabled: true, trigger: { type: 'time', at: '21:00', offset: 0 }, action: { brightness: 40, power: null, color: null, effect: null, preset: null } };
  if (editing.action.brightness == null) editing.action.brightness = 100;
  $('#ruleSheetTitle').textContent = ex ? 'Kuralı düzenle' : 'Yeni kural';
  $('#rDelete').hidden = !ex;
  syncRuleSheet();
  openSheet('#ruleSheet');
}
$('#addRuleBtn').addEventListener('click', () => openRule(null));

// ------------------------------------------------------------------ AYARLAR
$('#keepAwake').addEventListener('change', (e) => { S.settings.keepAwake = e.target.checked; save(); updateWakeLock(); });
$('#accentFollow').addEventListener('change', (e) => { S.settings.accentFollow = e.target.checked; save(); updateAccent(); });
$('#demoMode').addEventListener('change', async (e) => {
  S.demo = e.target.checked; save(); makeLink(); checkSupport(); renderAll();
  if (S.demo) await link.choose();
});
$('#connectBtn2').addEventListener('click', () => (link.state === 'connected' ? null : connect()));
$('#refreshBtn').addEventListener('click', () => { if (link?.state === 'connected' && link.queryAll()) toast('Durum isteniyor…'); else toast('Önce ışıklara bağlan'); });
$('#disconnectBtn').addEventListener('click', () => { link.disconnect(); toast('Bağlantı kesildi'); });
$('#showAllBtn').addEventListener('click', () => connect(true));
$('#zoneDetails').addEventListener('toggle', () => renderBrightness());
$$('details.fold').forEach((d) => d.addEventListener('toggle', () => { if (d.open && $('#log', d)) renderLog(); }));
$('#rawSend').addEventListener('click', () => {
  const bytes = buildRaw($('#rawCmd').value);
  if (!bytes || !isSafeFrame(bytes)) { toast('Geçersiz ya da izin verilmeyen paket'); return; }
  if (send(bytes)) { $('#rawCmd').value = ''; }
});
$('#copyLog').addEventListener('click', async () => {
  const text = LOG.map((l) => `${l.time} ${l.dir} ${l.text}`).join('\n');
  try { await navigator.clipboard.writeText(text); toast('Kopyalandı'); } catch { toast('Kopyalanamadı'); }
});
$('#copyUrlBtn').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(location.href.split('?')[0]); toast('Adres kopyalandı'); } catch { toast(location.href); }
});
$('#tryDemoBtn').addEventListener('click', async () => {
  closeSheet('#helpSheet'); S.demo = true; save(); makeLink(); checkSupport(); renderAll(); await link.choose();
});

// ------------------------------------------------------------------ CİHAZ KEŞFİ (bilinmeyen kutular için)
let probe = null;
let probing = false;
let probeIndex = -1;
const probeLines = [];
function probeLog(dir, text) {
  addLog(dir, text);
  probeLines.push({ dir, text });
  if (probeLines.length > 150) probeLines.shift();
  renderProbe();
}
function renderProbe() {
  const out = $('#probeOut');
  if (!probe && !probeLines.length) { out.hidden = true; return; }
  out.hidden = false;
  let html = '';
  if (probe) {
    html += `<div class="info">Cihaz: ${esc(probe.report.name)}</div>`;
    if (!probe.report.services.length) html += '<div class="err">Tanıdık servis bulunamadı</div>';
    for (const s of probe.report.services) {
      html += `<div class="svc">Servis ${esc(s.uuid)}</div>`;
      for (const c of s.chars) {
        html += `<div class="chr">↳ ${esc(c.uuid)} · ${esc(c.props.join(', ') || '—')}</div>`;
        if (c.value) html += `<div class="val">${esc(c.value)}</div>`;
      }
    }
  }
  const tail = probeLines.slice(-25);
  if (tail.length) html += '<div class="info" style="margin-top:8px">— kayıt —</div>' + tail.map((l) => `<div class="${l.dir}">${esc(l.text)}</div>`).join('');
  out.innerHTML = html;
}
function stopProbing() { probing = false; $('#probeNow').hidden = true; }
async function startProbe(all, device = null) {
  if (!BleLink.supported) { openSheet('#helpSheet'); return; }
  stopProbing();
  try { probe?.device?.gatt?.disconnect(); } catch { /* yoksay */ }
  if (link) link.disconnect();
  probe = null;
  probeLines.length = 0;
  $('#probeTry').disabled = true;
  renderProbe();
  try {
    probe = await explore(probeLog, { all, device });
    probeLog('info', `${probe.writable.length} yazılabilir karakteristik bulundu`);
    $('#probeTry').disabled = !probe.writable.length;
    toast('Keşif tamamlandı — ekran görüntüsünü gönder', 3500);
  } catch (e) {
    if (isCancelError(e)) { toast('Cihaz seçilmedi'); return; }
    probeLog('err', 'Keşif hatası: ' + describeError(e));
  }
  renderProbe();
}
$('#probeStart').addEventListener('click', () => startProbe(false));
$('#probeAll').addEventListener('click', () => startProbe(true));
$('#probeTry').addEventListener('click', async () => {
  if (!probe || probing) return;
  probing = true;
  $('#probeNow').hidden = false;
  await runProbes(probe.writable, probeLog, (i) => {
    probeIndex = i;
    $('#probeName').textContent = i >= 0 ? `${i + 1}/${PROBES.length} · ${PROBES[i].name}` : 'Bitti: hiçbiri olmadıysa ekran görüntüsünü gönder';
  }, () => !probing);
  probing = false;
});
$('#probeHit').addEventListener('click', () => {
  const name = probeIndex >= 0 ? PROBES[probeIndex].name : '—';
  stopProbing();
  probeLog('info', `ÇALIŞAN PROTOKOL: ${name}`);
  toast(`Kaydedildi: ${name} — ekran görüntüsünü gönder`, 4000);
});

function renderSettings() {
  const st = link?.state || 'disconnected';
  $('#devState').textContent = { connected: 'Bağlı', connecting: 'Bağlanıyor…', disconnected: 'Bağlı değil' }[st];
  $('#devName').textContent = link?.deviceName || (S.deviceId ? 'Kayıtlı cihaz' : 'Henüz eşleşmedi');
  $('#connectBtn2').disabled = st !== 'disconnected';
  $('#disconnectBtn').disabled = st === 'disconnected';
  $('#refreshBtn').disabled = st !== 'connected';
  $('#keepAwake').checked = S.settings.keepAwake;
  $('#accentFollow').checked = S.settings.accentFollow;
  $('#demoMode').checked = S.demo;
}

// ------------------------------------------------------------------ bağlantı göstergesi
function renderConn() {
  const st = link?.state || 'disconnected';
  const pill = $('#connBtn');
  pill.dataset.state = st;
  $('.label', pill).textContent = st === 'connected' ? (link.deviceName || 'Bağlı') : st === 'connecting' ? 'Bağlanıyor…' : (link?.device && !link.userDisconnect ? 'Yeniden bağlan' : 'Bağlan');
  renderSettings();
}
$('#connBtn').addEventListener('click', async () => {
  const st = link.state;
  if (st === 'connected') { showTab('settings'); return; }
  if (st === 'connecting') return;
  if (link.device && link.reconnectNow) { const ok = await link.reconnectNow(); if (ok) return; }
  connect();
});

// ------------------------------------------------------------------ ekran kilidi
let wakeLock = null;
async function updateWakeLock() {
  try {
    if (S.settings.keepAwake && document.visibilityState === 'visible' && 'wakeLock' in navigator) {
      if (!wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
    } else if (wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* desteklenmiyor */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  updateWakeLock();
  if (link?.state === 'disconnected' && link.device && !link.userDisconnect) link.reconnectNow();
  runAutomation(false);
  if (!$('#tab-auto').hidden) renderAutomation();
});

// ------------------------------------------------------------------ hepsini çiz
function renderAll() {
  renderHome();
  renderPresetRow();
  renderPresets();
  renderColor();
  renderFx();
  renderFlow();
  if (!$('#tab-auto').hidden) renderAutomation();
  renderSettings();
  syncViz();
}

// ------------------------------------------------------------------ başlat
(async function start() {
  $$('input[type="range"]').forEach((r) => { paintRange(r); r.addEventListener('input', () => paintRange(r)); });
  drawWheel();
  makeLink();
  checkSupport();
  addLog('info', `Tarayıcı: ${navigator.userAgent.slice(0, 140)}`);
  addLog('info', BleLink.supported
    ? `Web Bluetooth var · getDevices:${!!navigator.bluetooth.getDevices} · getAvailability:${!!navigator.bluetooth.getAvailability}`
    : 'Web Bluetooth yok');
  // Uygulama kapanmadan önce çalışan canlı preset varsa kaldığı yerden sürsün (bağlanınca kutuya gider)
  const resume = S.live && presetById(S.live.id);
  if (resume?.a?.live) startLive(resume, { resumed: true }); else S.live = null;
  const resumeShow = !resume?.a?.live && S.show && presetById(S.show.id);
  if (resumeShow?.a?.show) startShow(resumeShow, { resumed: true }); else S.show = null;
  if (!live && !show && S.fx && AURA_FX[S.fx.key]) startFx(S.fx.key, { id: S.fx.id, resumed: true }); else S.fx = null;
  renderAll();
  renderAutomation();
  if (location.hash && $(`#tab-${location.hash.slice(1)}`)) showTab(location.hash.slice(1));
  setInterval(() => { if (!$('#tab-auto').hidden) renderTimeline(); renderAutoSummary(); }, 60000);

  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  if (S.demo) { await link.choose(); return; }
  autoConnect();
})();
