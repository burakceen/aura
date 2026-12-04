// Yerel test sunucusu: node serve.js  ->  http://localhost:5173
// Geçici tünel adresleri yavaş olabildiği için metin dosyaları sıkıştırılarak (gzip) gönderilir;
// telefon aynı dosyayı yeniden isterse ve dosya değişmediyse yalnızca "değişmedi" (304) yanıtı gider.
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 5173;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
const ZIP = new Set(['.html', '.js', '.css', '.svg', '.webmanifest', '.json']);

// Gelen istekleri kısaca yazar (ör. çevrimdışı kopyanın telefona inip inmediğini görmek için:
// kopya inerken dosyalar "empty" hedefiyle istenir). Kapatmak için: AURA_LOG=0 node serve.js
const LOG = process.env.AURA_LOG !== '0';
const shortUA = (ua = '') => (/iPhone|iPad/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : 'diğer') + (/Bluefy/i.test(ua) ? '/Bluefy' : '');

http.createServer((req, res) => {
  if (LOG) res.on('finish', () => console.log(`${new Date().toTimeString().slice(0, 8)} ${res.statusCode} ${req.method} ${req.url} [${shortUA(req.headers['user-agent'])}] ${req.headers['sec-fetch-dest'] || '-'}/${req.headers['sec-fetch-mode'] || '-'}`));
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = path.normalize(path.join(ROOT, url));
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  if (url.endsWith('/')) file = path.join(file, 'index.html');
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('Bulunamadı'); return; }
    const ext = path.extname(file);
    const etag = `W/"${crypto.createHash('sha1').update(data).digest('base64url').slice(0, 16)}"`;
    const headers = { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache', ETag: etag, Vary: 'Accept-Encoding' };
    if ((req.headers['if-none-match'] || '').includes(etag)) { res.writeHead(304, headers); res.end(); return; }
    let body = data;
    if (ZIP.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      body = zlib.gzipSync(data, { level: 9 });
      headers['Content-Encoding'] = 'gzip';
    }
    headers['Content-Length'] = body.length;
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  });
}).listen(PORT, () => console.log(`Aura Ambiyans: http://localhost:${PORT}`));
