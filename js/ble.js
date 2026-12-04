// Bluetooth bağlantı yöneticisi (Web Bluetooth) + cihaz olmadan denemek için demo kutusu.
import { BLE, CMD, SUB, TYPE, FrameReader, toHex, decode, frame, hexToRgb, rgbToHex } from './protocol.js';
import { PROBE_SERVICES } from './discovery.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const REPLY_WAIT_MS = 450; // kutunun "alındı" yanıtı için en fazla bu kadar beklenir
const WRITE_GAP_MS = 20;

export function describeError(e) {
  if (e == null) return 'bilinmeyen hata';
  if (typeof e !== 'object') return String(e);
  const parts = [e.name && e.name !== 'Error' ? e.name : '', e.message || '', e.code != null && e.code !== 0 ? `kod ${e.code}` : ''].filter(Boolean);
  return parts.join(' · ') || String(e);
}
// Tarayıcı cihaz listesini ancak bir dokunuşla açabiliyorsa (sayfa açılır açılmaz açmaya izin vermediyse)
export function needsTap(e) {
  return !!e && (e.name === 'SecurityError' || e.name === 'NotAllowedError' || /gesture|user activation/i.test(String(e.message || '')));
}
// Kullanıcı seçim penceresini kendisi kapattıysa
export function isCancelError(e) {
  const msg = String((e && (e.message || e)) || '');
  return (e && e.name === 'AbortError') || /cancel|iptal/i.test(msg) || (e && e.name === 'NotFoundError' && /chooser|cancel/i.test(msg));
}

class BaseLink extends EventTarget {
  constructor() {
    super();
    this.state = 'disconnected'; // disconnected | connecting | connected
    this.deviceName = '';
    this.fifo = [];
    this.keyed = new Map();
    this.pumping = false;
    this.replyWaiter = null;
    this.pendingQueries = new Set();
    this.reader = new FrameReader();
  }
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  setState(s) { if (this.state !== s) { this.state = s; this.emit('state', s); } }
  log(dir, text) { this.emit('log', { dir, text, at: new Date() }); }

  // key verilirse kuyrukta aynı anahtarlı eski paketin yerine geçer (kaydırıcı spamini önler).
  send(bytes, key) {
    if (this.state !== 'connected') return false;
    if (key) this.keyed.set(key, bytes); else this.fifo.push(bytes);
    this.pump();
    return true;
  }
  sendFirst(bytes) {
    if (this.state !== 'connected') return false;
    this.fifo.unshift(bytes);
    this.pump();
    return true;
  }
  query(sub) { this.pendingQueries.add(sub); return this.send(CMD.query(sub), 'q' + sub); }
  queryAll() { return [SUB.LIGHT, SUB.COLOR, SUB.MODE, SUB.PARAMS].map((s) => this.query(s)).every(Boolean); }

  waitReply(ms) {
    return new Promise((resolve) => {
      const t = setTimeout(() => { this.replyWaiter = null; resolve(null); }, ms);
      this.replyWaiter = (r) => { clearTimeout(t); this.replyWaiter = null; resolve(r); };
    });
  }

  // Paketleri sırayla gönderir; her paketten sonra kutunun yanıtını (en fazla ~0,45 sn) bekler.
  async pump() {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.state === 'connected' && (this.fifo.length || this.keyed.size)) {
        let bytes;
        if (this.fifo.length) bytes = this.fifo.shift();
        else { const [k, v] = this.keyed.entries().next().value; this.keyed.delete(k); bytes = v; }
        const isAck = bytes.length === 1;
        const reply = isAck ? null : this.waitReply(REPLY_WAIT_MS);
        try { await this.write(bytes); this.log('tx', toHex(bytes)); }
        catch (e) { this.log('err', `${toHex(bytes)}: ${e.message || e}`); }
        if (reply) {
          const r = await reply;
          if (r && r.kind === 'nack') this.emit('nack', { bytes, code: r.code, reason: r.reason });
        }
        await wait(WRITE_GAP_MS);
      }
    } finally { this.pumping = false; }
  }
  clearQueue() { this.fifo = []; this.keyed.clear(); this.pendingQueries.clear(); this.replyWaiter?.(null); }

  // Bildirimden gelen baytlar
  receive(bytes) {
    for (const it of this.reader.push(bytes)) this.handleItem(it);
  }
  handleItem(it) {
    if (it.kind === 'ack' || it.kind === 'nack') {
      this.log(it.kind === 'ack' ? 'rx' : 'err', it.kind === 'ack' ? 'FF (alındı)' : `${it.code.toString(16).toUpperCase()} (${it.reason})`);
      this.replyWaiter?.(it);
      return;
    }
    this.log('rx', toHex(it.raw));
    if (it.kind === 'bad') { this.log('err', 'Sağlaması tutmayan paket yoksayıldı'); return; }
    const sub = { light: SUB.LIGHT, color: SUB.COLOR, mode: SUB.MODE, params: SUB.PARAMS }[it.kind];
    // Kendi sorgumuzun yanıtıysa orijinal uygulama gibi "alındı" (FF) ile karşılık ver
    if (sub !== undefined && this.pendingQueries.has(sub)) { this.pendingQueries.delete(sub); this.sendFirst(CMD.ack()); }
    this.replyWaiter?.(it);
    this.emit('frame', it);
  }
}

