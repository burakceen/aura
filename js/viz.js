// Aracın içini yukarıdan gösteren canlı önizleme (canvas). Efektler cihazdakinin yaklaşık benzetimidir.
import { hexToRgb } from './protocol.js';

const W = 600, H = 640;
const frac = (x) => x - Math.floor(x);
const TAU = Math.PI * 2;

function hsv(h, s, v) {
  h = ((h % 360) + 360) % 360 / 60;
  const i = Math.floor(h), f = h - i;
  const p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
  const m = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
  return m.map((x) => Math.round(x * 255));
}

// Müziğe benzeyen enerji eğrisi (önizleme için)
function audio(t, seed) {
  const beat = Math.pow(1 - frac(t * 2.1), 3);
  const n = 0.5 + 0.25 * Math.sin(t * 5.3 + seed * 2.1) + 0.25 * Math.sin(t * 11.7 + seed * 5.7);
  return Math.min(1, 0.12 + 0.55 * beat + 0.4 * n * n);
}

// Paletteki renkler arasında yumuşak geçiş (mevsim / ışık-gölge efektleri)
function paletteAt(pal, x) {
  const n = pal.length, u = frac(x) * n, i = Math.floor(u) % n, f = u - Math.floor(u);
  const a = pal[i], b = pal[(i + 1) % n], k = 0.5 - 0.5 * Math.cos(f * Math.PI);
  return [0, 1, 2].map((j) => Math.round(a[j] + (b[j] - a[j]) * k));
}

