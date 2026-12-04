// Aura'ya özel ışık presetleri.
//
//  Aura efekti  (a.fx): js/fx.js'teki yeni efektler; kutunun efektleri üstünde hız, akış yönü ve parlaklık
//                saniye saniye değişir (Işık Hızı, Girdap, Sarkaç, DNA Sarmalı…). Aura açıkken çalışır.
//  Şov          (a.show): kutunun şerit üzerinde LED LED akan efektlerini (kurdele, kuyruklu yıldız, açılış perdesi,
//                dalga…) Aura kendi kurgusuyla sırayla oynatır; her adımda efekt, renk, hız ve AKIŞ YÖNÜ değişir
//                (sağdan, soldan, iki yandan karşılıklı). Aura açıkken sürer; kapanınca kutu son efektte kalır.
//  Kutuda kalır (a.color / a.colors / a.mode): kutuya bir kez gönderilir; telefon kapansa da kutu çalıştırır.
//  Renk geçişi  (a.live): tüm şerit aynı renkte, renkler yumuşakça değişir. Aura açıkken çalışır.
//
// Not: kutu telefondan tek tek LED verisi almıyor (LAMP&FRGN'de de böyle bir komut yok); LED LED hareketi
// kutunun kendi efektleri çiziyor. Şovlar bu efektleri yapı taşı olarak kullanır.

import { AURA_FX, FX_ORDER } from './fx.js';

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const frac = (x) => x - Math.floor(x);
const TAU = Math.PI * 2;
export const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const scale = (c, k) => c.map((v) => v * k);
const ease = (k) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(k)); // yumuşak 0→1
const P = (...cs) => cs.map(hex);

// Paletteki renkler arasında döngüsel, yumuşak geçiş
function cycle(pal, x) {
  const n = pal.length, u = frac(x) * n, i = Math.floor(u) % n;
  return mix(pal[i], pal[(i + 1) % n], ease(u - Math.floor(u)));
}
// Tekrarlanabilir rastgelelik (aynı zamanda hep aynı sonuç: test edilebilir)
const hash = (n) => frac(Math.sin(n * 12.9898 + 78.233) * 43758.5453);
function noise(t, seed) {
  const i = Math.floor(t);
  const a = hash(i + seed * 131), b = hash(i + 1 + seed * 131);
  return a + (b - a) * ease(t - i);
}
function hsv(h, s, v) {
  h = (((h % 360) + 360) % 360) / 60;
  const i = Math.floor(h), f = h - i;
  const p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
  return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6].map((x) => x * 255);
}

