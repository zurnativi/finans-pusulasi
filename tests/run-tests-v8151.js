/* v8.15.1 testleri: Net varlık grafiği ilk günden görünür (işlemlerden geriye dönük günlük seri, bugünkü değere çıpalı, tahmin edilenler etiketli),
 * net varlık günlük kayıtları bulut eşitlemesine girer (birleşir, çıkışta/yeni cihazda kaybolmaz), eşitlenmişken "yedek al" rahatsız etmez; sürüm. */
'use strict';
var fs = require('fs'), path = require('path');
module.exports.run = function () {
  var PF = require('../js/portfolio.js'), CD = require('../js/chartdata.js'), A = require('../js/account.js'), S = require('../js/sample.js'), SM = require('../js/syncmerge.js'), IB = require('../js/inbox.js');
  var ROOT = path.join(__dirname, '..'), tests = [], TODAY = '2026-12-02';
  function test(name, fn) { tests.push({ name: name, fn: fn }); }
  function ok(c, msg) { if (!c) throw new Error(msg || 'koşul sağlanmadı'); }
  function eq(a, b, msg) { var X = JSON.stringify(a), Y = JSON.stringify(b); if (X !== Y) throw new Error((msg || '') + ' beklenen ' + Y + ', gelen ' + X); }
  function rd(f) { return fs.readFileSync(path.join(ROOT, f), 'utf8'); }
  function days(from, n, f) { var o = [], t = Date.parse(from + 'T00:00:00Z'); for (var i = 0; i < n; i++) o.push({ d: new Date(t + i * 86400000).toISOString().slice(0, 10), c: f(i) }); return o; }
  function st(assets, trades) { var s = S.emptyState('2026-11'); s.isExample = false; s.assets = assets; s.trades = trades; return s; }
  function asset(id, key, cur) { return { emergency: false, value: 0, risk: 'risky', valueBasis: 'market', id: id, tracking: 'trades', currency: cur || 'TRY', lot: 'whole', name: id.toUpperCase(), symbol: id.toUpperCase(), cls: 'katilim_stock', priceKey: key }; }
  function tr(id, aid, date, side, qty, price, cur, fx) { return { id: id, assetId: aid, date: date, side: side, qty: qty, price: price, fee: 0, currency: cur || 'TRY', fxRate: fx || null, note: '' }; }
  var U = 100000000, P = 1000000; // adet 1e8, fiyat 1e6 ölçeği

  test('Geriye dönük seri: günlük adet × kapanış + sonraki net nakit akışı; satış sonrası adet düşer; bugünkü değer = adet × son kapanış', function () {
    var s = st([asset('a1', 'bist:AAA')], [tr('t1', 'a1', '2026-11-01', 'buy', 10 * U, 100 * P), tr('t2', 'a1', '2026-11-20', 'sell', 4 * U, 130 * P)]);
    var hist = { 'bist:AAA': { bars: days('2026-10-20', 45, function (i) { return 100 + i; }), currency: 'TRY' } }; // 2026-10-20 → 100 … 2026-12-03 → 144
    var r = PF.nwBackfill(s, TODAY, hist); ok(r && r.from === '2026-11-01' && r.to === TODAY);
    function at(d) { return r.pts.filter(function (p) { return p.d === d; })[0].r; }
    // 1 Kasım kapanışı 112 (20 Eki=100 → +12 gün): 10 adet × 112 = 1120 TL; sonraki net akış: satış −(4×130=520) → 1120 − 520 = 600 TL (alış aynı gün: dışarıda)
    eq(at('2026-11-01'), (1120 - 520) * 100);
    // 20 Kasım: adet 6, kapanış 131 → 786; sonraki akış yok
    eq(at('2026-11-20'), 78600); eq(at(TODAY), 6 * (100 + 43) * 100); ok(r.exact.length === 1 && !r.approx.length && !r.missing.length);
    eq(r.pts.length, 32, 'her takvim günü bir nokta');
  });
  test('Çıpalama: bugünkü net varlıkla biter; değişim yalnızca piyasa hareketinden gelir (nakit sabit)', function () {
    var s = st([asset('a1', 'bist:AAA')], [tr('t1', 'a1', '2026-11-01', 'buy', 10 * U, 100 * P)]);
    var r = PF.nwBackfill(s, TODAY, { 'bist:AAA': { bars: days('2026-10-25', 40, function (i) { return 100 + i; }), currency: 'TRY' } });
    var a = CD.anchorBackfill(r.pts, 500000); eq(a[a.length - 1], { d: TODAY, v: 500000 }); eq(a[0].v - a[a.length - 1].v, r.pts[0].r - r.pts[r.pts.length - 1].r);
    eq(CD.anchorBackfill(r.pts, 1.5), [], 'tam sayı olmayan değer çizilmez'); eq(CD.anchorBackfill([], 5), []);
  });
  test('Fiyat geçmişi yoksa: yalnızca işlem fiyatlarıyla, "yaklaşık" diye işaretlenir; hiç fiyat bulunamayan "eksik" (uydurulmaz)', function () {
    var s = st([asset('a1', 'bist:AAA'), asset('a2', 'm:a2')], [tr('t1', 'a1', '2026-11-01', 'buy', 10 * U, 100 * P), tr('t2', 'a2', '2026-11-10', 'buy', 5 * U, 50 * P)]);
    var r = PF.nwBackfill(s, TODAY, {}); ok(r, 'işlem fiyatları yeter'); eq(r.exact, []); eq(r.approx.sort(), ['A1', 'A2']); eq(r.missing, []);
    eq(r.pts.filter(function (p) { return p.d === '2026-11-05'; })[0].r, 125000, '1000 TL yatırım + sonraki alışın 250 TL nakit çıkışı');
    eq(PF.nwBackfill(st([], []), TODAY, {}), null, 'işlem yoksa null (boş durum metni yalnızca o zaman)');
  });
  test('Kapanışlar işlem fiyatlarıyla uyuşmuyorsa (bölünme düzeltmesi vb.) kullanılmaz → yaklaşık; USD\'li varlık o günkü USD/TL ile TL\'ye çevrilir', function () {
    var bad = st([asset('a1', 'bist:AAA')], [tr('t1', 'a1', '2026-11-01', 'buy', 10 * U, 100 * P)]);
    var r = PF.nwBackfill(bad, TODAY, { 'bist:AAA': { bars: days('2026-10-25', 40, function () { return 10; }), currency: 'TRY' } }); eq(r.approx, ['A1']); eq(r.exact, []);
    var us = st([asset('u1', 'td:SPUS', 'USD')], [tr('t1', 'u1', '2026-11-01', 'buy', 2 * U, 50 * P, 'USD', 4000)]); // 2 adet × $50, kur 40,00
    var r2 = PF.nwBackfill(us, TODAY, { 'td:SPUS': { bars: days('2026-10-25', 40, function () { return 50; }), currency: 'USD' }, 'fx:USD': { bars: days('2026-10-25', 40, function (i) { return 40 + i * 0.1; }), currency: 'TRY' } });
    eq(r2.exact, ['U1']); // 1 Kasım: kur 40 + 7×0,1 = 40,7 → 100 $ × 40,7 = 4070 TL
    eq(r2.pts[0].r, 407000);
  });
  test('Gerçek günlük kayıtlar ilk kayıttan itibaren devralır; yalnızca öncesi geri-hesaptan gelir (çakışma yok, bugünkü değer gerçek kayıttır)', function () {
    var back = [{ d: '2026-11-28', v: 100 }, { d: '2026-11-29', v: 110 }, { d: '2026-11-30', v: 120 }, { d: '2026-12-01', v: 130 }, { d: '2026-12-02', v: 140 }];
    var real = [{ d: '2026-11-30', v: 999 }, { d: '2026-12-02', v: 1000 }], w = CD.withBackfill(real, back, TODAY);
    eq(w.list.map(function (p) { return p.d + ':' + p.v; }), ['2026-11-28:100', '2026-11-29:110', '2026-11-30:999', '2026-12-02:1000']); eq([w.backFrom, w.backTo], ['2026-11-28', '2026-11-29']);
    eq(CD.withBackfill([], back, TODAY).list.length, 5); eq(CD.withBackfill(real, [], TODAY).list, real); eq(CD.withBackfill([{ d: '2026-11-01', v: 1 }], back, TODAY).backFrom, null, 'tamamı gerçek kayıttan sonraysa geri-hesap yok');
  });
  test('Bulut: net varlık günleri özete girer (yeni gün → gönderilir), gün içi değer oynaması girmez; bu cihazdaki günler buluttakilerle birleşir', function () {
    var a = S.validateState(Object.assign(st([asset('a1', 'bist:AAA')], [tr('t1', 'a1', '2026-11-01', 'buy', U, 100 * P)]), { nwHistory: [{ d: '2026-12-01', v: 5 }] }));
    var b = JSON.parse(JSON.stringify(a)); b.nwHistory = [{ d: '2026-12-01', v: 9 }]; eq(A.payloadHash(a), A.payloadHash(b));
    var c = JSON.parse(JSON.stringify(a)); c.nwHistory.push({ d: '2026-12-02', v: 7 }); ok(A.payloadHash(c) !== A.payloadHash(a), 'yeni gün hash\'i değiştirir');
    var remote = JSON.parse(JSON.stringify(a)); remote.nwHistory = [{ d: '2026-11-30', v: 1 }, { d: '2026-12-01', v: 2 }];
    var m = A.withLocal(remote, c); eq(m.nwHistory.map(function (p) { return p.d + ':' + p.v; }), ['2026-11-30:1', '2026-12-01:5', '2026-12-02:7']);
    var ex = S.exampleState(); eq(A.withLocal(remote, ex).nwHistory, remote.nwHistory, 'örnek (sahte) geçmiş gerçek veriye karışmaz');
  });
  test('Eşitleme: yalnızca yeni net varlık günü olan cihaz buluta yazar; diğer cihaz birleşik geçmişi alır (kayıp yok)', function () {
    var base = S.validateState(Object.assign(st([asset('a1', 'bist:AAA')], [tr('t1', 'a1', '2026-11-01', 'buy', U, 100 * P)]), { nwHistory: [{ d: '2026-12-01', v: 5 }] })); SM.stamp(null, base, 1000);
    var row = null, api = { get: function () { return Promise.resolve(row ? JSON.parse(JSON.stringify(row)) : null); }, insert: function (d) { row = { data: JSON.parse(JSON.stringify(d)), version: 1 }; return Promise.resolve({ version: 1 }); },
      update: function (d, c, v) { if (!row || row.version !== v) return Promise.resolve(null); row = { data: JSON.parse(JSON.stringify(d)), version: v + 1 }; return Promise.resolve({ version: v + 1 }); } };
    function round(local, meta) { return A.syncRound({ local: local, meta: meta, api: api, SM: SM, validate: function (s) { return S.validateState(s); }, now: 5000, allowCreate: true }); }
    return round(base, {}).then(function (r1) {
      eq(r1.action, 'created');
      var local2 = JSON.parse(JSON.stringify(base)); local2.nwHistory.push({ d: '2026-12-02', v: 7 });
      return round(local2, r1.meta).then(function (r2) {
        eq(r2.action, 'pushed'); eq(row.data.nwHistory.map(function (p) { return p.d; }), ['2026-12-01', '2026-12-02']); eq(row.version, 2);
        var other = JSON.parse(JSON.stringify(base)); other.nwHistory = [{ d: '2026-11-30', v: 3 }, { d: '2026-12-01', v: 5 }];
        return round(other, { version: 1, lastSyncAt: 1000, pushedHash: A.payloadHash(other) }).then(function (r3) {
          ok(r3.state, 'cihaz birleşik durumu alır'); eq(r3.state.nwHistory.map(function (p) { return p.d; }), ['2026-11-30', '2026-12-01', '2026-12-02']);
        });
      });
    });
  });
  test('Arayüz: çıkışta net varlık önbelleği silinir; eşitlenmişken yedek hatırlatması "Bulutta yedekli" olur; grafik boş metni yalnızca işlem yokken', function () {
    var au = rd('js/account-ui.js'), su = rd('js/security-ui.js'), app = rd('js/app.js');
    ok(/PERSONAL_LS = \[[^\]]*finans-pusulasi:nw-backfill/.test(au), 'çıkışta silinir'); ok(/cloudBacked: cloudBacked/.test(au) && /function cloudBacked\(\)/.test(au));
    ok(/function banner\(cloud\)/.test(su) && /Bulutta yedekli/.test(su) && /Henüz hiç yedek almadın/.test(su), 'bulutta yedekliyse rahatsız etmez, değilse eski hatırlatma');
    ok(/SUI\.banner\(cb\)/.test(app) && /ACC\.cloudBacked\(\)/.test(app));
    ok(/PF\.nwBackfill\(state, today\(\), hist\)/.test(app) && /işlemlerinden hesaplandı/.test(app) && /backPending/.test(app) && /hesaplanıyor/.test(app));
    ok(/kendiliğinden kaydedilir; birkaç gün sonra/.test(app), 'boş durum metni kaldı (işlem yokken)');
  });
  test('Sürüm 8.15.1; migrate/bgwatch/portföy iş akışı değişmedi', function () {
    var idx = rd('index.html'), sw = rd('sw.js');
    eq(IB.APP_VERSION, '8.15.1'); ok(/VERSION = '8\.15\.1'/.test(sw)); ok((idx.match(/\?v=8\.15\.1/g) || []).length >= 62 && idx.indexOf('?v=8.15.0') < 0);
    var d = require('child_process').execSync('git diff 9e176d03 -- js/migrate.js js/bgwatch.js js/bgwatch-ui.js .github/workflows/market-portfolio.yml', { cwd: ROOT }).toString(); eq(d, '');
  });
  return Promise.all(tests.map(function (t) { return Promise.resolve().then(t.fn).then(function () { return { name: t.name, ok: true }; }, function (e) { return { name: t.name, ok: false, err: e.message }; }); }));
};
if (require.main === module) module.exports.run().then(function (r) { var p = r.filter(function (x) { return x.ok; }).length; r.forEach(function (x) { console.log((x.ok ? '✓ ' : '✗ ') + x.name + (x.ok ? '' : '  → ' + x.err)); }); console.log(p + '/' + r.length); if (p !== r.length) process.exit(1); });
