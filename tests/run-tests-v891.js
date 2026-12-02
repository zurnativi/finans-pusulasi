/* v8.11.0 testleri (site denetimi): Türkçe sayı/yüzde biçimi, arka plan gecikme eşiği ve metni, bildirimde aynı olayın tek kayda toplanması,
 * bildirim zamanı (olayın kendi zamanı), yardım kutusu eşleşmeleri, duygu durumu metni, ABD hissesi haber grubu, paket yok işareti, sürüm. */
'use strict';
var fs = require('fs'), path = require('path');
module.exports.run = function () {
  var F = require('../js/freshness.js'), NT = require('../js/notify.js'), MO = require('../js/mood.js'), H = require('../js/help.js'), IB = require('../js/inbox.js'), PD = require('../js/personal.js'), N = require('../js/news.js');
  var ROOT = path.join(__dirname, '..'), tests = [];
  function test(name, fn) { tests.push({ name: name, fn: fn }); }
  function ok(c, msg) { if (!c) throw new Error(msg || 'koşul sağlanmadı'); }
  function eq(a, b, msg) { var A = JSON.stringify(a), B = JSON.stringify(b); if (A !== B) throw new Error((msg || '') + ' beklenen ' + B + ', gelen ' + A); }
  function rd(f) { return fs.readFileSync(path.join(ROOT, f), 'utf8'); }
  var MIN = 60000, HR = 3600000, NOW = Date.parse('2026-12-01T17:20:00Z');
  function iso(ms) { return new Date(ms).toISOString(); }
  function allOk() { return { news: { generatedAt: iso(NOW - 10 * MIN), ok: true }, crypto: { generatedAt: iso(NOW - 30 * MIN), ok: true }, intraday: { generatedAt: iso(NOW - 3 * HR), ok: true }, daily: { generatedAt: iso(NOW - 2 * HR), ok: true } }; }

  test('Arka plan: başarılı ama GitHub\'ın geciktirdiği iş (6 sa) "gecikmeli", "durmuş" değil; uyarı şeridi çıkmaz', function () {
    var s = allOk(); s.news.generatedAt = iso(NOW - 6 * HR); var e = F.evaluate(s, NOW), n = e.jobs.filter(function (j) { return j.id === 'news'; })[0];
    eq(n.state, 'late'); eq(e.banner, null);
  });
  test('Arka plan: 20 sa yenilenmeyen iş "durmuş"; şerit kullanıcıya iş yaptırmaz (GitHub → Actions talimatı yok), fiyatların canlı yenilendiğini söyler', function () {
    var s = allOk(); s.news.generatedAt = iso(NOW - 20 * HR); var e = F.evaluate(s, NOW);
    eq(e.worst, 'stale'); ok(e.banner && /Haber/.test(e.banner.text)); ok(!/Actions sekmesi|kontrol et/.test(e.banner.text), 'manuel adım yok: ' + e.banner.text); ok(/kendiliğinden/.test(e.banner.text));
  });
  function nItem(t, src, ago) { return { t: t, a: iso(NOW - ago), imp: { level: 'critical', topics: ['equity_tr'], notes: ['kural'], rank: 9 }, exp: { direct: false }, mine: true, matches: [], srcs: [{ s: src, u: 'https://' + src + '/x', a: iso(NOW - ago) }] }; }
  function ctx(news) { return { now: NOW, settings: NT.cleanSettings(null), hold: [], nw: [], isExample: false, nwIsSynthetic: false, risk: [], emergency: null, health: null, moves: [], fired: [], stale: [], news: news, events: [], hub: {}, server: [], meta: { halal: {}, health: null, expect: {} } }; }
  test('Bildirim: aynı olayın üç farklı başlığı (devre kesici) tek bildirim olur, ek kaynaklar ve "+2 benzer başlık" eklenir; farklı olay ayrı kalır', function () {
    var r = NT.evaluate(ctx([nItem('Borsa İstanbul’da yukarı yönlü devre kesici dönemi başlıyor', 'A', HR), nItem("Borsa İstanbul'da yukarı yönlü devre kesici eşiği yüzde 5 oldu", 'B', HR), nItem('Borsa İstanbul’da yukarı yönlü devre kesici geri döndü', 'C', 2 * HR), nItem('Merkez Bankası politika faizini 250 baz puan indirdi', 'D', HR)]));
    var ns = r.cands.filter(function (c) { return c.cat === 'news'; });
    eq(ns.length, 2, 'iki bildirim: ' + JSON.stringify(ns.map(function (c) { return c.title; })));
    var dk = ns.filter(function (c) { return /devre kesici/.test(c.title); })[0]; ok(/\+2 benzer başlık/.test(dk.body), dk.body); eq(dk.sources.map(function (s) { return s.label; }), ['A', 'B', 'C']);
  });
  test('Bildirim: gösterilen zaman olayın kendi zamanıdır (lastAt her açılışta yenilenir, "1 dk önce" yanıltıcıydı)', function () {
    var ui = rd('js/hub-ui.js'); ok(/function evAt\(it\) \{ return it\.at \|\| it\.firstAt \|\| it\.lastAt; \}/.test(ui)); ok(ui.indexOf('rel(it.lastAt, now)') < 0, 'lastAt ile göreli zaman kalmadı');
    var log = NT.cleanLog(null), c = { id: 'news:x', cat: 'news', sev: 'high', title: 'T', body: 'b', at: NOW - 5 * HR }; NT.merge(log, [c], NOW); NT.merge(log, [Object.assign({}, c)], NOW + 10 * MIN);
    eq(log.items[0].at, NOW - 5 * HR, 'olay zamanı korunur'); eq(log.items[0].lastAt, NOW + 10 * MIN);
  });
  test('Yardım: "Dikkat: N önemli bildirim" ve "Duygu durumu" kendi yardımına eşlenir (önceden piyasa nabzı / haber yardımı çıkıyordu)', function () {
    eq(H.find('Dikkat: 7 önemli bildirim', 'ozet', ''), 'ozet-alerts'); eq(H.find('Duygu durumu — verine göre çıkarım, hissin esastır', 'ozet', ''), 'mood');
    ok(/okumadığın kritik/.test(H.html(H.entries['ozet-alerts']))); ok(/kontrol listesi/i.test(H.html(H.entries.mood)));
    eq(H.find('Piyasa nabzı ve politika faizleri', 'haberler', 'takvim'), 'hb-pulse'); eq(H.find('Haberler (81 sonuç)', 'haberler', ''), 'hb-news');
  });
  test('Duygu durumu: plan sapması "35 puan" (yüzde puan; "%35 puan" yazılmaz)', function () {
    var src = rd('js/mood.js'); ok(src.indexOf("en büyük sapma %'") < 0); ok(/en büyük sapma ' \+ \(planGapBp \/ 100\)\.toFixed\(0\) \+ ' puan\./.test(src));
  });
  test('Analiz metinleri Türkçe sayı biçiminde: RSI 65,1 · +%3,6 · −%1,5 (nokta ondalık ve "3.6%" yok)', function () {
    var AN = require('../js/analysis.js'), MD = require('../js/mdata.js'), b = [], d0 = Date.parse('2025-01-01T00:00:00Z');
    for (var i = 0; i < 300; i++) { var c = 100 + i * 0.3 + Math.sin(i / 5) * 4; b.push({ d: new Date(d0 + i * 86400000).toISOString().slice(0, 10), o: c, h: c * 1.01, l: c * 0.99, c: c, v: 1000 + (i % 7) * 50 }); }
    var ser = { key: 'test:X', kind: 'stock', name: 'Test', currency: 'TRY', bars: b, checks: MD.checkBars(b, 'stock', { today: b[b.length - 1].d }) };
    var r = AN.analyze(ser, { halal: { status: 'uygun' } }), txt = JSON.stringify(r.sub || r);
    ok(/RSI \d+,\d|RSI \d+[^,.\d]/.test(txt), 'RSI metni Türkçe: ' + (txt.match(/RSI [^"]{0,12}/) || [''])[0]);
    ok(!/\d\.\d+%|%-?\d+\.\d|RSI \d+\.\d/.test(txt), 'İngilizce ondalık kalmadı: ' + (txt.match(/[^"]{0,30}(\d\.\d+%|RSI \d+\.\d)[^"]{0,10}/) || [''])[0]);
    ok(/Son 20 [^"]{0,12} [+−]%\d/.test(txt), 'işaretli yüzde biçimi: ' + (txt.match(/Son 20[^"]{0,30}/) || [''])[0]);
    var src = rd('js/analysis.js'); ok(/function r1\(x\) \{ var v = Math\.round\(x \* 10\) \/ 10; return \(v < 0 \? '−' : ''\) \+ String\(Math\.abs\(v\)\)\.replace\('\.', ','\); \}/.test(src)); ok(src.indexOf("+ '% değişim'") < 0);
    ok(rd('js/analysis-ui.js').indexOf("'▲ +%' : '▼ −%'") > 0, 'varlık başlığında +%2,12 biçimi'); ok(rd('js/hub-ui.js').indexOf("(x >= 0 ? '+%' : '−%')") > 0, 'haber/rapor yüzdeleri');
  });
  test('Varlık sayfası haber kartı: ABD hissesi (AAPL, kind stock, USD) "ABD" grubunda, BIST grubunda değil', function () {
    var ui = rd('js/hub-ui.js'); ok(/A\.kind === 'stock' && usd \? 'us_equity'/.test(ui)); ok(/ABD hisseleri ve yabancı helal ETF/.test(N.GROUPS.us_equity.label));
  });
  test('Gösterge (gauge) telefonda görünür: .hg genişliği %100 (önceden 0 px, boş alan kalıyordu)', function () {
    ok(/\.hrow\{grid-template-columns:1fr\}\.hg\{width:100%;max-width:240px;margin:0 auto\}/.test(rd('css/style.css')));
  });
  test('Grafik: eksi değer yoksa Y ekseni 0\'ın altına inmez; eğri yumuşatma taşmaz (smoothMonotone)', function () {
    var ch = rd('js/charts.js'); ok(/nonNeg = vMin >= 0 \|\| \(vMax > 0 && -vMin < \(vMax - vMin\) \* 0\.03\)/.test(ch) && /min: nonNeg \? function \(v\) \{ return Math\.max\(0, v\.min\); \}/.test(ch) && /smoothMonotone: 'x'/.test(ch));
  });
  test('Gelecek tahmini: kısa geçmiş veya enflasyonun çok üstü getiride gerçekçilik uyarısı ve geçmişten uzun vadelerde * işareti', function () {
    var ui = rd('js/perf-ui.js'); ok(/Gerçekçilik uyarısı/.test(ui) && /hm < 24 \|\| hot/.test(ui) && /cg - infl > 0\.15/.test(ui) && /Temkinli varsayıma geç/.test(ui)); ok(/x\.z\[0\] > R\.rp\.length \/ 21/.test(ui));
  });
  test('Toplam K/Z alt yazısı ne ile oranlandığını açıkça söyler ("Toplam alım tutarına göre")', function () {
    var ui = rd('js/portfolio-ui.js'); ok(/'Toplam alım tutarına \(' \+ tl\(sm\.boughtTL\) \+ '\) göre '/.test(ui)); ok(ui.indexOf("'Yatırılana göre ' + sbp1") < 0);
  });
  test('Hedefe uygula: Şer\'i listedeki ABD hisseleri de eklenir (usstock), atlanan varlık nedeni doğru yazılır', function () {
    var ui = rd('js/analysis-ui.js'); ok(/usstock: 'other'/.test(ui) && /p\.cls === 'etf' \|\| p\.cls === 'usstock' \? 'td:'/.test(ui)); ok(ui.indexOf('(döviz/kripto/helal olmayan)') < 0);
  });
  test('Kişisel paket yok işareti: data/kisisel-veri.enc.json geçerli paket sayılmaz → kurulum penceresi çıkmaz, 404 konsol hatası da olmaz', function () {
    var env = JSON.parse(rd('data/kisisel-veri.enc.json')); eq(env.none, true); ok(!PD.validEnvelope(env)); eq(PD.decide({ isExample: true }, env, null, null), 'none'); eq(PD.decide(null, env, null, null), 'none');
  });
  test('Mobil tablolar: uzun kaynak adresleri satırı taşırmadan kırılır', function () {
    var css = rd('css/style.css'); ok(/table\.stack td\{[^}]*overflow-wrap:break-word/.test(css) && /table\.stack td>\*\{[^}]*overflow-wrap:break-word/.test(css) && /table\.stack td \.hint/.test(css));
  });
  test('Kişisel paket: çevrimdışıyken istek atılmaz (konsolda ERR_FAILED yok)', function () {
    var src = rd('js/personal.js'); ok(/navigator\.onLine === false\) return Promise\.resolve\(null\)/.test(src));
  });
  test('Sürüm 8.14.0 her yerde; migrate.js ve arka plan izleme dosyaları bu sürümde değişmedi', function () {
    var idx = rd('index.html'), sw = rd('sw.js'); eq(IB.APP_VERSION, '8.14.0'); ok(/VERSION = '8\.14\.0'/.test(sw)); ok(idx.indexOf('?v=8.9.0') < 0 && (idx.match(/\?v=8\.14\.0/g) || []).length >= 50);
    ok(/sifirdan-midas-v2-2026-11-25/.test(rd('js/migrate.js')));
  });
  return Promise.resolve(tests.map(function (t) { try { t.fn(); return { name: t.name, ok: true }; } catch (e) { return { name: t.name, ok: false, err: e.message }; } }));
};
if (require.main === module) module.exports.run().then(function (r) { var p = r.filter(function (x) { return x.ok; }).length; r.forEach(function (x) { console.log((x.ok ? '✓ ' : '✗ ') + x.name + (x.ok ? '' : '  → ' + x.err)); }); console.log(p + '/' + r.length); process.exit(p === r.length ? 0 : 1); });