// Renk geçişi animasyonları: fn(saniye) → [bölge 1 rengi, bölge 2 rengi] (0-255 RGB). palette: önizleme renkleri.
export const LIVE_ANIMS = {
  sunset: (() => {
    const pal = P('#ffb347', '#ff7a2f', '#ff3f5e', '#c13cff', '#6a3cff', '#ff3f5e');
    return { fps: 8, palette: ['#ffb347', '#ff7a2f', '#ff3f5e', '#c13cff', '#6a3cff'], fn: (t) => [cycle(pal, t / 48), cycle(pal, t / 48 + 0.12)] };
  })(),
  aurora: (() => {
    const pal = P('#00ffa8', '#00d4ff', '#5b6cff', '#b44dff', '#00ff7f');
    return {
      fps: 8, palette: ['#00ffa8', '#00d4ff', '#5b6cff', '#b44dff'],
      fn: (t) => {
        const w1 = 0.5 + 0.5 * ease(0.5 + 0.5 * Math.sin(t * 0.7));
        const w2 = 0.5 + 0.5 * ease(0.5 + 0.5 * Math.sin(t * 0.7 + 2.1));
        return [scale(cycle(pal, t / 26), w1), scale(cycle(pal, t / 26 + 0.3), w2)];
      },
    };
  })(),
  ocean: (() => {
    const [deep, turq, foam] = P('#0026ff', '#00e6ff', '#a8faff');
    const wave = (k) => (k > 0.85 ? mix(turq, foam, (k - 0.85) / 0.15) : mix(deep, turq, k / 0.85));
    return {
      fps: 8, palette: ['#0026ff', '#00a6ff', '#00e6ff', '#a8faff'],
      fn: (t) => {
        const p = (t / 7.5) * TAU;
        const k1 = 0.5 - 0.5 * Math.cos(p), k2 = 0.5 - 0.5 * Math.cos(p - 1.9);
        return [scale(wave(k1), 0.45 + 0.55 * k1), scale(wave(k2), 0.45 + 0.55 * k2)];
      },
    };
  })(),
  candle: (() => {
    const [ember, flame] = P('#ff4300', '#ffa63a');
    const flick = (t, s) => clamp01(0.62 * noise(t * 3.1, s) + 0.38 * noise(t * 9.7, s + 7));
    return {
      fps: 10, palette: ['#ff4300', '#ff7a1a', '#ffa63a'],
      fn: (t) => {
        const n1 = flick(t, 1), n2 = flick(t, 2);
        return [scale(mix(ember, flame, n1), 0.55 + 0.45 * n1), scale(mix(ember, flame, n2), 0.5 + 0.5 * n2)];
      },
    };
  })(),
  lava: (() => {
    const pal = P('#ff2e00', '#ff007a', '#ff8c00', '#ff4d6d');
    return {
      fps: 8, palette: ['#ff2e00', '#ff007a', '#ff8c00', '#ff4d6d'],
      fn: (t) => [cycle(pal, noise(t / 6, 3) * 1.6 + t / 70), cycle(pal, noise(t / 6, 9) * 1.6 + t / 70 + 0.4)],
    };
  })(),
  galaxy: (() => {
    const pal = P('#1b0a5a', '#6b1cff', '#2a1aff', '#ff3fd2', '#6b1cff');
    const star = [255, 255, 255];
    const flash = (t, z) => {
      const x = t / 2.3 + z * 0.37, slot = Math.floor(x), r = hash(slot * 7 + z);
      if (r < 0.45) return 0;
      return Math.exp(-frac(x) * 2.3 * 5) * ((r - 0.45) / 0.55);
    };
    return {
      fps: 10, palette: ['#1b0a5a', '#6b1cff', '#ff3fd2', '#2a1aff'],
      fn: (t) => [mix(cycle(pal, t / 30), star, flash(t, 1)), mix(cycle(pal, t / 30 + 0.2), star, flash(t, 2))],
    };
  })(),
  fireflies: (() => {
    const [night, glow] = P('#00280f', '#c6ff3d');
    const fly = (t, z) => {
      const per = 3.1 + z * 0.9, x = t / per, on = hash(Math.floor(x) * 3 + z) > 0.3;
      return on ? Math.pow(Math.sin(Math.PI * clamp01((frac(x) - 0.2) / 0.5)), 1.5) : 0;
    };
    return { fps: 10, palette: ['#001a0a', '#5f9e1f', '#c6ff3d', '#001a0a'], fn: (t) => [mix(night, glow, fly(t, 1)), mix(night, glow, fly(t, 2))] };
  })(),
  dawn: (() => {
    // [ilerleme, renk, seviye]
    const stops = [[0, hex('#5a0000'), 0.3], [0.3, hex('#ff2a00'), 0.5], [0.65, hex('#ff8a2a'), 0.8], [1, hex('#ffe2b8'), 1]];
    const at = (x) => {
      let i = 0;
      while (i < stops.length - 2 && x > stops[i + 1][0]) i++;
      const [x0, c0, l0] = stops[i], [x1, c1, l1] = stops[i + 1];
      const k = ease((x - x0) / (x1 - x0));
      return scale(mix(c0, c1, k), l0 + (l1 - l0) * k);
    };
    return { fps: 4, duration: 180, palette: ['#300000', '#ff2a00', '#ff8a2a', '#ffe2b8'], fn: (t) => { const c = at(clamp01(t / 180)); return [c, c]; } };
  })(),
  neon: (() => {
    const [mag, cyan] = P('#ff1fd1', '#00eaff');
    return {
      fps: 8, palette: ['#ff1fd1', '#a35cff', '#00eaff'],
      fn: (t) => {
        const ph = t / 3.5, f = frac(ph), k = ease(f < 0.7 ? 0 : (f - 0.7) / 0.3);
        const even = Math.floor(ph) % 2 === 0, a = even ? mag : cyan, b = even ? cyan : mag;
        return [mix(a, b, k), mix(b, a, k)];
      },
    };
  })(),
  spiral: { fps: 8, palette: ['#ff0040', '#ffd000', '#00ff7b', '#00b3ff', '#8a2bff'], fn: (t) => [hsv(t * 14, 1, 1), hsv(t * 14 + 180, 1, 1)] },
  heart: (() => {
    const [dim, red] = P('#2a0008', '#ff1744');
    const pulse = (p, c, w) => Math.exp(-((p - c) ** 2) / (2 * w * w));
    return {
      fps: 12, palette: ['#2a0008', '#ff1744', '#2a0008', '#ff1744'],
      fn: (t) => {
        const p = frac(t / 1.15) * 1.15;
        const k = clamp01(pulse(p, 0.14, 0.08) + 0.75 * pulse(p, 0.42, 0.09));
        const c = mix(dim, red, k);
        return [c, scale(c, 0.85)];
      },
    };
  })(),
  party: (() => {
    const pal = P('#ff004c', '#ffd400', '#00ff6a', '#00d9ff', '#7a3cff', '#ff00d4');
    return { fps: 8, palette: ['#ff004c', '#ffd400', '#00ff6a', '#00d9ff', '#7a3cff', '#ff00d4'], fn: (t) => { const i = Math.floor(t * 2.5); return [pal[i % 6], pal[(i + 3) % 6]]; } };
  })(),
};

