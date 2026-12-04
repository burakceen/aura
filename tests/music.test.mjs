// node --test tests/music.test.mjs   — müziğe göre efektler: vuruş bulma ve ışığa duyarlılık / kutu güvenliği kuralları.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MUSIC_FX, MUSIC_ORDER, MusicBrain, micError } from '../js/music.js';
import { AURA_FX } from '../js/fx.js';
import { MODE_BY_ID, PARAMS, FLOW_PATTERNS, CMD, isSafeFrame, flowPattern } from '../js/protocol.js';

const DT = 0.04; // mikrofon ölçüm aralığı

// Sahte rastgele (tekrarlanabilir)
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

// Örnek şarkı: bpm tempolu davul + trampet; bölümler: sakin giriş, coşkulu nakarat, sakin, sessizlik, yine coşkulu
function song(bpm, len = 120, seed = 1) {
  const r = rng(seed), beat = 60 / bpm, out = [];
  for (let i = 0; i * DT <= len; i++) {
    const t = i * DT;
    const vol = t < 20 ? 0.3 : t < 50 ? 1 : t < 70 ? 0.4 : t < 80 ? 0 : 0.9;
    const ph = (t % beat) / beat;
    const kick = Math.exp(-ph * beat / 0.08);
    const sn = Math.exp((-((t + beat) % (2 * beat))) / 0.06);
    out.push({ t, f: { bass: vol * (0.05 + kick) + 0.01 * r(), mid: vol * (0.2 + 0.6 * sn) + 0.01 * r(), rms: vol * (0.05 + 0.08 * kick) + 0.0005 * r() } });
  }
  return out;
}
// En kötü durum: her ölçümde rastgele, sıçrayan ses
function chaos(len = 60, seed = 7) {
  const r = rng(seed), out = [];
  for (let i = 0; i * DT <= len; i++) out.push({ t: i * DT, f: { bass: r(), mid: r(), rms: 0.02 + 0.3 * r() } });
  return out;
}
// Çok hızlı tempo (600 BPM): vuruşlar 0,1 sn arayla
const fast = () => song(600, 40, 3);

function run(style, input) {
  const b = new MusicBrain(style), out = [];
  for (const { t, f } of input) { b.feed(f, t); out.push({ t, st: b.state(t) }); }
  return { b, out };
}

function flashes(vals) {
  const w = Math.round(0.6 / DT);
  const peaks = [], dips = [];
  for (let i = 1; i < vals.length - 1; i++) {
    const v = vals[i];
    const left = vals.slice(Math.max(0, i - w), i), right = vals.slice(i + 1, i + 1 + w);
    if (v >= vals[i - 1] && v > vals[i + 1] && v - Math.min(...left) >= 0.25 && v - Math.min(...right) >= 0.25) peaks.push(i * DT);
    if (v <= vals[i - 1] && v < vals[i + 1] && Math.max(...left) - v >= 0.25 && Math.max(...right) - v >= 0.25) dips.push(i * DT);
  }
  // Aralarında belirgin bir kararma (ya da parlama) olmayan iki tepe (çukur) tek parlamadır:
  // tabandaki küçük kıpırtılar ayrı yanıp sönme sayılmaz. Tepe ilk anıyla, çukur son anıyla (yeniden
  // parlamadan hemen önce) sayılır: ikisi de ışığın değiştiği anı gösterir.
  const apart = (times, i, j, sign) => {
    const a = Math.round(times[i] / DT), b = Math.round(times[j] / DT);
    const seg = vals.slice(a, b + 1).map((v) => sign * v);
    return Math.min(sign * vals[a], sign * vals[b]) - Math.min(...seg) >= 0.25;
  };
  return {
    peaks: peaks.filter((x, j) => !j || apart(peaks, j - 1, j, 1)),
    dips: dips.filter((x, j) => j === dips.length - 1 || apart(dips, j, j + 1, -1)),
  };
}
const maxPerSecond = (times) => {
  let best = 0;
  for (let i = 0; i < times.length; i++) best = Math.max(best, times.filter((x) => x >= times[i] && x < times[i] + 1).length);
  return best;
};
const INPUTS = { 'song 120': () => song(120), 'song 90': () => song(90, 120, 2), 'song 174': () => song(174, 120, 4), chaos, fast };

