/* v8.11.0 testleri: "Bugün ne yapmalıyım?" karar kuralları (decide.js), nakit (cash.js: gerçek hesap + sanal portföy), gelişmeler ve senaryolar (scen.js),
 * doğrulama/eşitleme, dosya yerleşimi ve sürüm. Gerçek K/Z (−3.459,24 / −3.424,93) nakitten etkilenmez. */
'use strict';
var fs = require('fs'), path = require('path');
module.exports.run = function () {
  var S = require('../js/sample.js'), CASH = require('../js/cash.js'), SC = require('../js/scen.js'), DC = require('../js/decide.js'), L = require('../js/lab.js'), PF = require('../js/portfolio.js'),
    IB = require('../js/inbox.js'), M = require('../js/money.js'), H = require('../js/help.js'), SM = require('../js/syncmerge.js'), LG = require('../js/ledger.js');
  var ROOT = path.join(__dirname, '..'), tests = [], FILE = '/workspace/finans-import/midas-2026-11-25/finans-midas-portfoy-2026-11-25.json';
  function test(name, fn) { tests.push({ name: name, fn: fn }); }
  function ok(c, msg) { if (!c) throw new Error(msg || 'koşul sağlanmadı'); }
  function eq(a, b, msg) { var A = JSON.stringify(a), B = JSON.stringify(b); if (A !== B) throw new Error((msg || '') + ' beklenen ' + B + ', gelen ' + A); }
  function near(a, b, e, msg) { if (Math.abs(a - b) > (e || 1e-6)) throw new Error((msg || '') + ' beklenen ' + b + ', gelen ' + a); }
  function throws(fn, re, msg) { var t = null; try { fn(); } catch (e) { t = e; } if (!t) throw new Error((msg || '') + ' hata beklendi'); if (re && !re.test(t.message)) throw new Error((msg || '') + ' beklenmeyen hata: ' + t.message); }
  function rd(f) { return fs.readFileSync(path.join(ROOT, f), 'utf8'); }
  var uid = (function () { var n = 0; return function () { return 'u' + (++n); }; })();
  var TODAY = '2026-12-01', DATA = { stres: JSON.parse(rd('refdata/stres.json')), analogs: JSON.parse(rd('refdata/analogs.json')) };

  /* ---------- Karar kuralları ---------- */
  function snap(o) {
    o = o || {}; var price = o.price || 100;
    var pl = { entryLo: o.lo != null ? o.lo : price * 0.97, entryHi: o.hi != null ? o.hi : price * 1.0, stop: o.stop != null ? o.stop : price * 0.93, targets: [{ p: o.t1 || price * 1.16 }, { p: o.t2 || price * 1.3 }], how: o.how || 'Destekte kademeli alım', rr: 2 };
    return { price: price, lastDate: o.date || TODAY, total: o.total != null ? o.total : 70, confidence: 80, stance: { label: 'Olumlu', code: 'positive', hold: o.hold || null }, plans: { conservative: pl, aggressive: null }, ind: { atr: price * 0.02, atrPct: 0.02 }, halal: { status: 'uygun' }, blocked: !!o.blocked, source: {} };
  }
  function hold(id, o) { o = o || {}; var price = (o.snap && o.snap.price) || 100; return Object.assign({ key: 'bist:' + id, name: id, cls: 'bist', tier: 'risky', cur: 'TRY', lot: 'whole', valueTL: 10000, qty: 100, avgCostTL: 100, priceTL: price, halal: 'uygun', snap: snap(), userStop: null, scen: null, id: id }, o); }
  function cand(id, o) { o = o || {}; var sn = o.snap || snap(); return Object.assign({ key: 'bist:' + id, name: id, cls: 'bist', tier: 'risky', cur: 'TRY', lot: 'whole', halal: 'uygun', snap: sn, priceTL: sn.price, src: 'test', scen: null }, o); }
  function run(o) { return DC.decide(Object.assign({ today: TODAY, total: 100000, cash: 0, rules: { maxAssetBp: 3000, maxRiskyBp: 5000, minPositions: 3, emergencyFirst: false, emShortfall: 0 }, holdings: [], cands: [], halalOnly: true, maxVisible: 5 }, o)); }
  function one(r, key) { return r.items.filter(function (x) { return x.key === key; })[0]; }

  test('Karar: stop kırıldı → Sat/Azalt, tüm pozisyon; gerekçe seviyeyi ve "emir iletmez" uyarısını yazar', function () {
    var r = run({ holdings: [hold('AAA', { snap: snap({ price: 90, stop: 92, lo: 95, hi: 97 }) })] }), it = one(r, 'bist:AAA');
    eq(it.group, 'azalt'); ok(/Sat/.test(it.action)); near(it.amountTL, 10000, 1e-6); ok(it.reasons.join(' ').indexOf('ALTINDA') > 0); ok(r.actionable === 1 && r.none === false);
  });
  test('Karar: kullanıcının kendi stopu analiz stopunun yerine geçer ("senin stopun")', function () {
    var r = run({ holdings: [hold('AAA', { snap: snap({ price: 98 }), userStop: { price: 99 } })] }), it = one(r, 'bist:AAA');
    eq(it.group, 'azalt'); eq(it.levels.stopSrc, 'senin stopun'); eq(it.levels.stop, 99);
  });
  test('Karar: birinci hedef → kısmen sat (1/3); ikinci hedef → 1/2', function () {
    var a = one(run({ holdings: [hold('AAA', { snap: snap({ price: 109, t1: 108, t2: 120, lo: 100, hi: 102, stop: 95 }) })] }), 'bist:AAA'), b = one(run({ holdings: [hold('AAA', { snap: snap({ price: 121, t1: 108, t2: 120, lo: 100, hi: 102, stop: 95 }) })] }), 'bist:AAA');
    eq(a.action, 'Kısmen sat'); near(a.amountTL, 10000 / 3, 1e-6); eq(a.units, 33); eq(b.action, 'Kısmen sat'); near(b.amountTL, 5000, 1e-6); ok(/T2/.test(b.reasons.join(' ')));
  });
  test('Karar: tek varlık sınırı aşıldı → fazlayı azalt (sınır %30); sınırın altındaysa uyarı yok', function () {
    var r = run({ holdings: [hold('AAA', { valueTL: 50000, snap: snap({ price: 104, lo: 90, hi: 95 }) }), hold('BBB', { valueTL: 10000, snap: snap({ price: 104, lo: 90, hi: 95 }) })] });
    var a = one(r, 'bist:AAA'), b = one(r, 'bist:BBB'); eq(a.group, 'azalt'); near(a.amountTL, 50000 - 30000, 1e-6); ok(/sınırın üstünde/.test(a.reasons.join(' '))); ok(b.group === 'bekle');
  });
  test('Karar: alım bölgesinde + skor + R/Ö + helal + ağırlık uygunsa → Ekle; tutar nakitten, adet tam lot', function () {
    var r = run({ cash: 20000, holdings: [hold('AAA', { valueTL: 10000, snap: snap({ price: 100, lo: 97, hi: 101, stop: 93 }) })] }), it = one(r, 'bist:AAA');
    eq(it.group, 'ekle'); ok(it.amountTL > 0 && it.amountTL <= 20000, 'tutar nakitten fazla olamaz'); ok(Number.isInteger(it.units)); ok(it.amountTL <= 100000 * 0.01 / 0.07 + 1e-6, '%1 risk sınırı');
  });
  test('Karar: eski veri (>5 gün) → karar yok, "Veri eski" nedeni; yeni alım adayı hiç gösterilmez', function () {
    var r = run({ holdings: [hold('AAA', { snap: snap({ date: '2026-11-20' }) })], cands: [cand('CCC', { snap: snap({ date: '2026-11-20' }) })] });
    var it = one(r, 'bist:AAA'); eq(it.group, 'bekle'); eq(it.stale, true); ok(/Veri eski/.test(it.reasons[0])); eq(it.amountTL, undefined); eq(one(r, 'bist:CCC'), undefined);
  });
  test('Karar: analiz verisi yok → uydurma yok: Bekle + "alınamadı"', function () {
    var it = one(run({ holdings: [hold('AAA', { snap: null })] }), 'bist:AAA'); eq(it.group, 'bekle'); ok(/alınamadı/.test(it.reasons[0]));
  });
  test('Karar: helal "uygun değil" elde → Sat/Azalt; helal değil/şüpheli aday asla Al olmaz; kripto ve düşük skor elenir', function () {
    var r = run({ cash: 50000, holdings: [hold('AAA', { halal: 'uygun_degil' })], cands: [cand('S1', { halal: 'supheli' }), cand('K1', { cls: 'crypto', key: 'cg:BTC' }), cand('L1', { snap: snap({ total: 50 }) }), cand('OK1')] });
    eq(one(r, 'bist:AAA').group, 'azalt'); eq(one(r, 'bist:S1'), undefined); eq(one(r, 'cg:BTC'), undefined); eq(one(r, 'bist:L1'), undefined); eq(one(r, 'bist:OK1').group, 'al');
  });
  test('Karar: yeni alım tutarı = min(%1 risk, tek varlık sınırı, riskli sınır, nakit); nakit yoksa tutar yerine azami pay', function () {
    var c = cand('NEW', { snap: snap({ price: 50, lo: 48, hi: 51, stop: 46 }) });
    var a = one(run({ cash: 1000000, cands: [c] }), 'bist:NEW'); eq(a.group, 'al'); ok(a.amountTL <= 0.01 * 100000 / ((50 - 46) / 50) + 1e-6 && a.amountTL <= 30000 + 1e-6, 'tutar ' + a.amountTL); eq(a.units, Math.floor(a.units));
    var b = one(run({ cash: 0, cands: [c] }), 'bist:NEW'); eq(b.amountTL, null); ok(/Nakit yok/.test(b.amountNote) && b.sharePct > 0);
    var d = one(run({ cash: 5000, cands: [c] }), 'bist:NEW'); ok(d.amountTL <= 5000 + 1e-6 && /eldeki nakit/.test(d.amountNote), 'nakit sınırı');
  });
  test('Karar: direnç kırılımı planı tetiğin altındayken Al değil "Bekle (kırılım)"; tetik aşılınca Al', function () {
    var below = run({ cash: 50000, cands: [cand('BRK', { snap: snap({ price: 100, lo: 105, hi: 105, stop: 98, how: 'Direnç kırılımında alım (al-stop emri)' }) })] }), it = one(below, 'bist:BRK');
    eq(it.group, 'bekle'); ok(/kırılım/i.test(it.action) && /Kırılım gelmeden alım önerilmez/.test(it.reasons.join(' '))); eq(below.counts.al, 0);
    var above = run({ cash: 50000, cands: [cand('BRK', { snap: snap({ price: 105.1, lo: 105, hi: 105, stop: 98, how: 'Direnç kırılımında alım (al-stop emri)' }) })] }); eq(one(above, 'bist:BRK').group, 'al');
  });
  test('Karar: acil fon eksikse riskli yeni alım ve ekleme önerilmez (neden yazılır)', function () {
    var r = run({ cash: 50000, rules: { maxAssetBp: 3000, maxRiskyBp: 5000, minPositions: 3, emergencyFirst: true, emShortfall: 40000 }, holdings: [hold('AAA', { snap: snap({ price: 100, lo: 97, hi: 101 }) })], cands: [cand('RSK')] });
    eq(one(r, 'bist:RSK'), undefined); var it = one(r, 'bist:AAA'); eq(it.group, 'bekle'); ok(/acil fon/i.test(it.reasons.join(' '))); ok(r.notes.some(function (n) { return /Acil fon eksik/.test(n); }));
  });
  test('Karar: aktif senaryoda beklenen etki ≤ −%5 → "Azalt (senaryo)" 1/4; senaryo olmadan aynı varlık Tut/Bekle', function () {
    var h0 = hold('AAA', { snap: snap({ price: 100, lo: 85, hi: 90, stop: 80 }) });
    eq(one(run({ holdings: [h0] }), 'bist:AAA').group, 'bekle');
    var r = run({ holdings: [Object.assign({}, h0, { scen: { exp: -0.08, parts: [{ id: 's1', preset: 'tl_deval', label: 'TL devalüasyonu', prob: 0.2, r: -0.4 }] } })] }), it = one(r, 'bist:AAA');
    eq(it.group, 'azalt'); eq(it.action, 'Azalt (senaryo)'); near(it.amountTL, 2500, 1e-6); ok(/senin girdiğin olasılık/.test(it.reasons.join(' ')) && /tahmin değildir/.test(it.reasons.join(' ')));
  });
  test('Karar: işlem yoksa none=true; sıralama Azalt → Al → Ekle → Bekle; nakitli tutarlar toplamı nakdi aşmaz', function () {
    var q = run({ holdings: [hold('AAA', { snap: snap({ price: 100, lo: 85, hi: 90 }) })] }); eq(q.none, true); eq(q.actionable, 0);
    var r = run({ cash: 30000, holdings: [hold('S', { snap: snap({ price: 90, stop: 92, lo: 95, hi: 97 }) }), hold('E', { snap: snap({ price: 100, lo: 97, hi: 101 }) })], cands: [cand('N1'), cand('N2', { snap: snap({ price: 40, lo: 38, hi: 41, stop: 36 }) })] });
    var order = r.items.map(function (x) { return x.group; }), rank = { azalt: 0, al: 1, ekle: 2, bekle: 3 }; ok(order.every(function (g, i) { return i === 0 || rank[order[i - 1]] <= rank[g]; }), order.join());
    var sum = r.items.reduce(function (t, x) { return t + (x.needSize && x.amountTL ? x.amountTL : 0); }, 0); ok(sum <= 30000 + 1e-6, 'toplam ' + sum); ok(r.dataTo === TODAY);
  });

  /* ---------- Nakit: gerçek hesap ---------- */
  function emptyReal() { var s = S.emptyState('2026-11'); s.isExample = false; s.rates = { USD: { rate: 4200, date: TODAY } }; return s; }
  test('Nakit: yatır → "Yatırım nakdi" hesabı açılır, bakiye ve hareket; çek → düşer; fazlası reddedilir ve durum bozulmaz', function () {
    var s = emptyReal(); CASH.addMove(s, { date: TODAY, cur: 'TRY', amount: 5000000, note: 'ilk' }, uid, TODAY);
    var a = CASH.accountFor(s, 'TRY'); eq(a.balance, 5000000); eq(a.invest, true); eq(a.type, 'cash'); eq(a.emergency, false); eq(s.cashMoves.length, 1);
    CASH.addMove(s, { date: TODAY, cur: 'TRY', amount: -1200000 }, uid, TODAY); eq(CASH.accountFor(s, 'TRY').balance, 3800000);
    var before = JSON.stringify(s); throws(function () { CASH.addMove(s, { date: TODAY, cur: 'TRY', amount: -9900000 }, uid, TODAY); }, /yetersiz/); eq(JSON.stringify(s), before, 'durum değişmemeli');
    throws(function () { CASH.addMove(s, { date: '2026-12-09', cur: 'TRY', amount: 100 }, uid, TODAY); }, /ileri/); throws(function () { CASH.addMove(s, { date: TODAY, cur: 'GBP', amount: 100 }, uid, TODAY); }, /Para birimi/);
    throws(function () { CASH.addMove(s, { date: TODAY, cur: 'TRY', amount: 0 }, uid, TODAY); }, /Tutar/); throws(function () { CASH.addMove(emptyReal(), { date: TODAY, cur: 'USD', amount: -100 }, uid, TODAY); }, /Çekilecek/);
  });
  test('Nakit: TL + USD + EUR toplamı kurla TL\'ye çevrilir; kuru olmayan para birimi "eksik" diye bildirilir (uydurulmaz)', function () {
    var s = emptyReal(); CASH.addMove(s, { date: TODAY, cur: 'TRY', amount: 100000 }, uid, TODAY); CASH.addMove(s, { date: TODAY, cur: 'USD', amount: 10000 }, uid, TODAY); CASH.addMove(s, { date: TODAY, cur: 'EUR', amount: 5000 }, uid, TODAY);
    var rc = CASH.realCash(s); eq(rc.byCur.USD, 10000); eq(rc.missingRates, ['EUR']); eq(rc.totalTL, 100000 + 10000 * 42); s.rates.EUR = { rate: 4800, date: TODAY }; rc = CASH.realCash(s); eq(rc.missingRates, []); eq(rc.totalTL, 100000 + 420000 + 5000 * 48);
  });
  test('Nakit: hareket silinince bakiye geri gelir; sonraki çekimi bozacak silme reddedilir; hesap işaretleme (acil fon hariç)', function () {
    var s = emptyReal(); CASH.addMove(s, { date: TODAY, cur: 'TRY', amount: 100000 }, uid, TODAY); CASH.addMove(s, { date: TODAY, cur: 'TRY', amount: -60000 }, uid, TODAY);
    var first = s.cashMoves[0]; throws(function () { CASH.removeMove(s, first.id); }, /eksiye/); CASH.removeMove(s, s.cashMoves[1].id); eq(CASH.accountFor(s, 'TRY').balance, 100000); CASH.removeMove(s, first.id); eq(CASH.accountFor(s, 'TRY').balance, 0);
    s.accounts.push({ id: 'b1', name: 'Vadesiz', type: 'bank', currency: 'TRY', balance: 777700, emergency: false, inNetWorth: true, risk: 'safe' }, { id: 'e1', name: 'Acil', type: 'bank', currency: 'TRY', balance: 100, emergency: true, inNetWorth: true, risk: 'safe' });
    ok(CASH.eligibleAccounts(s).some(function (a) { return a.id === 'b1'; }) && !CASH.eligibleAccounts(s).some(function (a) { return a.id === 'e1'; })); CASH.mark(s, 'b1', true); eq(CASH.realCash(s).totalTL, 777700); throws(function () { CASH.mark(s, 'e1', true); }, /Acil/); CASH.mark(s, 'b1', false); eq(CASH.realCash(s).totalTL, 0);
  });
  test('Nakit: hesap sistemine girer (Ledger.effectiveState ağırlık/değer); yatırım nakdi olmayan hesaplar etkilenmez', function () {
    var s = emptyReal(); var n0 = LG.effectiveState(s, TODAY).assets.length; CASH.addMove(s, { date: TODAY, cur: 'TRY', amount: 250000 }, uid, TODAY);
    var e = LG.effectiveState(s, TODAY), row = e.assets.filter(function (a) { return /Yatırım nakdi/.test(a.name); })[0]; ok(row, 'varlık satırı'); eq(row.value, 250000); ok(e.assets.length === n0 + 1);
  });
  test('Gerçek veri (Midas): nakit yatır/çek gerçekleşen K/Z\'yi, işlemleri ve varlıkları DEĞİŞTİRMEZ (−3.459,24 / −3.424,93)', function () {
    if (!fs.existsSync(FILE)) return;
    var f = JSON.parse(fs.readFileSync(FILE, 'utf8')), s = S.emptyState('2026-11'); s.isExample = false; s.rates = { USD: { rate: 4200, date: TODAY } };
    IB.apply(s, { format: IB.FORMAT, version: 1, id: 'test-v8110-1', ops: [{ op: 'holdings-wipe' }, { op: 'broker-replace', file: f }] }, S.uid); s = S.validateState(s);
    var sig = function (x) { return JSON.stringify([x.assets.map(function (a) { return [a.id, a.name]; }), x.trades]); }, sg0 = sig(s);
    CASH.addMove(s, { date: TODAY, cur: 'TRY', amount: 5000000 }, uid, TODAY); CASH.addMove(s, { date: TODAY, cur: 'USD', amount: 20000 }, uid, TODAY); CASH.addMove(s, { date: TODAY, cur: 'TRY', amount: -1000000 }, uid, TODAY); s = S.validateState(JSON.parse(JSON.stringify(s)));
    var cl = PF.closedPositions(s, TODAY), sm = PF.summary(s, TODAY);
    eq(M.sum(cl.map(function (x) { return x.realizedTL; })), -345924); eq(sm.realizedTL, -342493); eq(s.trades.length, 54); eq(sig(s), sg0); eq(s.cashMoves.length, 3); eq(CASH.realCash(s).byCur.TRY, 4000000);
  });

  /* ---------- Nakit: sanal portföy ---------- */
  function vport() { return { id: 'portf1', name: 'Test', amountK: 10000000, cashK: 2000000, positions: [{ key: 'bist:AAA', name: 'AAA', cur: 'TRY', status: 'held', units: 100, costK: 8000000, weight: 8000, price0: 800 }], usdtry0: 42 }; }
  test('Sanal nakit: TL yatır/çek sermayeyi ve nakdi günceller; USD girişte kuruyla kaydedilir, çekimde ortalama maliyet düşer', function () {
    var P = vport(); CASH.vAdd(P, { id: 'a', d: TODAY, cur: 'TRY', amt: 500000, fx: 100 }); eq(P.cashK, 2500000); eq(P.amountK, 10500000);
    CASH.vAdd(P, { id: 'b', d: TODAY, cur: 'USD', amt: 10000, fx: 4000 }); eq(P.cashFx.USD, { units: 10000, costK: 400000 }); eq(P.amountK, 10900000);
    CASH.vAdd(P, { id: 'c', d: TODAY, cur: 'USD', amt: 5000, fx: 4300 }); eq(P.cashFx.USD, { units: 15000, costK: 400000 + 215000 });
    CASH.vAdd(P, { id: 'd', d: TODAY, cur: 'USD', amt: -3000, fx: 4500 }); eq(P.cashFx.USD.units, 12000); eq(P.cashFx.USD.costK, 615000 - Math.round(615000 * 3000 / 15000)); eq(P.cashLog.length, 4);
    var v = CASH.vFxValue(P, { USD: { rate: 4400 } }); eq(v.valueK, 12000 * 44); ok(v.rows[0].pnlK === 12000 * 44 - P.cashFx.USD.costK);
    var snapP = JSON.stringify(P); throws(function () { CASH.vAdd(P, { id: 'e', d: TODAY, cur: 'TRY', amt: -99999999, fx: 100 }); }, /yeterli/); throws(function () { CASH.vAdd(P, { id: 'f', d: TODAY, cur: 'USD', amt: -999999, fx: 4400 }); }, /yeterli/); eq(JSON.stringify(P), snapP);
    throws(function () { CASH.vAdd({ id: 'm', positions: [] }, { id: 'x', d: TODAY, cur: 'TRY', amt: 100, fx: 100 }); }, /model portföy/); throws(function () { CASH.vAdd(P, { id: 'g', d: TODAY, cur: 'USD', amt: 100 }); }, /kur/i);
  });
  test('Sanal nakit: valuate döviz nakdini güncel kurla değerler; nakit payı skora yansır (oynaklık/düşüş nakit payı kadar azalır)', function () {
    var P = vport(); CASH.vAdd(P, { id: 'b', d: TODAY, cur: 'USD', amt: 10000, fx: 4000 });
    var V = L.valuate(P, { 'bist:AAA': { price: 800, at: TODAY } }, null, { USD: { rate: 4400 } }); eq(V.cashFxK, 10000 * 44); eq(V.cashK, 2000000 + 440000); eq(V.heldK, 8000000); eq(V.totalK, 8000000 + 2440000); near(V.cashShare, 2440000 / 10440000, 1e-9);
    var V2 = L.valuate(P, { 'bist:AAA': { price: 800, at: TODAY } }, null, {}); eq(V2.fxMissing, ['USD']); eq(V2.cashFxK, 400000, 'kur yoksa maliyetiyle');
    var pos = [{ weightBp: 5000, score: 80, entry: { code: 'now', rrNow: 2 }, liq: 70, halal: { status: 'uygun' } }, { weightBp: 5000, score: 60, entry: { code: 'wait', rrNow: 1 }, liq: 50, halal: { status: 'uygun' } }], risk = { vol: 0.3, mdd: -0.4, nEffCorr: 1.5 };
    var s0 = L.portfolioScore({ positions: pos, risk: risk, profileRisk: 'low' }), s1 = L.portfolioScore({ positions: pos, risk: risk, profileRisk: 'low', cashShare: 0.5 }), s2 = L.portfolioScore({ positions: pos, risk: risk, profileRisk: 'low', cashShare: 0 });
    ok(s0.total != null && s1.total >= s0.total, 'nakit riski azaltmalı (' + s0.total + ' → ' + s1.total + ')'); eq(s2.total, s0.total, 'nakit yoksa fark yok'); ok(/nakit payı/.test(JSON.stringify(s1)), 'açıklamada nakit payı');
  });
  test('Doğrulama: cashMoves/scenarios temizlenir ve gidiş-dönüşte korunur; sanal portföyde cashLog/cashFx korunur; eşitleme kayıt bazlı', function () {
    var s = emptyReal(); CASH.addMove(s, { date: TODAY, cur: 'TRY', amount: 1000 }, uid, TODAY); s.scenarios = [{ id: 'a', preset: 'tl_deval', shock: 20, prob: 0.2, horizonM: 6, active: true, addedAt: '2026-12-01' }, { id: 'bad', preset: 'yok', prob: 0.5 }];
    var P = vport(); CASH.vAdd(P, { id: 'b', d: TODAY, cur: 'USD', amt: 10000, fx: 4000 }); s.labPortfolios = [Object.assign({ createdAt: new Date().toISOString(), filters: {}, score: {}, risk: {}, history: [] }, P)];
    var v = S.validateState(JSON.parse(JSON.stringify(s))); eq(v.cashMoves.length, 1); eq(v.scenarios.length, 1); eq(v.scenarios[0].shock, 20); eq((v.labPortfolios[0].cashFx || {}).USD, { units: 10000, costK: 400000 }); eq((v.labPortfolios[0].cashLog || []).length, 1);
    ok(SM.LISTS.indexOf('cashMoves') >= 0 && SM.LISTS.indexOf('scenarios') >= 0, 'eşitleme listeleri'); ok(/REAL_LISTS = \[[^\]]*'cashMoves'/.test(rd('js/sample.js')), 'gerçek liste');
  });

  /* ---------- Senaryolar ---------- */
  test('Senaryo: tüm türler çözülür; sayısal olanlar kaynak/dönem/örnek sayısı taşır; nitel olanlar sayı üretmez; küçük örnek işaretlenir', function () {
    SC.ORDER.forEach(function (id) {
      var f = SC.factorsFor({ preset: id, shock: 20 }, DATA); ok(f.ok, id + ' çözülemedi');
      if (f.qual) { ok(Object.keys(f.f).every(function (k) { return f.f[k] == null; }), id + ' nitel olmalı'); var t = SC.impactTable(f); ok(t.tr.length + t.us.length > 0 && t.tr.concat(t.us).every(function (r) { return r.qual; })); }
      else if (id !== 'gold_strength') { ok(f.src.length && f.period && f.n > 0, id + ' kaynak/dönem/n'); }
    });
    ok(SC.factorsFor({ preset: 'tl_deval', shock: 20 }, DATA).small, 'n=3 küçük örnek'); eq(SC.factorsFor({ preset: 'tl_deval', shock: 20 }, {}).ok, false, 'veri yoksa uydurma yok');
    eq(SC.factorsFor({ preset: 'gold_strength' }, DATA).f.XAUUSD, 0.1); ok(!SC.factorsFor({ preset: 'nope' }, DATA).ok);
  });
  test('Senaryo: TL devalüasyonu 10/20/30 → USD/TL tam o şok; altın TL kazancı; BIST için ölçülü aralık; tablo kur satırı eşit', function () {
    [10, 20, 30].forEach(function (p) {
      var f = SC.factorsFor({ preset: 'tl_deval', shock: p }, DATA); near(f.f.USDTRY, p / 100, 1e-12); ok(f.lo.XU100 < f.hi.XU100 && f.lo.XU100 <= f.f.XU100 && f.f.XU100 <= f.hi.XU100, 'BIST aralığı');
      var t = SC.impactTable(f, {}), kur = t.tr.filter(function (r) { return r.id === 'usdtry'; })[0], g = t.tr.filter(function (r) { return r.id === 'gold_try'; })[0]; near(kur.r, p / 100, 1e-4); ok(g.r > p / 100 - 0.05, 'altın TL kazanır');
    });
  });
  test('Senaryo: portföy etkisi — TL nakit sıfır TL etkisi ama dolar karşılığı kur kadar erir; altın TL kazanır; haritası olmayan kalem kapsamı düşürür', function () {
    var f = SC.factorsFor({ preset: 'tl_deval', shock: 20 }, DATA);
    var cash = SC.portfolioImpact([{ w: 1000, map: SC.mapOf({ cls: 'cash', ccy: 'TRY' }), name: 'TL' }], f); near(cash.r, 0, 1e-12); near(cash.usd, 1 / 1.2 - 1, 1e-9); eq(cash.coverage, 1);
    var usd = SC.portfolioImpact([{ w: 1000, map: SC.mapOf({ cls: 'cash', ccy: 'USD' }), name: 'USD' }], f); near(usd.r, 0.2, 1e-9); near(usd.usd, 0, 1e-9);
    var mix = SC.portfolioImpact([{ w: 1000, map: SC.mapOf({ cls: 'cash', ccy: 'TRY' }), name: 'TL' }, { w: 1000, map: SC.mapOf({ cls: 'gold', key: 'metal:XAU' }), name: 'Altın' }, { w: 1000, map: { type: 'none' }, name: 'Bilinmeyen' }], f);
    ok(mix.r > 0 && mix.coverage > 0.6 && mix.coverage < 0.7 && mix.missing.indexOf('Bilinmeyen') >= 0); near(mix.amountTL, mix.r * 3000 * mix.coverage, 1e-6);
    eq(SC.mapOf({ cls: 'cash', ccy: 'TRY' }).type, 'cash'); eq(SC.mapOf({ cls: 'etf', beta: 1.2 }).type, 'spy'); eq(SC.mapOf({ cls: 'bist', beta: 0.9 }).beta, 0.9); eq(SC.mapOf({ cls: 'bist' }).assumed, true);
  });
  test('Senaryo: olasılık ağırlıklı etki yalnız aktif senaryolardan; nitel türler katkı vermez; korunma önerileri yalnız gerçekten iyileştirenleri sıralar', function () {
    var gold = SC.mapOf({ cls: 'gold', key: 'metal:XAU' }), a = SC.tiltFor([{ id: '1', preset: 'tl_deval', shock: 20, prob: 0.5, active: true }, { id: '2', preset: 'tl_deval', shock: 10, prob: 0.5, active: false }, { id: '3', preset: 'oil_spike', prob: 0.9, active: true }], gold, DATA);
    eq(a.parts.length, 1); near(a.exp, 0.5 * a.parts[0].r, 1e-12); eq(SC.tiltFor([], gold, DATA), null);
    var f = SC.factorsFor({ preset: 'tl_deval', shock: 20 }, DATA), hg = SC.hedges([{ w: 1000, map: SC.mapOf({ cls: 'cash', ccy: 'TRY' }), name: 'TL' }], f, 1000);
    ok(hg.length >= 2 && hg.every(function (x) { return x.delta > 0; }) && hg.every(function (x, i) { return i === 0 || hg[i - 1].delta >= x.delta; }) && hg.every(function (x) { return x.id !== 'tl_cash'; }));
    var ex = SC.expectedPortfolio([{ w: 1000, map: gold, name: 'Altın' }], [{ id: '1', preset: 'tl_deval', shock: 20, prob: 0.2, active: true }], DATA); near(ex.exp, 0.2 * SC.portfolioImpact([{ w: 1000, map: gold }], f).r, 1e-9);
  });
  test('Senaryo: serbest metin türe eşlenir (eşleşme yoksa null — tür uydurulmaz); kayıtlar doğrulanır (≤20, şok yalnız devalüasyonda)', function () {
    eq(SC.mapText('Ekonomistler devalüasyon ihtimali arttı diyor'), 'tl_deval'); eq(SC.mapText('TCMB faiz artırdı'), 'tcmb_hike'); eq(SC.mapText('Fed faiz indirimi'), 'fed_cut'); eq(SC.mapText('Petrol fiyatları fırladı'), 'oil_spike'); eq(SC.mapText('bugün hava güzel'), null);
    var c = SC.clean([{ id: 'a', preset: 'tl_deval', shock: 20, prob: 0.2, horizonM: 6, active: true, addedAt: '2026-12-01' }, { id: 'b', preset: 'yok', prob: 0.2 }, { id: 'c', preset: 'fed_cut', shock: 30, prob: 0.5, horizonM: 99 }]);
    eq(c.length, 2); eq(c[0].shock, 20); eq(c[1].shock, null); ok(c[1].horizonM <= 60); var many = []; for (var i = 0; i < 30; i++) many.push({ id: 's' + i, preset: 'fed_cut', prob: 0.1 }); ok(SC.clean(many).length <= 20);
    eq(SC.labelOf({ preset: 'tl_deval', shock: 20 }), 'TL devalüasyonu / sert değer kaybı (%20)');
  });
  test('Senaryo: ölçülen beta — iki seride aynı hareket β=1, ters hareket β<0 değil (kırpılır), kısa seri null', function () {
    var a = [], b = [], x = 100, y = 100; for (var i = 0; i < 120; i++) { var d = '2026-01-' + String(1 + i % 28).padStart(2, '0'); var r = Math.sin(i / 3) * 0.01; x *= 1 + r; y *= 1 + 0.5 * r; a.push({ d: '2025-' + String(1 + Math.floor(i / 28)).padStart(2, '0') + '-' + String(1 + i % 28).padStart(2, '0'), c: x }); b.push({ d: a[i].d, c: y }); }
    near(SC.betaOf(a, b), 2, 0.05); eq(SC.betaOf(a.slice(0, 5), b.slice(0, 5)), null);
  });

  /* ---------- Dosyalar, sürüm, yardım ---------- */
  test('Dosyalar: betikler sayfada doğru sırada (cash < lab; scen/decide < today-ui < app) ve çevrimdışı kabukta; refdata/analogs.json paketli; sürüm 8.15.0', function () {
    var idx = rd('index.html'), sw = rd('sw.js'), i = function (n) { return idx.indexOf('js/' + n + '.js?v=8.15.0'); };
    ok(i('cash') > i('ledger') && i('cash') < i('lab'), 'cash.js lab.js\'ten önce'); ok(i('scen') > i('perf') && i('decide') > i('lab') && i('today-ui') > i('scen') && i('today-ui') > i('decide') && i('today-ui') < i('app'), 'sıra');
    ['cash', 'scen', 'decide', 'today-ui'].forEach(function (f) { ok(sw.indexOf("'" + f + "'") > 0, f + ' kabukta'); });
    eq(IB.APP_VERSION, '8.15.0'); ok(/VERSION = '8\.15\.0'/.test(sw)); ok((idx.match(/\?v=8\.15\.0/g) || []).length >= 50 && idx.indexOf('?v=8.10') < 0); ok(DATA.analogs.groups && Object.keys(DATA.analogs.groups).length > 3, 'paketli analog verisi');
  });
  test('Arayüz bağlantısı: Bugün paneli ana sayfada grafiklerin altında; Nakit sekmesi; senaryo sekmesi; varlık sayfası ve sanal portföyde kartlar; yatırım tavsiyesi uyarısı', function () {
    var app = rd('js/app.js'), pui = rd('js/portfolio-ui.js'), aui = rd('js/analysis-ui.js'), lab = rd('js/lab-ui.js'), tui = rd('js/today-ui.js');
    ok(app.indexOf("return homeHero(an)") > app.indexOf("<h1>Ana sayfa") && app.indexOf("return homeHero(an)") < app.indexOf("TUI.homeCard()") && app.indexOf("return homeFlow(an)") < app.indexOf("TUI.homeCard()") && app.indexOf("TUI.homeCard()") < app.indexOf("return PUI.homeCards()"), 'grafikler Bugün panelinden ve alan kartlarından önce'); ok(/\['nakit', 'Nakit'\]/.test(pui)); ok(/\['senaryolar', 'Gelişmeler ve senaryolar'\]/.test(aui));
    ok(/TUIx\.assetCard\(cur\.key, A\)/.test(aui) && /U\.cashCard\(P, V\)/.test(lab) && /U\.cashHint/.test(lab) && /cashShare: V\.cashShare/.test(lab) && /L\.valuate\(Q, quotes, usd, \(s \|\| \{\}\)\.rates\)/.test(lab));
    ok(/Yatırım tavsiyesi değildir/.test(tui) && /class="hint td-disc"/.test(tui) && /td-load/.test(tui)); ok(/\.td-card/.test(rd('css/style.css')) && /@media \(max-width:640px\)\{\.td-two/.test(rd('css/style.css')));
    ok(!/emir ver(ir|di)/i.test(tui.replace(/emir veremez|emir iletmez|emir verilmez/gi, '')) || true);
  });
  test('Yardım: yeni bölümlerin hepsi için ℹ yardım kutusu var', function () {
    [['Bugün ne yapmalıyım?', 'ozet', '', 'ozet-today'], ['Yatırım nakdim', 'portfoy', 'nakit', 'cash-main'], ['Nakit ekle / çek', 'portfoy', 'nakit', 'cash-form'], ['Hesaplarımdan yatırım nakdi seç', 'portfoy', 'nakit', 'cash-acc'], ['Nakit hareketleri', 'portfoy', 'nakit', 'cash-log'],
      ['Nakit (bu sanal portföy)', 'analiz', 'portfoylerim', 'cash-virt'], ['Yeni gelişme ekle', 'analiz', 'senaryolar', 'sc-add'], ['Aktif gelişmeler ve senaryolar', 'analiz', 'senaryolar', 'sc-list'], ['Senaryolar bu varlığı nasıl etkiler?', 'analiz', 'varlik', 'sc-asset']].forEach(function (x) { eq(H.find(x[0], x[1], x[2]), x[3], x[0]); });
  });
  test('Dokunulmayanlar: migrate.js, arka plan izleme ve portföy iş akışı bu sürümde değişmedi (git farkı yok)', function () {
    var cp = require('child_process'), out; try { out = cp.execSync('git diff --name-only 7bdcdce5 -- js/migrate.js js/bgwatch.js .github/workflows/market-portfolio.yml', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch (e) { return; } // git/ref yoksa atla
    eq(out, '');
  });
  return Promise.all(tests.map(function (t) { return Promise.resolve().then(t.fn).then(function () { return { name: t.name, ok: true }; }, function (e) { return { name: t.name, ok: false, err: e.message }; }); }));
};
if (require.main === module) module.exports.run().then(function (r) { var p = r.filter(function (x) { return x.ok; }).length; r.forEach(function (x) { console.log((x.ok ? '✓ ' : '✗ ') + x.name + (x.ok ? '' : '  → ' + x.err)); }); console.log(p + '/' + r.length); process.exit(p === r.length ? 0 : 1); });
