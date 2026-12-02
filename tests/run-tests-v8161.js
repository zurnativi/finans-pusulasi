/* v8.16.1 testleri: Ziraat kredi kartı ekstresi PDF okuma — "X+" alacak/ödeme satırı, taksit satırında tutar = taksit (plan toplamı değil, Bankkart Lira sütunu değil),
 * sayfa geçişinde tekrar eden satırlar bir kez, 0,00 TL + Bankkart Lira satırları atlanır, USD/faiz cümlesi toplam sayılmaz, ekstre satıcı kategorileri; sürüm. */
'use strict';
var fs = require('fs'), path = require('path');
module.exports.run = function () {
  var P = require('../js/importparse.js'), L = require('../js/ledger.js'), IB = require('../js/inbox.js');
  var ROOT = path.join(__dirname, '..'), tests = [];
  function test(name, fn) { tests.push({ name: name, fn: fn }); }
  function ok(c, msg) { if (!c) throw new Error(msg || 'koşul sağlanmadı'); }
  function eq(a, b, msg) { var X = JSON.stringify(a), Y = JSON.stringify(b); if (X !== Y) throw new Error((msg || '') + ' beklenen ' + Y + ', gelen ' + X); }
  function rd(f) { return fs.readFileSync(path.join(ROOT, f), 'utf8'); }
  var T = [
    'Dönem Borcu TL : 35.233,97 TL Sonraki Hesap Kesim Tarihi : 14/12/2026', 'Dönem Borcu USD : 0,00 USD Sonraki Son Ödeme Tarihi : 24/12/2026',
    'oranları (nakit hariç); dönem borcu 30.000 TL altı ise %3,25/%39,00; 30.000 TL-180.000 TL ise',
    '14/10/2026 BIM A.S.9553-O670-AK KONYA 185,50',
    '20/10/2026 2344 şube-hesaptan ödeme-teşekkür ederiz 51.057,01+',
    '27/10/2026 27/07 S/UĞUR MOTORLU ARA 04.Tak AYDIN 160.000,00 TL İşlemin 4/9 Taksidi 17.777,77',
    '03/05/2026 03/05 S/TRENDYOL 01.Tak İSTANBUL 56.443,96 TL İşlemin 1/6 Taksidi 9.407,36 250,00',
    '04/11/2026 Sonradan Taksit S/GIB CUKUROV 4. Taksit 534,50 TL İşlemin 4/4 Taksidi 133,62',
    '29/10/2026 MONEYPAY/MİGROSONE İSTANB Satis Iade 299,97+',
    '22/12/2025 Bankkart Lira İle Ödeme WWW.IHH.ORG.TR 0,00 1.000,00',
    '13/11/2026 BIM L643 AKCAABAT/ME KONYA 257,28', '\f', '13/11/2026 BIM L643 AKCAABAT/ME KONYA 257,28', '14/11/2026 KOTON KONYA 100,00'].join('\n');
  test('Ekstre satırları: "X+" ödeme/iade pozitif; taksit satırında taksit tutarı (plan toplamı ve Bankkart Lira değil) ve "Taksit 4/9" ayrışır; 0,00 TL puan satırı atlanır', function () {
    var r = P.parseTextLines(T, -1), by = {}; r.rows.forEach(function (x) { by[x.description.slice(0, 12)] = x; });
    eq(by['2344 şube-he'].amount, 5105701); ok(P.isCardPayment(by['2344 şube-he'].description));
    eq(by['MONEYPAY/MİG'].amount, 29997); eq(by['BIM A.S.9553'].amount, -18550);
    var u = r.rows.filter(function (x) { return /UĞUR/.test(x.description); })[0]; eq(u.amount, -1777777); eq(L.detectInstallment(u.description), { no: 4, count: 9 }); ok(/160\.000,00/.test(u.description) && !/^27\/07/.test(u.description));
    var t = r.rows.filter(function (x) { return /TRENDYOL/.test(x.description); })[0]; eq(t.amount, -940736, 'Bankkart Lira sütunu (250,00) taksit sanılmaz'); eq(L.detectInstallment(t.description), { no: 1, count: 6 });
    var g = r.rows.filter(function (x) { return /GIB/.test(x.description); })[0]; eq(g.amount, -13362); eq(L.detectInstallment(g.description), { no: 4, count: 4 }); ok(!/^Sonradan Taksit/.test(g.description));
    ok(!r.rows.some(function (x) { return /IHH/.test(x.description); }), '0,00 TL satırı yok');
  });
  test('Sayfa geçişinde tekrar eden satır bir kez sayılır; aynı sayfadaki aynı iki harcama ikisi de kalır; toplam: TL dönem borcu (USD ve faiz cümlesi değil)', function () {
    var r = P.parseTextLines(T, -1); eq(r.rows.filter(function (x) { return /L643/.test(x.description); }).length, 1); ok(r.rows.some(function (x) { return /KOTON/.test(x.description); }));
    var r2 = P.parseTextLines('01/01/2026 KONBELTAŞ 45,00\n01/01/2026 KONBELTAŞ 45,00', -1); eq(r2.rows.length, 2);
    eq(r.totals.map(function (x) { return x.amount; }), [3523397]);
  });
  test('Ekstre satıcıları kategorilenir: Migros One, LC Waikiki, yemek/kafe, petrol, sigorta/TT Net/Enerya, eğlence/abonelik; gelen iade harcama kategorisini korur', function () {
    var c = function (d, a) { return P.suggestCategory(d, a == null ? -100 : a); };
    eq(c('MONEYPAY/MİGROSONE İSTANBUL TR'), 'Market'); eq(c('LCWAİKİKİ KONYA ALAA KONYA'), 'Giyim'); eq(c('KOFTECI YUSUF AS KON KONYA'), 'Yeme-içme'); eq(c('AVCAN GIDA VE PETRO KONYA'), 'Ulaşım');
    eq(c('TT NET ANONIM STI İSTANBUL'), 'Faturalar'); eq(c('AHLPAY /ENERYA KONYA KONYA'), 'Faturalar'); eq(c('TURKONAY/KONAS SIG KONYA'), 'Faturalar'); eq(c('PERPLEXITY PRO 5102700840'), 'Abonelik/Eğlence'); eq(c('MONEYPAY/MİGROSONE İSTANB Satis Iade', 29997), 'Market');
  });
  test('Sürüm 8.16.1; migrate/bgwatch/portföy iş akışı değişmedi', function () {
    var idx = rd('index.html'), sw = rd('sw.js');
    eq(IB.APP_VERSION, '8.16.1'); ok(/VERSION = '8\.16\.1'/.test(sw)); ok((idx.match(/\?v=8\.16\.1/g) || []).length >= 63 && idx.indexOf('?v=8.16.0') < 0);
    var d = require('child_process').execSync('git diff 9e176d03 -- js/migrate.js js/bgwatch.js js/bgwatch-ui.js .github/workflows/market-portfolio.yml', { cwd: ROOT }).toString(); eq(d, '');
  });
  return Promise.all(tests.map(function (t) { return Promise.resolve().then(t.fn).then(function () { return { name: t.name, ok: true }; }, function (e) { return { name: t.name, ok: false, err: e.message }; }); }));
};
if (require.main === module) module.exports.run().then(function (r) { var p = r.filter(function (x) { return x.ok; }).length; r.forEach(function (x) { console.log((x.ok ? '✓ ' : '✗ ') + x.name + (x.ok ? '' : '  → ' + x.err)); }); console.log(p + '/' + r.length); process.exit(p === r.length ? 0 : 1); });
