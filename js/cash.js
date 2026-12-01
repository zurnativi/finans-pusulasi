/* cash.js — v8.11.0: Yatırım nakdi (TL, USD, EUR). SAF (testli); tarayıcı ve Node aynı kod.
 * GERÇEK PORTFÖY: nakit, mevcut Hesaplar'ın içinde tutulur (kopya bakiye YOK): "yatırım nakdi" işaretli (invest:true) hesaplar. Bu hesaplar zaten
 *   Ledger.effectiveState ile portföy değerine, ağırlıklara, risk ve dengeleme hesaplarına girer. Yatır/çek hareketi (tarih + not) state.cashMoves'a yazılır ve
 *   hesabın bakiyesini aynı anda günceller (Hesaplar'daki transferle aynı mantık). Alım-satım defterine ve gerçekleşen K/Z'ye DOKUNMAZ.
 * SANAL PORTFÖY (labPortfolios): TL nakit P.cashK ve sermaye P.amountK'ye işlenir; USD/EUR nakit P.cashFx'te (birim + giriş maliyeti) tutulur ve güncel kurla
 *   değerlenir (kur farkı K/Z'ye yansır). Her hareket P.cashLog'a yazılır. Gerçek varlıklara/bütçeye hiçbir şey karışmaz. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./money.js'), require('./ledger.js'));
  else root.Cash = factory(root.Money, root.Ledger);
})(typeof self !== 'undefined' ? self : this, function (M, L) {
  'use strict';
  var CURS = ['TRY', 'USD', 'EUR'], NAMES = { TRY: 'Yatırım nakdi (TL)', USD: 'Yatırım nakdi (USD)', EUR: 'Yatırım nakdi (EUR)' }, SYM = { TRY: '₺', USD: '$', EUR: '€' };
  function isInt(x) { return Number.isInteger(x); }
  function isInv(a) { return !!a && a.invest === true && a.type !== 'card' && a.type !== 'gold' && CURS.indexOf(a.currency) >= 0; }
  function rateOf(rates, cur) { if (cur === 'TRY') return 100; var r = rates && rates[cur]; return r && isInt(r.rate) && r.rate > 0 ? r.rate : null; }
  function toTL(minor, cur, rates) { var r = rateOf(rates, cur); return r == null ? null : (cur === 'TRY' ? minor : M.mulRatio(minor, r, 100)); }
  function fmt(minor, cur) { return L.formatCur(minor, cur); }

  /* ---------- Gerçek portföy ---------- */
  function realCash(state) {
    var rows = [], byCur = { TRY: 0, USD: 0, EUR: 0 }, totalTL = 0, missing = [];
    (state.accounts || []).filter(isInv).forEach(function (a) {
      var tl = toTL(a.balance, a.currency, state.rates); byCur[a.currency] = M.add(byCur[a.currency], a.balance);
      if (tl == null) { if (missing.indexOf(a.currency) < 0) missing.push(a.currency); rows.push({ acc: a, tl: null }); return; }
      totalTL = M.add(totalTL, tl); rows.push({ acc: a, tl: tl, emergency: !!a.emergency });
    });
    return { rows: rows, byCur: byCur, totalTL: totalTL, missingRates: missing, count: rows.length };
  }
  function accountFor(state, cur) { return (state.accounts || []).filter(function (a) { return isInv(a) && a.currency === cur; })[0] || null; }
  function eligibleAccounts(state) { // zaten Hesaplar'da olan, yatırım nakdi olarak işaretlenebilecek hesaplar (acil fon olmayan nakit/banka/katılım)
    return (state.accounts || []).filter(function (a) { return !isInv(a) && ['bank', 'katilim', 'cash'].indexOf(a.type) >= 0 && CURS.indexOf(a.currency) >= 0 && !a.emergency; });
  }
  function mark(state, accountId, on) {
    var a = (state.accounts || []).filter(function (x) { return x.id === accountId; })[0]; if (!a) throw new Error('Hesap bulunamadı');
    if (on) { if (a.emergency) throw new Error('Acil fon hesabı yatırım nakdi olamaz (önce Hesaplar\'da acil fon işaretini kaldır)'); if (['bank', 'katilim', 'cash'].indexOf(a.type) < 0 || CURS.indexOf(a.currency) < 0) throw new Error('Yalnız TL/USD/EUR nakit, banka ve katılım hesapları işaretlenebilir'); a.invest = true; }
    else delete a.invest;
    return a;
  }
  /* Yatır (amount > 0) ya da çek (amount < 0). amount: sent/kuruş, işaretli tam sayı. Hesap yoksa "Yatırım nakdi" hesabı açılır. */
  function addMove(state, mv, uid, today) {
    if (!mv || CURS.indexOf(mv.cur) < 0) throw new Error('Para birimi TL, USD veya EUR olmalı');
    if (!isInt(mv.amount) || mv.amount === 0) throw new Error('Tutar geçerli bir sayı olmalı');
    if (!L.isYmd(mv.date)) throw new Error('Tarih geçerli değil');
    if (today && mv.date > today) throw new Error('Tarih bugünden ileri olamaz');
    var a = accountFor(state, mv.cur);
    if (!a) {
      if (mv.amount < 0) throw new Error('Çekilecek yatırım nakdi yok');
      a = { id: 'cash-' + mv.cur.toLowerCase() + '-' + uid(), name: NAMES[mv.cur], type: 'cash', currency: mv.cur, balance: 0, emergency: false, inNetWorth: true, risk: 'safe', invest: true,
        halal: { status: 'uygun', note: 'Nakit (spot); faiz getirmez', source: 'Yatırım nakdi', date: mv.date } };
      state.accounts = state.accounts || []; state.accounts.push(a);
    }
    var nb = M.add(a.balance, mv.amount);
    if (nb < 0) throw new Error('Yatırım nakdi yetersiz: elinde ' + fmt(a.balance, a.currency) + ' var');
    a.balance = nb;
    var rec = { id: 'cm-' + uid(), date: mv.date, cur: mv.cur, amount: mv.amount, accountId: a.id, note: String(mv.note || '').slice(0, 200) };
    state.cashMoves = state.cashMoves || []; state.cashMoves.push(rec); return rec;
  }
  function removeMove(state, id) {
    var mv = (state.cashMoves || []).filter(function (x) { return x.id === id; })[0]; if (!mv) throw new Error('Hareket bulunamadı');
    var a = (state.accounts || []).filter(function (x) { return x.id === mv.accountId; })[0];
    if (a) { var nb = M.sub(a.balance, mv.amount); if (nb < 0) throw new Error('Bu hareket silinirse bakiye eksiye düşer; önce sonraki çekimleri sil'); a.balance = nb; }
    state.cashMoves = state.cashMoves.filter(function (x) { return x.id !== id; }); return mv;
  }
  function cleanMoves(list) {
    var seen = {};
    return (Array.isArray(list) ? list : []).filter(function (m) { return m && typeof m.id === 'string' && m.id.length <= 64 && !seen[m.id] && L.isYmd(m.date) && CURS.indexOf(m.cur) >= 0 && isInt(m.amount) && m.amount !== 0 && Math.abs(m.amount) <= 1e13 && (seen[m.id] = true); })
      .slice(0, 5000).map(function (m) { return { id: m.id, date: m.date, cur: m.cur, amount: m.amount, accountId: typeof m.accountId === 'string' ? m.accountId.slice(0, 64) : null, note: typeof m.note === 'string' ? m.note.slice(0, 200) : '' }; });
  }

  /* ---------- Sanal portföy ---------- */
  /* P: kayıtlı sanal portföy. mv: { id, d (yyyy-aa-gg), cur, amt (işaretli sent/kuruş), fx (kuruş/birim; TL için 100), note }.
   * Yatırılan tutar sermayeye (amountK) girişteki TL karşılığıyla eklenir; çekimde ortalama maliyet oranında düşer. */
  function vAdd(P, mv) {
    if (!P || !isInt(P.amountK) || P.amountK <= 0) throw new Error('Bu portföyün tutarı yok (model portföy); nakit eklemek için tutarlı bir portföy kur');
    if (!mv || CURS.indexOf(mv.cur) < 0) throw new Error('Para birimi TL, USD veya EUR olmalı');
    if (!isInt(mv.amt) || mv.amt === 0) throw new Error('Tutar geçerli bir sayı olmalı');
    if (!L.isYmd(mv.d)) throw new Error('Tarih geçerli değil');
    P.cashLog = P.cashLog || []; P.cashFx = P.cashFx || {};
    var entry = { id: mv.id, d: mv.d, cur: mv.cur, amt: mv.amt, note: String(mv.note || '').slice(0, 200), fx: mv.cur === 'TRY' ? 100 : mv.fx };
    if (mv.cur === 'TRY') {
      if (mv.amt < 0 && P.cashK + mv.amt < 0) throw new Error('Portföyde yeterli TL nakit yok (nakit ' + M.format(P.cashK) + ')');
      P.cashK = (P.cashK || 0) + mv.amt; P.amountK += mv.amt;
    } else {
      if (!isInt(mv.fx) || mv.fx <= 0) throw new Error('Döviz kuru gerekli (kur alınamadı)');
      var c = P.cashFx[mv.cur] || { units: 0, costK: 0 };
      if (mv.amt > 0) { var cost = M.mulRatio(mv.amt, mv.fx, 100); c.units += mv.amt; c.costK += cost; P.amountK += cost; }
      else {
        if (c.units + mv.amt < 0) throw new Error('Portföyde yeterli ' + mv.cur + ' nakit yok');
        var rm = c.units ? Math.round(c.costK * (-mv.amt) / c.units) : 0; c.units += mv.amt; c.costK -= rm; P.amountK -= rm; entry.costK = rm;
      }
      P.cashFx[mv.cur] = c;
    }
    if (P.amountK <= 0) throw new Error('Tüm sermaye çekilemez; portföyü silmek için Sil\'i kullan');
    P.cashLog.push(entry); P.cashLog = P.cashLog.slice(-300); return entry;
  }
  /* Döviz nakdinin güncel TL değeri (kuruş); kuru olmayan para birimi eksik listesine girer */
  function vFxValue(P, rates) {
    var tot = 0, missing = [], rows = [];
    CURS.forEach(function (c) {
      if (c === 'TRY') return; var x = P && P.cashFx && P.cashFx[c]; if (!x || !x.units) return;
      var r = rateOf(rates, c); if (r == null) { missing.push(c); rows.push({ cur: c, units: x.units, costK: x.costK, valueK: null }); return; }
      var v = M.mulRatio(x.units, r, 100); tot += v; rows.push({ cur: c, units: x.units, costK: x.costK, valueK: v, pnlK: v - x.costK });
    });
    return { valueK: tot, missing: missing, rows: rows };
  }
  function cleanVirtual(P) { // lab.js cleanOne'dan çağrılır: bozuk kayıtlar atılır
    var log = (Array.isArray(P.cashLog) ? P.cashLog : []).filter(function (e) { return e && typeof e.id === 'string' && L.isYmd(e.d) && CURS.indexOf(e.cur) >= 0 && isInt(e.amt) && e.amt !== 0; })
      .slice(-300).map(function (e) { return { id: e.id.slice(0, 64), d: e.d, cur: e.cur, amt: e.amt, note: typeof e.note === 'string' ? e.note.slice(0, 200) : '', fx: isInt(e.fx) && e.fx > 0 ? e.fx : (e.cur === 'TRY' ? 100 : null), costK: isInt(e.costK) ? e.costK : undefined }; });
    var fx = {}; ['USD', 'EUR'].forEach(function (c) { var x = P.cashFx && P.cashFx[c]; if (x && isInt(x.units) && x.units > 0 && isInt(x.costK) && x.costK >= 0) fx[c] = { units: x.units, costK: x.costK }; });
    return { log: log, fx: fx };
  }
  return { CURS: CURS, NAMES: NAMES, SYM: SYM, isInv: isInv, rateOf: rateOf, toTL: toTL, realCash: realCash, accountFor: accountFor, eligibleAccounts: eligibleAccounts, mark: mark, addMove: addMove, removeMove: removeMove, cleanMoves: cleanMoves,
    vAdd: vAdd, vFxValue: vFxValue, cleanVirtual: cleanVirtual };
});
