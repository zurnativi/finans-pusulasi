/* v8.14.0 testleri: oturumsuz mod yalnızca tanıtım/örnek veri; kişisel veri yalnızca girişten sonra; eski yerel veri gizli (şifreli) yedekte;
 * aynı içerik/farklı kayıt numarası için 'same-content' kararı; çıkışta cihazdan temizleme (eşitlenmemişse kaybolmadan); sızıntı yolları; sürüm. */
'use strict';
var fs = require('fs'), path = require('path');
module.exports.run = function () {
  var A = require('../js/account.js'), S = require('../js/sample.js'), IB = require('../js/inbox.js');
  var ROOT = path.join(__dirname, '..'), tests = [];
  function test(name, fn) { tests.push({ name: name, fn: fn }); }
  function ok(c, msg) { if (!c) throw new Error(msg || 'koşul sağlanmadı'); }
  function eq(a, b, msg) { var X = JSON.stringify(a), Y = JSON.stringify(b); if (X !== Y) throw new Error((msg || '') + ' beklenen ' + Y + ', gelen ' + X); }
  function rd(f) { return fs.readFileSync(path.join(ROOT, f), 'utf8'); }
  function mk(prefix) {
    var s = S.emptyState('2026-11'); s.isExample = false;
    s.assets = [{ id: prefix + 'a1', symbol: 'AAA', name: 'AAA', type: 'stock' }];
    s.trades = [{ id: prefix + 't1', assetId: prefix + 'a1', date: '2026-11-03', side: 'buy', qty: 10, price: 5, fee: 0, currency: 'TRY' }, { id: prefix + 't2', assetId: prefix + 'a1', date: '2026-11-09', side: 'sell', qty: 4, price: 6, fee: 0.1, currency: 'TRY' }];
    return s;
  }

  test('Aynı içerik, farklı kayıt numaraları → same-content (birleştirip ikiye katlamaz); farklı içerik → choose', function () {
    var a = mk('x'), b = mk('y');
    ok(A.sameContent(a, b), 'aynı içerik tanınmalı'); eq(A.decideInitial({ local: a, remote: { data: b, version: 3 }, meta: {}, userId: 'u' }).action, 'same-content');
    b.trades[1].price = 7; ok(!A.sameContent(a, b)); eq(A.decideInitial({ local: a, remote: { data: b, version: 3 }, meta: {}, userId: 'u' }).action, 'choose');
    var c = mk('z'); c.cashMoves = [{ id: 'c1', date: '2026-11-10', amount: 100, currency: 'TRY' }]; ok(!A.sameContent(mk('q'), c), 'başka kayıt varsa aynı sayılmaz (veri kaybı yok)');
    eq(A.decideInitial({ local: mk('p'), remote: { data: mk('p'), version: 1 }, meta: {}, userId: 'u' }).action, 'bind', 'birebir aynı hâlâ bind');
  });
  test('Tanıtım: oturumsuz kullanıcıya ana sayfada her zaman tanıtım; kapatma/"siteyi gez" yok; kişisel veri yalnızca girişten sonra', function () {
    var ui = rd('js/account-ui.js'), app = rd('js/app.js');
    ok(!/data-acc="hide"|hero-hide|Siteyi gez/.test(ui), 'tanıtım kapatılamaz'); ok(/Giriş yap \/ Kayıt ol/.test(ui));
    ok(/ACC\.guard\(\)/.test(app) && app.indexOf('ACC.guard()') < app.indexOf('route();', app.indexOf('function afterGuard')), 'ilk çizimden önce koruma çalışır');
    ok(/TANITIM MODU/.test(app) && /!ACC\.signedIn\(\)/.test(app), 'oturumsuzken tanıtım şeridi; "benim verilerim/temizle" gizli');
    ok(/demoSwap/.test(app) && /demoSwap/.test(ui));
  });
  test('Gizli yedek: şifreli Store sırrı; çıkış önce eşitler, eşitlenmemişse uyarır ve kaybetmez; sahibi bilinmeyen yedek sorulur', function () {
    var ui = rd('js/account-ui.js');
    ok(/fp-gizli-yedek/.test(ui) && /setSecret\(VAULT/.test(ui) && /getSecret\(VAULT\)/.test(ui), 'gizli yedek şifreli sır olarak');
    ok(/Yine de çık \(gizli yedekle\)/.test(ui) && /signOutModal\(true\)/.test(ui), 'eşitlenmemişse ikinci uyarı');
    ok(/Bu cihazda gizli yedekte veri var/.test(ui) && /data-m="adopt"/.test(ui), 'başkasına ait olabilecek yedek sorulur');
    ok(/sameContent\(leg\.state, remote\.data\)/.test(ui), 'bulutla aynı olan eski kopya atılır (ikilenmez)');
    ok(/location\.reload\(\)/.test(ui), 'çıkıştan sonra yeniden yükleme');
  });
  test('Sızıntı yolları: anlık kopyalar, yerel durum, geçmiş, güvenlik kopyası, fiyat önbelleği ve gist eşitleme ayarı temizlenir', function () {
    var ui = rd('js/account-ui.js');
    ok(/deleteSnapshot/.test(ui) && /demoSwap/.test(ui) && /finans-pusulasi:prices/.test(ui) && /finans-pusulasi:degisiklik-gecmisi/.test(ui), 'kopyalar, yerel durum (örnekle değişir), geçmiş, fiyat önbelleği');
    ok(/'sync'\]/.test(ui) && /sifirlama-oncesi-kopya/.test(ui) && /bgwatch-res/.test(ui), 'gist ayarı / güvenlik kopyası / arka plan sonuçları');
    ok(!fs.existsSync(path.join(ROOT, 'data/kisisel-veri.enc.json')) || /"none"\s*:\s*true/.test(rd('data/kisisel-veri.enc.json')), 'sitedeki kişisel paket yer tutucu');
  });
  test('Sürüm 8.14.1 her yerde; migrate.js / arka plan izleme dokunulmadı', function () {
    var idx = rd('index.html'), sw = rd('sw.js');
    eq(IB.APP_VERSION, '8.14.1'); ok(/VERSION = '8\.14\.1'/.test(sw)); ok((idx.match(/\?v=8\.14\.1/g) || []).length >= 62 && idx.indexOf('?v=8.13') < 0);
    ok(/Giriş yapmadan yalnızca örnek/.test(idx), 'alt bilgi gizlilik cümlesi güncel');
    var cp = require('child_process'), d = cp.execSync('git diff 9e176d03 -- js/migrate.js js/bgwatch.js js/bgwatch-ui.js .github/workflows/market-portfolio.yml', { cwd: ROOT }).toString(); eq(d, '');
  });
  return Promise.all(tests.map(function (t) { return Promise.resolve().then(t.fn).then(function () { return { name: t.name, ok: true }; }, function (e) { return { name: t.name, ok: false, err: e.message }; }); }));
};
if (require.main === module) module.exports.run().then(function (r) { var p = r.filter(function (x) { return x.ok; }).length; r.forEach(function (x) { console.log((x.ok ? '✓ ' : '✗ ') + x.name + (x.ok ? '' : '  → ' + x.err)); }); console.log(p + '/' + r.length); process.exit(p === r.length ? 0 : 1); });
