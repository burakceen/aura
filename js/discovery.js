// Cihaz keşfi: bilinmeyen bir ışık kutusunun Bluetooth yapısını listeler ve bilinen ışık protokollerini sırayla dener.
import { uuid16, BLE } from './protocol.js';

const bytes = (dv) => new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
export const toHex = (dv) => Array.from(bytes(dv), (b) => b.toString(16).padStart(2, '0')).join(' ');
export const toAscii = (dv) => Array.from(bytes(dv), (b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '·')).join('');
export const shortUuid = (u) => (/^0000[0-9a-f]{4}-0000-1000-8000-00805f9b34fb$/i.test(u) ? u.slice(4, 8).toUpperCase() : u);
const fromHex = (h) => Uint8Array.from(h.replace(/\s+/g, '').match(/../g).map((x) => parseInt(x, 16)));
const fromAscii = (s) => new TextEncoder().encode(s);

// Ucuz LED / araç ambiyans kutularında sık görülen servisler (Web Bluetooth yalnızca listede olanları gösterir).
export const PROBE_SERVICES = [
  ...[0x180a, 0x180f, 0xfee7, 0xfee9, 0xfeea, 0xfef5, 0xff00, 0xff10, 0xff12, 0xff80, 0xffa0, 0xffb0, 0xffc0, 0xffd0, 0xffd5,
    0xffe0, 0xffe5, 0xfff0, 0xfff5, 0xaf30, 0xae00, 0xae30, 0xa032, 0x1910, 0xeea0, 0xfe00, 0x18f0].map(uuid16),
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // Microchip şeffaf UART
  '00010203-0405-0607-0809-0a0b0c0d1910', // Telink
];

// "Kırmızı yap" denemeleri. Her aile önce açma, sonra kırmızı renk gönderir.
export const PROBES = [
  { name: 'ELK / Lotus (7E 00 … EF)', frames: ['7e0004f00001ff00ef', '7e000503ff000000ef'].map(fromHex) },
  { name: 'Araç ELK (7E 07 … EF)', frames: ['7e07040100ffff00ef', '7e070503ff000010ef'].map(fromHex) },
  { name: 'Triones / HappyLighting (56 … AA)', frames: ['cc2333', '56ff000000f0aa'].map(fromHex) },
  { name: 'SP110E (RGB + 1E)', frames: ['000000aa', 'ff00001e'].map(fromHex) },
  { name: 'Ambiyans metin (<…>)', frames: ['<0701>', '<06ff0000>'].map(fromAscii) },
];

// Kullanıcının seçtiği cihaza bağlanır, tüm servis ve karakteristikleri çıkarır, bildirimleri dinler.
export async function explore(log, { all = false, device: known = null } = {}) {
  const opts = all
    ? { acceptAllDevices: true, optionalServices: PROBE_SERVICES }
    : { filters: [...BLE.NAME_PREFIXES.map((p) => ({ namePrefix: p })), ...[...new Set([...BLE.ADVERTISED, BLE.SERVICE])].map((s) => ({ services: [s] }))], optionalServices: PROBE_SERVICES };
  const device = known || (await navigator.bluetooth.requestDevice(opts));
  log('info', `Cihaz: ${device.name || '(adsız)'}`);
  const server = await device.gatt.connect();
  log('info', 'Bağlandı, servisler okunuyor…');
  const services = await server.getPrimaryServices();
  const report = { name: device.name || '(adsız)', services: [] };
  const writable = [];
  for (const s of services) {
    const entry = { uuid: shortUuid(s.uuid), chars: [] };
    let chars = [];
    try { chars = await s.getCharacteristics(); } catch (e) { log('err', `${entry.uuid}: karakteristikler okunamadı (${e.message || e})`); }
    for (const c of chars) {
      const p = c.properties || {};
      const props = [p.read && 'oku', p.write && 'yaz', p.writeWithoutResponse && 'yanıtsız-yaz', p.notify && 'bildirim', p.indicate && 'gösterge'].filter(Boolean);
      const ce = { uuid: shortUuid(c.uuid), props, value: '' };
      if (p.read) {
        try { const v = await c.readValue(); ce.value = `${toHex(v)}  “${toAscii(v)}”`; } catch { ce.value = '(okunamadı)'; }
      }
      if (p.notify || p.indicate) {
        try {
          c.addEventListener('characteristicvaluechanged', (ev) => log('rx', `${ce.uuid} ← ${toHex(ev.target.value)}  “${toAscii(ev.target.value)}”`));
          await c.startNotifications();
        } catch { /* yoksay */ }
      }
      if (p.write || p.writeWithoutResponse) writable.push(c);
      entry.chars.push(ce);
    }
    report.services.push(entry);
  }
  return { device, server, report, writable };
}

async function writeTo(c, data) {
  const p = c.properties || {};
  if (p.writeWithoutResponse && c.writeValueWithoutResponse) return c.writeValueWithoutResponse(data);
  if (p.write && c.writeValueWithResponse) return c.writeValueWithResponse(data);
  return c.writeValue(data);
}

// Aileleri sırayla dener; her aileden sonra bekler. onStep(i) ekrandaki "şu an denenen" bilgisini günceller.
export async function runProbes(writable, log, onStep, shouldStop, waitMs = 3500) {
  for (let i = 0; i < PROBES.length; i++) {
    if (shouldStop()) return;
    onStep(i);
    for (const c of writable) {
      for (const f of PROBES[i].frames) {
        try { await writeTo(c, f); log('tx', `${shortUuid(c.uuid)} → ${Array.from(f, (b) => b.toString(16).padStart(2, '0')).join(' ')}`); }
        catch (e) { log('err', `${shortUuid(c.uuid)}: ${e.message || e}`); }
        await new Promise((r) => setTimeout(r, 120));
      }
    }
    const t0 = Date.now();
    while (Date.now() - t0 < waitMs) { if (shouldStop()) return; await new Promise((r) => setTimeout(r, 100)); }
  }
  onStep(-1);
}