// look: { tint: tek renk (ör. "Mavi Nefes"), palette: renk listesi }
function symColor(style, s, t, sp, base, side, look = {}) {
  const tint = look.tint;
  switch (style) {
    case 'rainbow': return [...hsv(frac(s * 0.9 - t * 0.12 * sp) * 360, 1, 1), 1];
    case 'auto': return [...hsv(Math.floor(t * 0.45 * sp) * 72 + s * 30, 1, 1), 1];
    case 'palette': {
      const pal = look.palette && look.palette.length ? look.palette : [base, [255, 255, 255]];
      const c = paletteAt(pal, s * 0.8 - t * 0.09 * sp + (side > 0 ? 0.13 : 0));
      return [...c, 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(TAU * (s * 1.3 - t * 0.2 * sp)))];
    }
    case 'strobe': {
      const k = Math.floor(t * 3 * sp);
      return [...(tint || hsv(k * 60, 1, 1)), frac(t * 3 * sp) < 0.3 ? 1 : 0.03];
    }
    case 'shimmer': return [...hsv(frac(t * 0.03) * 360, 0.7, 1), 0.5 + 0.5 * Math.sin(t * 6 * sp + s * 40 + side)];
    case 'breathe': {
      const ph = t * 0.32 * sp, k = 0.5 - 0.5 * Math.cos(frac(ph) * TAU);
      return [...(tint || hsv(Math.floor(ph) * 55, 1, 1)), 0.06 + 0.94 * k];
    }
    case 'flow': {
      const u = s * 2.2 - t * 0.35 * sp, x = frac(u);
      const k = Math.pow(Math.max(0, 1 - Math.abs(x - 0.5) * 2.2), 1.6);
      return [...hsv(frac(Math.floor(u) * 0.17) * 360, 1, 1), 0.1 + 0.9 * k];
    }
    case 'close': {
      const c = t * 0.28 * sp, p = frac(c);
      return [...hsv(Math.floor(c) * 67, 1, 1), s > 1 - p ? 1 : 0.04];
    }
    case 'openclose': {
      const c = t * 0.25 * sp, ph = frac(c) * 2, p = ph < 1 ? ph : 2 - ph;
      return [...hsv(Math.floor(c) * 83, 1, 1), s < p ? 1 : 0.04];
    }
    case 'curtain': {
      const c = t * 0.3 * sp, p = frac(c), k = Math.floor(c);
      return s < p ? [...hsv(k * 90, 1, 1), 1] : [...hsv((k - 1) * 90, 1, 1), 0.85];
    }
    case 'wave': {
      const k = 0.5 + 0.5 * Math.sin(TAU * (s * 2 - t * 0.45 * sp));
      return [...hsv(frac(t * 0.05 + s * 0.3) * 360, 1, 1), 0.08 + 0.92 * k * k];
    }
    case 'stack': {
      const c = t * 0.16 * sp, p = frac(c) * 0.92, edge = 1 - p;
      const dot = frac(t * 1.4 * sp) * edge;
      const on = s >= edge || Math.abs(s - dot) < 0.035;
      return [...hsv(Math.floor(c) * 77 + s * 40, 1, 1), on ? 1 : 0.04];
    }
    case 'pingpong': {
      const ph = frac(t * 0.4 * sp) * 2, pos = ph < 1 ? ph : 2 - ph;
      return [...hsv(frac(t * 0.1) * 360, 1, 1), 0.04 + 0.96 * Math.max(0, 1 - Math.abs(s - pos) * 9)];
    }
    case 'chase': return [...hsv(frac(t * 0.07) * 360, 1, 1), frac(s * 7 - t * 1.2 * sp) < 0.35 ? 1 : 0.05];
    case 'magic': {
      const cell = Math.floor(s * 12), k = Math.floor(t * 1.5 * sp);
      return [...hsv(frac(Math.sin(cell * 12.9898 + k * 78.233 + side) * 43758.5453) * 360, 1, 1), 0.95];
    }
    case 'meteor': {
      const d = frac(t * 0.42 * sp) * 1.35 - s;
      const k = d < 0 ? 0 : Math.exp(-d * 7);
      if (tint) return [...(d < 0.03 ? [255, 255, 255] : tint), 0.03 + 0.97 * k];
      return [...hsv(frac(t * 0.06) * 360, d < 0.03 ? 0.15 : 1, 1), 0.03 + 0.97 * k];
    }
    case 'pulse': case 'pulse2': case 'pulseMono': {
      const lvl = audio(t * sp * 0.6, side * 0.7);
      const c = tint || (style === 'pulseMono' ? base : style === 'pulse2' ? hsv(frac(t * 0.1 + s * 0.5) * 360, 1, 1) : hsv((1 - s) * 120, 1, 1));
      return [...c, s < lvl ? 1 : 0.04];
    }
    case 'spectrum': {
      const band = Math.floor(s * 8);
      return [...hsv(band * 40, 1, 1), 0.06 + 0.94 * audio(t * sp * 0.6, band * 1.3 + side)];
    }
    case 'stretch': {
      const lvl = audio(t * sp * 0.6, side);
      return [...hsv(frac(t * 0.08) * 360, 1, 1), Math.abs(s - 0.5) * 2 < lvl ? 1 : 0.04];
    }
    case 'snap': {
      const lvl = audio(t * sp * 0.6, side + 2);
      return [...hsv(frac(t * 0.08 + 0.5) * 360, 1, 1), s < lvl * 0.5 || s > 1 - lvl * 0.5 ? 1 : 0.04];
    }
    case 'beam': {
      const b = Math.floor(s * 5);
      return [...hsv(b * 72, 1, 1), audio(t * sp * 0.8, b + side) > 0.55 ? 1 : 0.06];
    }
    case 'police': return ((side > 0) ^ (Math.floor(t * 3 * sp) % 2)) ? [255, 20, 40, 1] : [30, 70, 255, 1];
    case 'duo': {
      const k = 0.5 + 0.5 * Math.sin(TAU * (s - t * 0.3 * sp));
      return [255 * (0.55 + 0.45 * k), 20, 110 + 145 * (1 - k), 1];
    }
    case 'converge': {
      const p = frac(t * 0.35 * sp);
      return [...hsv(frac(t * 0.05) * 360, 1, 1), Math.abs(s - p) < 0.1 || Math.abs(1 - s - p) < 0.1 ? 1 : 0.05];
    }
    case 'follow': return [...base, 0.08 + 0.92 * Math.exp(-frac(s - t * 0.5 * sp) * 4)];
    case 'phantom': {
      const k = 0.5 + 0.5 * Math.sin(t * 1.7 * sp + Math.sin(s * 9 + t) * 2.5);
      return [...hsv(frac(t * 0.04 + s * 0.2) * 360, 0.8, 1), 0.04 + 0.96 * k * k * k];
    }
    default: return [...base, 1];
  }
}

