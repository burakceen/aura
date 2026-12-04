// Müziğe göre efektler: telefonun mikrofonu arabadaki müziği dinler, ışıklar müziğe uyar.
//
//   MusicInput  (tarayıcı) mikrofonu açar, saniyede 25 kez bas / orta ses / genel ses düzeyini ölçer.
//               Ses kaydedilmez, hiçbir yere gönderilmez; yalnızca bu üç sayı kullanılır.
//   MusicBrain  (saf, test edilebilir) bu sayılardan vuruşu, temposu ve şarkının coşkulu / sakin bölümlerini
//               bulur; her an için { m, p, s, dir, k: [k1, k2] } verir (js/fx.js'teki Aura efektleriyle aynı biçim).
//
// Güvenlik kuralları (testlerle denetlenir; müzik ne olursa olsun geçerli):
//   - vuruşlar en az 0,34 sn arayla sayılır → ışık hiçbir saniyede 3 kereden fazla parlamaz,
//   - efekt / renk / hız en sık 1,2 sn'de bir, akış yönü en sık 4 sn'de bir değişir (kutu yönü belleğine yazar),
//   - Flaş efekti ve kutunun kendi müzik modları kullanılmaz,
//   - "Yolda Müzik" hiç yanıp sönmez (parlaklık yavaşça değişir); diğerleri vuruşla parlar: park halindeyken.

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const clampS = (s) => Math.max(1, Math.min(10, Math.round(s)));

export const BEAT_GAP = 0.34; // sn: iki vuruş arası en az (saniyede en çok ~2,9 parlama)
export const MODE_GAP = 1.2; // sn: efekt / renk / hız değişimleri arası en az
export const DIR_GAP = 4; // sn: akış yönü değişimleri arası en az
const SILENCE_RMS = 0.004; // bunun altı sessizlik (yaklaşık -48 dBFS)

// Kuyruklu yıldız renkleri: 1 kırmızı 2 sarı 3 yeşil 4 camgöbeği 5 mavi 6 mor 7 beyaz
export const MUSIC_FX = {
  pulse: {
    name: 'Ritim Nabzı', park: true, tile: 'beat', palette: ['#2a0030', '#ff2bd6', '#ffe600', '#00d9ff'],
    desc: 'Işık her vuruşta parlar. Müzik coştukça akış hızlanır; her 16 vuruşta renk, nakaratta yön değişir.',
  },
  bass: {
    name: 'Bas Dalgası', park: true, tile: 'split', palette: ['#001a66', '#0066ff', '#00e5ff', '#7a5cff'],
    desc: 'Bir bölge baslarla, öbür bölge vokal ve melodiyle atar; dalgalar ortadan öne ve arkaya ayrılır.',
  },
  party: {
    name: 'Parti', park: true, tile: 'spin', palette: ['#ff004c', '#ffe600', '#00ff9d', '#00b3ff', '#a000ff'],
    desc: 'Derin vuruşlar; şarkının her coşkulu bölümünde efekt değişir, yön her 8 vuruşta döner.',
  },
  drive: {
    name: 'Yolda Müzik', park: false, tile: 'tide', palette: ['#0b1030', '#3d5cff', '#00d9ff', '#7a5cff'],
    desc: 'Yanıp sönmez: müzik hızlanınca akış hızlanır, sakinleşince yavaşlar; bölüm değiştikçe renk ve yön değişir. Sürüşte kullanılabilir.',
  },
};
export const MUSIC_ORDER = ['pulse', 'bass', 'party', 'drive'];

const COMET = [1, 2, 3, 4, 5, 6, 7];
const PARTY_MODES = [[12, 0], [13, 7], [8, 0], [14, 0], [53, 0], [13, 4], [10, 0], [51, 7]];
const PARTY_DIRS = ['fwd', 'mirror', 'rev', 'mirror2', 'cross', 'front', 'cross2', 'rear'];
const BASS_MODES = [[10, 0], [16, 0], [12, 0]];
const BASS_DIRS = ['mirror', 'front', 'mirror2', 'rear'];
const DRIVE_MODES = [[51, 7], [12, 0], [51, 6], [10, 0], [51, 2], [16, 0]];

