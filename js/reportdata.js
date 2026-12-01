/* reportdata.js — v8.10: "Veri raporu" (PDF + Excel) için SAF veri hazırlayıcı. Tarayıcıda ve Node testlerinde aynı kod çalışır.
 * İlke: yalnızca okur — verilen durumu (state) DEĞİŞTİRMEZ; rakamların hepsi sitenin kendi hesaplarından (Portfolio.summary, closedPositions, ledger) gelir, uydurma yok.
 * Çıktı: { meta, kpis, charts, sections:[{id,title,tables:[{id,title,cols,rows,totals,empty,note}]}] }. Tutarlar TL (lira, sayı), adet ve fiyat gerçek sayı, tarihler "YYYY-AA-GG". */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./money.js'), require('./calc.js'), require('./ledger.js'), require('./portfolio.js'));
  else root.ReportData = factory(root.Money, root.Calc, root.Ledger, root.Portfolio);
})(typeof self !== 'undefined' ? self : this, function (M, C, L, PF) {
  'use strict';
  var SECTIONS = [
    ['ozet', 'Özet ve göstergeler', true], ['grafik', 'Grafikler'], ['defter', 'Güncel varlıklar (Defter)'], ['islemler', 'Tüm alım-satımlar'], ['acik', 'Açık pozisyonlar'],
    ['kapanan', 'Kapanan pozisyonlar'], ['varlik', 'Varlık bazında gerçekleşen kâr/zarar'], ['aylik', 'Aylık gerçekleşen kâr/zarar'], ['butce', 'Bütçe (gelir, gider, işlemler, aylık)'],
    ['hesap', 'Hesaplar, borçlar ve ödemeler'], ['sanal', 'Sanal portföyler (kayıtlı)'], ['hedef', 'Hedefler ve uyarılar']
  ];
  var RISK_TR = { safe: 'Güvenli', medium: 'Orta', risky: 'Riskli' }, HALAL_TR = { uygun: 'Uygun', supheli: 'Şüpheli', uygun_degil: 'Uygun değil', bilinmiyor: 'Belirsiz' };
  var SIDE_TR = { buy: 'Alış', sell: 'Satış', div: 'Temettü', split: 'Bedelsiz / bölünme', rights: 'Bedelli' }, FREQ_TR = { monthly: 'Aylık', yearly: 'Yıllık', custom: 'Özel' };
  var STATUS_TR = { model: 'Model (alınmadı)', held: 'Alındı (sanal)', pending: 'Bekleyen emir', cash: 'Nakit' };
  function num(x) { return typeof x === 'number' && isFinite(x); }
  function tl(m) { return num(m) ? m / 100 : null; }
  function ymdOk(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; }
  function clsLabel(c) { return C.ASSET_CLASSES[c] ? C.ASSET_CLASSES[c].label : (c || '—'); }
  function days(a, b) { return L.daysBetween ? L.daysBetween(a, b) : Math.round((Date.parse(b) - Date.parse(a)) / 86400000); }
  function dmy(d) { return d ? d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4) : ''; }
  function dateOf(iso) { return typeof iso === 'string' && iso.length >= 10 ? iso.slice(0, 10) : null; }
  function sumBy(list, f) { var s = 0; list.forEach(function (x) { var v = f(x); if (num(v)) s = M.add(s, v); }); return s; }

  function col(key, label, type, o) { var c = { key: key, label: label, type: type || 'text' }; if (o) Object.keys(o).forEach(function (k) { c[k] = o[k]; }); return c; }
  function table(id, title, cols, rows, o) { o = o || {}; var t = { id: id, title: title, cols: cols, rows: rows, empty: 'Kayıt yok', note: o.note || null, totals: null }; if (o.totals && rows.length) { t.totals = {}; o.totals.forEach(function (k) { t.totals[k] = Math.round(rows.reduce(function (s, r) { return num(r[k]) ? s + r[k] : s; }, 0) * 100) / 100; }); t.totalsLabel = o.totalsLabel || 'Toplam'; } return t; }

  function build(state, opts) {
    opts = opts || {}; state = state || {};
    var today = ymdOk(opts.today) || L.ymdOf(C.currentYm(), new Date().getDate());
    var from = ymdOk(opts.from), to = ymdOk(opts.to), want = {};
    SECTIONS.forEach(function (s) { want[s[0]] = s[2] ? true : (opts.sections ? !!opts.sections[s[0]] : true); });
    function inR(d) { return !!d && (!from || d >= from) && (!to || d <= to); }
    var ranged = !!(from || to);
    var sm = PF.summary(state, today), nw = L.netWorthBreakdown(state, today);
    var assetsById = {}; (state.assets || []).forEach(function (a) { assetsById[a.id] = a; });
    function nameOf(id) { var a = assetsById[id]; return a ? a.name : '(silinmiş varlık)'; }

    /* Defter satırları (her varlık için sıralı işlem + satır bazlı gerçekleşen) */
    var rowOf = new Map(), perAsset = [];
    sm.allRows.forEach(function (p) {
      var a = p.asset, lg = p.ledger; lg.rows.forEach(function (r) { rowOf.set(r.trade, r); });
      perAsset.push({ p: p, a: a, lg: lg });
    });
    /* ---- işlemler ---- */
    var allTrades = PF.sortTrades((state.trades || []).slice());
    var tradeRows = allTrades.filter(function (t) { return inR(t.date); }).map(function (t) {
      var lr = rowOf.get(t), a = assetsById[t.assetId], cur = t.currency || 'TRY', gross = t.side === 'div' ? (t.amount || 0) : PF.tradeGross(t);
      var feeTL = t.fee ? PF.tradeTL({ currency: cur, fxRate: t.fxRate }, t.fee) : 0;
      return { date: t.date, time: t.time || null, asset: a ? a.name : '(silinmiş varlık)', symbol: a && a.symbol || null, side: SIDE_TR[t.side] || t.side, qty: t.side === 'div' ? null : (t.qty || 0) / 1e8, price: t.price > 0 ? t.price / 1e6 : null,
        cur: cur, fx: cur !== 'TRY' && t.fxRate ? t.fxRate / 100 : null, amountTL: t.side === 'split' ? null : tl(PF.tradeTL({ currency: cur, fxRate: t.fxRate }, gross)), feeTL: tl(feeTL), cashTL: lr ? tl(lr.cashTL) : null,
        pl: lr && (t.side === 'sell' || t.side === 'div') ? tl(lr.realizedTL) : null, note: t.note || '' };
    });
    var T = {};
    T.trades = table('trades', 'Tüm alım-satımlar', [col('date', 'Tarih', 'date', { w: 11 }), col('time', 'Saat', 'text', { w: 7 }), col('asset', 'Varlık', 'text', { w: 28 }), col('side', 'İşlem', 'side', { w: 12 }), col('qty', 'Adet', 'qty', { w: 15 }),
      col('price', 'Fiyat', 'price', { w: 12 }), col('cur', 'Para b.', 'text', { w: 8 }), col('amountTL', 'Tutar (TL)', 'tl', { w: 15 }), col('feeTL', 'Komisyon (TL)', 'tl', { w: 14 }), col('cashTL', 'Nakit etkisi (TL)', 'tl', { w: 16 }),
      col('pl', 'Gerçekleşen K/Z (TL)', 'tl', { w: 18, pl: true }), col('note', 'Not', 'text', { w: 30, max: 60 })], tradeRows, { totals: ['amountTL', 'feeTL', 'pl'], note: 'Satış satırlarında kâr/zarar, ağırlıklı ortalama maliyete göre hesaplanır (komisyon dahil). Temettü satırlarında net temettü gerçekleşen kâra eklenir.' });

    /* ---- açık pozisyonlar + defter ---- */
    var totalMv = sm.mvTL;
    var openRows = sm.rows.map(function (p) {
      var a = p.asset, lg = p.ledger, pr = p.price, first = lg.firstDate, bought = lg.costTL;
      return { asset: a.name, cls: clsLabel(a.cls), halal: HALAL_TR[PF.halalOf(a)], cur: p.currency, qty: lg.units / 1e8, avgTL: lg.units ? lg.avgPriceTL / 1e6 : null, price: pr ? pr.p / 1e6 : null, priceDate: pr ? pr.d : null,
        priceSrc: pr ? (pr.fromTrade ? 'Son işlem fiyatı' : (pr.src || '')) : 'Fiyat yok', costTL: tl(lg.costTL), mvTL: tl(p.mvTL == null ? lg.costTL : p.mvTL), plTL: p.unrealizedTL == null ? null : tl(p.unrealizedTL),
        plPct: p.unrealizedTL == null || !lg.costTL ? null : p.unrealizedTL / lg.costTL, weight: totalMv ? (p.mvTL == null ? lg.costTL : p.mvTL) / totalMv : null, realizedTL: tl(lg.realizedTL), firstDate: first, days: first ? days(first, today) : null, errors: lg.errors.join(' · ') };
    }).sort(function (x, y) { return (y.mvTL || 0) - (x.mvTL || 0); });
    var holdCols = [col('asset', 'Varlık', 'text', { w: 30 }), col('cls', 'Tür', 'text', { w: 20 }), col('halal', 'Helal', 'text', { w: 11 }), col('cur', 'Para b.', 'text', { w: 8 }), col('qty', 'Adet', 'qty', { w: 16 }), col('avgTL', 'Ort. maliyet (TL)', 'price', { w: 15 }),
      col('price', 'Güncel fiyat', 'price', { w: 13 }), col('priceDate', 'Fiyat tarihi', 'date', { w: 12 }), col('costTL', 'Maliyet (TL)', 'tl', { w: 15 }), col('mvTL', 'Piyasa değeri (TL)', 'tl', { w: 17 }), col('plTL', 'Gerçekleşmemiş K/Z (TL)', 'tl', { w: 20, pl: true }),
      col('plPct', 'K/Z %', 'pct', { w: 10, pl: true }), col('weight', 'Ağırlık', 'pct0', { w: 10 })];
    T.defter = table('defter', 'Güncel varlıklar (Defter)', holdCols, openRows, { totals: ['costTL', 'mvTL', 'plTL'], note: 'Piyasa değeri = güncel fiyat × adet (yabancı varlıkta güncel kurla TL). Fiyat kaynağı ve tarihi her satırda "Açık pozisyonlar" tablosundadır.' });
    var openCols = [col('asset', 'Varlık', 'text', { w: 30 }), col('firstDate', 'İlk alış', 'date', { w: 12 }), col('days', 'Gün', 'int', { w: 7 }), col('qty', 'Adet', 'qty', { w: 16 }), col('avgTL', 'Ort. maliyet (TL)', 'price', { w: 15 }), col('price', 'Güncel fiyat', 'price', { w: 13 }),
      col('priceSrc', 'Fiyat kaynağı', 'text', { w: 24 }), col('costTL', 'Maliyet (TL)', 'tl', { w: 15 }), col('mvTL', 'Değer (TL)', 'tl', { w: 15 }), col('plTL', 'Gerçekleşmemiş K/Z (TL)', 'tl', { w: 20, pl: true }), col('plPct', 'K/Z %', 'pct', { w: 10, pl: true }),
      col('realizedTL', 'Bu varlıkta gerçekleşen (TL)', 'tl', { w: 22, pl: true })];
    T.acik = table('acik', 'Açık pozisyonlar', openCols, openRows, { totals: ['costTL', 'mvTL', 'plTL', 'realizedTL'] });

    /* ---- kapanan pozisyonlar ---- */
    var closed = PF.closedPositions(state, today).filter(function (c) { return !ranged || inR(c.lastSell); });
    var closedRows = closed.map(function (c) {
      return { asset: c.name, firstBuy: c.firstBuy, lastSell: c.lastSell, days: days(c.firstBuy, c.lastSell), trades: c.trades, boughtTL: tl(c.boughtTL), soldTL: tl(c.soldTL), feesTL: tl(c.feesTL), divTL: tl(c.divTL), plTL: tl(c.realizedTL), plPct: c.boughtTL ? c.realizedTL / c.boughtTL : null };
    });
    T.kapanan = table('kapanan', 'Kapanan pozisyonlar (tamamı satılanlar)', [col('asset', 'Varlık', 'text', { w: 30 }), col('firstBuy', 'Alış tarihi', 'date', { w: 12 }), col('lastSell', 'Satış tarihi', 'date', { w: 12 }), col('days', 'Elde tutma (gün)', 'int', { w: 14 }),
      col('trades', 'İşlem', 'int', { w: 8 }), col('boughtTL', 'Alınan (TL)', 'tl', { w: 15 }), col('soldTL', 'Satılan (TL)', 'tl', { w: 15 }), col('feesTL', 'Komisyon (TL)', 'tl', { w: 14 }), col('divTL', 'Temettü (TL)', 'tl', { w: 13 }),
      col('plTL', 'Kâr/Zarar (TL)', 'tl', { w: 16, pl: true }), col('plPct', 'K/Z %', 'pct', { w: 10, pl: true })], closedRows, { totals: ['boughtTL', 'soldTL', 'feesTL', 'divTL', 'plTL'], note: 'Kâr/zarar komisyon ve temettü dahil, ağırlıklı ortalama maliyetle hesaplanır; K/Z % = kâr/zarar ÷ alınan tutar.' });

    /* ---- varlık bazında (aralığa duyarlı) ve aylık ---- */
    var monthly = {}, assetPL = [];
    perAsset.forEach(function (x) {
      var rows = x.lg.rows.filter(function (r) { return inR(r.trade.date); }); if (!x.lg.rows.length) return;
      var bought = 0, sold = 0, fees = 0, divs = 0, real = 0, lastD = null;
      rows.forEach(function (r) {
        var t = r.trade, feeTL = t.fee ? PF.tradeTL({ currency: t.currency || 'TRY', fxRate: t.fxRate }, t.fee) : 0;
        if (PF.isBuyLike(t)) bought = M.add(bought, r.cashTL); else if (t.side === 'sell') sold = M.add(sold, r.cashTL); else if (t.side === 'div') divs = M.add(divs, r.cashTL);
        fees = M.add(fees, feeTL); real = M.add(real, r.realizedTL || 0); if (!lastD || t.date > lastD) lastD = t.date;
        if (r.realizedTL || t.side === 'sell' || t.side === 'div') { var ym = t.date.slice(0, 7), m = monthly[ym] = monthly[ym] || { ym: ym, sell: 0, div: 0, realized: 0, fees: 0, n: 0 }; m.realized = M.add(m.realized, r.realizedTL || 0); if (t.side === 'div') m.div = M.add(m.div, r.cashTL); else if (t.side === 'sell') { m.sell = M.add(m.sell, r.cashTL); m.n++; } }
        if (feeTL) { var ym2 = t.date.slice(0, 7), m2 = monthly[ym2] = monthly[ym2] || { ym: ym2, sell: 0, div: 0, realized: 0, fees: 0, n: 0 }; m2.fees = M.add(m2.fees, feeTL); }
      });
      if (!rows.length) return;
      var isClosed = !x.lg.errors.length && x.lg.units === 0, open = !isClosed;
      assetPL.push({ asset: x.a.name, status: isClosed ? 'Kapalı' : 'Açık', firstDate: rows[0].trade.date, lastDate: lastD, boughtTL: tl(bought), soldTL: tl(sold), feesTL: tl(fees), divTL: tl(divs), realizedTL: tl(real),
        unrealizedTL: !ranged && open && x.p.unrealizedTL != null ? tl(x.p.unrealizedTL) : null, totalTL: !ranged ? tl(M.add(real, open && x.p.unrealizedTL != null ? x.p.unrealizedTL : 0)) : null });
    });
    assetPL.sort(function (a, b) { return (b.realizedTL || 0) - (a.realizedTL || 0); });
    T.varlik = table('varlik', 'Varlık bazında kâr/zarar', [col('asset', 'Varlık', 'text', { w: 30 }), col('status', 'Durum', 'text', { w: 9 }), col('firstDate', 'İlk işlem', 'date', { w: 12 }), col('lastDate', 'Son işlem', 'date', { w: 12 }), col('boughtTL', 'Alınan (TL)', 'tl', { w: 15 }),
      col('soldTL', 'Satılan (TL)', 'tl', { w: 15 }), col('feesTL', 'Komisyon (TL)', 'tl', { w: 14 }), col('divTL', 'Temettü (TL)', 'tl', { w: 13 }), col('realizedTL', 'Gerçekleşen K/Z (TL)', 'tl', { w: 19, pl: true }),
      col('unrealizedTL', 'Gerçekleşmemiş K/Z (TL)', 'tl', { w: 20, pl: true }), col('totalTL', 'Toplam K/Z (TL)', 'tl', { w: 16, pl: true })], assetPL, { totals: ['boughtTL', 'soldTL', 'feesTL', 'divTL', 'realizedTL', 'unrealizedTL', 'totalTL'],
      note: ranged ? 'Tarih aralığı seçili: yalnızca aralıktaki işlemler sayılır; gerçekleşmemiş ve toplam K/Z yalnızca tam rapor için gösterilir.' : null });
    var months = Object.keys(monthly).sort(), cum = 0;
    var monthRows = months.map(function (ym) { var m = monthly[ym]; cum = M.add(cum, m.realized); return { ym: ym, n: m.n, soldTL: tl(m.sell), divTL: tl(m.div), feesTL: tl(m.fees), plTL: tl(m.realized), cumTL: tl(cum) }; });
    T.aylik = table('aylik', 'Aylık gerçekleşen kâr/zarar', [col('ym', 'Ay', 'ym', { w: 11 }), col('n', 'Satış sayısı', 'int', { w: 12 }), col('soldTL', 'Satılan (TL)', 'tl', { w: 16 }), col('divTL', 'Temettü (TL)', 'tl', { w: 14 }), col('feesTL', 'Komisyon (TL)', 'tl', { w: 14 }),
      col('plTL', 'Gerçekleşen K/Z (TL)', 'tl', { w: 20, pl: true }), col('cumTL', 'Kümülatif K/Z (TL)', 'tl', { w: 19, pl: true })], monthRows, { totals: ['n', 'soldTL', 'divTL', 'feesTL', 'plTL'] });

    /* ---- elle izlenen varlıklar ---- */
    var manual = (state.assets || []).filter(function (a) { return a.tracking !== 'trades'; }).map(function (a) { return { name: a.name, cls: clsLabel(a.cls), risk: RISK_TR[a.risk || (C.ASSET_CLASSES[a.cls] || {}).risk] || '—', halal: HALAL_TR[PF.halalOf(a)], emergency: a.emergency ? 'Evet' : 'Hayır', valueTL: tl(a.value) }; });
    T.manuel = table('manuel', 'Elle girilen varlıklar', [col('name', 'Varlık', 'text', { w: 32 }), col('cls', 'Tür', 'text', { w: 24 }), col('risk', 'Risk', 'text', { w: 10 }), col('halal', 'Helal', 'text', { w: 11 }), col('emergency', 'Acil fon', 'text', { w: 10 }), col('valueTL', 'Değer (TL)', 'tl', { w: 16 })], manual, { totals: ['valueTL'] });

    /* ---- bütçe ---- */
    var bud = C.budget(state);
    T.gelir = table('gelir', 'Aylık gelirler (plan)', [col('name', 'Gelir', 'text', { w: 40 }), col('amountTL', 'Tutar (TL)', 'tl', { w: 16 })], (state.incomes || []).map(function (x) { return { name: x.name, amountTL: tl(x.amount) }; }), { totals: ['amountTL'] });
    T.gider = table('gider', 'Aylık giderler (plan)', [col('name', 'Gider', 'text', { w: 40 }), col('type', 'Tür', 'text', { w: 12 }), col('amountTL', 'Tutar (TL)', 'tl', { w: 16 })], (state.expenses || []).map(function (x) { return { name: x.name, type: x.type === 'fixed' ? 'Sabit' : 'Değişken', amountTL: tl(x.amount) }; }), { totals: ['amountTL'] });
    var txs = (state.transactions || []).filter(function (t) { return !ranged || inR(t.date); }).slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
    var accName = {}; (state.accounts || []).forEach(function (a) { accName[a.id] = a.name; });
    T.islemGG = table('islemGG', 'Gelir-gider işlemleri', [col('date', 'Tarih', 'date', { w: 11 }), col('description', 'Açıklama', 'text', { w: 40 }), col('category', 'Kategori', 'text', { w: 18 }), col('account', 'Hesap', 'text', { w: 22 }), col('incomeTL', 'Gelir (TL)', 'tl', { w: 15 }), col('expenseTL', 'Gider (TL)', 'tl', { w: 15 })],
      txs.map(function (t) { return { date: t.date, description: t.description || '', category: t.category || 'Diğer', account: t.accountId ? (accName[t.accountId] || '') : '', incomeTL: t.amount >= 0 ? tl(t.amount) : null, expenseTL: t.amount < 0 ? tl(-t.amount) : null }; }), { totals: ['incomeTL', 'expenseTL'], note: '"Transfer" kategorisi (hesaplar arası, kart borcu ödemesi) aylık özetlere girmez; çift sayımı önler.' });
    var yms = {}; (state.transactions || []).forEach(function (t) { if (t.date && (!ranged || inR(t.date))) yms[t.date.slice(0, 7)] = 1; });
    var budMonths = Object.keys(yms).sort().map(function (ym) { var a = C.monthActuals(state.transactions, ym); return { ym: ym, incomeTL: tl(a.income), expenseTL: tl(a.expense), netTL: tl(a.net), rate: a.income ? a.net / a.income : null, byCategory: a.byCategory }; });
    T.budAy = table('budAy', 'Aylık gelir-gider özeti', [col('ym', 'Ay', 'ym', { w: 11 }), col('incomeTL', 'Gelir (TL)', 'tl', { w: 16 }), col('expenseTL', 'Gider (TL)', 'tl', { w: 16 }), col('netTL', 'Net (TL)', 'tl', { w: 16, pl: true }), col('rate', 'Tasarruf oranı', 'pct0', { w: 14 })], budMonths, { totals: ['incomeTL', 'expenseTL', 'netTL'] });
    var catTot = {}; budMonths.forEach(function (m) { Object.keys(m.byCategory).forEach(function (k) { catTot[k] = M.add(catTot[k] || 0, m.byCategory[k]); }); });
    var catRows = Object.keys(catTot).sort(function (a, b) { return catTot[b] - catTot[a]; }).map(function (k) { var lim = state.limits && state.limits[k]; return { category: k, expenseTL: tl(catTot[k]), limitTL: lim ? tl(lim) : null }; });
    T.kategori = table('kategori', 'Kategorilere göre toplam harcama', [col('category', 'Kategori', 'text', { w: 28 }), col('expenseTL', 'Harcama (TL)', 'tl', { w: 16 }), col('limitTL', 'Aylık sınır (TL)', 'tl', { w: 16 })], catRows, { totals: ['expenseTL'] });
    T.duzenli = table('duzenli', 'Düzenli ödemeler ve gelirler', [col('name', 'Ad', 'text', { w: 32 }), col('dir', 'Yön', 'text', { w: 9 }), col('category', 'Kategori', 'text', { w: 18 }), col('freq', 'Sıklık', 'text', { w: 12 }), col('day', 'Gün', 'int', { w: 6 }), col('amountTL', 'Tutar (TL)', 'tl', { w: 15 }), col('active', 'Durum', 'text', { w: 9 })],
      (state.recurring || []).map(function (r) { return { name: r.name, dir: r.direction === 'income' ? 'Gelir' : 'Gider', category: r.category || '', freq: (FREQ_TR[r.freq] || r.freq || '') + (r.everyMonths > 1 ? ' (' + r.everyMonths + ' ay)' : ''), day: r.day || null, amountTL: tl(r.amount), active: r.active === false ? 'Pasif' : 'Aktif' }; }));
    T.taksit = table('taksit', 'Taksitler', [col('description', 'Açıklama', 'text', { w: 30 }), col('card', 'Kart', 'text', { w: 24 }), col('category', 'Kategori', 'text', { w: 16 }), col('count', 'Taksit', 'int', { w: 8 }), col('firstYm', 'İlk ay', 'ym', { w: 10 }), col('totalTL', 'Toplam (TL)', 'tl', { w: 15 })],
      (state.installments || []).map(function (i) { return { description: i.description, card: accName[i.cardId] || '', category: i.category || '', count: i.count, firstYm: i.firstYm, totalTL: tl(i.total) }; }), { totals: ['totalTL'] });
    T.kumbara = table('kumbara', 'Yıllık giderler kumbarası', [col('name', 'Gider', 'text', { w: 36 }), col('category', 'Kategori', 'text', { w: 16 }), col('dueYm', 'Vade', 'ym', { w: 10 }), col('amountTL', 'Tutar (TL)', 'tl', { w: 15 }), col('savedTL', 'Biriken (TL)', 'tl', { w: 15 })],
      (state.sinkingFunds || []).map(function (s) { return { name: s.name, category: s.category || '', dueYm: s.dueYm, amountTL: tl(s.amount), savedTL: tl(s.saved) }; }), { totals: ['amountTL', 'savedTL'] });

    /* ---- hesaplar, borçlar ---- */
    T.hesap = table('hesap', 'Hesaplar', [col('name', 'Hesap', 'text', { w: 32 }), col('type', 'Tür', 'text', { w: 14 }), col('cur', 'Para b.', 'text', { w: 8 }), col('balance', 'Bakiye (hesap para birimi)', 'num', { w: 22 }), col('balanceTL', 'Bakiye (TL)', 'tl', { w: 15 }), col('emergency', 'Acil fon', 'text', { w: 9 })],
      (state.accounts || []).map(function (a) { var v = L.accountTL(a, state.rates); return { name: a.name, type: (L.ACCOUNT_TYPES && L.ACCOUNT_TYPES[a.type] && (L.ACCOUNT_TYPES[a.type].label || L.ACCOUNT_TYPES[a.type])) || a.type, cur: a.currency, balance: num(a.balance) ? a.balance / 100 : null, balanceTL: v == null ? null : tl(v), emergency: a.emergency ? 'Evet' : 'Hayır' }; }), { totals: ['balanceTL'], note: 'Altın hesaplarında bakiye gram cinsindendir.' });
    T.borc = table('borc', 'Borçlar', [col('name', 'Borç', 'text', { w: 32 }), col('amountTL', 'Kalan (TL)', 'tl', { w: 16 })], (state.debts || []).map(function (d) { return { name: d.name, amountTL: tl(d.amount) }; }), { totals: ['amountTL'] });
    T.transfer = table('transfer', 'Hesaplar arası transferler', [col('date', 'Tarih', 'date', { w: 11 }), col('from', 'Kaynak', 'text', { w: 26 }), col('to', 'Hedef', 'text', { w: 26 }), col('amountFrom', 'Çıkan', 'num', { w: 14 }), col('amountTo', 'Giren', 'num', { w: 14 }), col('note', 'Not', 'text', { w: 30 })],
      (state.transfers || []).filter(function (t) { return !ranged || inR(t.date); }).map(function (t) { return { date: t.date, from: accName[t.fromId] || '', to: accName[t.toId] || '', amountFrom: num(t.amountFrom) ? t.amountFrom / 100 : null, amountTo: num(t.amountTo) ? t.amountTo / 100 : null, note: t.note || '' }; }));

    /* ---- sanal portföyler ---- */
    var labs = Array.isArray(state.labPortfolios) ? state.labPortfolios : [];
    T.sanal = table('sanal', 'Kayıtlı sanal portföyler (GERÇEK DEĞİL)', [col('name', 'Portföy', 'text', { w: 28 }), col('createdAt', 'Oluşturma', 'date', { w: 12 }), col('profile', 'Profil', 'text', { w: 14 }), col('amountTL', 'Sanal tutar (TL)', 'tl', { w: 16 }), col('n', 'Varlık', 'int', { w: 8 }),
      col('held', 'Alınan', 'int', { w: 8 }), col('pending', 'Bekleyen', 'int', { w: 9 }), col('score', 'Skor', 'int', { w: 8 }), col('lastTL', 'Son kayıtlı değer (TL)', 'tl', { w: 20 }), col('lastDate', 'Değer tarihi', 'date', { w: 12 }), col('plPct', 'K/Z %', 'pct', { w: 10, pl: true })],
      labs.map(function (P) {
        var h = (P.history || []).filter(function (x) { return num(x.v); }), lh = h.length ? h[h.length - 1] : null;
        return { name: P.name, createdAt: dateOf(P.createdAt), profile: (P.filters && P.filters.profile) || '', amountTL: P.amountK ? tl(P.amountK) : null, n: P.positions.length, held: P.positions.filter(function (p) { return p.status === 'held'; }).length, pending: P.positions.filter(function (p) { return p.status === 'pending'; }).length,
          score: P.score && num(P.score.total) ? Math.round(P.score.total) : null, lastTL: lh ? tl(lh.v) : null, lastDate: lh ? lh.d : null, plPct: lh && P.amountK ? (lh.v - P.amountK) / P.amountK : null };
      }), { note: 'Bu portföyler SANALDIR: gerçek varlıklarına, işlemlerine ve bütçene dahil değildir; toplamlara girmez.' });
    T.sanalPoz = table('sanalPoz', 'Sanal portföy varlıkları', [col('portfolio', 'Portföy', 'text', { w: 24 }), col('name', 'Varlık', 'text', { w: 28 }), col('cls', 'Tür', 'text', { w: 18 }), col('weight', 'Ağırlık', 'pct0', { w: 10 }), col('status', 'Durum', 'text', { w: 16 }), col('units', 'Adet', 'qty', { w: 12 }),
      col('costTL', 'Sanal maliyet (TL)', 'tl', { w: 17 }), col('fillDate', 'Sanal alım', 'date', { w: 12 }), col('fillPrice', 'Alım fiyatı', 'price', { w: 12 }), col('buyLo', 'Alım bölgesi alt', 'price', { w: 14 }), col('buyHi', 'Alım bölgesi üst', 'price', { w: 14 }), col('stop', 'Stop', 'price', { w: 11 }), col('t1', 'Hedef 1', 'price', { w: 11 }), col('t2', 'Hedef 2', 'price', { w: 11 }), col('score', 'Skor', 'int', { w: 7 })],
      labs.reduce(function (acc, P) { P.positions.forEach(function (p) { var e = p.entry || {}; acc.push({ portfolio: P.name, name: p.name, cls: clsLabel(p.cls), weight: p.weightBp / 10000, status: STATUS_TR[p.status] || p.status, units: p.units || null, costTL: p.costK ? tl(p.costK) : null, fillDate: dateOf(p.filledAt), fillPrice: num(p.fillPrice) ? p.fillPrice : null, buyLo: e.buyLo, buyHi: e.buyHi, stop: e.stop, t1: e.t1, t2: e.t2, score: p.score }); }); return acc; }, []));

    /* ---- hedefler ve uyarılar ---- */
    var goals = (state.goals && state.goals.length ? state.goals : (state.goal && state.goal.target > 0 ? [state.goal] : [])).filter(function (g) { return g && g.target > 0; });
    T.hedef = table('hedef', 'Hedefler', [col('name', 'Hedef', 'text', { w: 30 }), col('targetTL', 'Hedef tutar (TL)', 'tl', { w: 18 }), col('targetYm', 'Hedef ay', 'ym', { w: 11 }), col('share', 'Pay', 'pct0', { w: 8 }), col('glide', 'Profil', 'text', { w: 16 })],
      goals.map(function (g) { return { name: g.name, targetTL: tl(g.target), targetYm: g.targetYm, share: num(g.shareBp) ? g.shareBp / 10000 : null, glide: (PF.GLIDES[g.glide] || {}).label || '' }; }));
    var alerts = Array.isArray(state.alerts) ? state.alerts : [];
    T.uyari = table('uyari', 'Fiyat uyarıları', [col('name', 'Varlık', 'text', { w: 28 }), col('label', 'Seviye', 'text', { w: 20 }), col('dir', 'Yön', 'text', { w: 14 }), col('price', 'Fiyat', 'price', { w: 13 }), col('cur', 'Para b.', 'text', { w: 8 }), col('createdAt', 'Kurulum', 'date', { w: 12 }), col('status', 'Durum', 'text', { w: 14 }), col('firedAt', 'Tetiklenme', 'date', { w: 12 })],
      alerts.map(function (a) { return { name: a.name, label: a.label, dir: a.dir === 'above' ? 'Yukarı keserse' : 'Aşağı keserse', price: a.price, cur: a.cur, createdAt: dateOf(a.createdAt), status: a.triggeredAt ? 'Tetiklendi' : 'Bekliyor', firedAt: dateOf(a.triggeredAt) }; }));
    var stops = (state.assets || []).filter(function (a) { return a.stop && a.stop.price > 0; });
    T.stop = table('stop', 'Zarar durdur (stop) seviyeleri', [col('name', 'Varlık', 'text', { w: 30 }), col('price', 'Stop fiyatı', 'price', { w: 14 }), col('mode', 'Tür', 'text', { w: 16 }), col('active', 'Durum', 'text', { w: 10 }), col('reason', 'Gerekçe', 'text', { w: 40 })],
      stops.map(function (a) { return { name: a.name, price: a.stop.price, mode: a.stop.mode === 'close' ? 'Kapanış bazlı' : 'Fiyat bazlı', active: a.stop.active === false ? 'Pasif' : 'Aktif', reason: a.stop.reason || '' }; }));

    /* ---- göstergeler ---- */
    var rangeReal = null;
    if (ranged) rangeReal = tl(sumBy(assetPL.map(function (a) { return { v: Math.round(a.realizedTL * 100) }; }), function (x) { return x.v; }));
    var kpis = [
      { id: 'net', label: 'Net değer', value: tl(nw.net), fmt: 'tl' }, { id: 'inv', label: 'Yatırımların değeri', value: tl(nw.investments), fmt: 'tl' }, { id: 'cash', label: 'Nakit ve hesaplar', value: tl(nw.cash), fmt: 'tl' },
      { id: 'cost', label: 'Açık pozisyon maliyeti', value: tl(sm.costTL), fmt: 'tl' }, { id: 'mv', label: 'Açık pozisyon değeri', value: tl(sm.mvTL), fmt: 'tl' },
      { id: 'unr', label: 'Gerçekleşmemiş K/Z', value: tl(sm.unrealizedTL), fmt: 'tl', pl: true }, { id: 'real', label: 'Gerçekleşen K/Z (tümü)', value: tl(sm.realizedTL), fmt: 'tl', pl: true },
      { id: 'tot', label: 'Toplam K/Z', value: tl(sm.totalPLTL), fmt: 'tl', pl: true }, { id: 'closed', label: 'Kapanan pozisyonlar K/Z', value: tl(sm.closedRealizedTL), fmt: 'tl', pl: true },
      { id: 'fees', label: 'Toplam komisyon', value: tl(sm.feesTL), fmt: 'tl' }, { id: 'divs', label: 'Net temettü', value: tl(sm.divTL), fmt: 'tl' }
    ];
    if (ranged) kpis.push({ id: 'range', label: 'Seçili dönemde gerçekleşen K/Z', value: rangeReal, fmt: 'tl', pl: true });
    var allTr = state.trades || [], dates = allTr.map(function (t) { return t.date; }).sort();
    var summaryRows = [
      ['Rapor tarihi', dmy(today)], ['Uygulama sürümü', opts.version || ''], ['Dönem', ranged ? ((from ? dmy(from) : '…') + ' → ' + (to ? dmy(to) : '…')) : 'Tümü'], ['Veri türü', state.isExample ? 'ÖRNEK veri' : 'Gerçek veri'],
      ['Alım-satım sayısı', allTr.length], ['İlk işlem tarihi', dates[0] ? dmy(dates[0]) : '—'], ['Son işlem tarihi', dates.length ? dmy(dates[dates.length - 1]) : '—'], ['Açık pozisyon', sm.rows.length], ['Kapanan pozisyon', closed.length], ['Hesap sayısı', (state.accounts || []).length],
      ['Gelir-gider işlemi', (state.transactions || []).length], ['Sanal portföy', labs.length], ['Fiyat uyarısı', alerts.length], ['Hedef', goals.length]
    ];
    var recon = { closedRealizedTL: tl(sm.closedRealizedTL), openRealizedTL: tl(sm.openRealizedTL), realizedTL: tl(sm.realizedTL) };

    /* ---- grafik verileri ---- */
    var alloc = openRows.filter(function (r) { return r.mvTL > 0; }).map(function (r) { return { name: r.asset, value: r.mvTL }; });
    var plBars = perAsset.filter(function (x) { return x.lg.rows.length; }).map(function (x) { var open = !x.lg.errors.length && x.lg.units === 0 ? false : true; return { name: x.a.name, value: tl(M.add(x.lg.realizedTL, open && x.p.unrealizedTL != null ? x.p.unrealizedTL : 0)) }; }).sort(function (a, b) { return b.value - a.value; });
    var charts = { alloc: alloc, assetPL: plBars, monthly: monthRows.map(function (m) { return { ym: m.ym, value: m.plTL, cum: m.cumTL }; }), closedPL: closedRows.map(function (c) { return { name: c.asset, value: c.plTL }; }).sort(function (a, b) { return b.value - a.value; }),
      budget: budMonths.map(function (m) { return { ym: m.ym, income: m.incomeTL, expense: m.expenseTL }; }), cats: catRows.slice(0, 10).map(function (c) { return { name: c.category, value: c.expenseTL }; }),
      cls: (function () { var o = {}; openRows.forEach(function (r) { if (r.mvTL > 0) o[r.cls] = (o[r.cls] || 0) + r.mvTL; }); return Object.keys(o).map(function (k) { return { name: k, value: o[k] }; }); })() };

    var layout = {
      ozet: ['Özet ve göstergeler', []], grafik: ['Grafikler', []], defter: ['Güncel varlıklar (Defter)', [T.defter, T.manuel]], islemler: ['Tüm alım-satımlar', [T.trades]], acik: ['Açık pozisyonlar', [T.acik]], kapanan: ['Kapanan pozisyonlar', [T.kapanan]],
      varlik: ['Varlık bazında kâr/zarar', [T.varlik]], aylik: ['Aylık gerçekleşen kâr/zarar', [T.aylik]], butce: ['Bütçe', [T.gelir, T.gider, T.budAy, T.kategori, T.islemGG, T.duzenli, T.taksit, T.kumbara]],
      hesap: ['Hesaplar ve borçlar', [T.hesap, T.borc, T.transfer]], sanal: ['Sanal portföyler (gerçek değil)', [T.sanal, T.sanalPoz]], hedef: ['Hedefler ve uyarılar', [T.hedef, T.uyari, T.stop]]
    };
    var sections = SECTIONS.filter(function (s) { return want[s[0]]; }).map(function (s) { return { id: s[0], title: layout[s[0]][0], tables: layout[s[0]][1] }; });
    return { meta: { title: 'Finans Pusulası — Veri raporu', today: today, generatedAt: opts.nowIso || null, version: opts.version || '', from: from, to: to, ranged: ranged, example: !!state.isExample, summaryRows: summaryRows, recon: recon },
      kpis: kpis, charts: charts, sections: sections, tables: T, sectionList: SECTIONS.map(function (s) { return { id: s[0], title: s[1], locked: !!s[2] }; }) };
  }
  return { SECTIONS: SECTIONS, build: build, tl: tl };
});
