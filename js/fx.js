// Aura efektleri: kutunun kendi efektlerinden Aura'nın kurduğu yeni efektler.
//
// Kutu telefondan tek tek LED verisi almıyor (LAMP&FRGN'de de böyle bir komut yok); şeritte LED LED akan
// hareketi kutunun efektleri çiziyor. Aura bu efektlerin üstüne kendi zaman çizelgesini koyar:
//   - efekt, renk ve hız saniyeler içinde değişir (hızlanma, seviye atlama, efektten efekte geçiş),
//   - akış yönü şerit şerit değişir (ileri, geri, iki yan karşılıklı, önler/arkalar ters, çapraz),
//   - iki bölgenin parlaklığı her an yeniden hesaplanır (nabız, gelgit, şimşek, alev titremesi, karartmalı geçiş).
//
// fn(t) → { m, p, s, dir, k: [k1, k2] }
//   m: kutu efekti · p: renk/tema · s: hız 1-10 · dir: akış yönü deseni (FLOW_PATTERNS anahtarı)
//   k: iki bölgenin parlaklık çarpanı (0-1), kullanıcının parlaklığıyla çarpılır
// Kurallar (testlerle denetlenir): efekt en sık 1 sn'de bir, akış yönü en sık 3 sn'de bir değişir
// (kutunun ayar belleğini yormamak için); ışık hiçbir saniyede 3 kereden fazla yanıp sönmez.

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const frac = (x) => x - Math.floor(x);
const TAU = Math.PI * 2;
const ease = (k) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(k)); // yumuşak 0→1
const hash = (n) => frac(Math.sin(n * 12.9898 + 78.233) * 43758.5453);
// Yumuşak, tekrarlanabilir gürültü (aynı t için hep aynı değer: test edilebilir)
function noise(t, seed = 0) {
  const i = Math.floor(t);
  const a = hash(i + seed * 131), b = hash(i + 1 + seed * 131);
  return a + (b - a) * ease(t - i);
}
const gauss = (x, w) => Math.exp(-(x * x) / (2 * w * w));
// lo..hi arasında yumuşak dalga; t = 0, period, 2·period… anlarında en düşük
const wave = (t, period, lo, hi, phase = 0) => lo + (hi - lo) * (0.5 - 0.5 * Math.cos(TAU * (t / period + phase)));
// Her `every` saniyede bir yumuşak karartma: geçişler karanlıkta olur, kutunun efekti yeniden başlarken görünmez
const dipAt = (t, every, w, depth) => 1 - depth * gauss(t - Math.round(t / every) * every, w);
const both = (k) => [k, k];

