// node --test tests/presets.test.mjs   — Aura'ya özel presetlerin, şovların ve renk geçişlerinin geçerliliği.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, PRESET_GROUPS, PRESET_BY_ID, FEATURED, LIVE_ANIMS, liveColors, showLength } from '../js/presets.js';
import { MODE_BY_ID, PARAMS, FLOW_PATTERNS, isSafeFrame, CMD, flowPattern } from '../js/protocol.js';
import { AURA_FX, FX_ORDER } from '../js/fx.js';

test('preset kimlikleri benzersiz, öne çıkanlar mevcut', () => {
  assert.equal(new Set(PRESETS.map((p) => p.id)).size, PRESETS.length);
  assert.ok(FEATURED.every((id) => PRESET_BY_ID.has(id)));
  assert.ok(PRESETS.length >= 40);
});

test('her preset tek türde ve geçerli', () => {
  const hexRe = /^#[0-9a-f]{6}$/i;
  for (const p of PRESETS) {
    const a = p.a;
    assert.ok(p.name && p.desc, p.id + ' ad ve açıklama');
    assert.ok(a.bri >= 1 && a.bri <= 100, p.name + ' parlaklık');
    const kinds = ['fx', 'show', 'live', 'color', 'colors', 'mode'].filter((k) => a[k] != null);
    assert.equal(kinds.length, 1, p.name + ' tek tür');
    if (a.fx) assert.ok(AURA_FX[a.fx], p.name);
    if (a.live) assert.ok(LIVE_ANIMS[a.live], p.name);
    if (a.color) assert.match(a.color, hexRe);
    if (a.colors) { assert.equal(a.colors.length, 2); a.colors.forEach((c) => assert.match(c, hexRe)); }
    if (a.mode != null) {
      const m = MODE_BY_ID.get(a.mode);
      assert.ok(m, p.name + ' efekt');
      if (m.params) assert.ok(PARAMS[m.params].some(([v]) => v === a.param), p.name + ' parametre');
    }
  }
});

test('şovlar: her adım kutunun gerçek bir akan efekti, güvenli paketler', () => {
  const shows = PRESETS.filter((p) => p.a.show);
  assert.ok(shows.length >= 14, 'en az 14 şov');
  const base = { d1: 0b00000100, d2: 0x01, d3: 0x00 };
  for (const p of shows) {
    const steps = p.a.show;
    assert.ok(steps.length >= 3, p.name + ' en az 3 adım');
    steps.forEach((s, i) => {
      const m = MODE_BY_ID.get(s.m);
      assert.ok(m, `${p.name} adım ${i + 1}: efekt ${s.m}`);
      assert.notEqual(s.m, 0, `${p.name}: şovda düz tek renk adımı olmaz`);
      if (m.params) assert.ok(PARAMS[m.params].some(([v]) => v === s.p), `${p.name} adım ${i + 1}: renk/tema`);
      assert.ok(s.s >= 1 && s.s <= 10, `${p.name} adım ${i + 1}: hız`);
      assert.ok(FLOW_PATTERNS[s.dir], `${p.name} adım ${i + 1}: yön`);
      assert.ok(s.d >= 0 && s.d <= 30, `${p.name} adım ${i + 1}: süre`);
      if (s.d === 0) assert.ok(i === steps.length - 1 && p.a.loop === false, `${p.name}: süresiz adım yalnızca tek seferlik şovun sonunda`);
      assert.ok(isSafeFrame(CMD.mode({ mode: s.m, param: s.p, speed: s.s, sens: 4 })));
      assert.ok(isSafeFrame(CMD.params(flowPattern(base, s.dir))));
    });
    assert.ok(new Set(steps.map((s) => s.dir)).size >= 2 || new Set(steps.map((s) => s.m)).size >= 3, `${p.name}: yön ya da efekt değişmeli`);
    if (p.a.loop !== false) assert.ok(showLength(steps) >= 10, `${p.name}: tur süresi`);
  }
});

test('Kafa Güzel: 6 akan şov, ışığa duyarlılık için flaş efekti yok', () => {
  const trip = PRESETS.filter((p) => p.group === 'trip');
  assert.equal(trip.length, 6);
  for (const p of trip) {
    assert.ok(p.a.show, p.name + ' şov olmalı');
    for (const s of p.a.show) {
      assert.notEqual(s.m, 3, `${p.name}: flaş (strobe) efekti kullanılmaz`);
      assert.ok(s.m !== 14 || s.s <= 6, `${p.name}: neon atlama yüksek hızda kullanılmaz`);
      assert.ok(s.d >= 3, `${p.name}: adımlar en az 3 sn (yön her saniye değişmesin)`);
    }
  }
});

test('renk geçişleri her an geçerli renk üretir ve zamanla değişir', () => {
  for (const [key, anim] of Object.entries(LIVE_ANIMS)) {
    const seen = new Set();
    for (let t = 0; t <= 240; t += 0.37) {
      const cs = liveColors(key, t);
      assert.equal(cs.length, 2);
      for (const c of cs) {
        assert.equal(c.length, 3);
        for (const v of c) assert.ok(Number.isInteger(v) && v >= 0 && v <= 255, `${key} t=${t}`);
      }
      seen.add(cs.flat().join(','));
    }
    assert.ok(seen.size > 3, key + ' zamanla değişmeli');
    assert.ok(anim.fps >= 1 && anim.fps <= 12, key + ' kare hızı');
  }
  assert.deepEqual(liveColors('dawn', 180), liveColors('dawn', 999));
  assert.deepEqual(liveColors('dawn', 180)[0], [255, 226, 184]);
  assert.equal(liveColors('yok', 1), null);
});

test('gruplar: Aura efektleri ve şovlar en üstte, sabit renkler ve renk geçişleri en altta', () => {
  assert.deepEqual(PRESET_GROUPS.map((g) => g.id), ['fx', 'show', 'trip', 'nature', 'energy', 'luxe', 'night', 'live']);
  assert.deepEqual(PRESET_GROUPS[0].items.map((p) => p.a.fx), FX_ORDER, 'her Aura efekti preset listesinde');
  assert.ok(FEATURED.filter((id) => id.startsWith('fx-')).length >= 5, 'ana sayfada Aura efektleri öne çıkar');
});