function rgbModule(style, t, base, idx) {
  switch (style) {
    case 'breathe': return [...base, 0.08 + 0.92 * (0.5 - 0.5 * Math.cos(t * 1.6))];
    case 'gradient': return [...hsv(frac(t * 0.08) * 360, 1, 1), 1];
    case 'strobe': return [...hsv(Math.floor(t * 4) * 60, 1, 1), frac(t * 4) < 0.35 ? 1 : 0.03];
    case 'auto': return [...hsv(Math.floor(t * 0.8) * 72, 1, 1), 1];
    case 'jump': return [...hsv(Math.floor(t * 1.5) * 120, 1, 1), 1];
    case 'police': return ((Math.floor(t * 3) % 2) ^ (idx % 2)) ? [255, 20, 40, 1] : [30, 70, 255, 1];
    case 'pulse': return [...hsv(frac(t * 0.1) * 360, 1, 1), 0.08 + 0.92 * audio(t * 0.6, idx)];
    default: return [...base, 1];
  }
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function buildStrips() {
  const strips = [];
  const dash = (side) => {
    const pts = [];
    const n = 16;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      const x = 300 + side * (8 + u * 150);
      const y = 212 + Math.pow(u, 1.6) * 22;
      pts.push({ x, y, s: u * 0.3 });
    }
    return { id: side < 0 ? 'dashL' : 'dashR', kind: 'dash', side, pts };
  };
  const door = (side, front) => {
    const pts = [];
    const n = 14;
    const y0 = front ? 262 : 414, y1 = front ? 384 : 534;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      const x = 300 + side * (166 - Math.sin(u * Math.PI) * 6);
      pts.push({ x, y: y0 + u * (y1 - y0), s: (front ? 0.33 : 0.67) + u * 0.31 });
    }
    return { id: (side < 0 ? 'L' : 'R') + (front ? 'F' : 'R'), kind: 'door', side, pts };
  };
  strips.push(dash(-1), dash(1), door(-1, true), door(1, true), door(-1, false), door(1, false));
  return strips;
}

const MODULES = [
  // ayak altı (geniş, yumuşak ışık)
  { x: 222, y: 252, rx: 54, ry: 20, k: 0.8 }, { x: 378, y: 252, rx: 54, ry: 20, k: 0.8 },
  { x: 222, y: 428, rx: 50, ry: 18, k: 0.75 }, { x: 378, y: 428, rx: 50, ry: 18, k: 0.75 },
  // kapı kolları / cepler
  { x: 146, y: 340, rx: 10, ry: 18, k: 0.9 }, { x: 454, y: 340, rx: 10, ry: 18, k: 0.9 },
  { x: 146, y: 490, rx: 10, ry: 18, k: 0.9 }, { x: 454, y: 490, rx: 10, ry: 18, k: 0.9 },
  // orta konsol
  { x: 300, y: 300, rx: 9, ry: 46, k: 0.7 },
];

// Şerit → kutunun akış yönü biti (0 sol ön, 1 sağ ön, 2 sol arka, 3 sağ arka)
const STRIP_BIT = { LF: 0, RF: 1, LR: 2, RR: 3, dashL: 0, dashR: 1 };

