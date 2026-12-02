/* statements.js — v8.16.0: Kredi kartı ekstre detayı. Saf fonksiyonlar (DOM yok), testli.
 * Model: kartın harcama satırları = kartın işlemleri (accountId = kart); her satırın ekstre ayı tx.stmt (okuyucuyla işaretlenir) ya da
 * kesim gününe göre tarihten bulunur. Ekstre ödemesi = banka tarafındaki "Transfer" işlemi (gelir/gider sayılmaz) + tx.cardPay {cardId, stmt}.
 * Böylece çift sayım olmaz: ödeme transferdir, gerçek giderler ekstre satırlarıdır. Kartın ekstre özeti (borç, kesim, son ödeme) card.statements[ay]'da. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./money.js'), require('./ledger.js'));
  else root.Statements = factory(root.Money, root.Ledger);
})(typeof self !== 'undefined' ? self : this, function (M, L) {
  'use strict';
  function fold(s) { return String(s || '').toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').replace(/\u0307/g, '').replace(/ş/g, 's').replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ö/g, 'o').replace(/ü/g, 'u'); }
  /* Banka dökümünde kredi kartı ödemesi satırı mı? (banka kartıyla ATM/POS işlemleri DEĞİL) */
  function isCardPaymentRow(desc) {
    var d = fold(desc);
    if (/\batm\b|para\s*cekme|sanal\s*pos|pos\s*alisveris|alisveris\s*\(/.test(d)) return false;
    return /\bkk\s*(tahsilat|odeme|odemesi|borc)|kredi\s*karti\s*(borcu\s*)?(odeme|odemesi|tahsilat)|kart\s*borcu\s*odeme|kart\s*odemesi|card\s*payment|ekstre\s*odeme/.test(d);
  }
  /* Maskeli kart numarasının son 4 hanesi (6502 **** **** 0729 → "0729") */
  function last4(desc) { var m = /(?:\d{4}|[*xX]{4})[\s-]?(?:\d{2}[*xX]{2}|[*xX]{4})[\s-]?[*xX]{4}[\s-]?(\d{4})|\d{6}[*xX]{6}(\d{4})/.exec(String(desc || '')); return m ? (m[1] || m[2]) : null; }
  /* Kartın son 4 hanesi: card.last4 ya da kart adında geçen "0729" / "••0729" */
  function cardLast4(acc) { if (!acc) return null; if (acc.card && /^\d{4}$/.test(acc.card.last4 || '')) return acc.card.last4; var m = /(?:••|\*{2,}|x{2,}|\s)(\d{4})\b/i.exec(' ' + (acc.name || '')); return m ? m[1] : null; }
  function matchCard(desc, cards) { var l = last4(desc); if (!l) return cards.length === 1 ? cards[0] : null; return cards.filter(function (c) { return cardLast4(c) === l; })[0] || null; }
  function sday(acc) { return acc && acc.card && acc.card.statementDay ? acc.card.statementDay : 1; }
  function cutoff(ym, statementDay) { return L.ymdOf(ym, statementDay || 1); }
  /* Harcama hangi ekstreye girer: kesim günü dahil o ayın ekstresi, sonrası sonraki ayın */
  function stmtForPurchase(date, statementDay) { var ym = date.slice(0, 7); return date <= cutoff(ym, statementDay) ? ym : L.addMonthsYm(ym, 1); }
  /* Ödeme hangi ekstreyi kapatır: ödeme tarihinden önceki (veya aynı gün) son kesim */
  function stmtForPayment(date, statementDay) { var ym = date.slice(0, 7); return date >= cutoff(ym, statementDay) ? ym : L.addMonthsYm(ym, -1); }
  /* Ekstre metninden hesap kesim / son ödeme tarihi ve dönem borcu (bulunamazsa null; uydurulmaz) */
  function parseHeader(text, parseDate) {
    var t = String(text || ''), out = { cutoff: null, due: null };
    var c = /hesap\s*kes[iİı]m\s*tar[iİı]h[iİı]?\s*[:\-]?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})/i.exec(t) || /kes[iİı]m\s*tar[iİı]h[iİı]\s*[:\-]?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})/i.exec(t);
    var d = /son\s*[öo]deme\s*tar[iİı]h[iİı]?\s*[:\-]?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})/i.exec(t);
    if (c && parseDate) out.cutoff = parseDate(c[1]); if (d && parseDate) out.due = parseDate(d[1]);
    return out;
  }
  function lineStmt(t, acc) { return t.stmt && L.isYm(t.stmt) ? t.stmt : stmtForPurchase(t.date, sday(acc)); }
  function payStmt(t, acc) { return t.cardPay && L.isYm(t.cardPay.stmt) ? t.cardPay.stmt : stmtForPayment(t.date, sday(acc)); }
  /* Kartın ekstre dönemleri (yeniden eskiye). Her dönem: satırlar, kategori toplamları, taksitler, ekstre borcuyla kontrol, ödenen/kalan. */
  function periods(state, acc) {
    var by = {}, st = (acc.card && acc.card.statements) || {};
    function P(ym) { return by[ym] || (by[ym] = { ym: ym, lines: [], payments: [], spend: 0, refunds: 0, byCat: {}, inst: [], paid: 0, info: st[ym] || null }); }
    (state.transactions || []).forEach(function (t) {
      if (t.accountId === acc.id && t.category !== 'Transfer' && Number.isInteger(t.amount)) {
        var p = P(lineStmt(t, acc)); p.lines.push(t);
        if (t.amount < 0) { p.spend = M.add(p.spend, -t.amount); p.byCat[t.category || 'Diğer'] = M.add(p.byCat[t.category || 'Diğer'] || 0, -t.amount); }
        else p.refunds = M.add(p.refunds, t.amount);
        var ins = L.detectInstallment(t.description); if (ins) p.inst.push({ tx: t, no: ins.no, count: ins.count });
      }
      if (t.cardPay && t.cardPay.cardId === acc.id && Number.isInteger(t.amount)) { var q = P(payStmt(t, acc)); q.payments.push(t); q.paid = M.add(q.paid, Math.abs(t.amount)); }
    });
    Object.keys(st).forEach(function (ym) { if (L.isYm(ym)) P(ym); });
    return Object.keys(by).sort().reverse().map(function (ym) {
      var p = by[ym], net = M.sub(p.spend, p.refunds), total = p.info && Number.isInteger(p.info.total) ? p.info.total : null;
      p.lines.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
      p.net = net; p.total = total; p.diff = total != null && p.lines.length ? M.sub(net, total) : null;
      p.due = total != null ? total : (p.lines.length ? net : null);
      p.remaining = p.due != null ? Math.max(0, M.sub(p.due, p.paid)) : null;
      p.status = !p.lines.length ? (p.payments.length ? 'waiting' : 'empty') : (p.remaining === 0 ? 'paid' : p.paid > 0 ? 'partial' : 'open');
      p.cats = Object.keys(p.byCat).map(function (k) { return { cat: k, amount: p.byCat[k] }; }).sort(function (a, b) { return b.amount - a.amount; });
      p.cutoff = p.info && p.info.cutoff ? p.info.cutoff : cutoff(ym, sday(acc));
      return p;
    });
  }
  var STATUS = { waiting: 'Ekstre detayı bekleniyor', empty: 'Kayıt yok', paid: 'Ödendi ✓', partial: 'Kısmen ödendi', open: 'Ödenmedi' };
  return { isCardPaymentRow: isCardPaymentRow, last4: last4, cardLast4: cardLast4, matchCard: matchCard, cutoff: cutoff, stmtForPurchase: stmtForPurchase, stmtForPayment: stmtForPayment,
    parseHeader: parseHeader, periods: periods, lineStmt: lineStmt, payStmt: payStmt, STATUS: STATUS };
});
