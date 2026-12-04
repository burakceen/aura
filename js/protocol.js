// Aura Ambiyans — "Pocket Link" araç ambiyans kutusunun Bluetooth protokolü.
// Üreticinin uygulaması LAMP&FRGN (Shenzhen Ruizhicheng, com.szraise.carled 1.3.3) incelenerek çıkarıldı.
//
//  - Servis AE30 (JieLi çip): yazma AE01 (yanıtsız yazma), bildirim AE02.
//  - Paket:  2E | tür | uzunluk | veri… | sağlama      sağlama = ~(tür + uzunluk + veri baytları) & FF
//  - Kutu her pakete tek baytla karşılık verir: FF alındı · F0 sağlama hatası · F3 desteklenmiyor · FC meşgul.
//  - Bağlanınca ilk paket "başlat":  2E 81 01 01 7C
//  - Ayar  (tür 8D): verinin ilk baytı alt tür → 00 parlaklık/açma-kapama · 01 renk · 02 mod (efekt)
//  - Sorgu (tür 90): [7C, alt tür]  →  yanıt 2E 7C … [alt tür, …] (ayar paketiyle aynı düzen); uygulama yanıta FF ile karşılık verir.
//  - Kutu, kendi düğmesiyle değişiklik olunca da aynı 7C paketlerini kendiliğinden gönderir.

// UUID'ler tam metin biçiminde: iOS'taki Bluefy sayısal kısaltmaları her zaman kabul etmiyor.
export const uuid16 = (n) => `0000${n.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`;

export const BLE = {
  SERVICE: uuid16(0xae30),
  WRITE: uuid16(0xae01),
  NOTIFY: uuid16(0xae02),
  // Orijinal uygulama taramada adı "Pocket" içeren cihazları listeliyor (ör. "Pocket Link CTH2-12").
  NAME_PREFIXES: ['Pocket'],
  // Bluefy ad filtresini her zaman uygulamıyor; kutu Bluefy listesinde bu reklam servisleriyle görünmüştü
  // (AF30 / FFF0 / FEE7 filtreleriyle "PocketLink" çıkıyordu). Hepsi birlikte aranır.
  ADVERTISED: [0xae30, 0xae00, 0xaf30, 0xfff0, 0xfee7].map(uuid16),
  // Keşif ve teşhis için ayrıca istenen servisler
  EXTRA: [],
};

export const HEAD = 0x2e;
export const TYPE = { START: 0x81, SET: 0x8d, QUERY: 0x90, REPORT: 0x7c };
export const SUB = { LIGHT: 0x00, COLOR: 0x01, MODE: 0x02, PARAMS: 0x07 };

// Akış yönü (ParametersCmd, alt tür 07): veri [07, d1, d2, d3]
//  d1 bitleri: 0 sol ön kapı · 1 sağ ön kapı · 2 sol arka kapı · 3 sağ arka kapı · 4 orta konsol · 5 gösterge · 6-7 kutu 5-6
//  d2: sesli asistan ayarları (dokunulmaz, okunduğu gibi geri gönderilir) · d3 bitleri: kutu 7-14
export const FLOW_STRIPS = [
  { bit: 0, name: 'Sol ön kapı', side: 'L' }, { bit: 1, name: 'Sağ ön kapı', side: 'R' },
  { bit: 2, name: 'Sol arka kapı', side: 'L' }, { bit: 3, name: 'Sağ arka kapı', side: 'R' },
  { bit: 4, name: 'Orta konsol', side: 'C' }, { bit: 5, name: 'Gösterge', side: 'C' },
];
// Desenler, kullanıcının kendi ayarına (taban) uygulanan XOR maskeleridir; böylece montaj ayarı bozulmaz.
//  ileri: taban · geri: hepsi ters · ayna: sağ taraf ters · ters ayna: sol taraf ters
//  Aura efektlerinin kullandığı ek desenler: önler ters, arkalar ters, çapraz (sol ön + sağ arka), ters çapraz
export const FLOW_PATTERNS = {
  fwd: { name: 'İleri', d1: 0x00, d3: 0x00 },
  rev: { name: 'Geri', d1: 0xff, d3: 0xff },
  mirror: { name: 'Ayna', d1: 0b00001010, d3: 0x00 },
  mirror2: { name: 'Ters ayna', d1: 0b00000101, d3: 0x00 },
  front: { name: 'Önler ters', d1: 0b00000011, d3: 0x00 },
  rear: { name: 'Arkalar ters', d1: 0b00001100, d3: 0x00 },
  cross: { name: 'Çapraz', d1: 0b00001001, d3: 0x00 },
  cross2: { name: 'Ters çapraz', d1: 0b00000110, d3: 0x00 },
};
export function flowPattern(base, pattern) {
  const m = FLOW_PATTERNS[pattern] || FLOW_PATTERNS.fwd;
  return { d1: (base.d1 ^ m.d1) & 0xff, d2: base.d2 & 0xff, d3: (base.d3 ^ m.d3) & 0xff };
}
export const REPLIES = { 0xff: 'alındı', 0xf0: 'sağlama hatası', 0xf3: 'desteklenmiyor', 0xfc: 'meşgul' };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
const hx = (n) => (clamp(n, 0, 255)).toString(16).padStart(2, '0');