// Kuyruklu yıldız renkleri: 1 kırmızı 2 sarı 3 yeşil 4 camgöbeği 5 mavi 6 mor 7 beyaz
// Işık ve gölge temaları: 1 ay gecesi 2 gün batımı 3 nilüfer 4 gün doğumu 5 bambu 6 gök-deniz 7 aurora
export const AURA_FX = {
  warp: {
    name: 'Işık Hızı', bri: 95, tile: 'warp', palette: ['#3d5cff', '#9ad8ff', '#ffffff', '#3d5cff'],
    desc: 'Yıldızlar gittikçe hızlanıp parlar; ışık hızına çıkınca karanlık bir sıçrama, sonra ters yönden yeniden.',
    fn: (t) => {
      const L = 10.8, n = Math.floor(t / L), x = t - n * L;
      const c = x >= 9.2 ? n + 1 : n; // sıçramadan sonra yeni tur: yeni renk ve ters yön
      const p = [7, 4, 6][c % 3], dir = c % 2 ? 'rev' : 'fwd';
      if (x < 8.4) { const u = x / 8.4; return { m: 13, p, s: 3 + Math.min(7, Math.floor(u * 8)), dir, k: both(0.35 + 0.65 * Math.pow(u, 1.4)) }; }
      if (x < 9.2) return { m: 13, p, s: 10, dir, k: both(1 - 0.92 * ease((x - 8.4) / 0.8)) };
      return { m: 13, p, s: 3, dir, k: both(0.08 + 0.27 * ease((x - 9.2) / 1.6)) };
    },
  },
  vortex: {
    name: 'Girdap', bri: 90, tile: 'spin', palette: ['#ff004c', '#ffe600', '#00ff9d', '#00b3ff', '#a000ff'],
    desc: 'Renkler kabinin etrafında döner ve gittikçe hızlanır; karanlıkta yön değiştirip ters döner.',
    fn: (t) => {
      const ph = Math.floor(t / 8), u = (t - ph * 8) / 8;
      return { m: 12, p: 0, s: 4 + Math.min(5, Math.floor(u * 6)), dir: ph % 2 ? 'mirror2' : 'mirror', k: both((0.7 + 0.3 * u) * dipAt(t, 8, 0.22, 0.85)) };
    },
  },
  pendulum: {
    name: 'Sarkaç', bri: 90, tile: 'bounce', palette: ['#003a52', '#00e5ff', '#ffffff', '#00e5ff', '#003a52'],
    desc: 'Işık şeritte bir uçtan öbürüne kayar, durup geri döner; iki salınımda bir rengi değişir.',
    fn: (t) => {
      const sw = Math.floor(t / 3.2);
      return { m: 13, p: Math.floor(sw / 2) % 2 ? 7 : 4, s: 7, dir: sw % 2 ? 'rev' : 'fwd', k: both(dipAt(t, 3.2, 0.12, 0.75)) };
    },
  },
  helix: {
    name: 'DNA Sarmalı', bri: 90, tile: 'cross', palette: ['#ff2bd6', '#7a5cff', '#00d9ff', '#7a5cff'],
    desc: 'Şeritler çapraz çapraz ters akar; iki sarmal gibi birbirinin içinden geçer.',
    fn: (t) => ({
      m: Math.floor(t / 12) % 2 ? 8 : 12, p: 0, s: 7,
      dir: Math.floor(t / 3) % 2 ? 'cross2' : 'cross',
      k: [wave(t, 6, 0.55, 1), wave(t, 6, 0.55, 1, 0.5)],
    }),
  },
  breakwater: {
    name: 'Dalgakıran', bri: 85, tile: 'split', palette: ['#0050ff', '#00c8ff', '#a8faff', '#00f5d4'],
    desc: 'Dalgalar kabinin ortasından öne ve arkaya ayrılır, sonra kıyıya vurur gibi geri gelir.',
    fn: (t) => {
      const ph = Math.floor(t / 6);
      return { m: Math.floor(ph / 2) % 2 ? 16 : 10, p: 0, s: 5, dir: ph % 2 ? 'rear' : 'front', k: both(wave(t, 6, 0.4, 1)) };
    },
  },
  firering: {
    name: 'Ateş Çemberi', bri: 90, tile: 'fire', palette: ['#ff2e00', '#ffb000', '#ff5a1f', '#ffe600'],
    desc: 'Kırmızı ve sarı alevler kabinin etrafında döner; ışık ateş gibi titrer.',
    fn: (t) => {
      const ph = Math.floor(t / 6);
      const fl = 0.6 + 0.4 * clamp01(0.7 * noise(t * 2.2, 1) + 0.3 * noise(t * 4.4, 2));
      return { m: 13, p: ph % 2 ? 2 : 1, s: 8, dir: ph % 2 ? 'mirror2' : 'mirror', k: both(fl) };
    },
  },
  starry: {
    name: 'Yıldızlı Gece', bri: 85, tile: 'stars', palette: ['#0b1030', '#2a3aa0', '#5b7cff', '#0b1030'],
    desc: 'Sakin bir yıldız ışıltısı; arada bir kayan yıldız şeritten şeride süzülür.',
    fn: (t) => {
      const n = Math.floor(t / 9), x = t - n * 9;
      const dir = ['fwd', 'front', 'rev', 'cross', 'mirror', 'rear'][n % 6];
      if (x >= 6 && x < 7.6) return { m: 13, p: 7, s: 9, dir, k: both(0.4 + 0.6 * ease((x - 6) / 0.3)) };
      const tw = 0.36 + 0.06 * Math.sin(t * 1.7);
      const after = x >= 7.6 ? 1 - ease((x - 7.6) / 0.8) : 0; // kayan yıldızdan sonra yavaşça söner
      return { m: 7, p: 0, s: 3, dir, k: both(tw + (1 - tw) * after) };
    },
  },
  tetris: {
    name: 'Tetris Seviyeleri', bri: 90, tile: 'tetris', palette: ['#8a5cff', '#36c5ff', '#ffe600', '#ff3d6e', '#2bff7a'],
    desc: 'Bloklar her seviyede biraz daha hızlı düşer; oyun bitince ışık söner ve yeniden başlar.',
    fn: (t) => {
      const L = 34.4, n = Math.floor(t / L), x = t - n * L;
      if (x < 32) {
        const lv = Math.floor(x / 4);
        return { m: 53, p: 0, s: 3 + lv, dir: Math.floor(lv / 2) % 2 ? 'rev' : 'fwd', k: both(x < 0.8 ? 0.15 + 0.85 * ease(x / 0.8) : 1) };
      }
      return { m: 53, p: 0, s: 10, dir: 'rev', k: both(x < 33.2 ? 1 - 0.85 * ease((x - 32) / 1.2) : 0.15) }; // oyun bitti
    },
  },
  heartbeat: {
    name: 'Canlı Nabız', bri: 90, park: true, tile: 'beat', palette: ['#2a0008', '#ff1744', '#2a0008', '#ff1744'],
    desc: 'Kırmızı kuyruklu yıldız akarken bütün kabin bir kalp gibi çift vuruşla atar.',
    fn: (t) => {
      const per = 60 / 62, x = t - Math.floor(t / per) * per;
      const k = 0.22 + 0.78 * clamp01(gauss(x - 0.12, 0.055) + 0.72 * gauss(x - 0.36, 0.065));
      return { m: 13, p: 1, s: 4, dir: Math.floor(t / 9) % 2 ? 'rev' : 'fwd', k: both(k) };
    },
  },
  storm: {
    name: 'Fırtına', bri: 95, park: true, tile: 'storm', palette: ['#1b2440', '#66a6ff', '#ffffff', '#89f7fe', '#1b2440'],
    desc: 'Bulutlar akar, arada bir çift şimşek çakar ve rüzgâr yön değiştirir.',
    fn: (t) => {
      const slot = Math.floor(t / 6), x = t - slot * 6, r = hash(slot * 17 + 3);
      const at = 1.2 + r * 3; // şimşeğin bu 6 saniyedeki anı
      const strike = r > 0.15 ? Math.max(gauss(x - at, 0.07), 0.8 * gauss(x - at - 0.32, 0.07)) : 0;
      const base = 0.3 + 0.18 * noise(t * 0.6, 4);
      return { m: 52, p: 0, s: 5, dir: ['fwd', 'mirror', 'rev', 'mirror2'][slot % 4], k: both(Math.max(base, strike)) };
    },
  },
  neon: {
    name: 'Bozuk Neon', bri: 90, park: true, tile: 'neon', palette: ['#ff1fd1', '#ffb547', '#00eaff', '#ff1fd1'],
    desc: 'Neon tabela gibi akar; ara ara cızırdayıp bir an söner, sonra yine yanar.',
    fn: (t) => {
      const slot = Math.floor(t / 3.5), x = t - slot * 3.5, r = hash(slot * 7 + 11);
      let k = 0.95;
      if (r > 0.35) {
        const at = 0.8 + r * 1.6;
        k -= 0.8 * Math.max(gauss(x - at, 0.07), r > 0.7 ? gauss(x - at - 0.3, 0.07) : 0);
      }
      return { m: 14, p: 0, s: 5, dir: Math.floor(t / 7) % 2 ? 'rev' : 'fwd', k: both(k) };
    },
  },
  tide: {
    name: 'Gelgit', bri: 85, tile: 'tide', palette: ['#0026ff', '#00a6ff', '#00e6ff', '#a8faff'],
    desc: 'Okyanus mavileri dalga gibi kabarıp çekilir; her çekilişte akış yön değiştirir.',
    fn: (t) => {
      const n = Math.floor(t / 9), sky = Math.floor(n / 2) % 2;
      return { m: sky ? 51 : 16, p: sky ? 6 : 0, s: 3, dir: n % 2 ? 'rev' : 'fwd', k: [wave(t, 9, 0.3, 1), wave(t, 9, 0.3, 1, -0.12)] };
    },
  },
  fireplace: {
    name: 'Şömine', bri: 75, tile: 'fire', palette: ['#c1121f', '#ff4300', '#ff7b00', '#ffb700'],
    desc: 'Sonbahar renkleri ağır ağır akar; ışık şömine ateşi gibi hafifçe titrer. Sakin akşamlar için.',
    fn: (t) => {
      const fl = 0.58 + 0.42 * clamp01(0.75 * noise(t * 1.6, 5) + 0.25 * noise(t * 3.7, 6));
      return { m: 17, p: 0, s: 2, dir: Math.floor(t / 20) % 2 ? 'rev' : 'fwd', k: both(fl * dipAt(t, 20, 0.35, 0.5)) };
    },
  },
  sleep: {
    name: 'Uykuya Dalış', bri: 60, len: 600, tile: 'sleep', palette: ['#1a1f5c', '#6c7bff', '#c7d2ff', '#1a1f5c'],
    desc: 'On dakikada ay ışığı tonlarında yavaşlar ve kısılır; sonunda loş kalır.',
    fn: (t) => {
      const u = clamp01(t / 600);
      return { m: 51, p: 1, s: u < 0.33 ? 3 : u < 0.66 ? 2 : 1, dir: 'fwd', k: both(1 - 0.92 * ease(u)) };
    },
  },
};

// Listelerdeki sıra
export const FX_ORDER = ['warp', 'vortex', 'pendulum', 'helix', 'breakwater', 'firering', 'starry', 'tetris', 'heartbeat', 'storm', 'neon', 'tide', 'fireplace', 'sleep'];

// Efektin t saniyedeki durumu (sınırlar içine alınmış)
export function fxState(key, t) {
  const def = AURA_FX[key];
  if (!def) return null;
  const tt = Math.max(0, def.len ? Math.min(t, def.len) : t);
  const st = def.fn(tt);
  return {
    m: st.m, p: st.p ?? 0, s: Math.max(1, Math.min(10, Math.round(st.s))), dir: st.dir || 'fwd',
    k: st.k.map((v) => clamp01(v)),
  };
}
