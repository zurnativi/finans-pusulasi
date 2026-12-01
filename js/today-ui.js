/* today-ui.js — v8.11.0 (v8.13.0: Açıkla düğmeleri): Ana sayfadaki "Bugün ne yapmalıyım?" paneli, Nakit (gerçek + sanal portföy) ve "Gelişmeler ve senaryolar" arayüzü.
 * Hesap mantığı saf modüllerde (decide.js, cash.js, scen.js; testli). Burası yalnızca veriyi toplar ve çizer. Veri uydurulmaz: alınamayan her şey ekranda "yok" diye yazılır.
 * Yatırım tavsiyesi değildir; uygulama emir veremez. */
(function () {
  'use strict';
  window.TodayUI = function (X) {
    var CASH = window.Cash, SC = window.Scen, DC = window.Decide, L = window.Lab, AN = window.Analysis, MD = window.MData, SN = window.Snap, PF = window.Portfolio, M = window.Money, S = window.Sample, HD = window.HubData;
    var esc = X.esc, st = X.state;
    var D = { sig: null, at: 0, busy: null, data: null, err: null, force: false };    // panel + senaryo girdileri
    var SD = { at: 0, p: null, v: null };                                              // senaryo verisi (stres, analog, kıyas serileri)
    var form = { preset: 'tl_deval', shock: 20, prob: 20, hz: 6, note: '', text: '' };
    var TTL = 12 * 60000, open = {};

    /* ---------- küçük yardımcılar ---------- */
    function num(x) { return typeof x === 'number' && isFinite(x); }
    function ver() { var s = document.querySelector('script[src*="js/today-ui.js"]'); var m = s && /\?v=([^&]+)/.exec(s.getAttribute('src')); return m ? m[1] : ''; }
    function aui() { return X.aui ? X.aui() : null; }
    function dmy(d) { return d ? String(d).slice(0, 10).split('-').reverse().join('.') : '—'; }
    function fp(x, d) { if (!num(x)) return '—'; var s = x.toFixed(d == null ? 2 : d).split('.'); return s[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (s[1] ? ',' + s[1] : ''); }
    function cs(c) { return c === 'USD' ? '$' : c === 'EUR' ? '€' : '₺'; }
    function mny(c, x) { return c === 'USD' || c === 'EUR' ? cs(c) + fp(x) : fp(x) + ' ₺'; }
    function tlt(x) { return num(x) ? (x < 0 ? '−' : '') + fp(Math.abs(x), 0) + ' ₺' : '—'; }
    function sg(x, d) { if (!num(x)) return '—'; var t = (Math.abs(x) * 100).toFixed(d == null ? 1 : d); return (/^0([.,]0*)?$/.test(t) ? '' : x > 0 ? '+' : '−') + '%' + t.replace('.', ','); }
    function cls(x) { return !num(x) ? '' : x > 0 ? 'pos' : x < 0 ? 'neg' : ''; }
    function minor(txt) { var v = M.parse(txt); return v == null ? null : v; }
    function fmtMinor(cur, k) { return M.format(k, { symbol: false }) + ' ' + (cur === 'TRY' ? '₺' : cur === 'USD' ? '$' : '€'); }
    function active() { return (st().scenarios || []).filter(function (x) { return x && x.active !== false; }); }
    function help(text) { return X.tip(text); }

    /* ---------- Senaryo verisi: stres pencereleri + analoglar + kıyas serileri ---------- */
    function softLoad(key) { return MD.load(key).catch(function () { return null; }); }
    function loadSD() {
      if (SD.p && Date.now() - SD.at < 30 * 60000) return SD.p;
      var v = ver(), q = v ? '?v=' + v : '';
      SD.at = Date.now();
      SD.p = Promise.all([
        MD.fetchJson('refdata/stres.json' + q, { timeout: 15000 }).catch(function () { return null; }),
        (HD ? HD.load().catch(function () { return null; }).then(function (d) { return d && d.analogs ? d.analogs : (HD.get() && HD.get().analogs) || null; }) : Promise.resolve(null))
          .then(function (a) { return a || MD.fetchJson('refdata/analogs.json' + q, { timeout: 15000 }).catch(function () { return null; }); }),
        softLoad('idx:XU100'), softLoad('idx:XKTUM'), softLoad('us:SPY'), softLoad('us:SPUS')
      ]).then(function (r) {
        var out = { stres: r[0], analogs: r[1], xu100: r[2], xktum: r[3], spy: r[4], spus: r[5] };
        out.betas = { katilim: out.xu100 && out.xktum ? SC.betaOf(out.xktum.bars, out.xu100.bars) : null, etf: out.spy && out.spus ? SC.betaOf(out.spus.bars, out.spy.bars) : null };
        SD.v = out; return out;
      });
      SD.p.catch(function () { SD.p = null; });
      return SD.p;
    }
    function dataOf() { return SD.v ? { stres: SD.v.stres, analogs: SD.v.analogs } : null; }

    /* ---------- Varlık sınıfı / harita ---------- */
    function clsOf(key, a) {
      var c = key ? L.classOfKey(key) : null; if (c) return c;
      if (a && a.cls === 'gold') return 'gold'; if (a && /fund|fon/.test(a.cls || '')) return 'fund';
      return null;
    }

    /* ---------- Panel verisi: gerçek varlıklar + nakit + evren + senaryolar ---------- */
    function sigOf() {
      var s = st(), inv = (s.accounts || []).filter(function (a) { return a.invest; }).map(function (a) { return a.id + ':' + a.balance; });
      var tr = s.trades || []; var last = tr.length ? tr[tr.length - 1] : null;
      var stops = (s.assets || []).map(function (a) { return a.stop && a.stop.price ? a.id + '@' + a.stop.price : ''; }).join('|');
      return JSON.stringify([tr.length, last && last.id, (s.assets || []).length, inv, s.scenarios || [], (s.settings && s.settings.riskRules) || null, stops, ((s.analysis && s.analysis.watchlist) || []).map(function (w) { return w.key; }), (s.rates && s.rates.USD && s.rates.USD.rate) || 0]);
    }
    function pool(fns, n) {
      var res = new Array(fns.length), i = 0;
      function next() { if (i >= fns.length) return Promise.resolve(); var k = i++; return fns[k]().then(function (v) { res[k] = v; }, function (e) { res[k] = { error: e && e.message || String(e) }; }).then(next); }
      var ws = []; for (var j = 0; j < Math.min(n || 4, fns.length); j++) ws.push(next());
      return Promise.all(ws).then(function () { return res; });
    }
    function timeout(p, ms) { return new Promise(function (res, rej) { var t = setTimeout(function () { rej(new Error('zaman aşımı')); }, ms); p.then(function (v) { clearTimeout(t); res(v); }, function (e) { clearTimeout(t); rej(e); }); }); }
    function nowIso() { return new Date().toISOString(); }
    function srvBase() { return MD.URL.mdIndex.replace(/index\.json$/, ''); }
    function liveHeld(key, held, c) { // tarayıcıda canlı analiz; açık pozisyon bağlamıyla (elde tut / azalt yorumu için)
      var A = aui();
      return timeout(MD.load(key, { twelveKey: A && A.twelveKey ? A.twelveKey() : null }).then(function (series) {
        return SN.contextFor(MD, key, series, { halal: A && A.halalOverride ? A.halalOverride(key) : undefined }).then(function (ctx) {
          var R = c.risk && c.risk.rules ? c.risk.rules : PF.DEFAULT_RULES;
          ctx.holding = !!held; ctx.maxSingleFrac = ((R && R.maxAssetBp) || PF.DEFAULT_RULES.maxAssetBp) / 10000;
          var a = AN.analyze(series, ctx); a.series = series; a.ctx = ctx;
          return { snap: SN.compact(a, { at: nowIso() }), series: series };
        });
      }), 40000);
    }
    function serverSnap(key) { return MD.fetchJson(srvBase() + 'analysis/' + SN.fileOf(key) + '.json', { timeout: 15000 }); }

    function gather() {
      var c = X.calc(), s = st(), today = X.today(), A = aui();
      var R = Object.assign({}, PF.DEFAULT_RULES, (s.settings && s.settings.riskRules) || {});
      var pos = c.pos.filter(function (p) { return !p.synthetic; });
      var total = pos.reduce(function (t, p) { return t + p.valueTL; }, 0) / 100;
      var rc = CASH.realCash(s), cashTL = rc.totalTL / 100;
      var held = [];
      pos.forEach(function (p) {
        if (!p.asset || !(p.valueTL > 0)) return;
        var a = p.asset, key = A && A.keyOfAsset ? A.keyOfAsset(a) : null, row = c.openRows.filter(function (r) { return r.asset.id === a.id; })[0];
        var qty = row ? row.ledger.units / PF.QS : null, cur = p.currency || 'TRY', priceTL = row && row.price && row.fx ? row.price.p / PF.PS * (cur === 'TRY' ? 1 : row.fx / 100) : null;
        held.push({ key: key, name: a.name, sym: a.symbol || a.ticker || '', cls: clsOf(key, a), tier: p.tier, cur: cur, lot: p.lot, valueTL: p.valueTL / 100, qty: qty, avgCostTL: row && qty ? row.ledger.costTL / 100 / qty : null,
          priceTL: priceTL, halal: p.halal, userStop: a.stop && a.stop.price && a.stop.active !== false ? { price: a.stop.price } : null, id: a.id });
      });
      var heldKeys = {}; held.forEach(function (h) { if (h.key) heldKeys[h.key] = 1; });
      var notes = [];
      return Promise.all([loadSD().catch(function () { return null; }),
        pool(held.map(function (h) { return function () { return h.key ? liveHeld(h.key, true, c).catch(function (e) { return serverSnap(h.key).then(function (sn) { return { snap: sn, series: null, fromServer: true }; }, function () { return { error: e.message }; }); }) : Promise.resolve({ error: 'piyasa eşlemesi yok' }); }; }), 3),
        MD.fetchJson(srvBase() + 'analysis/index.json', { timeout: 20000 }).catch(function () { return null; })
      ]).then(function (r) {
        var sd = r[0], res = r[1], ix = r[2], betas = sd && sd.betas || {}, dt = sd ? { stres: sd.stres, analogs: sd.analogs } : null;
        var act = active();
        held.forEach(function (h, i) {
          var x = res[i] || {}; h.snap = x.snap || null; h.series = x.series || null; if (x.error) h.err = x.error;
          var bench = h.cls === 'etf' || h.cls === 'usstock' ? sd && sd.spy : sd && sd.xu100, beta = h.series && bench ? SC.betaOf(h.series.bars, bench.bars) : null;
          h.map = SC.mapOf({ key: h.key, cls: h.cls, cur: h.cur, tier: h.tier, name: h.name, beta: beta });
          h.scen = dt && act.length ? SC.tiltFor(act, h.map, dt) : null;
        });
        // Evren: sunucu analiz listesi (helal uygun, spot, taze, skoru yüksek) + izleme listesi
        var cands = [], wl = ((s.analysis && s.analysis.watchlist) || []).map(function (w) { return w.key; });
        var rows = ((ix && ix.items) || []).filter(function (it) { return it && it.key && !heldKeys[it.key] && /^(stock|etf|metal|fund)$/.test(it.kind) && !it.blocked && it.halal === 'uygun' && num(it.total) && it.total >= 55; });
        rows.sort(function (a, b) { return b.total - a.total; });
        var pick = rows.slice(0, 10).map(function (it) { return it.key; });
        wl.forEach(function (k) { if (k && !heldKeys[k] && pick.indexOf(k) < 0 && pick.length < 14) pick.push(k); });
        if (!ix) notes.push('Sunucu analiz listesi alınamadı: yeni varlık önerisi üretilemedi.');
        var usd = PF.fxNow(s, 'USD');
        return pool(pick.map(function (k) { return function () { return serverSnap(k); }; }), 5).then(function (snaps) {
          pick.forEach(function (k, i) {
            var sn = snaps[i]; if (!sn || sn.error || !sn.price) return; var cl = clsOf(k, null) || null; if (!cl || cl === 'crypto') return;
            var cur = sn.currency || (ix && (ix.items.filter(function (x) { return x.key === k; })[0] || {}).cur) || 'TRY';
            var meta = ((ix && ix.items) || []).filter(function (x) { return x.key === k; })[0] || {};
            var priceTL = cur === 'TRY' ? sn.price : cur === 'USD' && usd ? sn.price * usd / 100 : null;
            var cand = { key: k, name: sn.name || meta.name || k, cls: cl, tier: (L.CLASS && L.CLASS[cl] && L.CLASS[cl].tier) || 'medium', cur: cur, lot: cl === 'usstock' || cl === 'etf' || cl === 'bist' ? 'whole' : 'fraction',
              halal: (sn.halal && sn.halal.status) || meta.halal || 'bilinmiyor', snap: sn, priceTL: priceTL, src: wl.indexOf(k) >= 0 ? 'izleme listesi' : 'sunucu analiz listesi' };
            cand.map = SC.mapOf({ key: k, cls: cl, cur: cur, tier: cand.tier, name: cand.name, beta: null });
            cand.scen = dt && act.length ? SC.tiltFor(act, cand.map, dt) : null;
            cands.push(cand);
          });
          var res2 = DC.decide({ today: today, total: total, cash: cashTL, rules: { maxAssetBp: R.maxAssetBp, maxRiskyBp: R.maxRiskyBp, minPositions: R.minPositions, emergencyFirst: R.emergencyFirst, emShortfall: (c.an.emergency.shortfall || 0) / 100 },
            holdings: held, cands: cands, halalOnly: true, maxVisible: 5 });
          // senaryo girdileri (portföy kalemleri): varlıklar + yatırım nakdi
          var sItems = held.map(function (h) { return { w: h.valueTL, map: h.map, name: h.name }; });
          rc.rows.forEach(function (r) { if (r.tl != null && r.tl > 0) sItems.push({ w: r.tl / 100, map: SC.mapOf({ cls: 'cash', ccy: r.acc.currency }), name: r.acc.name }); });
          return { at: Date.now(), today: today, res: res2, held: held, items: sItems, itemsTotal: sItems.reduce(function (t, x) { return t + x.w; }, 0), total: total, cashTL: cashTL, notes: notes, sd: sd, hasData: !!dt };
        });
      });
    }
    function ensure(force) {
      var sig = sigOf();
      if (D.busy) return D.busy;
      if (!force && D.data && D.sig === sig && Date.now() - D.at < TTL) return Promise.resolve(D.data);
      D.sig = sig; D.err = null;
      D.busy = Promise.resolve().then(gather).then(function (d) { D.data = d; D.at = Date.now(); D.busy = null; X.render(); return d; }, function (e) { console.error(e); D.err = e && e.message || String(e); D.busy = null; D.at = Date.now(); X.render(); return null; });
      return D.busy;
    }
    function needsRefresh() { return !D.busy && (D.sig !== sigOf() || !D.data || Date.now() - D.at > TTL) && !(D.err && Date.now() - D.at < 60000); }

    /* ---------- Bugün paneli ---------- */
    var GL = { azalt: ['Azalt / Sat', 'td-g-azalt'], al: ['Al', 'td-g-al'], ekle: ['Ekle', 'td-g-ekle'], bekle: ['Bekle', 'td-g-bekle'] };
    function itemHtml(it) {
      var g = GL[it.group] || GL.bekle, lv = it.levels || {}, cur = lv.cur || 'TRY';
      var h = '<li class="td-item ' + g[1] + '" data-id="' + esc(it.id) + '"><div class="td-top"><span class="td-badge ' + g[1] + '">' + esc(it.action) + '</span> <a class="td-name" href="' + esc(it.link) + '">' + esc(it.name) + '</a>' +
        (it.score != null ? ' <span class="td-chip">Skor ' + Math.round(it.score) + '</span>' : '') + (it.conf ? ' <span class="td-chip td-c-' + (it.conf.label === 'Yüksek' ? 'hi' : it.conf.label === 'Orta' ? 'mid' : 'lo') + '">Güven: ' + esc(it.conf.label) + '</span>' : '') + (it.stale ? ' <span class="td-chip td-c-lo">Veri eski</span>' : '') + ' <button type="button" class="btn small ax-btn" data-act="ax-item" data-id="' + esc(it.id) + '" title="Bu öneriyi sade dille açıkla">💡 Açıkla</button></div>';
      var rs = it.reasons || [];
      h += '<ul class="td-why">' + rs.slice(0, 3).map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul>';
      if (rs.length > 3) h += '<details class="td-more"><summary>Diğer gerekçeler (' + (rs.length - 3) + ')</summary><ul class="td-why">' + rs.slice(3).map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul></details>';
      var lvl = [];
      if (num(lv.lo) && num(lv.hi)) lvl.push('<span><b>Alım bölgesi</b> ' + mny(cur, lv.lo) + ' – ' + mny(cur, lv.hi) + '</span>');
      if (num(lv.stop)) lvl.push('<span><b>Stop</b> ' + mny(cur, lv.stop) + (lv.stopSrc ? ' <em>(' + esc(lv.stopSrc) + ')</em>' : '') + '</span>');
      if (num(lv.t1)) lvl.push('<span><b>H1</b> ' + mny(cur, lv.t1) + '</span>');
      if (num(lv.t2)) lvl.push('<span><b>H2</b> ' + mny(cur, lv.t2) + '</span>');
      if (num(lv.rr)) lvl.push('<span><b>R/Ö</b> ' + fp(lv.rr, 1) + '</span>');
      if (it.price != null) lvl.push('<span><b>Fiyat</b> ' + mny(cur, it.price) + '</span>');
      if (lvl.length) h += '<div class="td-lv">' + lvl.join('') + '</div>';
      if (it.amountTL != null || it.amountNote) {
        var sell = it.group === 'azalt';
        var uTxt = it.units ? '(≈ ' + fp(it.units, it.units % 1 ? 2 : 0) + ' adet)' : '';
        h += '<div class="td-amt">' + (sell ? '<b>Önerilen satış:</b> ' + (it.amountNote ? esc(it.amountNote) : tlt(it.amountTL)) + ' ' + uTxt : (it.amountTL != null ? '<b>Önerilen tutar: ' + tlt(it.amountTL) + '</b> ' + uTxt + ' <span class="muted">· ' + esc(it.amountNote || '') + '</span>' : '<span class="muted">' + esc(it.amountNote || '') + '</span>')) + '</div>';
      }
      h += '<div class="td-foot muted">Veri tarihi: ' + esc(dmy(it.dataDate)) + (it.priceDate && it.priceDate !== it.dataDate ? ' · fiyat ' + esc(dmy(it.priceDate)) : '') + ' · <a href="' + esc(it.link) + '">Analizi aç</a></div></li>';
      return h;
    }
    function homeCard() {
      var s = st(); if (!s || !(s.assets || []).length && !(s.accounts || []).length) return '';
      if (needsRefresh()) setTimeout(function () { ensure(false); }, 0);
      var d = D.data, h = '<section class="card td-card" id="td-card"><div class="td-head"><h2>Bugün ne yapmalıyım? ' + help('Gerçek varlıklarının, nakdinin ve takip listenin güncel analizine göre bugün için Al / Ekle / Azalt-Sat / Bekle önerileri; her birinin gerekçesi, seviyeleri ve tutarı. Yatırım tavsiyesi değildir; emir vermez.') + '</h2>' +
        '<button class="btn small" type="button" data-act="td-refresh"' + (D.busy ? ' disabled' : '') + '>' + (D.busy ? 'Hesaplanıyor…' : 'Yenile') + '</button></div>';
      if (!d) {
        h += D.err ? '<div class="notice danger">Panel hesaplanamadı: ' + esc(D.err) + ' (internet bağlantısı gerekli). <button class="btn small" type="button" data-act="td-refresh">Tekrar dene</button></div>'
          : '<p class="muted td-load">Güncel fiyatlar ve analizler alınıyor… (açık pozisyonların canlı analizi birkaç saniye sürebilir)</p>';
        return h + '</section>';
      }
      var r = d.res, cnt = r.counts || {};
      h += '<div class="td-sum">' + [['azalt', 'Azalt/Sat'], ['al', 'Al'], ['ekle', 'Ekle'], ['bekle', 'Bekle']].map(function (g) { return '<span class="td-chip ' + GL[g[0]][1] + '">' + g[1] + ' ' + (cnt[g[0]] || 0) + '</span>'; }).join('') +
        '<span class="td-chip">Nakit ' + tlt(d.cashTL) + '</span><span class="td-chip">Portföy ' + tlt(d.total) + '</span>' + (active().length ? '<a class="td-chip td-c-info" href="#analiz/senaryolar">' + active().length + ' aktif senaryo</a>' : '') + '</div>';
      if (!r.items.length || !r.actionable && !r.items.length) h += '<div class="notice ok td-none"><b>Bugün işlem yok.</b> Açık pozisyonlarda stop, hedef veya ağırlık eşiği aşılmadı ve alım koşullarını sağlayan yeni bir aday bulunamadı.</div>';
      else if (!r.actionable) h += '<div class="notice ok td-none"><b>Bugün işlem yok</b> — aşağıdakiler yalnızca izleme notlarıdır.</div>';
      var vis = r.items.slice(0, 5), rest = r.items.slice(5);
      if (vis.length) h += '<ul class="td-list">' + vis.map(itemHtml).join('') + '</ul>';
      if (rest.length) h += '<details class="td-fold"><summary>Diğer ' + rest.length + ' öğe</summary><ul class="td-list">' + rest.map(itemHtml).join('') + '</ul></details>';
      (r.notes || []).concat(d.notes || []).forEach(function (n) { h += '<p class="hint td-note">ℹ ' + esc(n) + '</p>'; });
      h += '<p class="hint td-disc"><b>Yatırım tavsiyesi değildir.</b> Kurallara dayalı bir karar yardımcısıdır; yalnızca helal ve spot varlıklar. Fiyat ve analiz verisi son ' + esc(dmy(r.dataTo)) + ' tarihlidir; son kararı sen verirsin. Uygulama emir veremez, alım-satımı aracı kurumunda sen yaparsın ve Alım-satım\'a kaydedersin.</p></section>';
      return h;
    }

    /* ---------- Varlık sayfası: aktif senaryolar bu varlığı nasıl etkiler ---------- */
    function assetCard(key, A) {
      var act = active(); if (!key || !A) return '';
      if (!act.length) return '<section class="card td-asc"><h2>Senaryolar bu varlığı nasıl etkiler? ' + help('Eklediğin gelişmelerin (ör. TL devalüasyonu, Fed faiz değişimi) bu varlığa tahmini etkisi. Geçmiş benzer dönemlerden hesaplanır; garanti değildir.') + '</h2><p class="muted">Aktif senaryo yok. <a href="#analiz/senaryolar">Gelişmeler ve senaryolar</a> bölümünden ekleyebilirsin.</p></section>';
      if (!SD.v) { loadSD().then(function () { X.render(); }, function () { }); return '<section class="card td-asc"><h2>Senaryolar bu varlığı nasıl etkiler?</h2><p class="muted">Senaryo verisi alınıyor…</p></section>'; }
      var dt = dataOf(), cl = clsOf(key, null), bench = cl === 'etf' || cl === 'usstock' ? SD.v.spy : SD.v.xu100;
      var beta = A.series && bench ? SC.betaOf(A.series.bars, bench.bars) : null, map = SC.mapOf({ key: key, cls: cl, cur: A.series && A.series.currency, tier: 'medium', name: A.name, beta: beta });
      var tilt = SC.tiltFor(act, map, dt);
      var h = '<section class="card td-asc"><h2>Senaryolar bu varlığı nasıl etkiler? ' + help('Eklediğin gelişmelerin bu varlığa tahmini TL etkisi. Geçmiş benzer dönemlerden ve ölçülen betadan hesaplanır; garanti değildir.') + '</h2>';
      if (!tilt) h += '<p class="muted">Aktif senaryolar için bu varlığa ölçülebilir bir etki hesaplanamadı (' + esc(map.why || 'veri yok') + ').</p>';
      else {
        h += '<div class="td-tbl"><table><thead><tr><th>Senaryo</th><th>Senin ağırlığın</th><th>Tahmini TL etkisi</th></tr></thead><tbody>' + tilt.parts.map(function (p) { return '<tr><td>' + esc(p.label) + '</td><td>%' + Math.round(p.prob * 100) + '</td><td class="' + cls(p.r) + '">' + sg(p.r) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
          '<p>Olasılık ağırlıklı beklenen etki: <b class="' + cls(tilt.exp) + '">' + sg(tilt.exp) + '</b>. <span class="muted">Eşleme: ' + esc(map.why) + '.</span></p>';
      }
      return h + '<p class="hint">Senaryo tahminleri geçmişteki benzer dönemlere dayanır; kesin sonuç değildir. <a href="#analiz/senaryolar">Senaryoları yönet</a></p></section>';
    }

    /* ---------- Nakit: gerçek ---------- */
    function cashPage() {
      var s = st(), rc = CASH.realCash(s), today = X.today(), cm = (s.cashMoves || []).slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
      var h = '<section class="card td-cash"><h2>Yatırım nakdim ' + help('Yatırıma ayırdığın nakit (TL, USD, EUR). Portföy değerine, ağırlıklara, risk ve skorlara girer; Bugün panelinin önerdiği tutarlar bu nakitten hesaplanır. Gerçekleşen kâr/zarar etkilenmez.') + '</h2>';
      if (!rc.rows.length) h += '<p class="muted">Henüz yatırım nakdi yok. Aşağıdan nakit yatır (kaydı gir), ya da mevcut bir banka/nakit hesabını "yatırım nakdi" olarak işaretle.</p>';
      else {
        h += '<div class="grid three">' + CASH.CURS.filter(function (c) { return rc.rows.some(function (r) { return r.acc.currency === c; }); }).map(function (c) { var tl = CASH.toTL(rc.byCur[c], c, s.rates); return '<div class="kpi"><div class="kpi-l">' + c + ' nakit</div><div class="kpi-v">' + esc(fmtMinor(c, rc.byCur[c])) + '</div>' + (c !== 'TRY' ? '<div class="muted">≈ ' + (tl == null ? 'kur yok' : tlt(tl / 100)) + '</div>' : '') + '</div>'; }).join('') + '</div>';
        h += '<p>Toplam yatırım nakdi: <b>' + tlt(rc.totalTL / 100) + '</b>' + (rc.missingRates.length ? ' <span class="muted">· ' + rc.missingRates.join(', ') + ' kuru yok: TL karşılığı hesaplanamadı (Fiyatlar sekmesinden güncelle)</span>' : '') + '</p>';
      }
      h += '<p class="hint">Alım yaptığında nakitten düşmek için buradan "Çek" kaydı gir (alım-satım kayıtları nakdi kendiliğinden değiştirmez, böylece gerçek kâr/zarar ve hesapların bozulmaz).</p></section>';
      h += '<section class="card"><h2>Nakit ekle / çek ' + help('Yatır: yatırım nakdine ekler. Çek: düşer (alımda kullandın ya da hesaptan çıktı). Bakiyeden fazla çekilemez; gelecek tarih girilemez.') + '</h2><form id="cash-form" class="grid two" autocomplete="off">' +
        '<div class="field"><label for="cash-dir">İşlem</label><select id="cash-dir"><option value="in">Nakit yatır (ekle)</option><option value="out">Nakit çek (düş)</option></select></div>' +
        '<div class="field"><label for="cash-cur">Para birimi</label><select id="cash-cur"><option value="TRY">TL</option><option value="USD">USD ($)</option><option value="EUR">EUR (€)</option></select></div>' +
        '<div class="field"><label for="cash-amt">Tutar</label><input id="cash-amt" inputmode="decimal" placeholder="ör. 25.000" required></div>' +
        '<div class="field"><label for="cash-date">Tarih</label><input id="cash-date" type="date" value="' + esc(today) + '" max="' + esc(today) + '"></div>' +
        '<div class="field" style="grid-column:1/-1"><label for="cash-note">Not (isteğe bağlı)</label><input id="cash-note" maxlength="120" placeholder="ör. Aylık birikim, XYZ alımında kullandım"></div>' +
        '<div class="btnrow"><button class="btn primary" type="submit">Kaydet</button></div></form></section>';
      var el = CASH.eligibleAccounts(s);
      var marked = rc.rows.filter(function (r) { return !/^Yatırım nakdi/.test(r.acc.name); });
      if (el.length || marked.length) {
        h += '<section class="card"><h2>Hesaplarımdan yatırım nakdi seç ' + help('Zaten Hesaplar bölümünde duran bir TL/döviz nakit ya da banka hesabını "yatırım nakdi" olarak işaretlersen o bakiye nakit sayılır; ikinci bir kayıt açmana gerek kalmaz. Acil durum fonu hesapları işaretlenemez.') + '</h2><ul class="td-acc">';
        marked.forEach(function (r) { var a = r.acc; h += '<li><b>' + esc(a.name) + '</b> <span class="muted">' + esc(fmtMinor(a.currency, a.balance)) + '</span> <button class="btn small" type="button" data-act="cash-unmark" data-id="' + esc(a.id) + '">İşareti kaldır</button></li>'; });
        el.forEach(function (a) { h += '<li>' + esc(a.name) + ' <span class="muted">' + esc(fmtMinor(a.currency || 'TRY', a.balance)) + '</span> <button class="btn small" type="button" data-act="cash-mark" data-id="' + esc(a.id) + '">Yatırım nakdi yap</button></li>'; });
        h += '</ul></section>';
      }
      h += '<section class="card"><h2>Nakit hareketleri</h2>';
      if (!cm.length) h += '<p class="muted">Henüz hareket yok.</p>';
      else h += '<div class="td-tbl"><table><thead><tr><th>Tarih</th><th>Tutar</th><th>Not</th><th></th></tr></thead><tbody>' + cm.slice(0, 60).map(function (m) { return '<tr><td>' + esc(dmy(m.date)) + '</td><td class="' + (m.amount > 0 ? 'pos' : 'neg') + '">' + (m.amount > 0 ? '+' : '−') + esc(fmtMinor(m.cur, Math.abs(m.amount))) + '</td><td>' + esc(m.note || '') + '</td><td><button class="btn small" type="button" data-act="cash-del" data-id="' + esc(m.id) + '" aria-label="Hareketi sil">Sil</button></td></tr>'; }).join('') + '</tbody></table></div>';
      return h + '</section>';
    }
    function cashHint() {
      var rc = CASH.realCash(st());
      if (rc.totalTL > 0) return '<p class="hint">Yatırım nakdin: <b>' + tlt(rc.totalTL / 100) + '</b> · <button class="btn small" type="button" data-act="td-usecash">Bu tutarı kullan</button></p>';
      return '<p class="hint">İstersen Portföy → <a href="#portfoy/nakit">Nakit</a> bölümüne yatırım nakdini gir; tutar buradan otomatik doldurulur.</p>';
    }
    /* ---------- Nakit: kayıtlı sanal portföy ---------- */
    function vCashCard(P, V) {
      var s = st(), h = '<section class="card td-vcash"><h2>Nakit (bu sanal portföy) ' + help('Sanal portföye nakit yatır/çek. TL nakit doğrudan, USD/EUR nakit işlem günündeki kurla kayda girer ve güncel kurla değerlenir. Nakit portföy değerine, ağırlıklara, risk ve skora girer. Gerçek hesaplarını etkilemez.') + '</h2>';
      if (!P.amountK) return h + '<p class="muted">Bu bir model portföy (tutar yok); nakit yalnızca tutar girilerek oluşturulmuş portföylerde tutulur.</p></section>';
      var fxv = CASH.vFxValue(P, s.rates || {}), cashK = V ? V.cashK : P.cashK || 0, share = V && V.cashShare != null ? V.cashShare : null;
      h += '<div class="td-sum"><span class="td-chip">TL nakit ' + esc(M.format(P.cashK || 0, { noDecimals: true })) + '</span>' + CASH.CURS.filter(function (c) { return c !== 'TRY' && P.cashFx && P.cashFx[c] && P.cashFx[c].units; }).map(function (c) { return '<span class="td-chip">' + c + ' ' + esc(M.format(P.cashFx[c].units, { symbol: false })) + '</span>'; }).join('') +
        '<span class="td-chip">Toplam nakit ' + esc(M.format(cashK, { noDecimals: true })) + (share != null ? ' (%' + (share * 100).toFixed(1).replace('.', ',') + ')' : '') + '</span></div>';
      if (fxv && fxv.missing && fxv.missing.length) h += '<p class="hint">' + fxv.missing.join(', ') + ' kuru yok: döviz nakdi değerlenemedi (Fiyatlar sekmesinden güncelle).</p>';
      h += '<form class="grid two vcash-form" data-pid="' + esc(P.id) + '" autocomplete="off"><div class="field"><label>İşlem</label><select class="vc-dir"><option value="in">Nakit yatır</option><option value="out">Nakit çek</option></select></div>' +
        '<div class="field"><label>Para birimi</label><select class="vc-cur"><option value="TRY">TL</option><option value="USD">USD</option><option value="EUR">EUR</option></select></div>' +
        '<div class="field"><label>Tutar</label><input class="vc-amt" inputmode="decimal" placeholder="ör. 10.000" required></div><div class="field"><label>Tarih</label><input class="vc-date" type="date" value="' + esc(X.today()) + '" max="' + esc(X.today()) + '"></div>' +
        '<div class="field" style="grid-column:1/-1"><label>Not (isteğe bağlı)</label><input class="vc-note" maxlength="120"></div><div class="btnrow"><button class="btn primary" type="submit">Kaydet</button></div></form>';
      var log = (P.cashLog || []).slice(-6).reverse();
      if (log.length) h += '<div class="td-tbl"><table><thead><tr><th>Tarih</th><th>Tutar</th><th>Not</th></tr></thead><tbody>' + log.map(function (m) { return '<tr><td>' + esc(dmy(m.d)) + '</td><td class="' + (m.amt > 0 ? 'pos' : 'neg') + '">' + (m.amt > 0 ? '+' : '−') + esc(fmtMinor(m.cur, Math.abs(m.amt))) + '</td><td>' + esc(m.note || '') + '</td></tr>'; }).join('') + '</tbody></table></div>';
      return h + '</section>';
    }
    function realForm(el) {
      var cur = el.querySelector('#cash-cur').value, dir = el.querySelector('#cash-dir').value, amt = minor(el.querySelector('#cash-amt').value), date = el.querySelector('#cash-date').value || X.today(), note = el.querySelector('#cash-note').value.trim();
      if (amt == null || amt <= 0) return X.toast('Geçerli bir tutar yaz (ör. 25.000).');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > X.today()) return X.toast('Tarih geçersiz ya da gelecekte.');
      X.mutate(function (s) { CASH.addMove(s, { date: date, cur: cur, amount: dir === 'out' ? -amt : amt, note: note }, S.uid, X.today()); },
        (dir === 'out' ? 'Nakit çekildi: ' : 'Nakit yatırıldı: ') + fmtMinor(cur, amt));
    }
    function virtForm(el) {
      var id = el.getAttribute('data-pid'), cur = el.querySelector('.vc-cur').value, dir = el.querySelector('.vc-dir').value, amt = minor(el.querySelector('.vc-amt').value), date = el.querySelector('.vc-date').value || X.today(), note = el.querySelector('.vc-note').value.trim();
      if (amt == null || amt <= 0) return X.toast('Geçerli bir tutar yaz.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > X.today()) return X.toast('Tarih geçersiz ya da gelecekte.');
      var fx = cur === 'TRY' ? 100 : CASH.rateOf(st().rates || {}, cur); if (cur !== 'TRY' && !fx) return X.toast(cur + '/TL kuru yok: önce Portföy → Fiyatlar\'dan fiyatları güncelle.');
      var ok = X.mutate(function (s) { var P = (s.labPortfolios || []).filter(function (p) { return p.id === id; })[0]; if (!P) throw new Error('Portföy bulunamadı'); CASH.vAdd(P, { id: 'vc-' + S.uid(), d: date, cur: cur, amt: dir === 'out' ? -amt : amt, fx: fx, note: note }); },
        (dir === 'out' ? 'Sanal nakit çekildi: ' : 'Sanal nakit eklendi: ') + fmtMinor(cur, amt));
      if (ok === false) return;
      var A = aui(); if (A && A.refreshLab) A.refreshLab(id);
    }

    /* ---------- Gelişmeler ve senaryolar ---------- */
    function presetOpts(sel) { return SC.ORDER.map(function (id) { return '<option value="' + id + '"' + (id === sel ? ' selected' : '') + '>' + esc(SC.PRESETS[id].label) + '</option>'; }).join(''); }
    function dirIcon(d) { return d === 'up' ? '▲' : d === 'down' ? '▼' : '◆'; }
    function tblRows(rows) {
      return rows.map(function (r) {
        if (r.qual) return '<tr><td>' + esc(r.label) + '</td><td colspan="2"><span class="td-dir td-dir-' + esc(r.dir || 'mixed') + '">' + dirIcon(r.dir) + '</span> ' + esc(r.text) + '</td></tr>';
        var rng = num(r.lo) && num(r.hi) ? sg(r.lo, 0) + ' … ' + sg(r.hi, 0) : '—';
        return '<tr><td>' + esc(r.label) + (r.note ? '<div class="muted small">' + esc(r.note) + '</div>' : '') + '</td><td class="' + cls(r.r) + '"><b>' + sg(r.r) + '</b></td><td class="muted">' + rng + '</td></tr>';
      }).join('');
    }
    function scCard(sc, d) {
      var dt = { stres: d.sd && d.sd.stres, analogs: d.sd && d.sd.analogs }, fac = SC.factorsFor(sc, dt), P = SC.PRESETS[sc.preset], id = esc(sc.id);
      var h = '<article class="td-sc' + (sc.active === false ? ' td-off' : '') + '"><div class="td-sc-top"><b>' + esc(SC.labelOf(sc)) + '</b> <span class="td-chip">Senin ağırlığın %' + Math.round((sc.prob || 0) * 100) + '</span> <span class="td-chip">Vade ≈ ' + (sc.horizonM || 6) + ' ay</span>' + (sc.active === false ? ' <span class="td-chip td-c-lo">Kapalı</span>' : '') + ' <button type="button" class="btn small ax-btn" data-act="ax-scen" data-id="' + id + '" title="Bu senaryoyu sade dille açıkla">💡 Açıkla</button></div>';
      if (P && P.what) h += '<p class="muted">' + esc(P.what) + '</p>';
      if (sc.note) h += '<p class="muted">Notun: ' + esc(sc.note) + '</p>';
      h += '<div class="btnrow"><label class="td-pin">Ağırlık % <input class="td-p" data-id="' + id + '" type="number" min="0" max="100" step="5" value="' + Math.round((sc.prob || 0) * 100) + '" aria-label="Olasılık ağırlığı yüzde"></label>' +
        '<button class="btn small" type="button" data-act="sc-toggle" data-id="' + id + '">' + (sc.active === false ? 'Aç' : 'Kapat') + '</button> <button class="btn small danger" type="button" data-act="sc-del" data-id="' + id + '">Sil</button></div>';
      if (!fac.ok) return h + '<p class="notice warn">' + esc(fac.reason || 'Bu senaryo için veri alınamadı') + '</p></article>';
      var tbl = SC.impactTable(fac, d.sd && d.sd.betas);
      if (fac.qual) h += '<p class="notice info">' + esc((fac.notes || [])[0] || '') + '</p>';
      h += '<div class="td-two"><div><h4>Türkiye</h4><div class="td-tbl"><table><thead><tr><th>Varlık</th><th>Tahmin</th><th>Aralık</th></tr></thead><tbody>' + tblRows(tbl.tr) + '</tbody></table></div></div>' +
        '<div><h4>ABD / dünya</h4><div class="td-tbl"><table><thead><tr><th>Varlık</th><th>Tahmin</th><th>Aralık</th></tr></thead><tbody>' + tblRows(tbl.us) + '</tbody></table></div></div></div>';
      if (!fac.qual) {
        h += '<p class="hint">' + (fac.src && fac.src.length ? '<b>Kaynak:</b> ' + esc(fac.src.join('; ')) + '. ' : '') + (fac.period ? '<b>Dönem:</b> ' + esc(fac.period) + '. ' : '') + (fac.horizon ? '<b>Ufuk:</b> ' + esc(fac.horizon) + '. ' : '') + (fac.n ? 'Örnek sayısı: ' + fac.n + (fac.small ? ' <b>(küçük örnek: sonuç kaba bir fikirdir)</b>' : '') + '. ' : '') + (fac.notes || []).map(esc).join(' ') + '</p>';
        if (d.items.length && d.itemsTotal > 0) {
          var imp = SC.portfolioImpact(d.items, fac), hg = SC.hedges(d.items, fac, d.itemsTotal);
          h += '<div class="td-imp"><b>Portföyüne tahmini etki (bu senaryo gerçekleşirse):</b> ';
          if (imp.na) h += '<span class="muted">hesaplanamadı</span>';
          else {
            h += '<span class="' + cls(imp.r) + '"><b>' + sg(imp.r) + '</b> ≈ ' + tlt(imp.amountTL) + '</span>' + (num(imp.usd) ? ' · USD bazında <span class="' + cls(imp.usd) + '">' + sg(imp.usd) + '</span>' : '') + ' <span class="muted">(portföyün %' + Math.round(imp.coverage * 100) + '\'i için ölçülebildi' + (imp.missing && imp.missing.length ? '; hesaba katılmayan: ' + esc(imp.missing.slice(0, 4).join(', ')) : '') + ')</span>';
          }
          h += '</div>';
          if (hg.length) h += '<div class="td-hedge"><b>Neler yapılabilir (senaryo bazlı, öneri değil):</b><ul>' + hg.map(function (x) { return '<li><b>' + esc(x.label) + '</b>: portföyün %10\'u buna kayarsa tahmini etki ' + tlt(x.deltaTL) + ' daha iyi. <span class="muted">' + esc(x.how) + '</span></li>'; }).join('') + '</ul></div>';
        }
      }
      return h + '</article>';
    }
    function scenPage() {
      var s = st(), list = s.scenarios || [];
      if (needsRefresh()) setTimeout(function () { ensure(false); }, 0);
      var d = D.data;
      var h = '<section class="card td-add"><h2>Yeni gelişme ekle ' + help('Haber ya da beklentiyi listeden seç (veya yaz, türüne eşleriz); ağırlık ve vade ver. Sistem geçmişte benzer olaylarda TR ve ABD varlıklarının nasıl hareket ettiğini gösterir ve portföyüne etkisini tahmin eder. Hiçbir senaryo hazır gerçek olarak yüklenmez; olasılığı sen belirlersin.') + '</h2>' +
        '<p class="muted">Bir gelişmenin olma ihtimalini <b>sen</b> belirlersin; sistem "olursa ne olur"u geçmiş benzer dönemlerden hesaplar. Gelecek tahmini değil, senaryo analizidir.</p>' +
        '<form id="sc-form" class="grid two" autocomplete="off"><div class="field" style="grid-column:1/-1"><label for="sc-text">Haberi yaz (isteğe bağlı) — türüne eşleriz</label><div class="row"><input id="sc-text" maxlength="200" placeholder="ör. Ekonomistler devalüasyon ihtimali arttı diyor" value="' + esc(form.text) + '"><button class="btn small" type="button" data-act="sc-map">Eşle</button></div></div>' +
        '<div class="field"><label for="sc-preset">Gelişme türü</label><select id="sc-preset">' + presetOpts(form.preset) + '</select></div>' +
        '<div class="field" id="sc-shock-f"' + (form.preset === 'tl_deval' ? '' : ' hidden') + '><label for="sc-shock">TL değer kaybı büyüklüğü</label><select id="sc-shock">' + [10, 20, 30].map(function (v) { return '<option value="' + v + '"' + (form.shock === v ? ' selected' : '') + '>%' + v + ' (USD/TL +%' + v + ')</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="sc-prob">Gerçekleşme ağırlığı (%) ' + help('Senin tahminin: 0–100. Panel ve portföy etkisi bu ağırlıkla çarpılır. Örnek: %20 ve etki −%10 ise beklenen etki −%2.') + '</label><input id="sc-prob" type="number" min="0" max="100" step="5" value="' + form.prob + '"></div>' +
        '<div class="field"><label for="sc-hz">Vade</label><select id="sc-hz">' + [1, 3, 6, 12, 24].map(function (v) { return '<option value="' + v + '"' + (form.hz === v ? ' selected' : '') + '>' + v + ' ay</option>'; }).join('') + '</select></div>' +
        '<div class="field" style="grid-column:1/-1"><label for="sc-note">Not (isteğe bağlı)</label><input id="sc-note" maxlength="300" placeholder="ör. Kaynak/gerekçe" value="' + esc(form.note) + '"></div>' +
        '<div class="btnrow"><button class="btn primary" type="submit">Senaryoyu ekle</button> <button class="btn" type="button" data-act="sc-quick">İsteğe bağlı: "TL devalüasyon riski" hazırı (%20 şok, %20 ağırlık)</button></div></form></section>';
      h += '<section class="card"><h2>Aktif gelişmeler ve senaryolar ' + help('Eklediğin her gelişme için Türkiye ve ABD/dünya etki tablosu, portföyüne tahmini etki ve senaryo bazlı "neler yapılabilir". Açık senaryolar Bugün panelinin gerekçelerine ve varlık analizlerine de yansır.') + '</h2>';
      if (!list.length) h += '<p class="muted">Henüz senaryo yok. Yukarıdan bir gelişme ekle; hiçbiri hazır gerçek olarak yüklenmez.</p>';
      else if (!d) h += D.err ? '<p class="notice danger">Veri alınamadı: ' + esc(D.err) + ' <button class="btn small" type="button" data-act="td-refresh">Tekrar dene</button></p>' : '<p class="muted">Piyasa verisi ve portföyün hesaplanıyor…</p>';
      else {
        if (!d.hasData) h += '<p class="notice warn">Kriz dönemi/analog verisi alınamadı (çevrimdışı olabilirsin): tahmin tabloları üretilemiyor.</p>';
        var act = list.filter(function (x) { return x.active !== false; });
        if (act.length && d.items.length && d.hasData) {
          var ex = SC.expectedPortfolio(d.items, act, { stres: d.sd.stres, analogs: d.sd.analogs });
          if (ex.exp != null) h += '<div class="notice info"><b>Olasılık ağırlıklı beklenen etki:</b> <span class="' + cls(ex.exp) + '">' + sg(ex.exp) + ' ≈ ' + tlt(ex.expTL) + '</span> <span class="muted">Σ(senin ağırlığın × senaryo etkisi). Senaryolar birbirinden bağımsız toplanır; üst üste binen etkiler netleştirilmez.</span></div>';
        }
        h += list.map(function (sc) { return scCard(sc, d); }).join('');
      }
      h += '<p class="hint"><b>Sınırlar:</b> Tahminler geçmiş olayların medyanıdır, geleceği garanti etmez; küçük örneklerde aralık geniştir. Enflasyon sürprizi ve petrol şoku için güvenilir bir ölçüm olmadığından yalnızca yön çerçevesi verilir. Nasdaq ve ihracatçı/ithalatçı duyarlılığı ölçülmedi. Hiçbir ekonomist ya da kurumun görüşü varmış gibi yansıtılmaz. Yatırım tavsiyesi değildir.</p></section>';
      return h;
    }
    function readForm() {
      var g = function (id) { return document.getElementById(id); };
      if (g('sc-preset')) { form.preset = g('sc-preset').value; form.shock = +(g('sc-shock') ? g('sc-shock').value : 20) || 20; form.prob = +g('sc-prob').value; form.hz = +g('sc-hz').value; form.note = g('sc-note').value; form.text = g('sc-text').value; }
    }
    function addScenario() {
      readForm();
      var p = form.prob; if (!(p >= 0 && p <= 100)) return X.toast('Ağırlık 0 ile 100 arasında olmalı.');
      var rec = { id: 'sc-' + S.uid(), preset: form.preset, prob: p / 100, horizonM: form.hz, note: (form.note || form.text || '').trim().slice(0, 300), active: true, addedAt: new Date().toISOString() };
      if (form.preset === 'tl_deval') rec.shock = form.shock;
      X.mutate(function (s) { s.scenarios = (s.scenarios || []).concat([rec]); if (s.scenarios.length > 20) throw new Error('En fazla 20 senaryo tutulur; eskilerini sil.'); }, 'Senaryo eklendi: ' + SC.labelOf(rec));
      form.text = ''; form.note = '';
    }

    /* ---------- olaylar ---------- */
    function onClick(t, e) {
      var a = t.getAttribute('data-act'), id = t.getAttribute('data-id');
      if (a === 'td-refresh') { ensure(true); X.render(); return true; }
      if (a === 'td-usecash') { var rc = CASH.realCash(st()), el = document.getElementById('lab-amt'); if (el) { el.value = String(Math.floor(rc.totalTL / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); el.dispatchEvent(new Event('input', { bubbles: true })); } return true; }
      if (a === 'cash-del') { X.mutate(function (s) { CASH.removeMove(s, id); }, 'Nakit hareketi silindi'); return true; }
      if (a === 'cash-mark') { X.mutate(function (s) { CASH.mark(s, id, true); }, 'Hesap yatırım nakdi olarak işaretlendi'); return true; }
      if (a === 'cash-unmark') { X.mutate(function (s) { CASH.mark(s, id, false); }, 'İşaret kaldırıldı'); return true; }
      if (a === 'sc-toggle') { X.mutate(function (s) { (s.scenarios || []).forEach(function (x) { if (x.id === id) x.active = x.active === false; }); }, 'Senaryo güncellendi'); return true; }
      if (a === 'sc-del') { if (!confirm('Bu senaryo silinsin mi?')) return true; X.mutate(function (s) { s.scenarios = (s.scenarios || []).filter(function (x) { return x.id !== id; }); }, 'Senaryo silindi'); return true; }
      if (a === 'sc-map') { readForm(); var m = SC.mapText(form.text); if (!m) { X.toast('Metinden bir tür çıkaramadım; listeden seç.'); return true; } form.preset = m; if (!form.note) form.note = form.text.slice(0, 300); X.render(); X.toast('Eşlendi: ' + SC.PRESETS[m].label); return true; }
      if (a === 'sc-quick') { form.preset = 'tl_deval'; form.shock = 20; form.prob = 20; form.hz = 6; form.note = 'Kendi beklentim (örnek hazır); ağırlığı kendin ayarla.'; X.render(); return true; }
      return false;
    }
    function onSubmit(e) {
      var t = e.target;
      if (t.id === 'cash-form') { e.preventDefault(); realForm(t); return true; }
      if (t.classList && t.classList.contains('vcash-form')) { e.preventDefault(); virtForm(t); return true; }
      if (t.id === 'sc-form') { e.preventDefault(); addScenario(); return true; }
      return false;
    }
    function onChange(el) {
      if (el.id === 'sc-preset') { readForm(); X.render(); return true; }
      if (el.classList && el.classList.contains('td-p')) {
        var v = +el.value, id = el.getAttribute('data-id'); if (!(v >= 0 && v <= 100)) { X.toast('Ağırlık 0–100 olmalı.'); X.render(); return true; }
        X.mutate(function (s) { (s.scenarios || []).forEach(function (x) { if (x.id === id) x.prob = v / 100; }); }, 'Ağırlık güncellendi: %' + Math.round(v)); return true;
      }
      return false;
    }
    function data() { return D.data; }
    return { homeCard: homeCard, assetCard: assetCard, cashPage: cashPage, cashHint: cashHint, vCashCard: vCashCard, scenPage: scenPage, onClick: onClick, onSubmit: onSubmit, onChange: onChange, ensure: ensure, data: data };
  };
})();