export function hexToRgb(hex) {
  const h = String(hex || '').replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
}
export function rgbToHex([r, g, b]) {
  return '#' + [r, g, b].map(hx).join('');
}
export const toHex = (bytes) => Array.from(bytes || [], (b) => (b & 0xff).toString(16).padStart(2, '0').toUpperCase()).join(' ');

export function checksum(bytes) {
  let s = 0;
  for (const b of bytes) s += b & 0xff;
  return ~s & 0xff;
}

export function frame(type, data) {
  const body = [type & 0xff, data.length & 0xff, ...data.map((b) => b & 0xff)];
  return Uint8Array.from([HEAD, ...body, checksum(body)]);
}

// Paketi parçalarına ayırır (doğrulamayla birlikte)
export function decode(f) {
  const type = f[1], len = f[2];
  const data = Array.from(f.slice(3, 3 + len));
  const ok = f[0] === HEAD && f.length === len + 4 && checksum(Array.from(f.slice(1, 3 + len))) === f[3 + len];
  return { type, len, data, ok };
}

// Parlaklık bayrakları: 0x40 ışıklar açık · 0x08 iki bölge aynı parlaklıkta · 0x00 bölgeler ayrı
export const CMD = {
  start: () => frame(TYPE.START, [0x01]),
  query: (sub) => frame(TYPE.QUERY, [TYPE.REPORT, sub]),
  light: ({ on, uniform, b1, b2 }) => frame(TYPE.SET, [SUB.LIGHT, (on ? 0x40 : 0) | (uniform ? 0x08 : 0), clamp(b1, 0, 100), clamp(b2 ?? b1, 0, 100)]),
  color: ({ uniform, c1, c2 }) => frame(TYPE.SET, [SUB.COLOR, uniform ? 0x08 : 0x00, ...hexToRgb(c1), ...hexToRgb(uniform ? c1 : (c2 || c1))]),
  // mode1: kutunun bildirdiği değer olduğu gibi geri gönderilir (orijinal uygulama da değiştirmiyor)
  mode: ({ mode, param = 0, speed = 5, sens = 4, mode1 = 0 }) =>
    frame(TYPE.SET, [SUB.MODE, (clamp(sens, 0, 7) << 4) | clamp(mode1, 0, 15), clamp(mode, 0, 255), clamp(param, 0, 255), clamp(speed, 1, 10)]),
  // Akış yönü: d2 kutudan okunduğu gibi gönderilmeli (sesli asistan ayarlarını korur)
  params: ({ d1, d2, d3 }) => frame(TYPE.SET, [SUB.PARAMS, d1 & 0xff, d2 & 0xff, d3 & 0xff]),
  ack: () => Uint8Array.of(0xff),
};

// Gelişmiş konsolda yalnızca bunlara izin verilir: başlat, durum sorgusu ve parlaklık/renk/mod ayarı.
// Ürün yazılımı güncelleme (D9), fabrika ayarı (8D 0E…), eşleme vb. komutlar asla gönderilmez.
export function isSafeFrame(bytes) {
  if (!bytes || bytes.length < 5) return false;
  const { type, len, data, ok } = decode(bytes);
  if (!ok) return false;
  if (type === TYPE.START) return len === 1 && data[0] === 0x01;
  if (type === TYPE.QUERY) return len === 2 && data[0] === TYPE.REPORT && (data[1] <= SUB.MODE || data[1] === SUB.PARAMS);
  if (type === TYPE.SET) {
    return (data[0] === SUB.LIGHT && len === 4) || (data[0] === SUB.COLOR && len === 8) || (data[0] === SUB.MODE && len === 5)
      || (data[0] === SUB.PARAMS && len === 4);
  }
  return false;
}

// Konsol girişi: "90 7C 00" (tür + veri; başlık, uzunluk ve sağlama eklenir) ya da "2E 90 02 7C 00 E1" (tam paket)
export function buildRaw(text) {
  const clean = String(text || '').replace(/0x/gi, '').replace(/[^0-9a-f]/gi, '');
  if (!clean || clean.length % 2) return null;
  const b = clean.match(/../g).map((x) => parseInt(x, 16));
  if (b[0] === HEAD && b.length >= 4 && b.length === b[2] + 4) return Uint8Array.from(b);
  return frame(b[0], b.slice(1));
}