export class BleLink extends BaseLink {
  constructor() {
    super();
    this.device = null;
    this.tx = null;
    this.rx = null;
    this.userDisconnect = false;
    this.retryTimer = null;
    this.retryCount = 0;
    this.onDisc = () => this.handleDisconnect();
    this.onNotify = (e) => { const v = e.target.value; this.receive(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)); };
  }
  static get supported() { return typeof navigator !== 'undefined' && !!navigator.bluetooth; }

  static requestOptions(all) {
    // Keşif yapılabilsin diye bilinen servisleri de iste (Web Bluetooth yalnızca listedekileri gösterir)
    const optionalServices = [...new Set([BLE.SERVICE, ...BLE.ADVERTISED, ...BLE.EXTRA, ...PROBE_SERVICES])];
    if (all) return { acceptAllDevices: true, optionalServices };
    return {
      filters: [
        ...BLE.NAME_PREFIXES.map((p) => ({ namePrefix: p })),
        ...BLE.ADVERTISED.map((s) => ({ services: [s] })),
      ],
      optionalServices,
    };
  }

  // Cihaz seçim penceresini açar. Filtreli arama tarayıcıda hata verirse kendiliğinden tüm cihazları gösterir.
  async choose(showAll = false) {
    let device;
    try {
      this.log('info', showAll ? 'Tüm Bluetooth cihazları aranıyor…' : 'Pocket Link aranıyor…');
      device = await navigator.bluetooth.requestDevice(BleLink.requestOptions(showAll));
    } catch (e) {
      // İptal ya da "önce dokunman gerekiyor" hatasında tüm cihazlar listesine geçmenin anlamı yok
      if (showAll || isCancelError(e) || needsTap(e)) throw e;
      this.log('err', `Filtreli arama olmadı (${describeError(e)}); tüm cihazlar gösteriliyor`);
      device = await navigator.bluetooth.requestDevice(BleLink.requestOptions(true));
    }
    this.log('info', `Seçilen cihaz: ${device.name || '(adsız)'}`);
    return this.attach(device);
  }

  // Daha önce izin verilmiş cihazı seçici açmadan bul (destekleyen tarayıcılarda)
  async findKnown(savedId) {
    if (!navigator.bluetooth?.getDevices) return null;
    try {
      const list = await navigator.bluetooth.getDevices();
      return list.find((d) => d.id === savedId) || (list.length === 1 ? list[0] : null);
    } catch { return null; }
  }

  async attach(device) {
    if (this.device && this.device !== device) this.device.removeEventListener('gattserverdisconnected', this.onDisc);
    this.device = device;
    this.deviceName = device.name || 'Pocket Link';
    device.removeEventListener('gattserverdisconnected', this.onDisc);
    device.addEventListener('gattserverdisconnected', this.onDisc);
    this.userDisconnect = false;
    await this.open();
    return device;
  }

  async open() {
    if (!this.device) throw new Error('Cihaz seçilmedi');
    clearTimeout(this.retryTimer);
    this.setState('connecting');
    try {
      const server = this.device.gatt.connected ? this.device.gatt : await this.device.gatt.connect();
      let service;
      try { service = await server.getPrimaryService(BLE.SERVICE); } catch (e) {
        const err = new Error(`Seçilen cihazda Pocket Link ışık servisi (AE30) yok (${describeError(e)})`);
        err.name = 'WrongDevice';
        this.userDisconnect = true; // aynı cihaza tekrar tekrar bağlanmaya çalışma
        try { this.device.gatt.disconnect(); } catch { /* yoksay */ }
        throw err;
      }
      this.tx = await service.getCharacteristic(BLE.WRITE);
      this.rx = await service.getCharacteristic(BLE.NOTIFY);
      this.rx.removeEventListener('characteristicvaluechanged', this.onNotify);
      this.rx.addEventListener('characteristicvaluechanged', this.onNotify);
      try { await this.rx.startNotifications(); } catch (e) { this.log('err', 'Bildirimler açılamadı: ' + (e.message || e)); }
      this.reader = new FrameReader();
      this.clearQueue();
      this.retryCount = 0;
      await wait(250); // orijinal uygulama bağlandıktan sonra kısa bir süre bekliyor
      this.setState('connected');
      this.send(CMD.start());
      this.queryAll();
    } catch (e) {
      this.setState('disconnected');
      throw e;
    }
  }

  async write(bytes) {
    const c = this.tx;
    if (!c) throw new Error('Bağlı değil');
    if (c.properties?.writeWithoutResponse && c.writeValueWithoutResponse) return c.writeValueWithoutResponse(bytes);
    if (c.writeValueWithResponse && c.properties?.write) return c.writeValueWithResponse(bytes);
    return c.writeValue(bytes);
  }

  handleDisconnect() {
    this.tx = null;
    this.clearQueue();
    this.setState('disconnected');
    if (!this.userDisconnect) this.scheduleRetry();
  }

  // Araç kapanınca ışıkların gücü kesilir; uygulama açık kaldıkça arka planda yeniden bağlanmayı dener.
  scheduleRetry() {
    clearTimeout(this.retryTimer);
    if (!this.device || this.userDisconnect) return;
    const delays = [1000, 2000, 4000, 8000, 15000];
    const d = delays[Math.min(this.retryCount, delays.length - 1)];
    this.retryCount++;
    this.emit('retry', { inMs: d });
    this.retryTimer = setTimeout(async () => {
      if (this.state !== 'disconnected' || this.userDisconnect) return;
      try { await this.open(); } catch { this.scheduleRetry(); }
    }, d);
  }

  async reconnectNow() {
    if (!this.device) return false;
    this.userDisconnect = false;
    try { await this.open(); return true; } catch { this.scheduleRetry(); return false; }
  }

  disconnect() {
    this.userDisconnect = true;
    clearTimeout(this.retryTimer);
    try { this.device?.gatt?.disconnect(); } catch { /* yoksay */ }
    this.clearQueue();
    this.setState('disconnected');
  }
}