// ---------------------------------------------------------------- şov adımları
// st(efekt, renk/tema, hız 1-10, süre sn, akış yönü). Süre 0 = son adım, kutu o efektte kalır.
// Yönler: fwd ileri · rev geri · mirror ayna (iki yan karşılıklı) · mirror2 ters ayna
const st = (m, p, s, d, dir = 'fwd') => ({ m, p, s, d, dir });
// Kuyruklu yıldız renkleri: 1 kırmızı 2 sarı 3 yeşil 4 camgöbeği 5 mavi 6 mor 7 beyaz
// Işık ve gölge temaları: 1 ay gecesi 2 gün batımı 3 nilüfer 4 gün doğumu 5 bambu 6 gök-deniz 7 aurora

// a: { bri, fx } · { bri, show: [adımlar], loop } · { bri, live } · { bri, color } · { bri, colors: [bölge 1, bölge 2] } · { bri, mode, param, speed, sens }
export const PRESET_GROUPS = [
  {
    id: 'fx', title: 'Aura Efektleri', fx: true,
    desc: 'Kutunun efektlerinden Aura’nın kurduğu yeni efektler: hız, akış yönü ve parlaklık saniye saniye değişir. Aura açıkken çalışır.',
    items: FX_ORDER.map((key) => ({ id: 'fx-' + key, name: AURA_FX[key].name, desc: AURA_FX[key].desc, a: { fx: key, bri: AURA_FX[key].bri } })),
  },
  {
    id: 'show', title: 'Şov · Akan Işıklar', show: true,
    desc: 'Kutunun şeritte LED LED akan efektleri, Aura’nın kurgusuyla: efekt, renk, hız ve akış yönü adım adım değişir. Aura açıkken sürer.',
    items: [
      { id: 'p-show-ribbon', name: 'Kurdele Dansı', desc: 'Renk kurdelesi önce sağdan, sonra soldan, sonra iki yandan karşılıklı akar.', a: { bri: 85, loop: true, show: [st(12, 0, 6, 8, 'fwd'), st(12, 0, 6, 8, 'rev'), st(10, 0, 6, 6, 'mirror'), st(12, 0, 8, 6, 'mirror2')] } },
      { id: 'p-show-stars', name: 'Yıldız Kayması', desc: 'Her geçişte başka renk, başka yönden kayan kuyruklu yıldızlar.', a: { bri: 90, loop: true, show: [st(13, 7, 7, 5, 'fwd'), st(13, 6, 7, 5, 'rev'), st(13, 5, 7, 5, 'mirror'), st(13, 4, 7, 5, 'mirror2'), st(13, 1, 8, 5, 'fwd'), st(13, 2, 8, 5, 'rev')] } },
      { id: 'p-show-opening', name: 'Büyük Açılış', desc: 'Perde iki yandan açılır, beyaz yıldız geçer, renk dalgası yayılır; Aurora’da kalır.', a: { bri: 90, loop: false, show: [st(11, 0, 4, 6, 'mirror'), st(13, 7, 9, 5, 'mirror'), st(10, 0, 5, 7, 'fwd'), st(51, 7, 3, 0, 'fwd')] } },
      { id: 'p-show-ocean', name: 'Okyanus Turu', desc: 'Yaz okyanusu, akan bulutlar, gök-deniz tonları; dalgalar yön değiştirir.', a: { bri: 75, loop: true, show: [st(16, 0, 4, 12, 'fwd'), st(52, 0, 3, 12, 'rev'), st(51, 6, 3, 12, 'mirror'), st(10, 0, 3, 10, 'mirror2')] } },
      { id: 'p-show-fireice', name: 'Ateş ve Buz', desc: 'Gün batımı ateşi ile kış buzu arasında kırmızı ve buz mavisi yıldızlar.', a: { bri: 85, loop: true, show: [st(51, 2, 4, 10, 'fwd'), st(13, 1, 8, 5, 'mirror'), st(18, 0, 3, 10, 'rev'), st(13, 4, 8, 5, 'mirror2')] } },
      { id: 'p-show-seasons', name: 'Dört Mevsim', desc: 'Bahar, yaz, sonbahar, kış; her mevsim şeritte ayrı akar.', a: { bri: 75, loop: true, show: [st(15, 0, 3, 12, 'fwd'), st(16, 0, 3, 12, 'rev'), st(17, 0, 3, 12, 'fwd'), st(18, 0, 3, 12, 'rev')] } },
      { id: 'p-show-shadow', name: 'Işık ve Gölge Gezisi', desc: 'Ay gecesinden auroraya yedi tema, yönler sırayla değişir.', a: { bri: 75, loop: true, show: [st(51, 1, 3, 9, 'fwd'), st(51, 2, 3, 9, 'rev'), st(51, 3, 3, 9, 'mirror'), st(51, 4, 3, 9, 'mirror2'), st(51, 5, 3, 9, 'fwd'), st(51, 6, 3, 9, 'rev'), st(51, 7, 3, 9, 'mirror')] } },
      { id: 'p-show-neon', name: 'Neon Şehir Gecesi', desc: 'Neon ışıklar, tetris blokları ve kayan renkler; şehirde gece turu.', a: { bri: 90, loop: true, show: [st(14, 0, 5, 7, 'fwd'), st(53, 0, 6, 9, 'mirror'), st(12, 0, 7, 7, 'rev'), st(9, 0, 6, 7, 'mirror2')] } },
    ],
  },
  {
    id: 'trip', title: 'Kafa Güzel', show: true,
    desc: 'Psikedelik şovlar: akan efektler hızla yön değiştirip birbirine geçer. Yoğun ve hareketli: araç park halindeyken kullan.',
    items: [
      { id: 'p-trip-ribbon', name: 'Psikedelik Kurdele', desc: 'Hızlı renk kurdelesi dört yönde döner, sonra sihirli renklere geçer.', a: { bri: 100, loop: true, show: [st(12, 0, 9, 4, 'fwd'), st(12, 0, 9, 4, 'mirror'), st(12, 0, 9, 4, 'rev'), st(12, 0, 9, 4, 'mirror2'), st(9, 0, 8, 5, 'fwd')] } },
      { id: 'p-trip-kaleido', name: 'Kaleydoskop', desc: 'Sihirli renkler, çok renkli ve ışıltı efektleri aynalı yansır.', a: { bri: 100, loop: true, show: [st(9, 0, 8, 4, 'mirror'), st(8, 0, 8, 4, 'mirror2'), st(7, 0, 7, 4, 'mirror'), st(10, 0, 8, 4, 'mirror2')] } },
      { id: 'p-trip-worm', name: 'Solucan Deliği', desc: 'Perde açılır, beyaz ve mor yıldızlar tünelin içinden fırlar.', a: { bri: 100, loop: true, show: [st(11, 0, 9, 4, 'mirror'), st(13, 7, 10, 3, 'mirror'), st(11, 0, 9, 4, 'mirror2'), st(13, 6, 10, 3, 'mirror2'), st(10, 0, 9, 5, 'rev')] } },
      { id: 'p-trip-acid', name: 'Asit Yağmuru', desc: 'Neon yeşil, mor, sarı ve camgöbeği yıldızlar her yönden yağar.', a: { bri: 100, loop: true, show: [st(13, 3, 9, 3, 'fwd'), st(13, 6, 9, 3, 'rev'), st(13, 2, 9, 3, 'mirror'), st(13, 4, 9, 3, 'mirror2'), st(13, 3, 10, 3, 'rev'), st(13, 6, 10, 3, 'fwd')] } },
      { id: 'p-trip-hypno', name: 'Hipnoz', desc: 'Ağır dalgalar iki yandan karşılıklı akar; aurora ve bulutlara karışır.', a: { bri: 100, loop: true, show: [st(10, 0, 2, 10, 'mirror'), st(10, 0, 2, 10, 'mirror2'), st(51, 7, 2, 10, 'mirror'), st(52, 0, 2, 10, 'mirror2')] } },
      { id: 'p-trip-tetris', name: 'Kozmik Tetris', desc: 'Bloklar iki yandan düşer, renkler patlar, sonra ters yönden yeniden başlar.', a: { bri: 100, loop: true, show: [st(53, 0, 8, 8, 'mirror'), st(9, 0, 8, 4, 'fwd'), st(53, 0, 9, 8, 'mirror2'), st(12, 0, 9, 4, 'rev')] } },
    ],
  },
  {
    id: 'nature', title: 'Doğadan',
    desc: 'Kutunun akan efektleriyle hazırlanmış temalar. Kutuda kalır.',
    items: [
      { id: 'p-aurorabox', name: 'Aurora Sisi', desc: 'Kutunun ışık ve gölge efekti, Aurora teması, yavaş.', a: { mode: 51, param: 7, speed: 3, bri: 70 } },
      { id: 'p-moon', name: 'Ay Işığı', desc: 'Ay gecesi tonları, çok yavaş akış.', a: { mode: 51, param: 1, speed: 2, bri: 45 } },
      { id: 'p-lotus', name: 'Nilüfer Bahçesi', desc: 'Pembe, şeftali ve buz mavisi.', a: { mode: 51, param: 3, speed: 2, bri: 55 } },
      { id: 'p-breeze', name: 'Okyanus Esintisi', desc: 'Yaz okyanusu mavileri, sakin hızda.', a: { mode: 16, param: 0, speed: 3, bri: 65 } },
      { id: 'p-clouds', name: 'Bulutların Üstünde', desc: 'Beyazdan gök mavisine süzülen bulutlar.', a: { mode: 52, param: 0, speed: 2, bri: 60 } },
      { id: 'p-winter', name: 'Kış Masalı', desc: 'Buz ve lila tonları, ağır ağır.', a: { mode: 18, param: 0, speed: 2, bri: 55 } },
      { id: 'p-bluebreath', name: 'Mavi Nefes', desc: 'Tek renk mavi, derin nefes ritmi.', a: { mode: 2, param: 5, speed: 2, bri: 50 } },
    ],
  },
  {
    id: 'energy', title: 'Enerji',
    desc: 'Yüksek tempolu ve müzikli temalar. Kutuda kalır.',
    items: [
      { id: 'p-cyber', name: 'Siber Neon', desc: 'Magenta ve camgöbeği, sabit ve parlak.', a: { colors: ['#ff1fd1', '#00eaff'], bri: 85 } },
      { id: 'p-tokyo', name: 'Tokyo Gecesi', desc: 'Mor ve ateş pembesi.', a: { colors: ['#7a2cff', '#ff2f6d'], bri: 75 } },
      { id: 'p-comet', name: 'Beyaz Kuyruklu Yıldız', desc: 'Şeritlerde hızla kayan beyaz ışık.', a: { mode: 13, param: 7, speed: 6, bri: 85 } },
      { id: 'p-spectrum', name: 'Parti Spektrumu', desc: 'Müziğe göre zıplayan spektrum.', a: { mode: 20, param: 0, sens: 6, bri: 100 } },
      { id: 'p-disco', name: 'Disko Gecesi', desc: 'Müzikle atan disko ışıkları.', a: { mode: 50, param: 0, sens: 5, bri: 100 } },
      { id: 'p-rainbeat', name: 'Gökkuşağı Ritmi', desc: 'Müziğe duyarlı gökkuşağı.', a: { mode: 21, param: 0, sens: 5, bri: 90 } },
    ],
  },
  {
    id: 'luxe', title: 'Lüks Kabin',
    desc: 'Özenle eşleştirilmiş iki bölge renkleri. Kutuda kalır: telefon kapansa da sürer.',
    items: [
      { id: 'p-champagne', name: 'Şampanya', desc: 'Sıcak altın ve kehribar; zarif, göz yormaz.', a: { colors: ['#ffd6a0', '#ffa94d'], bri: 55 } },
      { id: 'p-burgundy', name: 'Bordo Deri', desc: 'Koyu bordo ve bakır; lüks sedan havası.', a: { colors: ['#b0002a', '#ff6a3d'], bri: 45 } },
      { id: 'p-lavender', name: 'Lavanta Rüyası', desc: 'Lila ve gül pembesi; yumuşak ve romantik.', a: { colors: ['#b18cff', '#ff8fd8'], bri: 50 } },
      { id: 'p-glacier', name: 'Buzul', desc: 'Buz beyazı ve gök mavisi; ferah, modern.', a: { colors: ['#dff3ff', '#69cfff'], bri: 55 } },
      { id: 'p-emerald', name: 'Zümrüt', desc: 'Zümrüt yeşili ve petrol mavisi.', a: { colors: ['#00e092', '#00a6a6'], bri: 55 } },
      { id: 'p-sakura', name: 'Sakura', desc: 'Kiraz çiçeği pembeleri; bahar gibi.', a: { colors: ['#ffb7c9', '#ff5d8f'], bri: 55 } },
      { id: 'p-golden', name: 'Altın Saat', desc: 'Günün son ışığı: bal sarısı ve turuncu.', a: { colors: ['#ffb000', '#ff7a1a'], bri: 60 } },
    ],
  },
  {
    id: 'night', title: 'Gece Sürüşü',
    desc: 'Gözü almayan düşük parlaklık; yola odaklan. Kutuda kalır.',
    items: [
      { id: 'p-amber', name: 'Kehribar Kokpit', desc: 'Sıcak turuncu, %15 parlaklık.', a: { color: '#ff7a00', bri: 15 } },
      { id: 'p-redlow', name: 'Kızıl Gece', desc: 'Gece görüşünü koruyan koyu kırmızı, %8.', a: { color: '#ff1a00', bri: 8 } },
      { id: 'p-navylow', name: 'Gece Mavisi', desc: 'Lacivert ve gece mavisi, %15.', a: { colors: ['#1f3cff', '#2a6bff'], bri: 15 } },
      { id: 'p-midnight', name: 'Gece Yarısı', desc: 'Derin mavi ve camgöbeği, %35.', a: { colors: ['#1236ff', '#00b2ff'], bri: 35 } },
    ],
  },
  {
    id: 'live', title: 'Renk Geçişleri', live: true,
    desc: 'Tüm şerit aynı renkte; renkler yumuşakça birbirine geçer. Aura açıkken çalışır.',
    items: [
      { id: 'p-sunset', name: 'Gün Batımı Yolculuğu', desc: 'Kehribardan mercana, oradan mora; iki bölge birbirini kovalar.', a: { live: 'sunset', bri: 85 } },
      { id: 'p-aurora', name: 'Kuzey Işıkları', desc: 'Yeşil, turkuaz ve mor perdeler yavaşça dalgalanır.', a: { live: 'aurora', bri: 85 } },
      { id: 'p-ocean', name: 'Okyanus Nefesi', desc: 'Derin maviden köpük turkuazına; dalga gibi gelip gider.', a: { live: 'ocean', bri: 80 } },
      { id: 'p-candle', name: 'Mum Işığı', desc: 'Sıcak kehribar alev titremesi; sakin akşamlar için.', a: { live: 'candle', bri: 60 } },
      { id: 'p-lava', name: 'Lav Lambası', desc: 'Turuncu, kırmızı ve pembe ağır ağır birbirine karışır.', a: { live: 'lava', bri: 80 } },
      { id: 'p-galaxy', name: 'Galaksi', desc: 'Mor bulutsuların arasında ara ara bir yıldız parlar.', a: { live: 'galaxy', bri: 85 } },
      { id: 'p-fireflies', name: 'Ateş Böcekleri', desc: 'Karanlıkta yer yer yanıp sönen yumuşak ışıltılar.', a: { live: 'fireflies', bri: 90 } },
      { id: 'p-dawn', name: 'Şafak', desc: 'Üç dakikada koyu kırmızıdan sıcak beyaza; sabah uyanışı.', a: { live: 'dawn', bri: 100 } },
      { id: 'p-neon', name: 'Neon Geçiş', desc: 'Pembe ve camgöbeği bölgeler yumuşakça yer değiştirir.', a: { live: 'neon', bri: 90 } },
      { id: 'p-spiral', name: 'Gökkuşağı Spirali', desc: 'İki bölge renk çemberinde karşılıklı döner.', a: { live: 'spiral', bri: 90 } },
      { id: 'p-heart', name: 'Kalp Atışı', desc: 'Kırmızı, iki vuruşlu bir nabız.', a: { live: 'heart', bri: 90 } },
      { id: 'p-party', name: 'Parti Işıkları', desc: 'Canlı renkler arasında ritmik geçişler.', a: { live: 'party', bri: 100 } },
    ],
  },
];

export const PRESETS = PRESET_GROUPS.flatMap((g) => g.items.map((p) => ({ ...p, group: g.id })));
export const PRESET_BY_ID = new Map(PRESETS.map((p) => [p.id, p]));
// Ana sayfada öne çıkanlar
export const FEATURED = ['fx-warp', 'fx-vortex', 'fx-pendulum', 'p-show-ribbon', 'fx-helix', 'fx-starry', 'p-trip-ribbon', 'fx-firering', 'p-show-opening', 'fx-tide', 'p-amber'];

// Renk geçişinin belirli bir andaki iki rengi (0-255 tamsayı)
export function liveColors(key, t) {
  const anim = LIVE_ANIMS[key];
  if (!anim) return null;
  const tt = anim.duration ? Math.min(t, anim.duration) : t;
  return anim.fn(tt).map((c) => c.map((v) => Math.max(0, Math.min(255, Math.round(v)))));
}
// Şovun toplam süresi (sn, bir tur)
export const showLength = (steps) => steps.reduce((s, x) => s + (x.d || 0), 0);
