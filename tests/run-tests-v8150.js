/* v8.16.0 testleri: haber alanı — sunucu tarafı news/latest.json (alaka puanlı, kategori etiketli, 48 sa), site önce onu okur (yoksa eski akış),
 * kategori çipleri, izleme listesi eşleşmesi, en yeni önce (portföyüm önde), çalışan kaynaklar; dokunulmayanlar ve sürüm. */
'use strict';
var fs = require('fs'), path = require('path');
module.exports.run = function () {
  var IB = require('../js/inbox.js'), N = require('../js/news.js');
  var ROOT = path.join(__dirname, '..'), tests = [];
  function test(name, fn) { tests.push({ name: name, fn: fn }); }
  function ok(c, msg) { if (!c) throw new Error(msg || 'koşul sağlanmadı'); }
  function eq(a, b, msg) { var X = JSON.stringify(a), Y = JSON.stringify(b); if (X !== Y) throw new Error((msg || '') + ' beklenen ' + Y + ', gelen ' + X); }
  function rd(f) { return fs.readFileSync(path.join(ROOT, f), 'utf8'); }
  test('Sunucu: fetch_market_data.py yeni kaynakları çeker, Atom/ISO tarihleri okur ve her çalışmada news/latest.json üretir (market-news.yml ≈20 dk)', function () {
    var py = rd('tools/fetch_market_data.py'), wf = rd('.github/workflows/market-news.yml');
    ['AA Ekonomi', 'Sözcü Ekonomi', 'CNN Türk Ekonomi', 'Investing.com TR', 'Yahoo Finance', 'CNBC Finans', 'Coindesk', 'Cointelegraph', 'Oilprice', 'Fed — basın'].forEach(function (n) { ok(py.indexOf("('" + n + "'") >= 0, n + ' kaynağı'); });
    ok(/def parse_dt/.test(py) && /'entry'/.test(py) && /email\.utils/.test(py), 'Atom ve RFC822/ISO tarih');
    ok(/news_relevance/.test(py) && /news\/latest\.json/.test(py) && /build_latest\(allit, syms_by_url, NOW\)/.test(py), 'latest.json üretimi');
    ok(/cron: '7,27,47 \* \* \* \*'/.test(wf) && /MODE: news/.test(wf), 'haber işi 7/24 her ~20 dk');
  });
  test('Site: news/latest.json önce okunur (isteğe bağlı dosya; yoksa eski akış), kategori çipleri, izleme listesi, en yeni önce + portföyüm önde, son güncelleme', function () {
    var hd = rd('js/hubdata.js'), ui = rd('js/hub-ui.js'), css = rd('css/style.css');
    ok(/latest: 'news\/latest\.json'/.test(hd) && /OPTIONAL = \{[^}]*latest/.test(hd), 'latest isteğe bağlı');
    ok(/function newsSource\(d\)/.test(ui) && /latest: true/.test(ui) && /latest: false/.test(ui), 'kaynak seçimi ve geri dönüş');
    ok(/data-hubf="cat"/.test(ui) && /CATS = \[\['bist', 'BIST'\], \['abd', 'ABD'\], \['makro', 'Makro\/TR'\], \['fed', 'Fed\/Küresel'\], \['emtia', 'Altın\/Emtia'\], \['kripto', 'Kripto'\]\]/.test(ui), 'kategori çipleri');
    ok(/watchList\(\)/.test(ui) && /İzleme listende/.test(ui) && /it\.mine = true/.test(ui), 'izleme listesi eşleşmesi');
    ok(/sort: 'fresh'/.test(ui) && /f\.sort === 'fresh' && !!a\.mine !== !!b\.mine/.test(ui), 'en yeni önce, portföyüm önde');
    ok(/imp: 'auto'/.test(ui) && /ui\.src && ui\.src\.latest \? 'all' : 'medium'/.test(ui), 'sunucu süzdüyse düşük önem gizlenmez; eski akışta gizli');
    ok(/\.hub-chips/.test(css), 'çip stili');
  });
  test('İstemci: latest.json öğeleri (c, sy alanları) N.process/dedupe sonrası korunur; tekrarlar birleşir; portföy eşleşmesi çalışır', function () {
    var now = Date.parse('2026-12-02T09:00:00Z');
    var items = [{ t: 'TCMB faiz kararını açıkladı', u: 'https://a/1', s: 'Dünya', a: '2026-12-02T08:00:00Z', r: 'tr', c: ['makro'], sc: 9 },
      { t: 'TCMB faiz kararını açıkladı', u: 'https://b/1', s: 'Ekonomim', a: '2026-12-02T08:05:00Z', r: 'tr', c: ['makro'], sc: 9 },
      { t: 'THY hisseleri yükseldi', u: 'https://a/2', s: 'Borsa Gündem', a: '2026-12-02T07:00:00Z', r: 'tr', c: ['bist'], sy: ['THYAO'] }];
    var out = N.process(items, [{ key: 'bist:THYAO', name: 'THYAO', sym: 'THYAO', value: 1000 }], now);
    eq(out.length, 2, 'tekrar birleşti'); var thy = out.filter(function (x) { return /THY/.test(x.t); })[0], tc = out.filter(function (x) { return /TCMB/.test(x.t); })[0];
    eq(thy.c, ['bist']); eq(tc.c, ['makro']); ok(tc.srcs.length === 2, 'iki kaynak'); ok(thy.mine === true, 'portföyde THYAO');
  });
  test('Kaynak sağlığı ve dokunulmayanlar: python testi var; migrate/bgwatch/portföy iş akışı değişmedi; sürüm 8.16.0', function () {
    ok(fs.existsSync(path.join(ROOT, 'tests/test_news_relevance.py')), 'python alaka testi');
    var idx = rd('index.html'), sw = rd('sw.js');
    eq(IB.APP_VERSION, '8.16.0'); ok(/VERSION = '8\.16\.0'/.test(sw)); ok((idx.match(/\?v=8\.16\.0/g) || []).length >= 62 && idx.indexOf('?v=8.14') < 0);
    var cp = require('child_process'), d = cp.execSync('git diff 9e176d03 -- js/migrate.js js/bgwatch.js js/bgwatch-ui.js .github/workflows/market-portfolio.yml', { cwd: ROOT }).toString(); eq(d, '');
  });
  return Promise.all(tests.map(function (t) { return Promise.resolve().then(t.fn).then(function () { return { name: t.name, ok: true }; }, function (e) { return { name: t.name, ok: false, err: e.message }; }); }));
};
if (require.main === module) module.exports.run().then(function (r) { var p = r.filter(function (x) { return x.ok; }).length; r.forEach(function (x) { console.log((x.ok ? '✓ ' : '✗ ') + x.name + (x.ok ? '' : '  → ' + x.err)); }); console.log(p + '/' + r.length); process.exit(p === r.length ? 0 : 1); });