// ---------------------------------------------------------------- gelen veriyi çözme
// Bildirimler parça parça ya da birleşik gelebilir (ör. "FF 2E 7C …"): bayt akışından yanıtları ve paketleri ayırır.
export class FrameReader {
  constructor() { this.buf = []; this.at = 0; }
  push(bytes, now = Date.now()) {
    if (this.buf.length && now - this.at > 1500) this.buf = []; // yarım kalmış eski paket
    this.at = now;
    for (const b of bytes) this.buf.push(b & 0xff);
    const out = [];
    while (this.buf.length) {
      const b0 = this.buf[0];
      if (b0 !== HEAD) {
        this.buf.shift();
        if (b0 === 0xff) out.push({ kind: 'ack' });
        else if (REPLIES[b0]) out.push({ kind: 'nack', code: b0, reason: REPLIES[b0] });
        continue;
      }
      if (this.buf.length < 3) break;
      const total = this.buf[2] + 4;
      if (this.buf.length < total) break;
      out.push(parseFrame(Uint8Array.from(this.buf.splice(0, total))));
    }
    if (this.buf.length > 300) this.buf = [];
    return out;
  }
}

export function parseFrame(raw) {
  const { type, len, data, ok } = decode(raw);
  if (!ok) return { kind: 'bad', raw };
  if (type === TYPE.REPORT) {
    const sub = data[0];
    if (sub === SUB.LIGHT && len >= 4) {
      const zoneType = (data[1] & 0x18) >> 3; // 1 = iki bölge aynı
      return { kind: 'light', on: ((data[1] & 0xc0) >> 6) === 1, uniform: zoneType === 1, b1: data[2], b2: data[3], raw };
    }
    if (sub === SUB.COLOR && len >= 8) {
      return { kind: 'color', uniform: data[1] === 0x08, c1: rgbToHex(data.slice(2, 5)), c2: rgbToHex(data.slice(5, 8)), raw };
    }
    if (sub === SUB.MODE && len >= 5) {
      return { kind: 'mode', sens: (data[1] & 0x70) >> 4, mode1: data[1] & 0x0f, mode: data[2], param: data[3], speed: data[4], raw };
    }
    if (sub === SUB.PARAMS && len >= 4) {
      return { kind: 'params', d1: data[1], d2: data[2], d3: data[3], raw };
    }
  }
  return { kind: 'other', type, data, raw };
}

// ---------------------------------------------------------------- efekt kataloğu (kutudaki numaralarla)
// style: önizleme animasyonu · params: renk/çeşit seçenekleri · music: müziğe duyarlı
export const PARAMS = {
  gradient: [[0, 'Renkli'], [1, 'Kırmızı'], [2, 'Sarı'], [3, 'Yeşil'], [4, 'Camgöbeği'], [5, 'Mavi'], [6, 'Mor']],
  strobe: [[0, 'Renkli'], [1, 'Kırmızı'], [2, 'Sarı'], [3, 'Yeşil'], [4, 'Camgöbeği'], [5, 'Mavi'], [6, 'Mor'], [7, 'Beyaz']],
  rhythm: [[0, 'Renkli'], [1, 'Kırmızı'], [2, 'Sarı'], [3, 'Yeşil'], [4, 'Camgöbeği'], [5, 'Mavi'], [6, 'Mor'], [7, 'Beyaz']],
  comet: [[1, 'Kırmızı'], [2, 'Sarı'], [3, 'Yeşil'], [4, 'Camgöbeği'], [5, 'Mavi'], [6, 'Mor'], [7, 'Beyaz']],
  shadow: [[1, 'Ay Gecesi'], [2, 'Gün Batımı'], [3, 'Nilüfer'], [4, 'Gün Doğumu'], [5, 'Bambu'], [6, 'Gök ve Deniz'], [7, 'Aurora']],
};
// Renk adı → önizleme rengi (Renkli = gökkuşağı)
export const PARAM_COLORS = {
  Kırmızı: '#ff2a3d', Sarı: '#ffd21f', Yeşil: '#2be07a', Camgöbeği: '#16e3ff', Mavi: '#2f6bff', Mor: '#a43dff', Beyaz: '#ffffff',
};
// Işık ve gölge / mevsim efektleri için renk paletleri (önizleme)
export const SHADOW_PALETTES = {
  1: ['#1a2a6c', '#5b6fd6', '#b8c6ff'], 2: ['#ff5f6d', '#ff9966', '#ffc371'], 3: ['#ff9a9e', '#fad0c4', '#a1c4fd'],
  4: ['#f6d365', '#fda085', '#ff7e5f'], 5: ['#3c8d2f', '#56ab2f', '#a8e063'], 6: ['#2193b0', '#6dd5ed', '#b8f1ff'], 7: ['#00c9a7', '#4ffbdf', '#845ec2'],
};

