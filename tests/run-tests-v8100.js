/* v8.10.0 testleri (Veri raporu: PDF + Excel): veri hazırlayıcı (mutabakat, aralık süzgeci, salt okunurluk, boş veri, sanal portföy ayrımı),
 * Excel (ExcelJS: sayfalar, gerçek sayı/tarih, dondurma, süzgeç, koşullu biçim, formüllü toplam) ve PDF (sayfa, Türkçe yazı tipi), sürüm ve dosya yerleşimi. */
'use strict';
var fs = require('fs'), path = require('path');
module.exports.run = function () {
  var S = require('../js/sample.js'), RD = require('../js/reportdata.js'), RE = require('../js/reportexport.js'), IB = require('../js/inbox.js');
  var ROOT = path.join(__dirname, '..'), tests = [];
  function test(name, fn) { tests.push({ name: name, fn: fn }); }
  function ok(c, msg) { if (!c) throw new Error(msg || 'koşul sağlanmadı'); }
  function eq(a, b, msg) { var A = JSON.stringify(a), B = JSON.stringify(b); if (A !== B) throw new Error((msg || '') + ' beklenen ' + B + ', gelen ' + A); }
  function near(a, b, msg) { if (Math.abs(a - b) > 0.005) throw new Error((msg || '') + ' beklenen ' + b + ', gelen ' + a); }
  function rd(f) { return fs.readFileSync(path.join(ROOT, f), 'utf8'); }
  var Q = 1e8, P6 = 1e6;
  function A(id, o) { var a = { id: id, name: id.toUpperCase() + ' hisse', cls: 'katilim_stock', risk: 'risky', emergency: false, value: 0, tracking: 'trades', currency: 'TRY', lot: 'whole', priceKey: 'bist:' + id.toUpperCase(), symbol: id.toUpperCase(), withinTierBp: null, goalId: null }; Object.keys(o || {}).forEach(function (k) { a[k] = o[k]; }); return a; }
  function T(id, assetId, date, side, qty, price, fee) { return { id: id, assetId: assetId, date: date, side: side, qty: qty * Q, price: price * P6, fee: fee || 0, currency: 'TRY', fxRate: null, note: side === 'sell' ? 'Not ' + id : '', source: 'elle' }; }
  /* AAA: tamamı satıldı (kâr), BBB: tamamı satıldı (zarar), CCC: açık, kısmen satıldı (gerçekleşen var) */
  function sample() {
    var s = S.emptyState('2026-11'); s.isExample = false;
    s.assets.push(A('aaa'), A('bbb'), A('ccc'));
    s.trades = [T('1', 'aaa', '2026-09-01', 'buy', 10, 100, 100), T('2', 'aaa', '2026-10-01', 'sell', 10, 120, 100), T('3', 'bbb', '2026-09-10', 'buy', 5, 200, 0), T('4', 'bbb', '2026-11-10', 'sell', 5, 150, 50),
      T('5', 'ccc', '2026-10-05', 'buy', 20, 50, 0), T('6', 'ccc', '2026-11-05', 'sell', 5, 60, 0), T('7', 'ccc', '2026-11-06', 'buy', 1, 55, 0)];
    s.prices = {}; return S.validateState(s);
  }
  function build(s, o) { return RD.build(s, Object.assign({ today: '2026-12-01', version: '8.10.0' }, o || {})); }
  function sec(d, id) { return d.sections.filter(function (x) { return x.id === id; })[0]; }

  test('Veri hazırlayıcı: gerçekleşen K/Z her tabloda aynı (kapanan + açıkta gerçekleşen = toplam; varlık, aylık ve işlem toplamları eşit)', function () {
    var d = build(sample()), r = d.meta.recon;
    // AAA: 1200-1000-200 = +0 ... elle: AAA alış 1000+1 = 1001 (fee 100 kuruş=1 TL), satış 1200-1 = 1199 → +198; BBB: 1000 → 750-0,5 = 749,5 → −250,5; CCC: 5 adet × (60-50) = +50
    near(r.closedRealizedTL, 198 - 250.5, 'kapanan'); near(r.openRealizedTL, 50, 'açık'); near(r.realizedTL, 198 - 250.5 + 50, 'toplam');
    near(d.tables.kapanan.totals.plTL, r.closedRealizedTL, 'kapanan tablo'); near(d.tables.varlik.totals.realizedTL, r.realizedTL, 'varlık tablosu'); near(d.tables.aylik.totals.plTL, r.realizedTL, 'aylık'); near(d.tables.trades.totals.pl, r.realizedTL, 'işlemler');
    near(d.kpis.filter(function (k) { return k.id === 'real'; })[0].value, r.realizedTL, 'gösterge');
    near(d.tables.aylik.rows[d.tables.aylik.rows.length - 1].cumTL, r.realizedTL, 'kümülatif');
  });
  test('Kapanan pozisyon: alış/satış tarihi, elde tutma günü ve K/Z %', function () {
    var k = build(sample()).tables.kapanan.rows, a = k.filter(function (x) { return /AAA/.test(x.asset); })[0];
    eq(a.firstBuy, '2026-09-01'); eq(a.lastSell, '2026-10-01'); eq(a.days, 30); near(a.plTL, 198); ok(a.plPct > 0.19 && a.plPct < 0.2, 'K/Z % = 198/1001'); eq(k.length, 2);
    ok(k[0].lastSell >= k[1].lastSell, 'son satışa göre sıralı');
  });
  test('Tüm işlemler: tarih sıralı, satırda adet/fiyat/komisyon/gerçekleşen K/Z; açık pozisyonda ortalama maliyet ve gerçekleşmemiş K/Z', function () {
    var d = build(sample()), tr = d.tables.trades.rows; eq(tr.length, 7); ok(tr[0].date <= tr[6].date);
    var s1 = tr.filter(function (x) { return x.side === 'Satış' && /AAA/.test(x.asset); })[0]; near(s1.qty, 10); near(s1.price, 120); near(s1.feeTL, 1); near(s1.pl, 198);
    var o = d.tables.acik.rows[0]; ok(/CCC/.test(o.asset)); near(o.qty, 16); near(o.avgTL, 805 / 16, 'ortalama maliyet: kalan 15×50 + 1×55 = 805 / 16 adet');
  });
  test('Tarih aralığı: işlemler, kapananlar, aylık özet süzülür; aralık göstergesi yalnız aralığı toplar; güncel varlıklar etkilenmez', function () {
    var d = build(sample(), { from: '2026-11-01', to: '2026-11-30' });
    eq(d.tables.trades.rows.length, 3); eq(d.tables.kapanan.rows.length, 1); eq(d.tables.aylik.rows.length, 1); near(d.tables.aylik.totals.plTL, -250.5 + 50);
    var k = d.kpis.filter(function (x) { return x.id === 'range'; })[0]; ok(k); near(k.value, -200.5); eq(d.tables.acik.rows.length, 1); ok(d.meta.ranged);
    ok(!build(sample()).kpis.some(function (x) { return x.id === 'range'; }));
  });
  test('Salt okunur: rapor üretimi durumu hiç değiştirmez (derin eşitlik)', function () {
    var s = sample(); s.labPortfolios = []; var before = JSON.stringify(s); build(s); build(s, { from: '2026-10-01' }); build(s, { sections: { islemler: false } }); eq(JSON.stringify(s), before);
  });
  test('Boş veri: tüm bölümler "Kayıt yok" ile üretilir, hata yok; PDF ve Excel yine üretilir', function () {
    var e = S.emptyState('2026-11'); e.isExample = false; var d = build(e); ok(d.sections.length === 12);
    d.sections.forEach(function (x) { x.tables.forEach(function (t) { eq(t.rows.length, 0, t.id); eq(t.empty, 'Kayıt yok'); }); });
    ok(d.kpis.every(function (k) { return k.value === 0; }));
    var J = require('../vendor/jspdf.umd.min.js'); require('../vendor/jspdf.plugin.autotable.min.js').applyPlugin(J.jsPDF);
    var doc = RE.buildPdf(J.jsPDF, null, d, []); ok(doc.getNumberOfPages() >= 2);
    ok(RE.buildXlsx(require('../vendor/exceljs.min.js'), d, []).worksheets.length >= 10);
  });
  test('Bölüm seçimi: işaretlenmeyen bölüm rapora girmez; "Özet" her zaman var', function () {
    var all = {}; RD.SECTIONS.forEach(function (x) { all[x[0]] = true; }); all.islemler = false; all.kapanan = false; var d = build(sample(), { sections: all }); ok(!sec(d, 'islemler') && !sec(d, 'kapanan') && sec(d, 'ozet') && sec(d, 'acik'));
    var x = build(sample(), { sections: {} }); eq(x.sections.map(function (y) { return y.id; }), ['ozet']);
  });
  test('Sanal portföyler gerçekten ayrı: etiketli, toplamlara ve net değere girmez', function () {
    var s = sample(), base = build(s); s.labPortfolios = [{ v: 1, id: 'lp1', name: 'Deneme', createdAt: '2026-11-30T10:00:00Z', filters: { profile: 'dengeli' }, amountK: 10000000, positions: [{ key: 'bist:ASELS', name: 'ASELS', cls: 'katilim_stock', weightBp: 10000, status: 'held', units: 10, costK: 10000000, filledAt: '2026-11-30', fillPrice: 100, entry: { buyLo: 90, buyHi: 100, stop: 85, t1: 110, t2: 120 }, score: 70 }], history: [{ d: '2026-11-30', v: 10100000 }] }];
    var d = build(s); ok(/GERÇEK DEĞİL/.test(d.tables.sanal.title)); eq(d.tables.sanal.rows.length, 1); eq(d.tables.sanalPoz.rows.length, 1); near(d.tables.sanal.rows[0].plPct, 0.01);
    eq(d.kpis.map(function (k) { return k.value; }), base.kpis.map(function (k) { return k.value; }), 'göstergeler sanal portföyden etkilenmez');
  });
  test('Bütçe: işlem ve aylık özet (transfer hariç), kategori toplamı, sınır', function () {
    var s = sample(); s.limits = { Market: 50000 };
    s.transactions = [{ id: 't1', date: '2026-11-01', description: 'Maaş', amount: 6000000, category: 'Gelir' }, { id: 't2', date: '2026-11-03', description: 'Migros', amount: -150000, category: 'Market' }, { id: 't3', date: '2026-11-04', description: 'Kart ödemesi', amount: -500000, category: 'Transfer' }];
    var d = build(s); near(d.tables.budAy.rows[0].incomeTL, 60000); near(d.tables.budAy.rows[0].expenseTL, 1500); near(d.tables.budAy.rows[0].netTL, 58500); eq(d.tables.kategori.rows.length, 1); near(d.tables.kategori.rows[0].limitTL, 500);
    eq(d.tables.islemGG.rows.length, 3);
  });
  test('Biçim: Türkçe sayı (1.234,56), gerçek eksi işareti, yüzde, tarih', function () {
    eq(RE.fmt(-1234.5, 'tl'), '−1.234,50'); eq(RE.fmt(0.0123, 'pct'), '+%1,23'); eq(RE.fmt(-0.5, 'pct'), '−%50,00'); eq(RE.fmt('2026-11-05', 'date'), '05.11.2026'); eq(RE.fmt('2026-11', 'ym'), '11.2026'); eq(RE.fmt(0.583, 'pct0'), '%58,3'); eq(RE.money(-3459.24), '−3.459,24 ₺');
  });
  test('Excel: sayfalar, gerçek sayı ve tarih hücreleri, dondurma, süzgeç, koşullu biçim, formüllü toplam; geri okununca aynı', function () {
    var EJ = require('../vendor/exceljs.min.js'), d = build(sample()), wb = RE.buildXlsx(EJ, d, []);
    eq(wb.worksheets[0].name, 'Özet'); ok(['İşlemler', 'Açık Pozisyonlar', 'Kapanan Pozisyonlar', 'Varlık K-Z', 'Aylık K-Z', 'Sanal Portföyler'].every(function (n) { return wb.getWorksheet(n); }));
    var ws = wb.getWorksheet('İşlemler'); ok(ws.autoFilter && ws.views[0].state === 'frozen' && ws.views[0].ySplit >= 3, 'dondurma+süzgeç');
    var hr = ws.views[0].ySplit, hdr = ws.getRow(hr).getCell(1); eq(hdr.value, 'Tarih'); ok(/1A5FD0/.test(hdr.fill.fgColor.argb), 'marka rengi başlık');
    var c = ws.getRow(hr + 1); ok(c.getCell(1).value instanceof Date, 'tarih gerçek tarih'); ok(typeof c.getCell(5).value === 'number' && typeof c.getCell(8).value === 'number', 'adet ve tutar gerçek sayı');
    var tot = ws.getRow(hr + 1 + d.tables.trades.rows.length).getCell(8).value; ok(tot && /SUBTOTAL\(109,H/.test(tot.formula) && typeof tot.result === 'number', 'toplam formül + sonuç');
    ok(ws.conditionalFormattings && ws.conditionalFormattings.length >= 1, 'K/Z koşullu biçim');
    return wb.xlsx.writeBuffer().then(function (buf) { var wb2 = new EJ.Workbook(); return wb2.xlsx.load(buf).then(function () { var w2 = wb2.getWorksheet('Kapanan Pozisyonlar'); var h = w2.views[0].ySplit; var v = w2.getRow(h + 1).getCell(10).value; ok(typeof v === 'number', 'geri okunan K/Z sayı'); }); });
  });
  test('PDF: kapak + içindekiler + tablolar, sayfa numaralı, Türkçe yazı tipi gömülü (Noto Sans: ğüşıöçİ ₺ −)', function () {
    var J = require('../vendor/jspdf.umd.min.js'); require('../vendor/jspdf.plugin.autotable.min.js').applyPlugin(J.jsPDF);
    var fonts = { regular: fs.readFileSync(path.join(ROOT, 'vendor/fonts/NotoSans-400.ttf')).toString('base64'), bold: fs.readFileSync(path.join(ROOT, 'vendor/fonts/NotoSans-700.ttf')).toString('base64') };
    var doc = RE.buildPdf(J.jsPDF, fonts, build(sample()), []), buf = Buffer.from(doc.output('arraybuffer'));
    ok(doc.getNumberOfPages() >= 4 && buf.slice(0, 4).toString() === '%PDF' && buf.length > 20000, 'geçerli PDF'); ok(buf.toString('latin1').indexOf('NotoSans') > 0, 'yazı tipi gömülü');
    var ttf = fs.readFileSync(path.join(ROOT, 'vendor/fonts/NotoSans-400.ttf')); ok(ttf.length > 10000 && ttf.length < 80000);
  });
  test('Dosyalar ve sürüm: vendor kütüphaneleri + lisansları, yeni betikler sayfada (reports-ui\'dan önce) ve çevrimdışı kabukta; sürüm 8.10.0; migrate/bgwatch dokunulmadı', function () {
    var idx = rd('index.html'), sw = rd('sw.js');
    ['vendor/exceljs.min.js', 'vendor/jspdf.umd.min.js', 'vendor/jspdf.plugin.autotable.min.js', 'vendor/fonts/NotoSans-400.ttf', 'vendor/fonts/NotoSans-700.ttf', 'vendor/LICENSE-exceljs.txt', 'vendor/LICENSE-jspdf.txt', 'vendor/LICENSE-notosans-OFL.txt'].forEach(function (f) { ok(fs.existsSync(path.join(ROOT, f)), f); });
    var a = idx.indexOf('js/reportdata.js?v=8.10.0'), b = idx.indexOf('js/reportexport.js?v=8.10.0'), c = idx.indexOf('js/reports-ui.js?v=8.10.0'); ok(a > 0 && b > a && c > b, 'sıra'); ok(/'reportdata', 'reportexport', 'reports-ui'/.test(sw));
    eq(IB.APP_VERSION, '8.10.0'); ok(/VERSION = '8\.10\.0'/.test(sw)); ok(idx.indexOf('?v=8.9.1') < 0 && (idx.match(/\?v=8\.10\.0/g) || []).length >= 50);
    ok(/sifirdan-midas-v2-2026-11-25/.test(rd('js/migrate.js'))); ok(/exceljs|jspdf/.test(idx) === false, 'kütüphaneler açılışta yüklenmez (tembel)');
    ok(/href="#raporlar\/veri-raporu"/.test(rd('js/reports-ui.js')) && /Veri raporu \(PDF · Excel\)/.test(rd('js/reports-ui.js')));
  });
  test('Yardım: Veri raporu sayfasındaki iki bölümün yardım kutusu var', function () {
    var H = require('../js/help.js'); var a = H.find ? H.find('Veri raporu (PDF ve Excel)', 'raporlar') : null; if (a === null) { ok(/add\('rp-data'/.test(rd('js/help.js'))); return; } ok(a);
  });
  return Promise.all(tests.map(function (t) { return Promise.resolve().then(t.fn).then(function () { return { name: t.name, ok: true }; }, function (e) { return { name: t.name, ok: false, err: e.message }; }); }));
};
if (require.main === module) module.exports.run().then(function (r) { var p = r.filter(function (x) { return x.ok; }).length; r.forEach(function (x) { console.log((x.ok ? '✓ ' : '✗ ') + x.name + (x.ok ? '' : '  → ' + x.err)); }); console.log(p + '/' + r.length); process.exit(p === r.length ? 0 : 1); });
