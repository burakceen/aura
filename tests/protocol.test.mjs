// node --test tests/protocol.test.mjs   — paketlerin LAMP&FRGN uygulamasının ürettiklerinin birebir aynısı olduğunu doğrular.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CMD, frame, checksum, toHex, FrameReader, parseFrame, isSafeFrame, buildRaw, MODES, MODE_BY_ID, PARAMS, defaultParam, modeLook, paramName,
  flowPattern, FLOW_STRIPS,
} from '../js/protocol.js';
import { schedule, sunTimes, DEFAULT_AUTOMATION } from '../js/automation.js';
import { BleLink, DemoLink, isCancelError, describeError } from '../js/ble.js';
import { PROBES, PROBE_SERVICES, shortUuid } from '../js/discovery.js';

const hex = (u8) => toHex(u8);

test('sağlama: ~(tür + uzunluk + veri) & FF', () => {
  assert.equal(checksum([0x81, 0x01, 0x01]), 0x7c);
  assert.equal(checksum([0x90, 0x02, 0x7c, 0x00]), 0xf1);
  assert.equal(hex(frame(0x81, [0x01])), '2E 81 01 01 7C');
});

test('başlat ve durum sorguları (StartCmd / 90 7C xx)', () => {
  assert.equal(hex(CMD.start()), '2E 81 01 01 7C');
  assert.equal(hex(CMD.query(0)), '2E 90 02 7C 00 F1');
  assert.equal(hex(CMD.query(1)), '2E 90 02 7C 01 F0');
  assert.equal(hex(CMD.query(2)), '2E 90 02 7C 02 EF');
  assert.equal(hex(CMD.ack()), 'FF');
});

test('açma/kapama ve parlaklık (BrightnessCmd 8D 00)', () => {
  assert.equal(hex(CMD.light({ on: true, uniform: true, b1: 100, b2: 100 })), '2E 8D 04 00 48 64 64 5E');
  assert.equal(hex(CMD.light({ on: false, uniform: true, b1: 100, b2: 100 })), '2E 8D 04 00 08 64 64 9E');
  assert.equal(hex(CMD.light({ on: true, uniform: false, b1: 30, b2: 70 })), '2E 8D 04 00 40 1E 46 CA');
  assert.equal(CMD.light({ on: true, uniform: true, b1: 250, b2: -5 })[5], 100, 'üst sınır 100');
  assert.equal(CMD.light({ on: true, uniform: true, b1: 250, b2: -5 })[6], 0, 'alt sınır 0');
});

test('renk (ColorControlCmd 8D 01)', () => {
  assert.equal(hex(CMD.color({ uniform: true, c1: '#FF8000' })), '2E 8D 08 01 08 FF 80 00 FF 80 00 63');
  const split = CMD.color({ uniform: false, c1: '#102030', c2: '#405060' });
  assert.equal(hex(split.slice(0, 11)), '2E 8D 08 01 00 10 20 30 40 50 60');
  assert.equal(split[11], checksum(split.slice(1, 11)));
});

test('efekt (ColorModelCmd 8D 02): hassasiyet<<4 | mode1, mod, parametre, hız', () => {
  assert.equal(hex(CMD.mode({ mode: 13, param: 5, speed: 6, sens: 4, mode1: 0 })), '2E 8D 05 02 40 0D 05 06 13');
  const m = CMD.mode({ mode: 51, param: 7, speed: 0, sens: 9, mode1: 3 });
  assert.equal(m[4], 0x73, 'hassasiyet 7 ile sınırlı, mode1 korunur');
  assert.equal(m[7], 1, 'hız en az 1');
});

test('gelen veri: alındı + durum aynı bildirimde, parça parça, hatalı', () => {
  const r = new FrameReader();
  const light = frame(0x7c, [0x00, 0x48, 80, 80]);
  const out = r.push([0xff, ...light], 0);
  assert.equal(out.length, 2);
  assert.equal(out[0].kind, 'ack');
  assert.deepEqual({ ...out[1], raw: undefined }, { kind: 'light', on: true, uniform: true, b1: 80, b2: 80, raw: undefined });

  const color = frame(0x7c, [0x01, 0x00, 0x10, 0x20, 0x30, 0x40, 0x50, 0x60]);
  assert.deepEqual(r.push(color.slice(0, 5), 10), []);
  const c = r.push(color.slice(5), 20);
  assert.equal(c[0].kind, 'color');
  assert.equal(c[0].uniform, false);
  assert.equal(c[0].c1, '#102030');
  assert.equal(c[0].c2, '#405060');

  const mode = r.push(frame(0x7c, [0x02, 0x53, 20, 0, 7]), 30)[0];
  assert.deepEqual([mode.kind, mode.sens, mode.mode1, mode.mode, mode.param, mode.speed], ['mode', 5, 3, 20, 0, 7]);

  assert.deepEqual(r.push([0xf3], 40), [{ kind: 'nack', code: 0xf3, reason: 'desteklenmiyor' }]);
  const bad = Uint8Array.from(light); bad[bad.length - 1] ^= 1;
  assert.equal(r.push(bad, 50)[0].kind, 'bad');

  // yarım kalmış eski paket atılır
  r.push(light.slice(0, 3), 100);
  assert.equal(r.push(light, 5000)[0].kind, 'light');
  assert.equal(parseFrame(frame(0x7c, [0x00, 0x00, 10, 90])).uniform, false);
});

