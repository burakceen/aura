// node --test tests/fx.test.mjs   — Aura efektlerinin geçerliliği ve ışığa duyarlılık / kutu güvenliği kuralları.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AURA_FX, FX_ORDER, fxState } from '../js/fx.js';
import { MODE_BY_ID, PARAMS, FLOW_PATTERNS, CMD, isSafeFrame, flowPattern } from '../js/protocol.js';

const DT = 0.05;
const span = (key) => AURA_FX[key].len || 150;
function series(key) {
  const out = [];
  const n = Math.round(span(key) / DT);
  for (let i = 0; i <= n; i++) { const t = i * DT; out.push({ t, st: fxState(key, t) }); }
  return out;
}
// Örnekleme aralığı yüzünden bir değişiklik en fazla bir örnek geç görülebilir
const SLACK = DT + 1e-6;

test('liste: her efekt bir kez, adı ve açıklaması var', () => {
  assert.equal(new Set(FX_ORDER).size, FX_ORDER.length);
  assert.deepEqual([...FX_ORDER].sort(), Object.keys(AURA_FX).sort());
  assert.ok(FX_ORDER.length >= 12);
  for (const key of FX_ORDER) {
    const d = AURA_FX[key];
    assert.ok(d.name && d.desc && d.tile, key);
    assert.ok(Array.isArray(d.palette) && d.palette.length >= 3 && d.palette.every((c) => /^#[0-9a-f]{6}$/i.test(c)), key + ' palet');
    assert.ok(d.bri >= 1 && d.bri <= 100, key + ' parlaklık');
  }
  assert.equal(fxState('yok', 1), null);
});

test('her an geçerli kutu efekti, renk, hız, yön ve parlaklık; paketler güvenli', () => {
  const base = { d1: 0b00000100, d2: 0x01, d3: 0x00 };
  for (const key of FX_ORDER) {
    for (const { t, st } of series(key)) {
      const m = MODE_BY_ID.get(st.m);
      assert.ok(m, `${key} t=${t.toFixed(2)}: efekt ${st.m}`);
      assert.notEqual(st.m, 0, `${key}: düz tek renk kullanılmaz`);
      assert.notEqual(st.m, 3, `${key}: flaş (strobe) efekti kullanılmaz`);
      assert.ok(!m.music, `${key}: müziğe bağlı efekt kullanılmaz`);
      if (m.params) assert.ok(PARAMS[m.params].some(([v]) => v === st.p), `${key} t=${t.toFixed(2)}: renk/tema ${st.p}`);
      else assert.equal(st.p, 0, `${key}: bu efektin renk seçeneği yok`);
      assert.ok(Number.isInteger(st.s) && st.s >= 1 && st.s <= 10, `${key}: hız`);
      assert.ok(FLOW_PATTERNS[st.dir], `${key}: yön ${st.dir}`);
      assert.equal(st.k.length, 2);
      st.k.forEach((v) => assert.ok(v >= 0 && v <= 1 && Number.isFinite(v), `${key}: parlaklık ${v}`));
    }
    const s0 = fxState(key, 0);
    assert.ok(isSafeFrame(CMD.mode({ mode: s0.m, param: s0.p, speed: s0.s, sens: 4 })));
    for (const dir of new Set(series(key).map((x) => x.st.dir))) assert.ok(isSafeFrame(CMD.params(flowPattern(base, dir))));
    assert.ok(isSafeFrame(CMD.light({ on: true, uniform: false, b1: 37, b2: 90 })));
  }
});

test('kutuyu yormaz: efekt en sık 1 sn, akış yönü en sık 3 sn arayla değişir', () => {
  for (const key of FX_ORDER) {
    let lastMode = null, lastModeT = -99, lastDir = null, lastDirT = -99, dirChanges = 0;
    for (const { t, st } of series(key)) {
      const mk = `${st.m}|${st.p}|${st.s}`;
      if (lastMode !== null && mk !== lastMode) {
        assert.ok(t - lastModeT >= 1 - SLACK, `${key}: efekt ${(t - lastModeT).toFixed(2)} sn sonra yine değişti (t=${t.toFixed(2)})`);
        lastModeT = t;
      }
      if (lastDir !== null && st.dir !== lastDir) {
        assert.ok(t - lastDirT >= 3 - SLACK, `${key}: yön ${(t - lastDirT).toFixed(2)} sn sonra yine değişti (t=${t.toFixed(2)})`);
        lastDirT = t; dirChanges++;
      }
      if (lastMode === null) { lastModeT = t; lastDirT = t; }
      lastMode = mk; lastDir = st.dir;
    }
    if (!AURA_FX[key].len) assert.ok(dirChanges >= 3, `${key}: akış yönü değişmeli`);
  }
});

// Parlaklıkta belirgin tepe ya da çukur sayısı (her iki yanda en az 0,25 fark, 0,6 sn içinde)
function flashes(vals) {
  const w = Math.round(0.6 / DT);
  const peaks = [], dips = [];
  for (let i = 1; i < vals.length - 1; i++) {
    const v = vals[i];
    const left = vals.slice(Math.max(0, i - w), i), right = vals.slice(i + 1, i + 1 + w);
    if (v >= vals[i - 1] && v > vals[i + 1] && v - Math.min(...left) >= 0.25 && v - Math.min(...right) >= 0.25) peaks.push(i * DT);
    if (v <= vals[i - 1] && v < vals[i + 1] && Math.max(...left) - v >= 0.25 && Math.max(...right) - v >= 0.25) dips.push(i * DT);
  }
  return { peaks, dips };
}
const maxPerSecond = (times) => {
  let best = 0;
  for (let i = 0; i < times.length; i++) best = Math.max(best, times.filter((x) => x >= times[i] && x < times[i] + 1).length);
  return best;
};

test('ışığa duyarlılık: hiçbir saniyede 3 kereden fazla yanıp sönme yok', () => {
  for (const key of FX_ORDER) {
    const s = series(key);
    for (const z of [0, 1]) {
      const { peaks, dips } = flashes(s.map((x) => x.st.k[z]));
      assert.ok(maxPerSecond(peaks) <= 3, `${key}: saniyede ${maxPerSecond(peaks)} parlama`);
      assert.ok(maxPerSecond(dips) <= 3, `${key}: saniyede ${maxPerSecond(dips)} kararma`);
    }
  }
});

test('hareket: her efekt zamanla değişir; park uyarısı yanıp sönenlerde', () => {
  for (const key of FX_ORDER) {
    const s = series(key);
    const modes = new Set(s.map((x) => `${x.st.m}|${x.st.p}|${x.st.s}`));
    const levels = s.map((x) => x.st.k[0]);
    const swing = Math.max(...levels) - Math.min(...levels);
    assert.ok(modes.size >= 2 || swing >= 0.2, `${key}: değişmiyor`);
  }
  for (const key of ['heartbeat', 'storm', 'neon']) assert.equal(AURA_FX[key].park, true, key);
});

test('tek seferlik efekt (Uykuya Dalış) loş biter ve orada kalır', () => {
  const end = fxState('sleep', 600), later = fxState('sleep', 900);
  assert.deepEqual(end, later);
  assert.ok(end.k[0] < 0.1 && end.s === 1);
  assert.ok(fxState('sleep', 0).k[0] > 0.99);
});
