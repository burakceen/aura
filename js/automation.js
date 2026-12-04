// Zaman / güneş tabanlı otomasyon: hangi kuralın şu an geçerli olduğunu hesaplar.

export const CITIES = [
  ['İstanbul', 41.01, 28.98], ['Ankara', 39.93, 32.86], ['İzmir', 38.42, 27.14], ['Bursa', 40.19, 29.06],
  ['Antalya', 36.9, 30.7], ['Adana', 37.0, 35.32], ['Konya', 37.87, 32.48], ['Gaziantep', 37.07, 37.38],
  ['Manisa', 38.61, 27.43], ['Akhisar', 38.92, 27.84], ['Kocaeli', 40.77, 29.94], ['Sakarya', 40.69, 30.44],
  ['Tekirdağ', 40.98, 27.51], ['Edirne', 41.68, 26.56], ['Çanakkale', 40.15, 26.41], ['Balıkesir', 39.65, 27.88],
  ['Aydın', 37.85, 27.85], ['Muğla', 37.22, 28.36], ['Denizli', 37.78, 29.09], ['Eskişehir', 39.78, 30.52],
  ['Kayseri', 38.73, 35.48], ['Mersin', 36.8, 34.63], ['Hatay', 36.2, 36.16], ['Kahramanmaraş', 37.58, 36.94],
  ['Malatya', 38.35, 38.31], ['Şanlıurfa', 37.16, 38.79], ['Diyarbakır', 37.91, 40.24], ['Van', 38.5, 43.38],
  ['Erzurum', 39.9, 41.27], ['Trabzon', 41.0, 39.72], ['Samsun', 41.29, 36.33], ['Sivas', 39.75, 37.02],
];

export const DEFAULT_AUTOMATION = {
  enabled: true,
  applyOnConnect: true,
  smooth: true,
  location: { mode: 'city', label: 'İstanbul', lat: 41.01, lng: 28.98 },
  // brightness: yüzde (0-100)
  rules: [
    { id: 'r-day', name: 'Gündüz', enabled: true, trigger: { type: 'sunrise', offset: 0, at: '07:00' }, action: { brightness: 100, power: null, color: null, effect: null } },
    { id: 'r-eve', name: 'Akşam', enabled: true, trigger: { type: 'sunset', offset: 0, at: '18:00' }, action: { brightness: 55, power: null, color: null, effect: null } },
    { id: 'r-night', name: 'Gece', enabled: true, trigger: { type: 'time', offset: 0, at: '23:00' }, action: { brightness: 20, power: null, color: null, effect: null } },
  ],
};

const RAD = Math.PI / 180;

// NOAA / "Almanac for Computers" gün doğumu-batımı algoritması (±1-2 dk doğruluk)
function sunEvent(date, lat, lng, rising) {
  const start = new Date(date.getFullYear(), 0, 0);
  const N = Math.floor((new Date(date.getFullYear(), date.getMonth(), date.getDate()) - start) / 86400000);
  const lngHour = lng / 15;
  const t = N + ((rising ? 6 : 18) - lngHour) / 24;
  const M = 0.9856 * t - 3.289;
  let L = M + 1.916 * Math.sin(M * RAD) + 0.02 * Math.sin(2 * M * RAD) + 282.634;
  L = ((L % 360) + 360) % 360;
  let RA = Math.atan(0.91764 * Math.tan(L * RAD)) / RAD;
  RA = ((RA % 360) + 360) % 360;
  RA += Math.floor(L / 90) * 90 - Math.floor(RA / 90) * 90;
  RA /= 15;
  const sinDec = 0.39782 * Math.sin(L * RAD);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosH = (Math.cos(90.833 * RAD) - sinDec * Math.sin(lat * RAD)) / (cosDec * Math.cos(lat * RAD));
  if (cosH > 1 || cosH < -1) return null;
  let H = rising ? 360 - Math.acos(cosH) / RAD : Math.acos(cosH) / RAD;
  H /= 15;
  const T = H + RA - 0.06571 * t - 6.622;
  let UT = (T - lngHour) % 24;
  if (UT < 0) UT += 24;
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCMinutes(Math.round(UT * 60));
  // Yerel tarih kayarsa düzelt
  const local = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - local) / 86400000);
  if (diffDays) d.setDate(d.getDate() - diffDays);
  return d;
}

export function sunTimes(date, lat, lng) {
  return { sunrise: sunEvent(date, lat, lng, true), sunset: sunEvent(date, lat, lng, false) };
}

export function fmtTime(d) {
  if (!d) return '--:--';
  return d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
}

function atTime(date, hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), h || 0, m || 0, 0);
}

export function ruleTimeOn(rule, date, loc) {
  const tr = rule.trigger;
  if (tr.type === 'time') return atTime(date, tr.at);
  const st = sunTimes(date, loc.lat, loc.lng);
  const base = tr.type === 'sunrise' ? st.sunrise : st.sunset;
  if (!base) return atTime(date, tr.type === 'sunrise' ? '07:00' : '18:00');
  return new Date(base.getTime() + (Number(tr.offset) || 0) * 60000);
}

export function describeTrigger(rule, loc, date = new Date()) {
  const tr = rule.trigger;
  if (tr.type === 'time') return tr.at;
  const name = tr.type === 'sunrise' ? 'Gün doğumu' : 'Gün batımı';
  const off = Number(tr.offset) || 0;
  const offTxt = off ? ` ${off > 0 ? '+' : '−'}${Math.abs(off)} dk` : '';
  return `${name}${offTxt} · ${fmtTime(ruleTimeOn(rule, date, loc))}`;
}

// Şu an geçerli kural ve bir sonraki değişim
export function schedule(auto, now = new Date()) {
  const rules = auto.rules.filter((r) => r.enabled);
  if (!rules.length) return { active: null, next: null, today: [] };
  const loc = auto.location;
  const day = (offset) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  const occ = [];
  for (const off of [-1, 0, 1]) for (const r of rules) occ.push({ rule: r, at: ruleTimeOn(r, day(off), loc) });
  occ.sort((a, b) => a.at - b.at);
  let active = null, next = null;
  for (const o of occ) {
    if (o.at <= now) active = o;
    else { next = o; break; }
  }
  const today = rules.map((r) => ({ rule: r, at: ruleTimeOn(r, day(0), loc) })).sort((a, b) => a.at - b.at);
  return { active, next, today };
}