test('güvenli paket filtresi: yazılım güncelleme / fabrika ayarı asla', () => {
  for (const ok of [CMD.start(), CMD.query(0), CMD.query(2), CMD.light({ on: true, uniform: true, b1: 5 }), CMD.color({ uniform: true, c1: '#fff' }), CMD.mode({ mode: 2 })]) {
    assert.ok(isSafeFrame(ok), toHex(ok));
  }
  assert.ok(!isSafeFrame(frame(0x8d, [0x0e, 0x01])), 'fabrika ayarı');
  assert.ok(!isSafeFrame(frame(0xd9, [0x00, 0x01, 0x02])), 'yazılım güncelleme');
  assert.ok(!isSafeFrame(frame(0x90, [0x8c, 0x00])), 'bilinmeyen sorgu');
  assert.ok(!isSafeFrame(frame(0x8d, [0x03, 0x01])), 'eşleme');
  const broken = Uint8Array.from(CMD.query(0)); broken[5] = 0;
  assert.ok(!isSafeFrame(broken), 'bozuk sağlama');
  assert.deepEqual(buildRaw('90 7C 00'), CMD.query(0));
  assert.deepEqual(buildRaw('2E 90 02 7C 00 F1'), CMD.query(0));
  assert.equal(buildRaw('9'), null);
});

test('efekt kataloğu', () => {
  assert.equal(MODES.length, 26);
  assert.equal(new Set(MODES.map((m) => m.id)).size, 26);
  assert.deepEqual([...MODE_BY_ID.keys()].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 50, 51, 52, 53]);
  for (const m of MODES) if (m.params) assert.ok(PARAMS[m.params], m.name);
  assert.equal(defaultParam(13), 1, 'kuyruklu yıldız renkleri 1den başlar');
  assert.equal(defaultParam(2), 0);
  assert.equal(paramName(2, 5), 'Mavi');
  assert.equal(modeLook(2, 5).tint, '#2f6bff');
  assert.equal(modeLook(51, 7).palette.length, 3);
});

test('Bluefy uyumlu cihaz arama seçenekleri', () => {
  const f = BleLink.requestOptions(false);
  const uuids = [...f.optionalServices, ...f.filters.flatMap((x) => x.services || [])];
  assert.ok(uuids.every((u) => typeof u === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(u)), 'yalnızca tam metin UUID');
  assert.ok(f.filters.some((x) => x.namePrefix === 'Pocket'), 'orijinal uygulama gibi "Pocket" adı');
  assert.ok(f.filters.some((x) => x.services?.[0] === '0000ae30-0000-1000-8000-00805f9b34fb'));
  assert.ok(f.optionalServices.includes('0000ae30-0000-1000-8000-00805f9b34fb'));
  const all = BleLink.requestOptions(true);
  assert.equal(all.acceptAllDevices, true);
  assert.ok(!('filters' in all));
});

test('hata ayıklama yardımcıları', () => {
  assert.ok(isCancelError(Object.assign(new Error('User cancelled the requestDevice() chooser.'), { name: 'NotFoundError' })));
  assert.ok(!isCancelError(new Error('2')));
  assert.equal(describeError(new Error('2')), '2');
  assert.equal(describeError(2), '2');
});

