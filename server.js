// SAS denetim hazırlığı — site + ortak kayıt (tek dosya, bağımlılık yok)
// Çalıştırma: node server.js      Ayarlar (ortam değişkeni): PORT, VERI (kayıt dosyası), KOD (isteğe bağlı ekip kodu)
const http = require('http'), fs = require('fs'), path = require('path');
const PORT = +process.env.PORT || 3000;
const VERI = process.env.VERI || path.join(__dirname, 'veri', 'kayit.json');
const KOD = process.env.KOD || '';
const SAYFA = path.join(__dirname, 'index.html');
const KEY = /^[^\s|]{2,12}\|\d{1,3}$/;

fs.mkdirSync(path.dirname(VERI), { recursive: true });
let c = {};
try { c = JSON.parse(fs.readFileSync(VERI, 'utf8')).c || {}; } catch (e) { if (e.code !== 'ENOENT') { console.error('Kayıt dosyası okunamadı:', e.message); process.exit(1); } }
function yaz() { // önce geçici dosyaya yaz, sonra yer değiştir: yarım kalan yazma kaydı bozmaz
  const g = VERI + '.tmp';
  fs.writeFileSync(g, JSON.stringify({ c }));
  fs.renameSync(g, VERI);
}
function json(res, d, s = 200) {
  res.writeHead(s, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(d));
}
function govde(req) {
  return new Promise((ok, hata) => {
    let b = '', n = 0;
    req.on('data', d => { n += d.length; if (n > 20000) { hata(new Error('buyuk')); req.destroy(); } else b += d; });
    req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch (e) { hata(e); } });
    req.on('error', hata);
  });
}

http.createServer(async (req, res) => {
  const p = (req.url || '/').split('?')[0].replace(/\/+$/, '') || '/';
  try {
    if (p.startsWith('/api/')) {
      if (KOD) {
        let k = '';
        try { k = decodeURIComponent(req.headers['x-kod'] || ''); } catch (e) {}
        if (k !== KOD) return json(res, { e: 'kod' }, 401);
      }
      if (req.method === 'GET' && p === '/api/state') return json(res, { c });
      if (req.method === 'POST' && (p === '/api/tick' || p === '/api/note')) {
        let b;
        try { b = await govde(req); } catch (e) { return json(res, { e: 'govde' }, 400); }
        const k = String((b && b.k) || '');
        if (!KEY.test(k)) return json(res, { e: 'anahtar' }, 400);
        if (p === '/api/tick') {
          // Bir madde yalnızca bir kez işaretlenir; ilk işaret kalır.
          if (!c[k]) { c[k] = { t: Date.now(), u: '', n: '' }; yaz(); }
        } else {
          if (!c[k]) return json(res, { e: 'yok' }, 404);
          c[k].n = String(b.n == null ? '' : b.n).slice(0, 2000); c[k].nt = Date.now(); yaz();
        }
        return json(res, { v: c[k] });
      }
      if (req.method === 'POST' && p === '/api/na') {
        // Kapsam dışı: hastanede uygulanmayan madde. Tamamlanmış maddeye dokunmaz; geri alınabilir.
        let b;
        try { b = await govde(req); } catch (e) { return json(res, { e: 'govde' }, 400); }
        const k = String((b && b.k) || '');
        if (!KEY.test(k) || k.startsWith('GENEL|')) return json(res, { e: 'anahtar' }, 400);
        if (b.on) { if (!c[k]) { c[k] = { t: Date.now(), u: '', n: '', x: 1 }; yaz(); } }
        else if (c[k] && c[k].x) { delete c[k]; yaz(); }
        return json(res, { v: c[k] || null });
      }
      return json(res, { e: 'bulunamadi' }, 404);
    }
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
      const h = fs.readFileSync(SAYFA);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(h);
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Bulunamadı');
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(res, { e: 'sunucu' }, 500); else res.end();
  }
}).listen(PORT, '127.0.0.1', () => console.log('SAS hazırlık çalışıyor: http://127.0.0.1:' + PORT));