export class MusicBrain {
  constructor(style) {
    if (!MUSIC_FX[style]) throw new Error('Bilinmeyen müzik efekti: ' + style);
    this.style = style;
    this.t = null;
    this.max = { bass: 1e-6, mid: 1e-6, rms: 1e-6 };
    this.avg = { bass: 0, mid: 0 };
    this.prev = { bass: 0, mid: 0 };
    this.lastBeat = -99; this.lastOnset = -99; this.parity = 0; this.beatAmp = 0; this.beats = 0;
    this.lastMid = -99; this.midAmp = 0;
    this.intervals = []; this.bpm = 0;
    this.energy = 0; this.calmE = 0; this.shortRms = 0; this.longRms = 0; this.rel = 0;
    this.loudAt = -99; this.drops = 0; this.lastDrop = -99; this.dropArmed = true;
    this.level = 0.5; this.levelT = null; // yavaş değişen taban parlaklık
    this.out = null; this.modeT = -99; this.dirT = -99;
  }

  get silent() { return this.t == null || this.t - this.loudAt > 2; }

  // Bir ölçüm: bass / mid = o bandın ortalama genliği, rms = genel ses düzeyi (0-1). Yeni vuruş varsa true.
  feed({ bass = 0, mid = 0, rms = 0 }, t) {
    const dt = this.t == null ? 0.04 : Math.min(0.5, Math.max(0, t - this.t));
    this.t = t;
    const f = { bass: Math.max(0, +bass || 0), mid: Math.max(0, +mid || 0), rms: Math.max(0, +rms || 0) };
    // Uyarlanır ölçek: her bandın son saniyelerdeki en yüksek değeri (8 sn'de yarıya iner) → telefon ve ses seviyesi ne olursa olsun 0-1
    const dec = Math.pow(0.5, dt / 8);
    for (const k of ['bass', 'mid', 'rms']) this.max[k] = Math.max(f[k], this.max[k] * dec, 1e-6);
    const nb = f.bass / this.max.bass, nm = f.mid / this.max.mid, nr = f.rms / this.max.rms;
    const loud = f.rms > SILENCE_RMS && nr > 0.06;
    if (loud) this.loudAt = t;

    const ema = (tau) => 1 - Math.exp(-dt / tau);
    // Coşku: son 1,5 sn'nin ses düzeyi, son yarım dakikanın ortalamasına göre (1 = ortalama) + tempo
    this.shortRms += ((loud ? f.rms : 0) - this.shortRms) * ema(1.5);
    // uzun ortalama: ilk saniyelerde hızlı oturur, sonra yarım dakikaya yayılır
    if (loud) { this.loudTime = (this.loudTime || 0) + dt; this.longRms += (f.rms - this.longRms) * ema(Math.min(30, 2 + this.loudTime)); }
    this.rel = this.longRms ? this.shortRms / this.longRms : 0;
    const tempo = this.bpm ? clamp01((this.bpm - 70) / 100) : 0.3;
    this.energy = clamp01(0.65 * clamp01((this.rel - 0.4) / 1.2) + 0.35 * tempo);
    this.calmE += (this.energy - this.calmE) * ema(3);

    // Davul vuruşu: bas, kısa ortalamasının belirgin üstüne çıkıyor ve yükseliyorsa
    let beat = false;
    if (loud && nb > this.avg.bass * 1.3 + 0.08 && nb > this.prev.bass && t - this.lastOnset >= 0.2) {
      const gap = t - this.lastOnset;
      this.lastOnset = t;
      // atlanmış vuruşları (sessiz ölçüler) tempoya katma; üst üste çok atlanırsa tempo yanlış oturmuştur, yeniden ölç
      const skipped = this.bpm && gap > 1.6 * 60 / this.bpm;
      this.skips = skipped ? (this.skips || 0) + 1 : 0;
      if (this.skips >= 4) { this.intervals = []; this.skips = 0; }
      if (gap < 2 && !skipped) { this.intervals.push(gap); if (this.intervals.length > 8) this.intervals.shift(); }
      // tempo: en kısa ve en uzun aralıklar atılarak kalanların ortalaması
      const iv = [...this.intervals].sort((a, b) => a - b), cut = iv.length >> 2;
      const mid = iv.slice(cut, iv.length - cut);
      this.bpm = iv.length >= 3 ? Math.round(60 / (mid.reduce((a, b) => a + b, 0) / mid.length)) : 0;
      // Işık vuruşu: çok hızlı şarkılarda (165 BPM üstü) her iki vuruşta bir; her durumda en az BEAT_GAP arayla
      const half = this.bpm > 165;
      this.parity = half ? this.parity ^ 1 : 0;
      if (!(half && this.parity) && t - this.lastBeat >= BEAT_GAP) {
        this.lastBeat = t; this.beatAmp = clamp01(0.7 + (nb - this.avg.bass)); this.beats++;
        beat = true;
      }
    }
    // Vokal / melodi vurguları (Bas Dalgası'nın ikinci bölgesi)
    if (loud && nm > this.avg.mid * 1.25 + 0.08 && nm > this.prev.mid && t - this.lastMid >= BEAT_GAP) {
      this.lastMid = t; this.midAmp = clamp01(0.65 + (nm - this.avg.mid));
    }
    this.avg.bass += (nb - this.avg.bass) * ema(0.6);
    this.avg.mid += (nm - this.avg.mid) * ema(0.6);
    this.prev = { bass: nb, mid: nm };

    // Coşkulu bölüm (nakarat, "drop"): ses düzeyi yarım dakikalık ortalamanın belirgin üstüne çıktı
    if (this.rel < 1.1) this.dropArmed = true;
    if (loud && this.dropArmed && this.rel > 1.4 && t - this.lastDrop > 8) {
      this.lastDrop = t; this.drops++; this.dropArmed = false;
    }
    if (t - this.lastOnset > 4) { this.intervals = []; this.bpm = 0; }
    return beat;
  }

