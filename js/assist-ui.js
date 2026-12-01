/* assist-ui.js — v8.13.0: Asistan sohbet paneli + "Açıkla" düğmeleri (Bugün paneli öğeleri ve senaryo kartları).
 * Cevap kaynağı sırası: (1) kullanıcının kendi yapay zekâ anahtarı (Asistan → gelişmiş ayarlar) → (2) bulut yapay zekâsı: Supabase Edge Function "assistant"
 * (yalnız giriş yapmış kullanıcı; sunucuda Gemini anahtarı yoksa/işlev kurulu değilse 30 dk boyunca denenmez) → (3) Yerleşik asistan (Assist; her zaman çalışır, rakam uydurmaz).
 * Bağlam metni yalnızca sitenin hesapladığı özet rakamlardır; parola, anahtar ve bildirim ayarı içermez. */
(function (root) {
  'use strict';
  root.AssistUI = function (X) {
    var AS = root.Assist, SC = root.Scen, PF = root.Portfolio, CASH = root.Cash, ACC0 = root.Account;
    var DOWN_KEY = 'fp-ai-bulut', FN = ACC0 && ACC0.CONFIG ? ACC0.CONFIG.url + '/functions/v1/assistant' : null;
    function num(x) { return typeof x === 'number' && isFinite(x); }
    function esc(s) { return X.esc(s); }
    function ssGet() { try { return JSON.parse(sessionStorage.getItem(DOWN_KEY) || 'null'); } catch (e) { return null; } }
    function ssSet(v) { try { sessionStorage.setItem(DOWN_KEY, JSON.stringify(v)); } catch (e) { /* */ } }

    /* ---------- bağlam ---------- */
    function ctx() {
      var s = X.state() || {}, c = {}, o = { today: X.today(), isExample: !!s.isExample };
      try {
        var k = X.calc(), A = X.aui && X.aui(), pos = (k.pos || []).filter(function (p) { return !p.synthetic && p.valueTL > 0; });
        var tot = pos.reduce(function (t, p) { return t + p.valueTL; }, 0) / 100, seen = {};
        var positions = (k.openRows || []).map(function (r) {
          seen[r.asset.id] = 1; var p = pos.filter(function (x) { return x.asset && x.asset.id === r.asset.id; })[0];
          var mv = r.mvTL != null ? r.mvTL / 100 : p ? p.valueTL / 100 : null, pl = r.totalPLTL != null ? r.totalPLTL / 100 : null;
          var h = PF.HALAL && PF.halalOf ? (PF.HALAL[PF.halalOf(r.asset)] || {}).label : null;
          return { name: r.asset.name, key: A && A.keyOfAsset ? A.keyOfAsset(r.asset) : null, units: r.ledger.units / (PF.QS || 1), mvTL: mv, weight: tot && mv != null ? mv / tot : null, plTL: pl, plPct: pl != null && r.ledger.costTL ? pl / (r.ledger.costTL / 100) : null, halal: h || null };
        });
        pos.forEach(function (p) { if (p.asset && !seen[p.asset.id]) positions.push({ name: p.asset.name, key: A && A.keyOfAsset ? A.keyOfAsset(p.asset) : null, mvTL: p.valueTL / 100, weight: tot ? p.valueTL / 100 / tot : null }); });
        var sm = k.sm || {};
        o.pf = { mvTL: (sm.mvTL || 0) / 100, unrealizedTL: (sm.unrealizedTL || 0) / 100, realizedTL: (sm.realizedTL || 0) / 100, totalPLTL: (sm.totalPLTL || 0) / 100, tradeCount: (s.trades || []).length, closedCount: (k.closed || []).length,
          closed: (k.closed || []).map(function (x) { return { name: x.name, realizedTL: x.realizedTL / 100 }; }), positions: positions, missing: sm.missing || [] };
        var R = Object.assign({}, PF.DEFAULT_RULES || {}, (s.settings && s.settings.riskRules) || {}); if (num(R.maxAssetBp)) o.rules = { maxAssetPct: R.maxAssetBp / 100 };
      } catch (e) { console.warn('asistan bağlamı', e && e.message); }
      try { if (CASH) o.cash = { totalTL: CASH.realCash(s).totalTL / 100 }; } catch (e) { /* */ }
      var d = X.tui && X.tui() && X.tui().data();
      if (d && d.res) o.daily = { counts: d.res.counts, items: d.res.items, dataTo: d.res.dataTo, cashTL: d.cashTL, total: d.total };
      var list = (s.scenarios || []).map(function (sc) { var m = scenSummary(sc.id); return { label: SC ? SC.labelOf(sc) : sc.preset, prob: sc.prob, active: sc.active !== false, impact: m && m.impact, reason: m && m.reason }; });
      o.scen = { list: list, pending: !(d && d.hasData) };
      if (d && d.hasData && SC) { try { var act = (s.scenarios || []).filter(function (x) { return x.active !== false; }); if (act.length && d.items.length) { var ex = SC.expectedPortfolio(d.items, act, { stres: d.sd.stres, analogs: d.sd.analogs }); if (ex && ex.exp != null) o.scen.expected = ex; } } catch (e) { /* */ } }
      var acc = X.acc && X.acc(), pr = acc && acc.profile ? acc.profile() : null;
      if (pr && pr.result) o.profile = { label: pr.result.label, profile: pr.result.profile, score: pr.result.riskScore, why: (pr.result.explain || []).slice ? (pr.result.explain || []).slice(0, 2).join(' ') : '' };
      else if (pr && pr.skipped) o.profile = { skipped: true };
      o.saved = (s.labPortfolios || []).map(function (P) { var sc = P.score || {}, rk = P.risk || {}; return { id: P.id, name: P.name, score: sc.total, grade: sc.grade, cagr: rk.cagr, mdd: rk.mdd, amountK: P.amountK }; });
      return o;
    }
    function scenSummary(id) {
      var s = X.state() || {}, sc = (s.scenarios || []).filter(function (x) { return x.id === id; })[0], d = X.tui && X.tui() && X.tui().data();
      if (!sc || !SC) return null;
      var P = SC.PRESETS[sc.preset] || {}, sum = { label: SC.labelOf(sc), prob: sc.prob, horizonM: sc.horizonM, what: P.what || '' };
      if (!d) { sum.reason = 'piyasa verisi henüz hesaplanmadı (sayfa birkaç saniye içinde hesaplar)'; return sum; }
      var dt = { stres: d.sd && d.sd.stres, analogs: d.sd && d.sd.analogs }, fac = SC.factorsFor(sc, dt);
      if (!fac.ok) { sum.reason = fac.reason || 'veri yok'; return sum; }
      var tbl = SC.impactTable(fac, d.sd && d.sd.betas); sum.tr = tbl.tr; sum.us = tbl.us; sum.qual = !!fac.qual; sum.n = fac.n; sum.small = fac.small; sum.period = fac.period;
      if (!fac.qual && d.items.length && d.itemsTotal > 0) { var imp = SC.portfolioImpact(d.items, fac); if (imp && !imp.na) sum.impact = imp; sum.hedges = SC.hedges(d.items, fac, d.itemsTotal) || []; }
      return sum;
    }

    /* ---------- kaynaklar ---------- */
    function cloudOk() { var acc = X.acc && X.acc(); if (!FN || !acc || !acc.signedIn() || !acc.token) return false; var d = ssGet(); return !(d && d.until > Date.now()); }
    function mode() { if (X.aiReady && X.aiReady()) return 'byo'; return cloudOk() ? 'cloud' : 'builtin'; }
    function modeLabel(m) { return m === 'byo' ? 'Kendi yapay zekâ anahtarın' : m === 'cloud' ? 'Bulut yapay zekâsı (deneniyor; olmazsa yerleşik asistan)' : AS.LABEL; }
    function cloudAsk(question, history) {
      var acc = X.acc();
      return acc.token().then(function (tok) {
        if (!tok) throw Object.assign(new Error('oturum yok'), { soft: true });
        var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null, t = setTimeout(function () { if (ctl) ctl.abort(); }, 30000);
        return fetch(FN, { method: 'POST', signal: ctl ? ctl.signal : undefined, headers: { 'Content-Type': 'application/json', apikey: ACC0.CONFIG.key, Authorization: 'Bearer ' + tok },
          body: JSON.stringify({ question: String(question).slice(0, 1500), context: AS.contextText(ctx()), history: (history || []).slice(-6).map(function (m) { return { role: m.role === 'assistant' ? 'assistant' : 'user', text: String(m.text).slice(0, 2000) }; }) }) })
          .then(function (r) { clearTimeout(t); return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || !j || !j.text) { var e = new Error(j && j.error || 'HTTP ' + r.status); e.status = r.status; e.code = j && j.code; throw e; } return j; }); },
            function (e) { clearTimeout(t); throw e; });
      }).catch(function (e) {
        if (!e.soft) ssSet({ until: Date.now() + (e.status === 429 ? 5 : 30) * 60000, why: e.code || e.status || 'ağ' }); // işlev kurulu değil / anahtar yok / ağ: bir süre deneme
        throw e;
      });
    }
    function aiAsk(q, hist) { // byo ya da bulut; ikisi de yoksa reddeder
      var m = mode();
      if (m === 'byo') return X.aiChat(AS.SYSTEM, [{ role: 'user', text: 'Sitenin hesapladığı güncel özet:\n' + AS.contextText(ctx()) + '\n\n' + q }]).then(function (t) { return { text: t, src: 'Yapay zekâ (kendi anahtarın)' }; });
      if (m === 'cloud') return cloudAsk(q, hist).then(function (j) { return { text: j.text, src: 'Bulut yapay zekâsı (' + (j.model || 'Gemini') + ')' }; });
      return Promise.reject(new Error('yapay zekâ yok'));
    }
    function builtin(q) { return AS.answer(q, ctx()).md; }
    function ask(q, log, done) {
      q = String(q || '').trim(); if (!q) return;
      log.push({ role: 'user', text: q });
      var m = mode(), hist = log.slice(-7, -1);
      if (m === 'byo') { log.pop(); return false; } // app.js kendi sağlayıcı yolunu kullanır
      if (m === 'builtin') { log.push({ role: 'assistant', text: builtin(q), src: AS.LABEL }); done(); return true; }
      done(true);
      cloudAsk(q, hist).then(function (j) { log.push({ role: 'assistant', text: j.text, src: 'Bulut yapay zekâsı (' + (j.model || 'Gemini') + ')' }); },
        function () { log.push({ role: 'assistant', text: builtin(q), src: AS.LABEL }); }).then(function () { done(); });
      return true;
    }

    /* ---------- Açıkla ---------- */
    function md(t) { return X.mdLite(t); }
    function box(host, html, id) {
      var old = document.getElementById(id); if (old) { old.remove(); return; }
      host.insertAdjacentHTML('beforeend', '<div class="ax-box" id="' + esc(id) + '" role="region" aria-label="Açıklama"><div class="ax-head"><span class="ax-src">' + esc(AS.LABEL) + '</span><button type="button" class="btn small link" data-act="ax-close" data-id="' + esc(id) + '" aria-label="Kapat">✕</button></div>' + html + '</div>');
    }
    function moreBtn(q) { return '<div class="row"><button type="button" class="btn small" data-act="ax-ask" data-q="' + esc(q) + '">Asistana sor' + (mode() !== 'builtin' ? ' (yapay zekâ)' : '') + '</button></div>'; }
    function aiExtra(boxId, base) { // yapay zekâ varsa yerleşik açıklamanın altına kısa yorum ekler; yoksa hiçbir şey yapmaz
      if (mode() === 'builtin') return;
      var b = document.getElementById(boxId); if (!b) return;
      b.insertAdjacentHTML('beforeend', '<div class="ax-ai"><span class="spinner"></span> Yapay zekâ yorumu alınıyor…</div>');
      aiAsk('Aşağıdaki açıklamayı 4-6 cümleyle, sade Türkçe ve yalnızca içindeki rakamları kullanarak yorumla; en önemli riski ve dikkat edilecek seviyeyi söyle:\n\n' + base, []).then(function (r) {
        var el = b.querySelector('.ax-ai'); if (el) el.innerHTML = '<span class="ax-src">' + esc(r.src) + '</span>' + md(r.text);
      }, function () { var el = b.querySelector('.ax-ai'); if (el) el.remove(); });
    }
    function onClick(t) {
      var a = t.getAttribute('data-act'), id = t.getAttribute('data-id');
      if (a === 'ax-close') { var b = document.getElementById(id); if (b) b.remove(); return true; }
      if (a === 'ax-item') {
        var d = X.tui && X.tui() && X.tui().data(), it = d && d.res ? d.res.items.filter(function (x) { return x.id === id; })[0] : null, li = t.closest('.td-item');
        if (li) { var t1 = AS.explainAction(it, ctx()); box(li, md(t1) + (it ? moreBtn(it.name + ' için "' + it.action + '" önerisini açıkla') : ''), 'ax-i-' + id); if (it) aiExtra('ax-i-' + id, t1); }
        return true;
      }
      if (a === 'ax-scen') {
        var art = t.closest('.td-sc'), sm = scenSummary(id);
        if (art) { var t2 = AS.explainScenario(sm); box(art, md(t2) + (sm ? moreBtn(sm.label + ' senaryosu portföyümü nasıl etkiler?') : ''), 'ax-s-' + id); if (sm && !sm.reason) aiExtra('ax-s-' + id, t2); }
        return true;
      }
      if (a === 'ax-ask') { var q = t.getAttribute('data-q'); X.go('#asistan'); setTimeout(function () { X.ask(q); }, 50); return true; }
      return false;
    }
    function actBtn(kind, id) { return ' <button type="button" class="btn small ax-btn" data-act="ax-' + kind + '" data-id="' + esc(id) + '" title="Bu öneriyi sade dille açıkla">💡 Açıkla</button>'; }
    function fab() {
      if (typeof document === 'undefined' || document.getElementById('ax-fab')) return;
      var a = document.createElement('a'); a.id = 'ax-fab'; a.className = 'ax-fab'; a.href = '#asistan'; a.setAttribute('aria-label', 'Asistan'); a.innerHTML = '💬<span> Asistan</span>'; document.body.appendChild(a);
    }
    function afterRender() { fab(); var f = document.getElementById('ax-fab'); if (f) f.hidden = X.tab() === 'asistan'; }
    function panelHead() {
      var m = mode();
      return '<div class="notice ' + (m === 'builtin' ? 'info' : 'ok') + ' ax-mode"><b>Şu an cevaplayan: ' + esc(modeLabel(m)) + '.</b> ' +
        (m === 'builtin' ? 'Yapay zekâ değildir: portföyün, nakdin, Bugün paneli, senaryolar, profil ve kayıtlı portföylerinden kurallarla cevap verir; rakam uydurmaz, veri yoksa söyler. Bulut yapay zekâsı açıldığında aynı sohbet kendiliğinden ona geçer.'
          : m === 'cloud' ? 'Hesabınla giriş yaptığın için sorular, yalnızca sitedeki özet rakamlarınla birlikte sunucudaki yapay zekâya gider. Sunucu yanıt vermezse yerleşik asistan cevaplar.'
            : 'Sorular, seçtiğin sağlayıcıya veri özetinle birlikte gider.') + ' Yalnızca helal ve spot araçlar; yatırım tavsiyesi değildir.</div>';
    }
    function chips() {
      var c = ctx(), first = c.pf && c.pf.positions && c.pf.positions[0], k = first ? String(first.key || first.name).split(':').pop() : null;
      return ['Bugün ne yapmalıyım?', 'Portföyüm nasıl?', 'Ne kadar kâr/zarar ettim?', k ? k + ' için ne yapmalıyım?' : 'Profilim ne?', 'Devalüasyon olursa portföyüm ne olur?', 'Risk dağılımım nasıl?', 'Kayıtlı portföylerim nasıl?'];
    }
    return { ctx: ctx, ask: ask, mode: mode, modeLabel: modeLabel, onClick: onClick, actBtn: actBtn, afterRender: afterRender, panelHead: panelHead, chips: chips, scenSummary: scenSummary, builtin: builtin };
  };
})(typeof self !== 'undefined' ? self : this);