test('liste: her müzik efekti bir kez, adı, açıklaması ve paleti var; Aura efektleriyle çakışmaz', () => {
  assert.deepEqual([...MUSIC_ORDER].sort(), Object.keys(MUSIC_FX).sort());
  for (const key of MUSIC_ORDER) {
    const d = MUSIC_FX[key];
    assert.ok(d.name && d.desc && d.tile, key);
    assert.ok(d.palette.length >= 3 && d.palette.every((c) => /^#[0-9a-f]{6}$/i.test(c)), key);
    assert.ok(!AURA_FX[key], key + ' Aura efektiyle aynı adı taşıyor');
  }
  assert.throws(() => new MusicBrain('yok'));
  for (const key of ['pulse', 'bass', 'party']) assert.equal(MUSIC_FX[key].park, true, key);
  assert.equal(MUSIC_FX.drive.park, false);
});

test('her an geçerli kutu efekti, renk, hız, yön ve parlaklık; paketler güvenli', () => {
  const base = { d1: 0b00000100, d2: 0x01, d3: 0x00 };
  for (const key of MUSIC_ORDER) for (const [name, mk] of Object.entries(INPUTS)) {
    const dirs = new Set();
    for (const { t, st } of run(key, mk()).out) {
      const m = MODE_BY_ID.get(st.m);
      const at = `${key}/${name} t=${t.toFixed(2)}`;
      assert.ok(m, `${at}: efekt ${st.m}`);
      assert.notEqual(st.m, 0, at); assert.notEqual(st.m, 3, `${at}: flaş kullanılmaz`);
      assert.ok(!m.music, `${at}: kutunun müzik modu kullanılmaz`);
      if (m.params) assert.ok(PARAMS[m.params].some(([v]) => v === st.p), `${at}: renk ${st.p}`);
      else assert.equal(st.p, 0, at);
      assert.ok(Number.isInteger(st.s) && st.s >= 1 && st.s <= 10, `${at}: hız ${st.s}`);
      assert.ok(FLOW_PATTERNS[st.dir], `${at}: yön ${st.dir}`);
      assert.equal(st.k.length, 2);
      st.k.forEach((v) => assert.ok(Number.isFinite(v) && v >= 0 && v <= 1, `${at}: parlaklık ${v}`));
      dirs.add(st.dir);
      assert.ok(isSafeFrame(CMD.mode({ mode: st.m, param: st.p, speed: st.s, sens: 4 })));
    }
    for (const d of dirs) assert.ok(isSafeFrame(CMD.params(flowPattern(base, d))));
  }
});

test('kutuyu yormaz: efekt en sık 1 sn, akış yönü en sık 3 sn arayla değişir (her müzikte)', () => {
  for (const key of MUSIC_ORDER) for (const [name, mk] of Object.entries(INPUTS)) {
    let lastMode = null, lastModeT = 0, lastDir = null, lastDirT = 0;
    for (const { t, st } of run(key, mk()).out) {
      const m = `${st.m}|${st.p}|${st.s}`;
      if (lastMode !== null && m !== lastMode) { assert.ok(t - lastModeT >= 1 - 1e-6, `${key}/${name}: efekt ${(t - lastModeT).toFixed(2)} sn sonra yine değişti`); lastModeT = t; }
      if (lastDir !== null && st.dir !== lastDir) { assert.ok(t - lastDirT >= 3 - 1e-6, `${key}/${name}: yön ${(t - lastDirT).toFixed(2)} sn sonra yine değişti`); lastDirT = t; }
      lastMode = m; lastDir = st.dir;
    }
  }
});

test('ışığa duyarlılık: hiçbir müzikte saniyede 3 kereden fazla yanıp sönme yok; Yolda Müzik hiç yanıp sönmez', () => {
  for (const key of MUSIC_ORDER) for (const [name, mk] of Object.entries(INPUTS)) {
    const out = run(key, mk()).out;
    for (const z of [0, 1]) {
      const { peaks, dips } = flashes(out.map((x) => x.st.k[z]));
      assert.ok(maxPerSecond(peaks) <= 3, `${key}/${name}: saniyede ${maxPerSecond(peaks)} parlama`);
      assert.ok(maxPerSecond(dips) <= 3, `${key}/${name}: saniyede ${maxPerSecond(dips)} kararma`);
      if (key === 'drive') assert.equal(peaks.length + dips.length, 0, `drive/${name}: yanıp sönmemeli`);
    }
    if (key === 'drive') {
      for (let i = 1; i < out.length; i++) assert.ok(Math.abs(out[i].st.k[0] - out[i - 1].st.k[0]) <= 0.15 * DT + 1e-9, 'drive: yavaş değişmeli');
    }
  }
});

test('vuruşu ve tempoyu bulur, vuruşta parlar', () => {
  for (const bpm of [90, 120, 174]) {
    const { b, out } = run('pulse', song(bpm, 50, bpm));
    assert.ok(Math.abs(b.bpm - bpm) <= 4, `${bpm} BPM yerine ${b.bpm}`);
    // ışık vuruşları: çok hızlı şarkılarda (165 BPM üstü) her iki vuruşta bir (yarım tempo), düzenli
    const per = bpm > 165 ? 2 : 1, want = (bpm / 60 / per) * 50;
    assert.ok(Math.abs(b.beats - want) <= want * 0.15, `${bpm}: ${b.beats} vuruş (beklenen ~${Math.round(want)})`);
    const loud = out.filter((x) => x.t > 25 && x.t < 49).map((x) => x.st.k[0]);
    assert.ok(Math.max(...loud) > 0.9 && Math.min(...loud) < 0.6, `${bpm}: vuruşta parlayıp sönmeli`);
  }
});

test('müziğe uyar: coşkulu bölümde hızlanır, renk ve yön değişir; sessizlikte sakinleşir', () => {
  const { out } = run('pulse', song(120));
  const at = (t) => out.find((x) => x.t >= t).st;
  assert.ok(at(45).s > at(18).s, `nakaratta hız artmalı (${at(18).s} → ${at(45).s})`);
  assert.ok(new Set(out.map((x) => x.st.p)).size >= 3, 'renk değişmeli');
  assert.ok(new Set(out.map((x) => x.st.dir)).size >= 2, 'yön değişmeli');
  const still = out.filter((x) => x.t > 74 && x.t < 79.9);
  assert.ok(still.every((x) => x.st.silent), 'sessizlik algılanmalı');
  assert.ok(still.every((x) => Math.abs(x.st.k[0] - 0.5) < 1e-9), 'sessizlikte ışık sakin kalmalı');
  for (const key of ['bass', 'party', 'drive']) {
    const o = run(key, song(120)).out;
    assert.ok(new Set(o.map((x) => `${x.st.m}|${x.st.p}`)).size >= 2, `${key}: efekt / renk değişmeli`);
    assert.ok(new Set(o.map((x) => x.st.dir)).size >= 2, `${key}: yön değişmeli`);
  }
  // Bas Dalgası: iki bölge ayrı atar
  const bo = run('bass', song(120)).out.filter((x) => x.t > 25 && x.t < 45);
  assert.ok(bo.some((x) => Math.abs(x.st.k[0] - x.st.k[1]) > 0.3), 'bölgeler ayrı atmalı');
});

test('mikrofon hataları Türkçe ve anlaşılır', () => {
  assert.match(micError({ name: 'NotAllowedError' }), /izin/);
  assert.match(micError({ name: 'NotFoundError' }), /bulunamadı/);
  assert.match(micError(new TypeError('navigator.mediaDevices is undefined')), /açamıyor/);
});