  // Vuruştan sonra hızla sönen parlama
  pulse(t, at, amp, decay) { return t >= at ? amp * Math.exp(-(t - at) / decay) : 0; }

  // Stilin istediği hâl (henüz kurallardan geçmemiş)
  want(t) {
    const e = clamp01(this.energy), quiet = this.silent;
    const sec16 = Math.floor(this.beats / 16), sec32 = Math.floor(this.beats / 32);
    const beatK = (amp, decay) => (quiet ? 0 : this.pulse(t, this.lastBeat, amp * this.beatAmp, decay));
    switch (this.style) {
      case 'pulse': {
        const base = quiet ? 0.5 : 0.35 + 0.2 * e;
        return { m: 13, p: COMET[(sec16 + this.drops) % COMET.length], s: quiet ? 3 : 3 + e * 6,
          dir: (sec16 + this.drops) % 2 ? 'rev' : 'fwd', k: [Math.max(base, beatK(1, 0.2)), Math.max(base, beatK(1, 0.2))] };
      }
      case 'bass': {
        const base = quiet ? 0.5 : 0.3 + 0.15 * e;
        const mid = quiet ? 0 : this.pulse(t, this.lastMid, this.midAmp * 0.95, 0.18);
        const [m, p] = BASS_MODES[(this.drops + sec32) % BASS_MODES.length];
        return { m, p, s: quiet ? 2 : 2 + e * 6, dir: BASS_DIRS[(this.drops + sec16) % BASS_DIRS.length],
          k: [Math.max(base, beatK(1, 0.25)), Math.max(base, mid)] };
      }
      case 'party': {
        const base = quiet ? 0.5 : 0.15 + 0.1 * e;
        const [m, p] = PARTY_MODES[(this.drops + sec32) % PARTY_MODES.length];
        const k = Math.max(base, beatK(1, 0.16));
        return { m, p, s: quiet ? 3 : 5 + e * 5, dir: PARTY_DIRS[Math.floor(this.beats / 8) % PARTY_DIRS.length], k: [k, k] };
      }
      default: { // drive: vuruşla parlama yok, yalnızca yavaş değişim
        const [m, p] = DRIVE_MODES[(this.drops + Math.floor(this.beats / 64)) % DRIVE_MODES.length];
        const target = quiet ? 0.6 : 0.6 + 0.4 * clamp01(this.calmE * 1.2);
        return { m, p, s: quiet ? 2 : 1 + clamp01(this.calmE * 1.2) * 7, dir: (this.drops + sec32) % 2 ? 'rev' : 'fwd', k: [target, target], slow: true };
      }
    }
  }

