/* decide.js — v8.11.0: "Bugün ne yapmalıyım?" karar kuralları. SAF (testli); tarayıcı ve Node aynı kod. Ağ yok, DOM yok.
 * Girdi: gerçek varlıkların analiz anlık görüntüleri (alım bölgesi, stop, hedefler, R/Ö: Lab.entryStatus → destek/direnç ve ATR), izleme listesi/evren adayları,
 * nakit, risk kuralları ve aktif senaryoların varlık bazlı etkisi. Çıktı: Al / Ekle / Azalt-Sat / Bekle kararları, her biri somut gerekçe + seviyeler + tutar + güven + veri tarihiyle.
 * İLKELER: sinyal uydurulmaz (veri yok/eski/engelli → karar yok, nedeni yazılır); yalnız helal ve spot (kripto/vadeli yok); tutar nakitten ve risk kurallarından hesaplanır.
 * Tutarlar TL (ondalıklı sayı). Yatırım tavsiyesi değildir. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./lab.js'));
  else root.Decide = factory(root.Lab);
})(typeof self !== 'undefined' ? self : this, function (L) {
  'use strict';
  function num(x) { return typeof x === 'number' && isFinite(x); }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  var RISK_PCT = 0.01;            // tek işlemde portföyün en çok %1'i risk (alım fiyatı − stop) kadar
  var STALE_DAYS = 5;             // veri bundan eskiyse karar üretilmez
  var MIN_BUY_SCORE = 55, MIN_NEW_SCORE = 60, MIN_RR = 1.5;
  var TRIM1 = 1 / 3, TRIM2 = 1 / 2;
  var SCEN_AZALT = -0.05;        // olasılık ağırlıklı beklenen senaryo etkisi bunun altındaysa (ve senaryo aktifse) azaltma gözden geçirilir
  function dayIdx(ymd) { var p = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd || ''); return p ? Math.round(Date.UTC(+p[1], +p[2] - 1, +p[3]) / 86400000) : null; }
  function daysOld(d, today) { var a = dayIdx(d), b = dayIdx(today); return a == null || b == null ? null : b - a; }
  function dmy(d) { return d ? d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4) : '—'; }
  function fp(x) { if (!num(x)) return '—'; var d = Math.abs(x) >= 100 ? 2 : Math.abs(x) >= 1 ? 2 : 4, s = x.toFixed(d).split('.'); return s[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + s[1]; }
  function cs(cur) { return cur === 'USD' ? '$' : cur === 'EUR' ? '€' : '₺'; }
  function mny(cur, x) { return cur === 'USD' || cur === 'EUR' ? cs(cur) + fp(x) : fp(x) + ' ₺'; }
  function tlTxt(x) { return num(x) ? Math.round(x).toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' ₺' : '—'; }
  function pc(x, d) { return num(x) ? (Math.abs(x) * 100).toFixed(d == null ? 1 : d).replace('.', ',') : '—'; }
  function sgn(x, d) { if (!num(x)) return '—'; var z = Math.round(Math.abs(x) * 100 * Math.pow(10, d == null ? 1 : d)) === 0; return (z ? '' : x > 0 ? '+' : '−') + '%' + pc(x, d); }
  function trNum(t) { return String(t || '').replace(/(\d)\.(\d{1,2})(?!\d)/g, '$1,$2'); }  // "5.3" → "5,3" (Lab açıklamalarındaki ondalık nokta)
  function breakoutPending(E, price) { return !!E && /kırılım|al-stop/i.test(E.how || '') && num(E.buyLo) && price < E.buyLo * 0.998; } // direnç kırılımı planı: fiyat tetiğin altındaysa henüz alım yok
  function zoneTxt(E, price, cur) {
    var t = '';
    if (num(E.buyLo) && num(E.buyHi)) {
      t = Math.abs(E.buyHi - E.buyLo) < 1e-9 ? 'Giriş seviyesi ' + mny(cur, E.buyLo) : 'Alım bölgesi ' + mny(cur, E.buyLo) + '–' + mny(cur, E.buyHi);
      t += price > E.buyHi ? '; fiyat bölgenin üstünde' : price < E.buyLo ? '; fiyat bölgenin altında (stopun üstünde)' : '; fiyat bölgede';
      t += '. ';
    }
    var why = trNum(E.why || ''), rest = why.replace(/^Fiyat alım bölgesinde \(.*?\); /, '');
    if (rest !== why && E.how) return t + 'Plan: ' + E.how + '; ' + rest;
    return t + why;
  }
  function confLabel(s) { return s >= 70 ? 'Yüksek' : s >= 50 ? 'Orta' : 'Düşük'; }

  /* Fiyat tarihi ve tazelik: canlı fiyat tarihi varsa o, yoksa son mum */
  function freshness(snap, today) {
    var live = snap && snap.source && snap.source.live && snap.source.live.at ? String(snap.source.live.at).slice(0, 10) : null, d = live && snap.lastDate && live > snap.lastDate ? live : (snap && snap.lastDate) || live, age = daysOld(d, today);
    return { date: d, age: age, stale: age == null || age > STALE_DAYS };
  }
  function entryOf(it) { return it.entry || (it.snap ? L.entryStatus(it.snap, it.snap.price, it.cls) : null); }
  function scoreOf(snap) { return snap && num(snap.total) && !snap.blocked ? snap.total : null; }
  function link(it) { return '#analiz/varlik/' + encodeURIComponent(it.key); }
  function scenLines(sc, minAbs) {
    var out = []; if (!sc || !sc.parts) return out;
    sc.parts.forEach(function (p) { if (Math.abs(p.r) >= (minAbs == null ? 0.03 : minAbs)) out.push(p.label + ' senaryosu aktif (senin verdiğin ağırlık %' + Math.round(p.prob * 100) + '): bu varlığın senaryodaki tahmini TL etkisi ' + sgn(p.r) + ' (geçmiş analog verisi + ölçülen beta; tahmin değil, senaryo hesabı).'); });
    return out;
  }
  function baseConf(snap, fr, penalties) {
    var c = snap && num(snap.confidence) ? snap.confidence : 50; (penalties || []).forEach(function (p) { c -= p; }); if (fr && fr.age != null && fr.age > 2) c -= 5 * Math.min(3, fr.age - 2);
    return clamp(Math.round(c), 5, 95);
  }

  function decide(inp) {
    var today = inp.today, total = num(inp.total) && inp.total > 0 ? inp.total : 0, cash0 = Math.max(0, inp.cash || 0), R = Object.assign({ maxAssetBp: 3000, maxRiskyBp: 5000, minPositions: 3, emergencyFirst: true, emShortfall: 0 }, inp.rules || {});
    var capFrac = R.maxAssetBp / 10000, maxVis = inp.maxVisible || 5, halalOnly = inp.halalOnly !== false, items = [], notes = [];
    var riskyNow = (inp.holdings || []).reduce(function (s, h) { return s + (h.tier === 'risky' ? h.valueTL : 0); }, 0);
    var emBlock = R.emergencyFirst && R.emShortfall > 0;

    /* ---- Eldeki varlıklar ---- */
    (inp.holdings || []).forEach(function (h) {
      var w = total ? h.valueTL / total : 0, base = { key: h.key, name: h.name, sym: h.sym || h.name, cls: h.cls, cur: h.cur || 'TRY', held: true, weight: w, valueTL: h.valueTL, link: link(h), scen: h.scen || null };
      function add(o) { items.push(Object.assign({}, base, o)); }
      var snap = h.snap;
      if (!snap || snap.blocked || !num(snap.price)) { add({ group: 'bekle', action: 'Bekle', reasons: ['Analiz verisi alınamadı' + (snap && snap.blocked ? ' (veri sorunu: ' + ((snap.blockReasons || [])[0] || 'sinyal üretilmedi') + ')' : '') + ': bu varlık için karar üretmiyorum. Fiyatları güncelleyip tekrar dene.'], conf: { label: 'Düşük', score: 10 }, dataDate: null, stale: true, prio: 5 }); return; }
      var fr = freshness(snap, today), E = entryOf(h) || {}, price = snap.price, score = scoreOf(snap), atr = snap.ind && num(snap.ind.atr) ? snap.ind.atr : null;
      var us = h.userStop && num(h.userStop.price) ? h.userStop : null, stop = us ? us.price : (num(E.stop) ? E.stop : null), stopSrc = us ? 'senin stopun' : 'analiz stopu (destek yapısı)';
      var lv = { lo: E.buyLo, hi: E.buyHi, stop: stop, stopSrc: stop != null ? stopSrc : null, t1: E.t1, t2: E.t2, rr: E.rrNow, cur: base.cur };
      var common = { levels: lv, price: price, priceDate: fr.date, dataDate: fr.date, stale: fr.stale, score: score, halal: h.halal };
      var pnl = num(h.avgCostTL) && num(h.priceTL) && h.avgCostTL > 0 ? h.priceTL / h.avgCostTL - 1 : null;
      var hdr = 'Fiyat ' + mny(base.cur, price) + (pnl != null ? ' · maliyetine göre ' + sgn(pnl) : '') + ' · portföy payı %' + pc(w, 1);
      function conf(pen) { var c = baseConf(snap, fr, pen); return { label: confLabel(c), score: c }; }
      function units(frac) { var q = h.qty ? h.qty * frac : null; if (q != null && h.lot === 'whole') q = Math.floor(q); return q; }
      function sellAmt(frac) { return h.valueTL * frac; }
      if (fr.stale) { add(Object.assign({ group: 'bekle', action: 'Bekle', reasons: ['Veri eski (' + (fr.age == null ? 'tarih yok' : fr.age + ' gün önce, ' + dmy(fr.date)) + '): güncel fiyat olmadan al/sat önerisi vermiyorum.', hdr], conf: { label: 'Düşük', score: 15 }, prio: 6 }, common)); return; }
      var sc = scenLines(h.scen), scenExp = h.scen ? h.scen.exp : null;
      // 1) Stop kırıldı
      if (stop != null && price <= stop) {
        add(Object.assign({ group: 'azalt', action: 'Sat / Azalt', reasons: [hdr, 'Fiyat ' + mny(base.cur, price) + ', ' + stopSrc + ' ' + mny(base.cur, stop) + ' seviyesinin ALTINDA: stop kırıldı.', us ? 'Midas\'ta aynı seviyeye stop emri girmediysen satışı elle yapman gerekir; uygulama emir iletmez.' : 'Destek yapısı bozuldu; yeni dip oluşmadan ekleme yapma.'].concat(sc), amountTL: sellAmt(1), units: units(1), amountNote: 'Tamamı (' + tlTxt(sellAmt(1)) + ')', conf: conf([]), prio: 100 }, common)); return;
      }
      // 2) Helal değil
      if (h.halal === 'uygun_degil') { add(Object.assign({ group: 'azalt', action: 'Sat / Azalt', reasons: [hdr, 'Helal etiketi "uygun değil": elden çıkarmayı gözden geçir (yatırım ilkene aykırı).'], amountTL: sellAmt(1), units: units(1), amountNote: 'Tamamı (' + tlTxt(sellAmt(1)) + ')', conf: { label: 'Orta', score: 60 }, prio: 90 }, common)); return; }
      // 3) Hedefler
      var t2hit = num(E.t2) && price >= E.t2, t1hit = num(E.t1) && price >= E.t1;
      if (t2hit || t1hit) {
        var fr1 = t2hit ? TRIM2 : TRIM1; add(Object.assign({ group: 'azalt', action: 'Kısmen sat', reasons: [hdr, (t2hit ? 'İkinci hedef (T2 ' + mny(base.cur, E.t2) + ')' : 'Birinci hedef (T1 ' + mny(base.cur, E.t1) + ')') + ' görüldü: kârın bir kısmını realize etmeyi düşün.', 'Kalan pozisyon için stopu yukarı çekmek (iz süren stop) mantıklı olur.'].concat(sc), amountTL: sellAmt(fr1), units: units(fr1), amountNote: 'Pozisyonun ' + (t2hit ? 'yarısı' : 'üçte biri') + ' (' + tlTxt(sellAmt(fr1)) + ')', conf: conf([]), prio: 70 }, common)); return;
      }
      // 4) Direnç + zayıflık (analiz motoru: "kısmi kâr al")
      var hold = snap.stance && snap.stance.hold;
      if (hold && hold.code === 'trim') { add(Object.assign({ group: 'azalt', action: 'Kısmen sat', reasons: [hdr, 'Analiz motoru: ' + hold.label + '.'].concat((hold.why || []).slice(0, 3)).concat(sc), amountTL: sellAmt(TRIM1), units: units(TRIM1), amountNote: 'Pozisyonun üçte biri (' + tlTxt(sellAmt(TRIM1)) + ')', conf: conf([10]), prio: 60 }, common)); return; }
      // 5) Aşırı ağırlık
      if (w > capFrac * 1.05) {
        var exTL = h.valueTL - capFrac * total; add(Object.assign({ group: 'azalt', action: 'Azalt', reasons: [hdr, 'Tek varlık sınırı %' + pc(capFrac, 0) + ' (Portföy → Risk kuralları); bu varlık %' + pc(w, 1) + ' ile sınırın üstünde.', 'Sınıra inmek için yaklaşık ' + tlTxt(exTL) + ' azaltılır; nakit olan parayı başka varlıklara yaymak çeşitlendirmeyi artırır.'].concat(sc), amountTL: exTL, units: units(exTL / h.valueTL), amountNote: 'Sınıra inmek için ' + tlTxt(exTL), conf: { label: 'Yüksek', score: 80 }, prio: 55 }, common)); return;
      }
      // 6) Senaryo bazlı azaltma
      if (scenExp != null && scenExp <= SCEN_AZALT) {
        add(Object.assign({ group: 'azalt', action: 'Azalt (senaryo)', reasons: [hdr, 'Aktif senaryolarda olasılık ağırlıklı beklenen TL etkisi ' + sgn(scenExp) + ' (senin girdiğin olasılıklarla).'].concat(sc).concat(['Bu bir senaryo hesabıdır, tahmin değildir; teknik göstergeler tek başına satış demiyor.']), amountTL: sellAmt(0.25), units: units(0.25), amountNote: 'Pozisyonun dörtte biri (' + tlTxt(sellAmt(0.25)) + ') — yalnız senaryoya inanıyorsan', conf: { label: 'Düşük', score: 40 }, prio: 30 }, common)); return;
      }
      // 7) Ekle
      var pend = breakoutPending(E, price), inZone = (E.code === 'now' || E.code === 'trail') && !pend, rrOk = !num(E.rrNow) || E.rrNow >= MIN_RR;
      if (inZone && rrOk && score != null && score >= MIN_BUY_SCORE && h.halal === 'uygun' && w < capFrac * 0.8 && !(scenExp != null && scenExp <= SCEN_AZALT)) {
        if (emBlock && h.tier === 'risky') { add(Object.assign({ group: 'bekle', action: 'Bekle', reasons: [hdr, 'Alım bölgesinde ama önce acil fon tamamlanmalı (eksik ' + tlTxt(R.emShortfall) + '): risk kuralın gereği riskli ekleme önerilmez.'], conf: conf([]), prio: 20 }, common)); return; }
        add(Object.assign({ group: 'ekle', action: E.code === 'trail' ? 'Kademeli ekle' : 'Ekle', reasons: [hdr, zoneTxt(E, price, base.cur), 'Analiz skoru ' + score + '/100' + (snap.stance ? ' — ' + snap.stance.label : '') + '; risk/ödül ' + (num(E.rrNow) ? fp(E.rrNow).replace(/,00$/, '') : '—') + '.'].concat(sc), conf: conf(scenExp != null && scenExp < 0 ? [8] : []), prio: 40 + (score - 55) * 0.5 + clamp((scenExp || 0) * 50, -8, 8), needSize: true, priceTL: h.priceTL, lot: h.lot, tier: h.tier }, common)); return;
      }
      // 8) Bekle / tut
      var rs = [hdr];
      if (snap.stance) rs.push('Analiz: ' + snap.stance.label + (score != null ? ' (skor ' + score + '/100)' : '') + '.');
      if (stop != null) { var dist = (price - stop) / price; rs.push('Stopa uzaklık %' + pc(dist, 1) + ' (' + stopSrc + ' ' + mny(base.cur, stop) + ').'); if (dist <= 0.03 || (atr && price - stop <= atr)) rs.unshift('⚠ Stop çok yakın: kırılırsa satış kararı gelir.'); }
      if (pend) rs.push('Kırılım planı: ' + mny(base.cur, E.buyLo) + ' üstünde kapanış gelince eklenebilir (fiyat tetiğin %' + pc(E.buyLo / price - 1, 1) + ' altında); şimdi ekleme yok.');
      else if (E.code === 'wait' && num(E.buyLo)) rs.push('Eklemek için ' + mny(base.cur, E.buyLo) + '–' + mny(base.cur, E.buyHi) + ' bölgesini bekle' + (num(E.t1) ? '; ilk hedef ' + mny(base.cur, E.t1) : '') + '.');
      else if (E.code === 'broken') rs.push('Yapı bozulmuş: yeni dip ve destek oluşmadan ekleme yok.');
      else if (inZone && !rrOk) rs.push('Alım bölgesinde ama risk/ödül ' + fp(E.rrNow) + ' (' + MIN_RR + ' altı): acele ekleme yok.');
      else if (inZone && w >= capFrac * 0.8) rs.push('Alım bölgesinde ama ağırlık sınıra (%' + pc(capFrac, 0) + ') yakın: ekleme yok.');
      if (h.halal !== 'uygun') rs.push('Helal etiketi "' + (h.halal === 'supheli' ? 'şüpheli' : 'belirsiz') + '": etiketlemeden ekleme önerilmez.');
      rs = rs.concat(sc);
      add(Object.assign({ group: 'bekle', action: 'Tut / Bekle', reasons: rs, conf: conf([]), prio: (stop != null && ((price - stop) / price <= 0.03)) ? 25 : 10 }, common));
    });

    /* ---- Yeni alım adayları (izleme listesi + evren) ---- */
    var heldKeys = {}; (inp.holdings || []).forEach(function (h) { heldKeys[h.key] = 1; });
    (inp.cands || []).forEach(function (c) {
      if (heldKeys[c.key] || !c.snap || c.cls === 'crypto') return;
      var snap = c.snap; if (snap.blocked || !num(snap.price)) return;
      var okH = halalOnly ? c.halal === 'uygun' : c.halal !== 'uygun_degil'; if (!okH) return;
      var fr = freshness(snap, today); if (fr.stale) return; // eski veriyle yeni alım önerilmez (listede de gösterilmez; gürültü olmasın)
      var E = entryOf(c) || {}, score = scoreOf(snap), price = snap.price; if (score == null) return;
      var base = { key: c.key, name: c.name, sym: c.sym || c.name, cls: c.cls, cur: c.cur || 'TRY', held: false, weight: 0, link: link(c), scen: c.scen || null, src: c.src || null };
      var lv = { lo: E.buyLo, hi: E.buyHi, stop: E.stop, stopSrc: num(E.stop) ? 'analiz stopu (destek yapısı)' : null, t1: E.t1, t2: E.t2, rr: E.rrNow, cur: base.cur };
      var common = { levels: lv, price: price, priceDate: fr.date, dataDate: fr.date, stale: false, score: score, halal: c.halal };
      var sc = scenLines(c.scen), scenExp = c.scen ? c.scen.exp : null, pend = breakoutPending(E, price), inZone = (E.code === 'now' || E.code === 'trail') && !pend, rrOk = !num(E.rrNow) || E.rrNow >= MIN_RR;
      var head = (c.src ? c.src + ' · ' : '') + 'Skor ' + score + '/100' + (snap.stance ? ' — ' + snap.stance.label : '') + '; fiyat ' + mny(base.cur, price);
      if (inZone && rrOk && score >= MIN_NEW_SCORE && !(scenExp != null && scenExp <= SCEN_AZALT)) {
        if (emBlock && c.tier === 'risky') return;
        items.push(Object.assign({}, base, common, { group: 'al', action: E.code === 'trail' ? 'Kademeli al' : 'Al', reasons: [head, zoneTxt(E, price, base.cur), 'Helal: ' + (c.halalNote || 'uygun') + '. Portföyde bu varlık yok: yeni çeşitlendirme sağlar.'].concat(sc),
          conf: (function () { var cc = baseConf(snap, fr, scenExp != null && scenExp < 0 ? [8] : []); return { label: confLabel(cc), score: cc }; })(), prio: 45 + (score - 60) * 0.5 + clamp((scenExp || 0) * 50, -8, 8) + (num(E.rrNow) ? clamp(E.rrNow, 0, 4) : 0), needSize: true, priceTL: c.priceTL, lot: c.lot, tier: c.tier }));
      } else if (pend && price >= E.buyLo * 0.94 && score >= MIN_BUY_SCORE && !(scenExp != null && scenExp <= SCEN_AZALT)) {
        items.push(Object.assign({}, base, common, { group: 'bekle', action: 'Bekle (kırılım)', reasons: [head, 'Direnç kırılımı planı: ' + mny(base.cur, E.buyLo) + ' üstüne çıkış (al-stop emri) beklenir; fiyat tetiğin %' + pc(E.buyLo / price - 1, 1) + ' altında. Kırılım gelmeden alım önerilmez.'].concat(sc),
          conf: { label: confLabel(baseConf(snap, fr, [5])), score: baseConf(snap, fr, [5]) }, prio: 9 + (score - 55) * 0.1 }));
      } else if (E.code === 'wait' && num(E.buyHi) && price <= E.buyHi * 1.06 && score >= MIN_BUY_SCORE && !(scenExp != null && scenExp <= SCEN_AZALT)) {
        items.push(Object.assign({}, base, common, { group: 'bekle', action: 'Bekle (yaklaşıyor)', reasons: [head, 'Alım bölgesi ' + mny(base.cur, E.buyLo) + '–' + mny(base.cur, E.buyHi) + '; fiyat bölgenin %' + pc(price / E.buyHi - 1, 1) + ' üstünde. Bölgeye gelirse alınabilir.'].concat(sc),
          conf: { label: confLabel(baseConf(snap, fr, [5])), score: baseConf(snap, fr, [5]) }, prio: 8 + (score - 55) * 0.1 }));
      }
    });

    /* ---- Tutar: nakitten, risk kurallarından ve lot'tan ---- */
    var buys = items.filter(function (x) { return x.needSize; }).sort(function (a, b) { return b.prio - a.prio; }), cash = cash0, riskyAdd = 0;
    buys.forEach(function (it) {
      var stopD = num(it.levels.stop) && it.price > it.levels.stop ? Math.max(0.02, (it.price - it.levels.stop) / it.price) : 0.08, riskAmt = total ? total * RISK_PCT / stopD : 0;
      var room = Math.max(0, capFrac * total - (it.valueTL || 0)), want = Math.min(riskAmt, room), why = [];
      if (it.tier === 'risky' && total) { var rr = Math.max(0, R.maxRiskyBp / 10000 * total - riskyNow - riskyAdd); if (rr < want) { want = rr; why.push('riskli varlık sınırı (%' + pc(R.maxRiskyBp / 10000, 0) + ')'); } }
      if (room < riskAmt && !why.length) why.push('tek varlık sınırı (%' + pc(capFrac, 0) + ')');
      if (!total || want <= 0) { it.amountTL = null; it.amountNote = !total ? 'Portföy değeri yok: tutar hesaplanamadı' : 'Risk sınırlarına göre ek tutar önerilmez'; return; }
      var sharePct = want / total;
      if (cash <= 0) { it.amountTL = null; it.sharePct = sharePct; it.amountNote = 'Nakit yok: risk kurallarına göre en çok portföyün %' + pc(sharePct, 1) + ' kadarı (' + tlTxt(want) + '). Nakit girince tutar hesaplanır.'; return; }
      var amt = Math.min(want, cash), u = null; if (cash < want) why.unshift('eldeki nakit');
      if (num(it.priceTL) && it.priceTL > 0) { u = amt / it.priceTL; if (it.lot === 'whole') u = Math.floor(u); if (u < 1 && it.lot === 'whole') { it.amountTL = null; it.amountNote = 'Ayırabileceğin tutar (' + tlTxt(amt) + ') 1 adede yetmiyor (adet fiyatı ' + tlTxt(it.priceTL) + ')'; return; } amt = it.lot === 'whole' ? u * it.priceTL : amt; }
      it.amountTL = amt; it.units = u; it.sharePct = amt / total; cash -= amt; if (it.tier === 'risky') riskyAdd += amt;
      it.amountNote = 'nakdin %' + Math.round(amt / cash0 * 100) + ' kadarı · sınır: ' + (why[0] || 'tek işlemde portföyün %1 riski') + (num(it.levels.stop) ? '' : ' · stop yok (fon)');
    });

    /* ---- Sıralama ve gruplar ---- */
    var GO = { azalt: 0, al: 1, ekle: 2, bekle: 3 };
    items.sort(function (a, b) { return GO[a.group] - GO[b.group] || b.prio - a.prio; });
    items.forEach(function (x, i) { x.id = x.group + ':' + x.key; x.order = i; });
    var groups = { al: [], ekle: [], azalt: [], bekle: [] }; items.forEach(function (x) { groups[x.group].push(x); });
    var actionable = groups.al.length + groups.ekle.length + groups.azalt.length;
    if (!total) notes.push('Portföyünde değer yok: önce Portföy → Alım-satım\'dan işlem gir ya da nakit ekle.');
    if (emBlock) notes.push('Acil fon eksik (' + tlTxt(R.emShortfall) + '): riskli alım önerilmiyor.');
    if (cash0 <= 0) notes.push('Yatırım nakdi yok: alım önerilerinde tutar yerine risk kurallarına göre azami pay gösterilir. Portföy → Nakit\'ten nakit ekleyebilirsin.');
    var dates = items.map(function (x) { return x.dataDate; }).filter(Boolean).sort();
    return { items: items, groups: groups, none: actionable === 0, actionable: actionable, notes: notes, maxVisible: maxVis, cash: cash0, cashLeft: cash, total: total, dataFrom: dates[0] || null, dataTo: dates[dates.length - 1] || null, counts: { al: groups.al.length, ekle: groups.ekle.length, azalt: groups.azalt.length, bekle: groups.bekle.length } };
  }
  return { decide: decide, freshness: freshness, daysOld: daysOld, RISK_PCT: RISK_PCT, STALE_DAYS: STALE_DAYS, MIN_RR: MIN_RR, MIN_BUY_SCORE: MIN_BUY_SCORE, MIN_NEW_SCORE: MIN_NEW_SCORE, SCEN_AZALT: SCEN_AZALT, confLabel: confLabel };
});