export const MODES = [
  { id: 0, name: 'Tek Renk', group: 'Temel', style: 'static' },
  { id: 1, name: 'Otomatik', group: 'Temel', style: 'auto' },
  { id: 2, name: 'Nefes', group: 'Temel', style: 'breathe', params: 'gradient' },
  { id: 3, name: 'Flaş', group: 'Temel', style: 'strobe', params: 'strobe' },
  { id: 6, name: 'Spor', group: 'Hareket', style: 'stretch' },
  { id: 7, name: 'Sihirli Işıltı', group: 'Hareket', style: 'shimmer' },
  { id: 8, name: 'Çok Renkli', group: 'Hareket', style: 'magic' },
  { id: 9, name: 'Sihirli Renk', group: 'Hareket', style: 'phantom' },
  { id: 14, name: 'Neon Işıklar', group: 'Hareket', style: 'chase' },
  { id: 10, name: 'Renk Dalgası', group: 'Akış', style: 'wave' },
  { id: 11, name: 'Açılış Perdesi', group: 'Akış', style: 'openclose' },
  { id: 12, name: 'Renk Kaydırma', group: 'Akış', style: 'rainbow' },
  { id: 13, name: 'Kuyruklu Yıldız', group: 'Akış', style: 'meteor', params: 'comet' },
  { id: 15, name: 'Bahar Çiçekleri', group: 'Mevsimler', style: 'palette', palette: ['#ff6fb5', '#ffd6e8', '#9be15d'] },
  { id: 16, name: 'Yaz Okyanusu', group: 'Mevsimler', style: 'palette', palette: ['#00c6ff', '#0072ff', '#00f5d4'] },
  { id: 17, name: 'Sonbahar Masalı', group: 'Mevsimler', style: 'palette', palette: ['#ff7b00', '#ffb700', '#c1121f'] },
  { id: 18, name: 'Kış Sonatı', group: 'Mevsimler', style: 'palette', palette: ['#e0f7ff', '#7bdff2', '#b2b7ff'] },
  { id: 4, name: 'Neşeli Ritim', group: 'Müzik', style: 'pulse', params: 'rhythm', music: true },
  { id: 5, name: 'Yumuşak Ritim', group: 'Müzik', style: 'pulse2', params: 'rhythm', music: true },
  { id: 19, name: 'Müzikle Zıpla', group: 'Müzik', style: 'snap', music: true },
  { id: 20, name: 'Spektrum Ritmi', group: 'Müzik', style: 'spectrum', music: true },
  { id: 21, name: 'Gökkuşağı Ritmi', group: 'Müzik', style: 'pulse', music: true },
  { id: 50, name: 'Disko', group: 'Işık & Gölge', style: 'beam', music: true },
  { id: 51, name: 'Işık ve Gölge', group: 'Işık & Gölge', style: 'palette', params: 'shadow' },
  { id: 52, name: 'Bulut Akışı', group: 'Işık & Gölge', style: 'palette', palette: ['#ffffff', '#89f7fe', '#66a6ff'] },
  { id: 53, name: 'Klasik Tetris', group: 'Işık & Gölge', style: 'stack' },
];
export const MODE_BY_ID = new Map(MODES.map((m) => [m.id, m]));
export const MODE_GROUPS = [...new Set(MODES.map((m) => m.group))].map((g) => ({ title: g, items: MODES.filter((m) => m.group === g) }));
export const defaultParam = (id) => { const p = PARAMS[MODE_BY_ID.get(id)?.params]; return p ? p[0][0] : 0; };
export function paramName(id, param) {
  const list = PARAMS[MODE_BY_ID.get(id)?.params];
  return list ? (list.find(([v]) => v === param)?.[1] || null) : null;
}
// Efektin önizlemede kullanılacak tek rengi (ör. "Mavi Nefes") ya da paleti
export function modeLook(id, param) {
  const m = MODE_BY_ID.get(id);
  if (!m) return { style: 'flow' };
  if (m.params === 'shadow') return { style: 'palette', palette: SHADOW_PALETTES[param] || SHADOW_PALETTES[7] };
  const pn = paramName(id, param);
  return { style: m.style, palette: m.palette || null, tint: pn && PARAM_COLORS[pn] ? PARAM_COLORS[pn] : null };
}