  // t anında kutuya gidecek hâl: { m, p, s, dir, k, bpm, energy, silent, beat }
  state(t) {
    const w = this.want(t);
    const s = clampS(w.s);
    if (!this.out) {
      this.out = { m: w.m, p: w.p, s, dir: w.dir };
      this.modeT = this.dirT = t;
    } else {
      const o = this.out;
      // hız titremesin: 2 basamak fark ya da 4 sn'dir süren 1 basamak fark
      const speedMoved = Math.abs(s - o.s) >= 2 || (s !== o.s && t - this.modeT >= 4);
      const newMode = w.m !== o.m || w.p !== o.p;
      if ((newMode || speedMoved) && t - this.modeT >= MODE_GAP) {
        o.m = w.m; o.p = w.p; if (speedMoved || newMode) o.s = s; this.modeT = t;
      }
      if (w.dir !== o.dir && t - this.dirT >= DIR_GAP) { o.dir = w.dir; this.dirT = t; }
    }
    let k = w.k.map(clamp01);
    if (w.slow) {
      // Yolda Müzik: parlaklık saniyede en çok 0,15 değişir (yanıp sönme olmaz)
      const dt = this.levelT == null ? 0 : Math.max(0, t - this.levelT);
      this.levelT = t;
      const d = k[0] - this.level, lim = 0.15 * dt;
      this.level += Math.max(-lim, Math.min(lim, d));
      k = [this.level, this.level];
    }
    return {
      m: this.out.m, p: this.out.p, s: this.out.s, dir: this.out.dir, k,
      bpm: this.bpm, energy: clamp01(this.energy), silent: this.silent, beat: t - this.lastBeat < 0.15,
    };
  }
}

// ------------------------------------------------------------------ MİKROFON (tarayıcı)
export class MusicInput {
  static get supported() {
    return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof window !== 'undefined' && !!(window.AudioContext || window.webkitAudioContext);
  }
  static get audioSupported() { return typeof window !== 'undefined' && !!(window.AudioContext || window.webkitAudioContext); }

  constructor() { this.ctx = null; this.stream = null; this.timer = null; this.demoTimer = null; this.onFeatures = null; this.level = 0; }