test('demo kutusu: başlat, durum oku, ayarla, tekrar oku (uçtan uca)', async () => {
  const link = new DemoLink();
  const frames = [];
  const sent = [];
  link.addEventListener('frame', (e) => frames.push(e.detail));
  link.addEventListener('log', (e) => { if (e.detail.dir === 'tx') sent.push(e.detail.text); });
  await link.open();
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(sent[0], '2E 81 01 01 7C', 'ilk paket başlat');
  assert.deepEqual(frames.map((f) => f.kind), ['light', 'color', 'mode', 'params']);
  assert.ok(sent.filter((t) => t === 'FF').length === 4, 'her sorgu yanıtına alındı gönderildi');
  link.send(CMD.light({ on: true, uniform: false, b1: 20, b2: 60 }), 'light');
  link.send(CMD.mode({ mode: 51, param: 3, speed: 9, sens: 2 }), 'mode');
  const base = frames.find((f) => f.kind === 'params');
  link.send(CMD.params(flowPattern(base, 'mirror')), 'flow');
  link.queryAll();
  await new Promise((r) => setTimeout(r, 900));
  const last = Object.fromEntries(frames.slice(-4).map((f) => [f.kind, f]));
  assert.deepEqual([last.light.on, last.light.uniform, last.light.b1, last.light.b2], [true, false, 20, 60]);
  assert.deepEqual([last.mode.mode, last.mode.param, last.mode.speed, last.mode.sens], [51, 3, 9, 2]);
  assert.deepEqual([last.params.d1, last.params.d2, last.params.d3], [base.d1 ^ 0x0a, base.d2, base.d3], 'ayna: sağ kapılar ters, sesli asistan baytı korunur');
  link.disconnect();
});

test('akış yönü (ParametersCmd 8D 07): desenler tabana XOR, d2 korunur', () => {
  assert.equal(hex(CMD.params({ d1: 0x0a, d2: 0x01, d3: 0x00 })), '2E 8D 04 07 0A 01 00 5C');
  assert.equal(hex(CMD.query(7)), '2E 90 02 7C 07 EA');
  assert.ok(isSafeFrame(CMD.params({ d1: 0, d2: 0, d3: 0 })) && isSafeFrame(CMD.query(7)));
  const base = { d1: 0b00000100, d2: 0x03, d3: 0x10 }; // sol arka kapı montajda ters
  assert.deepEqual(flowPattern(base, 'fwd'), base);
  assert.deepEqual(flowPattern(base, 'rev'), { d1: 0b11111011, d2: 0x03, d3: 0xef });
  assert.deepEqual(flowPattern(base, 'mirror'), { d1: 0b00001110, d2: 0x03, d3: 0x10 });
  assert.deepEqual(flowPattern(base, 'mirror2'), { d1: 0b00000001, d2: 0x03, d3: 0x10 });
  const r = parseFrame(frame(0x7c, [0x07, 0x0a, 0x01, 0x00]));
  assert.deepEqual([r.kind, r.d1, r.d2, r.d3], ['params', 0x0a, 0x01, 0x00]);
  assert.ok(FLOW_STRIPS.length === 6 && FLOW_STRIPS.every((s, i) => s.bit === i));
});

test('güneş saatleri ve zamanlama (İstanbul)', () => {
  const d = new Date(2026, 5, 21, 12, 0);
  const st = sunTimes(d, 41.01, 28.98);
  assert.ok(st.sunrise.getHours() >= 4 && st.sunrise.getHours() <= 7, 'gün doğumu ' + st.sunrise);
  assert.ok(st.sunset.getHours() >= 18 && st.sunset.getHours() <= 21, 'gün batımı ' + st.sunset);
  const auto = {
    location: { lat: 41.01, lng: 28.98 },
    rules: [
      { id: 'a', enabled: true, trigger: { type: 'time', at: '07:00' }, action: { brightness: 100 } },
      { id: 'b', enabled: true, trigger: { type: 'time', at: '23:00' }, action: { brightness: 20 } },
    ],
  };
  assert.equal(schedule(auto, new Date(2026, 5, 21, 12, 0)).active.rule.id, 'a');
  assert.equal(schedule(auto, new Date(2026, 5, 21, 23, 30)).active.rule.id, 'b');
  assert.equal(schedule(auto, new Date(2026, 5, 22, 3, 0)).active.rule.id, 'b', 'gece yarısından sonra hâlâ gece kuralı');
  assert.equal(schedule(auto, new Date(2026, 5, 22, 3, 0)).next.rule.id, 'a');
  assert.ok(DEFAULT_AUTOMATION.rules.every((r) => r.action.brightness >= 10 && r.action.brightness <= 100), 'varsayılanlar yüzde');
});

test('cihaz keşfi', () => {
  assert.ok(PROBE_SERVICES.every((u) => typeof u === 'string' && u.length === 36));
  assert.ok(PROBE_SERVICES.includes('0000ae30-0000-1000-8000-00805f9b34fb'));
  assert.ok(PROBES.length >= 5 && PROBES.every((p) => p.frames.every((f) => f instanceof Uint8Array && f.length > 0)));
  assert.equal(shortUuid('0000ae01-0000-1000-8000-00805f9b34fb'), 'AE01');
});