// ---------------------------------------------------------------- Demo kutusu
// Gerçek cihaz yokken arayüzü denemek için: Pocket Link gibi davranır (alındı yanıtları, durum paketleri).
export class DemoLink extends BaseLink {
  constructor() {
    super();
    this.deviceName = 'Demo (Pocket Link)';
    this.sim = { on: true, uniform: true, b1: 80, b2: 80, cUniform: true, c1: '#00b4ff', c2: '#8c3cff', mode: 12, param: 0, speed: 5, sens: 4, mode1: 0, d1: 0x00, d2: 0x01, d3: 0x00 };
  }
  async choose() { await this.open(); }
  async open() {
    this.setState('connecting');
    this.reader = new FrameReader();
    this.clearQueue();
    await wait(500);
    this.setState('connected');
    this.send(CMD.start());
    this.queryAll();
  }
  async reconnectNow() { await this.open(); return true; }
  reply(arr) { setTimeout(() => this.receive(Uint8Array.from(arr)), 25); }
  async write(bytes) {
    await wait(5);
    if (bytes.length === 1) return; // bizim "alındı" yanıtımız
    const r = decode(bytes);
    const s = this.sim;
    if (!r.ok) return this.reply([0xf0]);
    if (r.type === TYPE.START) return this.reply([0xff]);
    if (r.type === TYPE.SET) {
      const d = r.data;
      if (d[0] === SUB.LIGHT) { s.on = !!(d[1] & 0x40); s.uniform = (d[1] & 0x18) === 0x08; s.b1 = d[2]; s.b2 = d[3]; }
      else if (d[0] === SUB.COLOR) { s.cUniform = d[1] === 0x08; s.c1 = rgbToHex(d.slice(2, 5)); s.c2 = rgbToHex(d.slice(5, 8)); }
      else if (d[0] === SUB.MODE) { s.sens = (d[1] & 0x70) >> 4; s.mode1 = d[1] & 15; s.mode = d[2]; s.param = d[3]; s.speed = d[4]; }
      else if (d[0] === SUB.PARAMS) { s.d1 = d[1]; s.d2 = d[2]; s.d3 = d[3]; }
      else return this.reply([0xf3]);
      return this.reply([0xff]);
    }
    if (r.type === TYPE.QUERY && r.data[0] === TYPE.REPORT) {
      const sub = r.data[1];
      const data = sub === SUB.LIGHT ? [0, (s.on ? 0x40 : 0) | (s.uniform ? 0x08 : 0), s.b1, s.b2]
        : sub === SUB.COLOR ? [1, s.cUniform ? 0x08 : 0, ...hexToRgb(s.c1), ...hexToRgb(s.c2)]
          : sub === SUB.MODE ? [2, (s.sens << 4) | s.mode1, s.mode, s.param, s.speed]
            : sub === SUB.PARAMS ? [7, s.d1, s.d2, s.d3] : null;
      if (!data) return this.reply([0xf3]);
      return this.reply([0xff, ...frame(TYPE.REPORT, data)]); // gerçek kutu gibi: alındı + veri aynı bildirimde
    }
    return this.reply([0xf3]);
  }
  disconnect() { this.clearQueue(); this.setState('disconnected'); }
}
