/* v8.16.1 testleri: Ekstre detayı / ekstre okuyucu — banka dökümünde kart ödemesi tanıma (transfer, gider değil), kart eşleştirme (son 4 hane),
 * ekstre dönemi hesabı, kart ekstre görünümü (kategori toplamları, taksit, borç kontrolü, ödenen/kalan, "ekstre detayı bekleniyor"), çift sayım yok;
 * banka dökümü kategori kuralları (maaş Sağlık değil, kira FAST, bağış); arayüz bağlantıları; sürüm. */
'use strict';
var fs = require('fs'), path = require('path');
module.exports.run = function () {
  var ST = require('../js/statements.js'), P = require('../js/importparse.js'), C = require('../js/calc.js'), S = require('../js/sample.js'), IB = require('../js/inbox.js');
  var ROOT = path.join(__dirname, '..'), tests = [];
  function test(name, fn) { tests.push({ name: name, fn: fn }); }
  function ok(c, msg) { if (!c) throw new Error(msg || 'koşul sağlanmadı'); }
  function eq(a, b, msg) { var X = JSON.stringify(a), Y = JSON.stringify(b); if (X !== Y) throw new Error((msg || '') + ' beklenen ' + Y + ', gelen ' + X); }
  function rd(f) { return fs.readFileSync(path.join(ROOT, f), 'utf8'); }
  var PAY = 'KK TAHSİLAT KART NO: 6502 **** **** 0729', ATM = 'ATM QR ILE PARA ÇEKME HESAP NO:6500 **** **** 5279 ATM: Z2240171 JOURNAL NO:322';
  function card(id, name, sday, extra) { var a = { id: id, name: name, type: 'card', currency: 'TRY', balance: 0, inNetWorth: true, card: { statementDay: sday, dueDay: 15, limit: 0, statementDebt: 0, statementYm: null, paid: 0, remindDays: 3 } }; if (extra) Object.keys(extra).forEach(function (k) { a.card[k] = extra[k]; }); return a; }
  function tx(id, date, desc, amount, cat, more) { var t = { id: id, date: date, description: desc, amount: amount, category: cat, source: 't' }; if (more) Object.keys(more).forEach(function (k) { t[k] = more[k]; }); return t; }

  test('Kart ödemesi tanıma: KK TAHSİLAT / kredi kartı ödemesi evet; ATM, sanal POS (banka kartı) hayır; son 4 hane ve kart eşleşmesi', function () {
    ok(ST.isCardPaymentRow(PAY)); ok(ST.isCardPaymentRow('Kredi Kartı Ödemesi 4543')); ok(ST.isCardPaymentRow('KK ÖDEME ****1234'));
    ok(!ST.isCardPaymentRow(ATM)); ok(!ST.isCardPaymentRow('SANAL POS ALIŞVERİŞ (YURTİÇİ) KART NO: 6500 **** **** 5279 İHH')); ok(!ST.isCardPaymentRow('MİGROS KONYA'));
    ok(P.isCardPayment(PAY) && !P.isCardPayment(ATM), 'içe aktarma ayrıştırıcısı da aynı kuralı kullanır');
    eq(ST.last4(PAY), '0729'); eq(ST.last4('MİGROS'), null);
    var a = card('c1', 'Ziraat Kredi Kartı ••0729', 1), b = card('c2', 'Bonus', 1, { last4: '1111' });
    eq(ST.cardLast4(a), '0729'); eq(ST.cardLast4(b), '1111'); eq(ST.matchCard(PAY, [b, a]).id, 'c1'); eq(ST.matchCard('KK ÖDEME', [a]).id, 'c1', 'tek kart varsa o'); eq(ST.matchCard(PAY, [b]), null, 'yanlış karta bağlanmaz');
  });
  test('Ekstre dönemi: kesim gününe kadar yapılan harcama o ayın, sonrası gelecek ayın ekstresi; ödeme kesimden sonra ise o ayın, önce ise önceki ayın; belge başlığından kesim/son ödeme', function () {
    eq(ST.stmtForPurchase('2026-11-05', 10), '2026-11'); eq(ST.stmtForPurchase('2026-11-10', 10), '2026-11'); eq(ST.stmtForPurchase('2026-11-12', 10), '2026-12');
    eq(ST.stmtForPurchase('2026-12-20', 10), '2027-01', 'yıl devri');
    eq(ST.stmtForPayment('2026-11-20', 10), '2026-11'); eq(ST.stmtForPayment('2026-11-05', 10), '2026-10'); eq(ST.stmtForPayment('2026-01-15', 1), '2026-01');
    var h = ST.parseHeader('ZİRAAT KART EKSTRESİ\nHesap Kesim Tarihi: 05.11.2026\nSon Ödeme Tarihi : 15.11.2026\nDönem Borcu 1.234,56', P.parseDate);
    eq(h, { cutoff: '2026-11-05', due: '2026-11-15' }); eq(ST.parseHeader('alakasız metin', P.parseDate), { cutoff: null, due: null });
  });
  test('Ekstre görünümü: kategori toplamları, iade, taksit, ekstre borcu kontrolü, ödenen/kalan; ödeme var detay yok → "Ekstre detayı bekleniyor"', function () {
    var c = card('c1', 'Kart ••0729', 5, { statements: { '2026-11': { total: 300000, cutoff: '2026-11-05', due: '2026-11-15' } } });
    var s = { accounts: [{ id: 'b1', name: 'Ziraat', type: 'bank', currency: 'TRY', balance: 0 }, c], transactions: [
      tx('l1', '2026-10-20', 'MİGROS', -100000, 'Market', { accountId: 'c1', stmt: '2026-11' }),
      tx('l2', '2026-10-28', 'TEKNOSA 2/6 TAKSİT', -150000, 'Alışveriş', { accountId: 'c1', stmt: '2026-11' }),
      tx('l3', '2026-11-02', 'SHELL', -60000, 'Ulaşım', { accountId: 'c1' }), // etiketsiz: kesim (5) öncesi → Kasım
      tx('l4', '2026-11-03', 'İADE MİGROS', 10000, 'Market', { accountId: 'c1' }),
      tx('l5', '2026-11-04', 'ÖDEME TEŞEKKÜRLER', 200000, 'Transfer', { accountId: 'c1' }), // ekstredeki ödeme satırı: sayılmaz
      tx('p1', '2026-11-15', PAY, -200000, 'Transfer', { accountId: 'b1', cardPay: { cardId: 'c1', stmt: '2026-11' } }),
      tx('p2', '2026-10-15', PAY, -50000, 'Transfer', { accountId: 'b1', cardPay: { cardId: 'c1', stmt: null } }) // dönem: ödeme kuralı → Eylül (15 < kesim? hayır, 15 ≥ 5 → Ekim)
    ] };
    var ps = ST.periods(s, c); eq(ps.map(function (p) { return p.ym; }), ['2026-11', '2026-10']);
    var n = ps[0]; eq(n.lines.length, 4); eq(n.spend, 310000); eq(n.refunds, 10000); eq(n.net, 300000); eq(n.total, 300000); eq(n.diff, 0);
    eq(n.cats, [{ cat: 'Alışveriş', amount: 150000 }, { cat: 'Market', amount: 100000 }, { cat: 'Ulaşım', amount: 60000 }]);
    eq(n.inst.length, 1); eq([n.inst[0].no, n.inst[0].count], [2, 6]); eq(n.paid, 200000); eq(n.remaining, 100000); eq(n.status, 'partial'); eq(n.info.due, '2026-11-15');
    var o = ps[1]; eq(o.status, 'waiting'); eq(ST.STATUS[o.status], 'Ekstre detayı bekleniyor'); eq(o.paid, 50000); eq(o.lines.length, 0);
    s.transactions.push(tx('p3', '2026-11-20', PAY, -100000, 'Transfer', { accountId: 'b1', cardPay: { cardId: 'c1', stmt: '2026-11' } }));
    var n2 = ST.periods(s, c)[0]; eq(n2.remaining, 0); eq(n2.status, 'paid'); eq(ST.STATUS.paid, 'Ödendi ✓');
  });
  test('Çift sayım yok: kart ödemesi (Transfer) aylık gidere girmez, harcama yalnızca kart satırlarında bir kez sayılır', function () {
    var txs = [tx('l1', '2026-11-02', 'MİGROS', -100000, 'Market', { accountId: 'c1', stmt: '2026-11' }), tx('p1', '2026-11-15', PAY, -100000, 'Transfer', { accountId: 'b1', cardPay: { cardId: 'c1', stmt: '2026-11' } })];
    var a = C.monthActuals(txs, '2026-11'); eq(a.expense, 100000); eq(a.byCategory, { Market: 100000 });
  });
  test('Banka dökümü kategorileri: kart ödemesi Transfer; maaş/ek ödeme hastaneden gelse de Gelir (Sağlık değil); ATM Nakit çekim; "ev kirasıFAST" Kira/Konut; bağış; yurt ücreti', function () {
    eq(P.suggestCategory(PAY, -3489398), 'Transfer'); eq(P.suggestCategory(ATM, -50000), 'Nakit çekim');
    eq(P.suggestCategory('MAAŞ İÇİN YATAN 2611207475 15.11.2026 T.C. SAĞLIK BAKANLIĞI KONYA ŞEHİR HASTANESİ', 7670947), 'Gelir');
    eq(P.suggestCategory('2026 EKİM AYI TEŞVİK EK ÖDEMESİ MESAİ İÇİ T.C. SAĞLIK BAKANLIĞI KONYA ŞEHİR HASTANESİ', 597766), 'Gelir');
    eq(P.suggestCategory('Türkiye İş Bankası A.Ş./TR91-Nevzat B/meram studio daire 25 ev kirasıFAST işlemi', -1500000), 'Kira/Konut');
    eq(P.suggestCategory('Kuveyt Türk Katılım Bankası A.Ş./TR39-Nurullah Tedik Yurt ÜcretiFAST işlemi', -800000), 'Kira/Konut');
    eq(P.suggestCategory('İHH/ NURULLAH TEDİK Internet Tahsilatı', -100000), 'Bağış/Zekat'); eq(P.suggestCategory('MİGROS İADE', 5000), 'Market', 'iade artı tutarda da kategorisini korur');
  });
  test('Arayüz: içe aktarmada hesap seçimi + kart ödemesi bağlama (yoksa tek tıkla kart), ekstre okuyucu (yükle/yapıştır), kart altında Ekstreler, işlem satırında durum + "Ekstreyi oku"', function () {
    var app = rd('js/app.js'), idx = rd('index.html'), sw = rd('sw.js'), help = rd('js/help.js');
    ok(/id="rv-acc"/.test(app) && /id="rv-paycard"/.test(app) && /data-act="rv-newacc"/.test(app) && /data-act="rv-newcard"/.test(app), 'hesap/kart bağlama');
    ok(/STM\.isCardPaymentRow\(x\.description\)\) \{ x\.cardPay = true; x\.category = 'Transfer'/.test(app), 'kart ödemesi satırı Transfer');
    ok(/tx\.cardPay = \{ cardId: pc \? pc\.id : null, stmt: pc \? STM\.stmtForPayment/.test(app) && /tx\.accountId = cardId; tx\.stmt = stmtYm;/.test(app), 'kayıtta ödeme ve ekstre satırı bağlanır');
    ok(/cc\.card\.statements\[stmtYm\] = \{ total:/.test(app) && /pt\.cardPay = \{ cardId: cardId, stmt: stmtYm \}/.test(app), 'ekstre özeti ve bağlı ödeme');
    ok(/'stmt-read': function/.test(app) && /stmtTarget = \{ cardId: cid, ym: ym, payId: pid \}/.test(app) && /id="stmt-text"/.test(app) && /'stmt-paste': function/.test(app), 'ekstre okuyucu');
    ok(/function cardStatementsHtml\(a\)/.test(app) && /cardStatementsHtml\(a\) \+ '<\/section>'/.test(app) && /ekstre detayı bekleniyor/.test(app), 'kartın Ekstreler bölümü');
    ok(/cardPayHtml\(t, stmtCache\)/.test(app) && /data-paycard=/.test(app), 'işlem satırı');
    ok(/js\/statements\.js\?v=8\.16\.1/.test(idx) && idx.indexOf('statements.js') < idx.indexOf('js/app.js') && /'statements'/.test(sw), 'yüklenir ve çevrimdışı önbellekte');
    ok(/'Ekstre okuyucu'/.test(help) && /'Hesap bağlantısı'/.test(help) && /'Ekstre dönemi'/.test(help));
  });
  test('Veri doğrulama ekstre alanlarını korur (card.statements, card.last4, tx.cardPay, tx.stmt)', function () {
    var s = S.emptyState('2026-11'); s.isExample = false;
    s.accounts = [{ id: 'c1', name: 'Kart', type: 'card', currency: 'TRY', balance: 0, emergency: false, inNetWorth: true, risk: 'safe', card: { statementDay: 1, dueDay: 15, limit: 0, statementDebt: 0, statementYm: null, paid: 0, remindDays: 3, last4: '0729', statements: { '2026-11': { total: 100, cutoff: null, due: null } } } }];
    s.transactions = [tx('p1', '2026-11-15', PAY, -100, 'Transfer', { cardPay: { cardId: 'c1', stmt: '2026-11' } }), tx('l1', '2026-11-01', 'X', -100, 'Market', { accountId: 'c1', stmt: '2026-11' })];
    var v = S.validateState(JSON.parse(JSON.stringify(s)));
    eq(v.accounts[0].card.last4, '0729'); eq(v.accounts[0].card.statements['2026-11'].total, 100); eq(v.transactions.filter(function (t) { return t.id === 'p1'; })[0].cardPay, { cardId: 'c1', stmt: '2026-11' }); eq(v.transactions.filter(function (t) { return t.id === 'l1'; })[0].stmt, '2026-11');
  });
  test('Sürüm 8.16.1; migrate/bgwatch/portföy iş akışı değişmedi', function () {
    var idx = rd('index.html'), sw = rd('sw.js');
    eq(IB.APP_VERSION, '8.16.1'); ok(/VERSION = '8\.16\.1'/.test(sw)); ok((idx.match(/\?v=8\.16\.1/g) || []).length >= 63 && idx.indexOf('?v=8.15' + '.1') < 0);
    var d = require('child_process').execSync('git diff 9e176d03 -- js/migrate.js js/bgwatch.js js/bgwatch-ui.js .github/workflows/market-portfolio.yml', { cwd: ROOT }).toString(); eq(d, '');
  });
  return Promise.all(tests.map(function (t) { return Promise.resolve().then(t.fn).then(function () { return { name: t.name, ok: true }; }, function (e) { return { name: t.name, ok: false, err: e.message }; }); }));
};
if (require.main === module) module.exports.run().then(function (r) { var p = r.filter(function (x) { return x.ok; }).length; r.forEach(function (x) { console.log((x.ok ? '✓ ' : '✗ ') + x.name + (x.ok ? '' : '  → ' + x.err)); }); console.log(p + '/' + r.length); process.exit(p === r.length ? 0 : 1); });