  // Dokunuşun içinden çağrılmalı: iPhone ses motorunu ve mikrofon iznini ancak dokunuşla açar.
  // demo: mikrofon yerine 120 BPM'lik sessiz bir örnek ritim (kutusuz deneme için).
  async start({ demo = false } = {}) {
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    const resumed = this.ctx.resume ? this.ctx.resume().catch(() => {}) : null; // dokunuş anında
    let src;
    if (demo) src = this.demoSource();
    else {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false,
      });
      src = this.ctx.createMediaStreamSource(this.stream);
    }
    await resumed;
    if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {});
    this.an = this.ctx.createAnalyser();
    this.an.fftSize = 2048;
    this.an.smoothingTimeConstant = 0;
    // Sessiz çıkış: bazı tarayıcılar hoparlöre bağlı olmayan ses zincirini çalıştırmıyor; ses 0 olduğu için hiçbir şey duyulmaz
    const mute = this.ctx.createGain(); mute.gain.value = 0;
    src.connect(this.an); this.an.connect(mute); mute.connect(this.ctx.destination);
    this.freq = new Float32Array(this.an.frequencyBinCount);
    this.wave = new Float32Array(this.an.fftSize);
    this.timer = setInterval(() => this.sample(), 40);
  }

  sample() {
    if (!this.an) return;
    this.an.getFloatFrequencyData(this.freq);
    const binHz = this.ctx.sampleRate / this.an.fftSize;
    const band = (lo, hi) => {
      let sum = 0, n = 0;
      for (let i = Math.max(1, Math.floor(lo / binHz)); i <= Math.ceil(hi / binHz) && i < this.freq.length; i++, n++) {
        const db = this.freq[i];
        if (Number.isFinite(db)) sum += Math.pow(10, db / 20);
      }
      return n ? sum / n : 0;
    };
    let sq = 0;
    if (this.an.getFloatTimeDomainData) {
      this.an.getFloatTimeDomainData(this.wave);
      for (let i = 0; i < this.wave.length; i++) sq += this.wave[i] * this.wave[i];
    }
    const rms = Math.sqrt(sq / this.wave.length);
    this.level = rms;
    this.onFeatures?.({ bass: band(40, 150), mid: band(300, 2500), rms }, performance.now() / 1000);
  }

  // 120 BPM örnek şarkı: davul, trampet, sürekli bir akor; 16 vuruşta bir coşkulu / sakin bölüm, arada kısa ara
  demoSource() {
    const ctx = this.ctx, out = ctx.createGain();
    const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const pad = ctx.createOscillator(); pad.type = 'sawtooth'; pad.frequency.value = 220;
    const padG = ctx.createGain(); padG.gain.value = 0.04; pad.connect(padG); padG.connect(out); pad.start();
    const beat = 0.5, t0 = ctx.currentTime + 0.1;
    let next = 0;
    const kick = (at, vol) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(120, at); o.frequency.exponentialRampToValueAtTime(45, at + 0.12);
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.25);
      o.connect(g); g.connect(out); o.start(at); o.stop(at + 0.3);
    };
    const snare = (at, vol) => {
      const s = ctx.createBufferSource(); s.buffer = noise;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 0.8;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.15);
      s.connect(bp); bp.connect(g); g.connect(out); s.start(at, Math.random() * 0.5); s.stop(at + 0.2);
    };
    const schedule = () => {
      while (t0 + next * beat < ctx.currentTime + 0.4) {
        const at = t0 + next * beat, bar = Math.floor(next / 16) % 4;
        const vol = bar === 1 || bar === 3 ? 0.9 : 0.35; // coşkulu / sakin bölümler
        const rest = bar === 2 && next % 16 >= 12; // kısa ara
        if (!rest) { kick(at, vol); if (next % 2) snare(at, vol * 0.5); }
        padG.gain.setValueAtTime(rest ? 0.01 : 0.03 + 0.04 * vol, at);
        next++;
      }
    };
    schedule();
    this.demoTimer = setInterval(schedule, 100);
    return out;
  }

  stop() {
    clearInterval(this.timer); clearInterval(this.demoTimer);
    this.timer = this.demoTimer = null;
    this.onFeatures = null;
    this.stream?.getTracks().forEach((tr) => tr.stop()); // mikrofonu bırak (iPhone'daki turuncu nokta söner)
    this.stream = null;
    this.ctx?.close?.().catch(() => {});
    this.ctx = null; this.an = null;
  }
}

// Mikrofon hatasını kullanıcıya anlaşılır anlat
export function micError(e) {
  const n = e?.name || '';
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'Mikrofon izni verilmedi. Bluefy’da sayfayı yenileyip izin sorusuna “İzin Ver” de; olmazsa iPhone Ayarlar → Bluefy → Mikrofon’u aç.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'Telefonda kullanılabilir mikrofon bulunamadı.';
  if (n === 'NotReadableError' || n === 'AbortError') return 'Mikrofon şu an başka bir uygulamada (ör. telefon görüşmesi) kullanılıyor.';
  if (n === 'TypeError' || /getUserMedia|mediaDevices/i.test(e?.message || '')) return 'Bu tarayıcı mikrofonu açamıyor.';
  return 'Mikrofon açılamadı: ' + (e?.message || n || 'bilinmeyen hata');
}