export class CarViz {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.strips = buildStrips();
    // bri: yüzde (0-100) · tint / palette: efektin rengi ya da paleti
    this.state = {
      power: 1, bri: { all: 80, z1: 80, z2: 80 }, partition: 0, lightMode: 'sym',
      colors: { z1: '#36c5ff', z2: '#8a5cff' }, symStyle: 'flow', symSpeed: 3, symDir: 0, rgbStyle: 'sync', tint: null, palette: null,
    };
    this.bg = null;
    this.visible = true;
    this.last = 0;
    this.t0 = performance.now();
    this.resize();
    if ('ResizeObserver' in window) new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    else window.addEventListener('resize', () => this.resize());
    if ('IntersectionObserver' in window) new IntersectionObserver((e) => { this.visible = e[0].isIntersecting; }).observe(canvas);
    const loop = (ts) => { this.frame(ts); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  set(partial) { Object.assign(this.state, partial); }

  resize() {
    const box = this.canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(200, box.width);
    const h = w * (H / W);
    this.canvas.style.height = h + 'px';
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.scale = (w * dpr) / W;
    this.bg = null;
  }

  drawBackground() {
    const c = document.createElement('canvas');
    c.width = this.canvas.width; c.height = this.canvas.height;
    const g = c.getContext('2d');
    g.scale(this.scale, this.scale);
    // gövde
    const body = g.createLinearGradient(0, 0, 0, H);
    body.addColorStop(0, '#181b24'); body.addColorStop(1, '#0d0f15');
    g.fillStyle = body;
    rr(g, 118, 18, 364, 604, 120);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.09)'; g.lineWidth = 2; g.stroke();
    // kaput çizgileri
    g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(210, 40); g.quadraticCurveTo(300, 70, 390, 40); g.stroke();
    // ön cam
    const glass = g.createLinearGradient(0, 128, 0, 196);
    glass.addColorStop(0, 'rgba(120,150,200,0.10)'); glass.addColorStop(1, 'rgba(120,150,200,0.02)');
    g.fillStyle = glass;
    g.beginPath(); g.moveTo(150, 196); g.quadraticCurveTo(300, 120, 450, 196); g.lineTo(440, 204); g.quadraticCurveTo(300, 150, 160, 204); g.closePath(); g.fill();
    // torpido
    g.fillStyle = '#12141b';
    g.beginPath(); g.moveTo(140, 236); g.quadraticCurveTo(300, 186, 460, 236); g.lineTo(460, 250); g.quadraticCurveTo(300, 206, 140, 250); g.closePath(); g.fill();
    // direksiyon
    g.strokeStyle = 'rgba(255,255,255,0.10)'; g.lineWidth = 6;
    g.beginPath(); g.ellipse(225, 262, 34, 12, 0, 0, TAU); g.stroke();
    // koltuklar
    const seat = (x, y, w, h) => {
      const sg = g.createLinearGradient(x, y, x, y + h);
      sg.addColorStop(0, '#1c1f29'); sg.addColorStop(1, '#14161e');
      g.fillStyle = sg; rr(g, x, y, w, h, 24); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = 1.5; g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.03)'; rr(g, x + 10, y + h - 36, w - 20, 26, 12); g.fill();
    };
    seat(168, 282, 114, 118); seat(318, 282, 114, 118);
    seat(170, 452, 124, 108); seat(306, 452, 124, 108);
    // orta konsol
    g.fillStyle = '#10121a'; rr(g, 288, 250, 24, 156, 10); g.fill();
    // arka cam
    g.fillStyle = 'rgba(120,150,200,0.05)';
    g.beginPath(); g.moveTo(165, 576); g.quadraticCurveTo(300, 606, 435, 576); g.lineTo(430, 568); g.quadraticCurveTo(300, 592, 170, 568); g.closePath(); g.fill();
    // aynalar
    g.fillStyle = '#151821';
    rr(g, 96, 216, 26, 16, 6); g.fill(); rr(g, 478, 216, 26, 16, 6); g.fill();
    this.bg = c;
  }

  zoneFactor(strip) {
    const { bri, partition, power } = this.state;
    if (!power) return 0;
    const lv = (v) => Math.max(0.03, Math.min(1, (Number(v) || 0) / 100));
    if (strip === 'module') return lv(bri.z2);
    if (partition === 1 && strip.kind === 'dash') return lv(bri.all);
    return lv(bri.z1);
  }

  frame(ts) {
    if (!this.visible || document.hidden) return;
    if (ts - this.last < 33) return;
    this.last = ts;
    const ctx = this.ctx;
    if (!this.bg) this.drawBackground();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.bg, 0, 0);
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);

    const st = this.state;
    const t = (ts - this.t0) / 1000;
    const sp = 0.45 + (Number(st.symSpeed) || 3) * 0.3;
    const c1 = hexToRgb(st.colors.z1 || '#36c5ff');
    const c2 = hexToRgb(st.colors.z2 || st.colors.z1 || '#8a5cff');
    const colorMode = st.lightMode === 'color';
    if (this.lookKey !== `${st.tint}|${st.palette}`) {
      this.lookKey = `${st.tint}|${st.palette}`;
      this.look = { tint: st.tint ? hexToRgb(st.tint) : null, palette: st.palette ? st.palette.map(hexToRgb) : null };
    }

    ctx.globalCompositeOperation = 'lighter';
    let firstStripColor = c1;
    for (const strip of this.strips) {
      const zf = this.zoneFactor(strip);
      // akış yönü: flowMask verilirse her şerit kendi bitine göre (kapılar; torpido yarıları o yanın ön kapısını izler),
      // yoksa eski düzen (symDir = hepsi ters, mirror = sağ taraf ters)
      const rev = st.flowMask != null
        ? (st.flowMask >> (STRIP_BIT[strip.id] ?? 0)) & 1
        : (st.symDir ? 1 : 0) ^ (st.mirror && strip.side > 0 ? 1 : 0);
      const cols = strip.pts.map((p) => {
        const s = rev ? 1 - p.s : p.s;
        const c = colorMode ? [...c1, 1] : symColor(st.symStyle, s, t, sp, c1, strip.side, this.look);
        return [c[0], c[1], c[2], Math.max(0, Math.min(1, c[3])) * zf];
      });
      if (strip.id === 'dashR') firstStripColor = cols[0];
      // yumuşak hale
      for (let i = 0; i < strip.pts.length; i++) {
        const p = strip.pts[i], c = cols[i];
        if (c[3] < 0.02) continue;
        const r = 30;
        const gr = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
        gr.addColorStop(0, `rgba(${c[0]},${c[1]},${c[2]},${0.42 * c[3]})`);
        gr.addColorStop(1, `rgba(${c[0]},${c[1]},${c[2]},0)`);
        ctx.fillStyle = gr;
        ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
      }
      // şerit çekirdeği
      ctx.lineCap = 'round';
      ctx.lineWidth = 4.5;
      for (let i = 0; i < strip.pts.length - 1; i++) {
        const a = strip.pts[i], b = strip.pts[i + 1], c = cols[i];
        const al = 0.18 + 0.82 * c[3];
        ctx.strokeStyle = `rgba(${Math.min(255, c[0] + 60)},${Math.min(255, c[1] + 60)},${Math.min(255, c[2] + 60)},${zf ? al : 0.06})`;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }

    // RGB modülleri (ayak altı, kapı kolları, konsol)
    const mf = this.zoneFactor('module');
    MODULES.forEach((m, idx) => {
      let c;
      if (colorMode) c = [...c2, 1];
      else if (st.rgbStyle === 'sync') c = [firstStripColor[0], firstStripColor[1], firstStripColor[2], 1];
      else c = rgbModule(st.rgbStyle, t, c2, idx);
      const a = Math.max(0, Math.min(1, c[3])) * mf * m.k;
      if (a < 0.02) return;
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.scale(1, m.ry / m.rx);
      const r = m.rx * 1.6;
      const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      gr.addColorStop(0, `rgba(${c[0]},${c[1]},${c[2]},${0.55 * a})`);
      gr.addColorStop(0.55, `rgba(${c[0]},${c[1]},${c[2]},${0.18 * a})`);
      gr.addColorStop(1, `rgba(${c[0]},${c[1]},${c[2]},0)`);
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
      ctx.restore();
    });
    ctx.globalCompositeOperation = 'source-over';
  }
}
