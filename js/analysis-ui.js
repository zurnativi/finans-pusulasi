/* analysis-ui.js — Portföy Analizi bölümü: Genel bakış (portföy sağlık skoru, varlık skorları, izleme listesi), Varlık analizi (canlı grafik + yapı +
 * planlar + doğrulama), Portföy oluşturucu (profil + helal filtre → dağılım, geçmiş test, Yönetim'e uygula), Yöntem ve doğrulama.
 * Hesaplar analysis.js / ta.js / structure.js'te (testli); veri mdata.js'te. Bu dosya yalnızca gösterir, veri ister ve kullanıcı onayıyla kaydeder. */
(function () {
  'use strict';
  window.AnalysisUI = function (X) {
    var M = window.Money, PF = window.Portfolio, C = window.Calc, AN = window.Analysis, SN = window.Snap, MD = window.MData, TA = window.TA, TC = window.TAChart;
    var esc = X.esc, tip = X.tip, tl = X.tl;
    var SUM_KEY = 'finans-pusulasi:analiz-ozet', IMP_KEY = 'finans-pusulasi:analiz-ice-aktarim';
    var cur = { key: null, loading: false, error: null, view: { tf: '1d', range: '1Y', lower: 'volume', lens: 'conservative', overlays: { ma: true, structure: true, plan: true, patterns: true, fib: false, bb: false, ichimoku: false, supertrend: false, vwap: false } } };
    var cacheA = {}, search = { q: '', results: null, loading: false }, newsBy = {}, corr = null, corrBusy = false, bulk = null, verifyRun = null, liveTimer = null;
        var cacheI = {}, kapBy = {}, newsG = {}, mdIx = null, mdIxP = null, alertLast = {}, alertBusy = false, alertTimer = null, alertMsg = null;
    var AL = window.Alerts, NOTIFY_KEY = 'finans-pusulasi:uyari-bildirim';
    var TFS = [['1d', 'Günlük'], ['4h', '4 saat'], ['1h', '1 saat']], TF_LABEL = { '1d': 'günlük', '4h': '4 saatlik', '1h': 'saatlik' };
    var KIND_LABEL = { stock: 'BIST hissesi', fund: 'TEFAS fonu', crypto: 'Kripto', etf: 'Yabancı ETF (USD)', metal: 'Emtia', fx: 'Döviz', index: 'Endeks', import: 'İçe aktarılan' };
    function kindLabel(A) { return A && A.kind === 'stock' && /^us:/.test(A.key || '') ? 'ABD hissesi (USD)' : KIND_LABEL[A && A.kind] || (A && A.kind) || ''; }
    var US_HALAL = window.Snap.US_HALAL;
    function st() { return X.state(); }
    function an() { var s = st(); return s.analysis && typeof s.analysis === 'object' ? s.analysis : { watchlist: [], profile: {} }; }
    function sums() { try { return JSON.parse(localStorage.getItem(SUM_KEY) || '{}') || {}; } catch (e) { return {}; } }
    /* ---------- Sunucu anlık görüntüleri (v8.1): iş akışı aynı analiz kodunu çalıştırıp analysis/*.json yazar ---------- */
    var HDx = window.HubData, snapCache = {}, srvReq = false, srvUi = { kind: 'bist', sort: 'score', all: false };
    function srvIdx() { var d = HDx && HDx.get(); return d && d.analysisIdx && d.analysisIdx.items ? d.analysisIdx : null; }
    function srvMap() { var m = {}, ix = srvIdx(); if (ix) ix.items.forEach(function (r) { m[r.key] = r; }); return m; }
    function ageTxt(iso) { var t = iso ? Date.parse(iso) : NaN; return isFinite(t) && window.Fresh ? window.Fresh.ageText(Date.now() - t) : '—'; }
    function sumsAll() { // yerel özet (tarayıcıda hesaplanan) öncelikli; yoksa ya da sunucununki daha yeniyse sunucu satırı
      var S = Object.assign({}, sums()), m = srvMap();
      Object.keys(m).forEach(function (k) { var r = m[k], l = S[k]; if (!l || (r.at && l.at && r.at > l.at)) S[k] = { key: r.key, name: r.name, kind: r.kind, total: r.total, conf: r.conf, confLabel: r.confLabel, stance: r.stance || '', stanceCode: r.stanceCode, price: r.price, cur: r.cur, at: r.at, lastDate: r.lastDate, blocked: r.blocked, server: true }; });
      return S;
    }
    function loadSnap(key) {
      var c = snapCache[key]; if (c && (c.loading || (c.data && Date.now() - c.t < 5 * 60000))) return;
      if (srvIdx() && !srvMap()[key]) { snapCache[key] = { none: true, t: Date.now() }; return; } // indekste yoksa istek atma (404 gürültüsü olmasın)
      snapCache[key] = { loading: true, t: Date.now(), data: c && c.data };
      var url = (HDx ? HDx.base() : MD.URL.mdIndex.replace(/index\.json$/, '')) + 'analysis/' + SN.fileOf(key) + '.json';
      MD.fetchJson(url, { timeout: 15000 }).then(function (j) { snapCache[key] = { data: j, t: Date.now() }; X.render(); }, function (e) { snapCache[key] = { error: e.status === 404 ? null : e.message, none: e.status === 404, t: Date.now() }; X.render(); });
    }
    function snapCard(key, A) {
      var c = snapCache[key]; if (!c || !c.data) return c && c.loading ? '<section class="card snap-card"><p class="loading-line">Sunucu anlık görüntüsü alınıyor…</p></section>' : '';
      var s = c.data, pl = s.plans && s.plans.conservative, diff = A && A.total != null && s.total != null ? A.total - s.total : null;
      var h = '<section class="card snap-card"><h2>Sunucu anlık görüntüsü <span class="srv-tag">arka plan</span> ' + tip('GitHub Actions bu varlığı düzenli olarak, tarayıcıdaki ile AYNI analiz koduyla hesaplar. Sayfa açılır açılmaz bu sonuç görünür; aşağıdaki canlı hesap ise şu an tarayıcında yapılır.') + '</h2>';
      h += '<div class="hrow"><div class="hbars">' + bar(s.total, 'Skor (sunucu)') + '</div><div class="stance st-' + esc(s.stance ? s.stance.code : 'nosignal') + '"><b>' + esc(s.stance ? s.stance.label : '—') + '</b><div class="hint">Güven ' + (s.confidence != null ? s.confidence : '—') + '/100</div></div></div>';
      h += '<div class="snap-kpis"><span>Fiyat <b>' + money(s.price, s.currency) + '</b></span><span>Son mum <b>' + esc(s.lastDate || '—') + '</b></span>' + (pl && pl.stop != null ? '<span>Temkinli stop <b>' + money(pl.stop, s.currency) + '</b></span>' : '') + (pl && pl.rr != null ? '<span>R/Ö <b>' + String(pl.rr).replace('.', ',') + '</b></span>' : '') + '<span>Son güncelleme <b>' + esc(ageTxt(s.at)) + '</b> <small class="muted">(' + when(s.at) + ')</small></span></div>';
      if (diff != null && Math.abs(diff) >= 5) h += '<p class="hint">Tarayıcı hesabı ' + A.total + ', sunucu ' + s.total + ': fark ' + (diff > 0 ? '+' : '') + diff + '. Sunucu hesabı daha eski bir fiyat/mumla yapılmış olabilir; güncel karar için aşağıdaki canlı hesabı kullan.</p>';
      else if (diff != null) h += '<p class="hint">Tarayıcıdaki canlı hesapla uyumlu (fark ' + (diff > 0 ? '+' : '') + diff + ').</p>';
      if (s.source && s.source.live) h += '<p class="hint">Canlı fiyat kaynağı: ' + esc(s.source.live.source) + ' · ' + when(s.source.live.at) + '</p>';
      return h + '</section>';
    }
    function srvCard() {
      var ix = srvIdx(); if (!ix && HDx && !srvReq) { srvReq = true; HDx.load(false).then(function () { X.render(); }, function () { }); }
      if (!ix) return '<section class="card srv-card"><h2>Sunucu analizleri</h2><p class="muted">' + (srvReq ? 'Sunucu analizi henüz yok ya da yüklenemedi (iş akışının ilk çalışması bekleniyor).' : 'Yükleniyor…') + '</p></section>';
      var KG = { bist: ['bist:', 'Katılım 50 hisseleri'], idx: ['idx:', 'Endeksler'], etf: ['us:', 'Helal ABD ETF'], fund: ['tefas:', 'Fonlar'], mt: ['metal:|fx:', 'Altın/gümüş/döviz'], cg: ['cg:', 'Kripto'], all: ['', 'Hepsi'] };
      var rows = ix.items.filter(function (r) { var g = KG[srvUi.kind]; return !g[0] || g[0].split('|').some(function (p) { return r.key.indexOf(p) === 0; }); });
      rows.sort(function (a, b) { return srvUi.sort === 'name' ? (a.name < b.name ? -1 : 1) : (b.total == null ? -1 : a.total == null ? 1 : b.total - a.total); });
      var h = '<section class="card srv-card"><div class="srv-top"><h2>Sunucu analizleri <span class="srv-tag">arka planda güncellenir</span> ' + tip('Katılım 50 hisseleri, endeksler, altın/gümüş, döviz, helal ETF, örnek fonlar ve kripto için sunucuda hesaplanmış skorlar. Siten kapalıyken de yenilenir; aynı kod tarayıcıda kendi varlıkların için çalışır.') + '</h2>' +
        '<div class="flt"><label>Grup <select data-asrv="kind">' + Object.keys(KG).map(function (k) { return '<option value="' + k + '"' + (srvUi.kind === k ? ' selected' : '') + '>' + KG[k][1] + '</option>'; }).join('') + '</select></label> <label>Sıra <select data-asrv="sort"><option value="score"' + (srvUi.sort === 'score' ? ' selected' : '') + '>Skor</option><option value="name"' + (srvUi.sort === 'name' ? ' selected' : '') + '>Ad</option></select></label></div></div>' +
        '<p class="hint">Son güncelleme: <b>' + esc(ageTxt(ix.generatedAt)) + '</b> (' + when(ix.generatedAt) + ') · ' + ix.count + ' varlık · <a href="#haberler/durum">iş durumu</a></p>';
      if (!rows.length) return h + '<p class="muted">Bu grupta analiz yok.</p></section>';
      h += '<div class="tablewrap"><table class="atable stack"><thead><tr><th>Varlık</th><th>Skor</th><th>Durum</th><th class="detail-only">Güven</th><th>Helal</th><th>Güncelleme</th></tr></thead><tbody>' + rows.slice(0, srvUi.all ? 200 : 12).map(function (r) {
        return '<tr><td data-label="Varlık"><a href="#analiz/varlik/' + esc(r.key) + '">' + esc(String(r.name).split(' — ')[0]) + '</a><div class="hint">' + esc(String(r.name).split(' — ').slice(1).join(' — ').slice(0, 40)) + (r.stale ? ' <span class="srv-tag">eski kopya</span>' : '') + '</div></td><td data-label="Skor">' + scoreBadge(r.total) + ' <span class="srv-bar" style="width:' + Math.round((r.total || 0) * 0.6) + 'px"></span></td><td data-label="Durum">' + esc(r.blocked ? 'Sinyal yok' : r.stance || '—') + '</td><td data-label="Güven" class="detail-only">' + (r.conf != null ? r.conf : '—') + '</td><td data-label="Helal">' + (r.halal === 'uygun' ? pill('ok', 'Uygun') : r.halal === 'supheli' ? pill('warn', 'Şüpheli') : pill('info', r.halal === 'uygun_degil' ? 'Uygun değil' : 'Bilinmiyor')) + '</td><td data-label="Güncelleme">' + esc(ageTxt(r.at)) + '</td></tr>'; }).join('') + '</tbody></table></div>';
      if (rows.length > 12) h += '<div class="btnrow"><button class="btn small" type="button" data-act="a-srvall">' + (srvUi.all ? 'İlk 12\'yi göster' : 'Tümünü göster (' + rows.length + ')') + '</button></div>';
      return h + '<p class="hint">Skor 0–100; güven veri kalitesi ve TradingView karşılaştırmasına göre. Yalnızca teknik/temel okuma — yatırım tavsiyesi değildir; helal olmayan varlıklara alım planı önerilmez.</p></section>';
    }
    function saveSum(A) { var s = sums(); s[A.key] = { key: A.key, name: A.name, kind: A.kind, total: A.total, conf: A.confidence, confLabel: A.confLabel, stance: A.stance.label, stanceCode: A.stance.code, hold: A.stance.hold ? A.stance.hold.label : null, price: A.price, cur: A.currency, at: new Date().toISOString(), lastDate: A.lastDate, blocked: A.blocked }; try { localStorage.setItem(SUM_KEY, JSON.stringify(s)); } catch (e) { /* kota */ } }
    function imports() { try { return JSON.parse(localStorage.getItem(IMP_KEY) || '{}') || {}; } catch (e) { return {}; } }
    function pill(level, text) { var c = level === 'ok' ? 'ok' : level === 'warn' ? 'warn' : level === 'danger' || level === 'fail' ? 'err' : 'info'; return '<span class="pill ' + c + '">' + esc(text) + '</span>'; }
    function scoreCls(s) { return s == null ? 'sc-na' : s >= 70 ? 'sc-a' : s >= 55 ? 'sc-b' : s >= 45 ? 'sc-c' : 'sc-d'; }
    function scoreBadge(s) { return '<span class="score ' + scoreCls(s) + '">' + (s == null ? '—' : s) + '</span>'; }
    function fp(x) { return AN.fmtP(x); }
    function pc(x, d) { return x == null || !isFinite(x) ? '—' : (x * 100).toFixed(d == null ? 1 : d).replace('.', ','); }
    function money(x, c) { return (c === 'USD' ? '$' : '') + fp(x) + (c === 'TRY' || !c ? ' ₺' : ''); }
    function when(iso) { if (!iso) return '—'; var d = new Date(iso); if (isNaN(d)) return esc(iso); return d.toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' }) + ' TSİ'; }
    function bar(score, label) { var w = score == null ? 0 : score; return '<div class="sbar"><span class="sbar-l">' + esc(label) + '</span><span class="sbar-t"><i class="' + scoreCls(score) + '" style="width:' + w + '%"></i></span><b class="sbar-v">' + (score == null ? '—' : score) + '</b></div>'; }
    function gaugeHtml(key, score, label, h) { return window.Charts ? window.Charts.custom(key, h || 150, label + ': ' + (score == null ? 'yok' : score + '/100'), function (t) { return TC.gauge(score, label, t); }, 'gauge') : '<div class="big">' + (score == null ? '—' : score) + '</div>'; }

    /* ---------- Portföy bağlantısı ---------- */
    function keyOfAsset(a) {
      if (!a) return null; var pk = a.priceKey || '', sym = String(a.symbol || '').toUpperCase();
      if (/^(bist|tefas|cg|metal|fx|idx):/.test(pk)) return pk;
      if (/^td:/.test(pk)) return US_HALAL[pk.slice(3)] || (MD.usKnown && MD.usKnown(pk.slice(3))) ? 'us:' + pk.slice(3) : pk; // v8.8.2: market-data'daki ABD hissesi/ETF → günlük veri (anahtar gerekmez)
      if (a.cls === 'katilim_stock' && /^[A-Z0-9]{3,6}$/.test(sym)) return 'bist:' + sym;
      if ((a.cls === 'katilim_fund' || a.cls === 'sukuk') && /^[A-Z0-9]{3}$/.test(sym)) return 'tefas:' + sym;
      if (a.cls === 'halal_etf' && /^[A-Z]{2,5}$/.test(sym)) return US_HALAL[sym] || (MD.usKnown && MD.usKnown(sym)) ? 'us:' + sym : 'td:' + sym;
      if (a.cls === 'gold') return 'metal:XAU';
      return null;
    }
    function holdings() {
      var c; try { c = X.calc(); } catch (e) { return { list: [], c: null }; }
      var list = c.pos.filter(function (p) { return p.asset && p.valueTL > 0; }).map(function (p) { return { pos: p, key: keyOfAsset(p.asset), name: p.asset.name, value: p.valueTL, halal: p.halal }; });
      return { list: list, c: c };
    }
    function halalOverride(key) { // kullanıcının Yönetim'deki etiketi (varsa)
      var a = (st().assets || []).find(function (x) { return keyOfAsset(x) === key; }), H = PF.HALAL;
      if (a && a.halal && a.halal.status && a.halal.status !== 'bilinmiyor' && H[a.halal.status]) return { status: a.halal.status, label: H[a.halal.status].label, reason: (a.halal.note || 'Yönetim\'deki etiketin') };
      return undefined;
    }
    function halalFor(key, series) { return halalOverride(key) || SN.halalBase(key, series); }
    function twelveKey() { try { return (JSON.parse(localStorage.getItem('finans-pusulasi:prices') || '{}') || {}).twelveKey || null; } catch (e) { return null; } }

    /* ---------- Analizi yükle ve hesapla ---------- */
    function runAnalysis(key, opts) {
      opts = opts || {};
      var imp = key.indexOf('imp:') === 0 ? imports()[key.slice(4)] : null;
      return MD.load(key, { symbol: opts.symbol, twelveKey: twelveKey(), imported: imp }).then(function (series) {
        return SN.contextFor(MD, key, series, { halal: halalOverride(key) }).then(function (ctx) {
          var h = holdings(), held = h.list.filter(function (x) { return x.key === key; })[0], total = h.list.reduce(function (s2, x) { return s2 + x.value; }, 0) / 100;
          var R = Object.assign({}, PF.DEFAULT_RULES, (st().settings && st().settings.riskRules) || {});
          ctx.holding = !!held; ctx.portfolioValue = total > 0 && series.currency === 'TRY' ? total : null; ctx.maxSingleFrac = R.maxAssetBp / 10000;
          var A = AN.analyze(series, ctx); A.series = series; A.ctx = ctx; A.at = new Date().toISOString();
          cacheA[key] = A; saveSum(A);
          if (A.price != null) alertPrice(key, { price: A.price, at: (series.live && series.live.at) || A.at, source: series.live ? series.live.source : (series.histSource ? series.histSource.label : 'analiz') }, A.closeOnly || series.kind === 'fund' ? null : A.col && A.col.bars[A.col.bars.length - 1]);
          return A;
        });
      });
    }
    function open(key, opts) {
      if (cur.key !== key) cur.view.tf = cur.view.tf === '1d' || !tfAllowed(key) ? '1d' : cur.view.tf;
      cur.key = key; cur.error = null; cur.loading = true; loadSnap(key);
      if (X.tab() !== 'analiz' || X.sub() !== 'varlik') location.hash = '#analiz/varlik/' + key; // route → render
      else { if (location.hash !== '#analiz/varlik/' + key) history.replaceState(null, '', '#analiz/varlik/' + key); X.render(); }
      runAnalysis(key, opts).then(function () { cur.loading = false; X.render(); }, function (e) { cur.loading = false; cur.error = e.message || String(e); X.render(); });
    }

    /* ---------- Gün içi analiz (1S/4S): ayrı seri + aynı motor; skor/ana plan günlükten kalır ---------- */
    function tfAllowed(key) { var k = String(key || '').split(':')[0]; return !(k === 'tefas' || k === 'imp' || k === 'td'); }
    function loadIntra(key, tf) {
      var ik = key + '|' + tf, A0 = cacheA[key]; if (cacheI[ik] && cacheI[ik].loading) return; cacheI[ik] = { loading: true };
      var sym = A0 && A0.series && A0.series.pair ? A0.series.pair.replace(/USDT$/, '') : undefined;
      MD.loadIntraday(key, tf, { symbol: sym }).then(function (series) {
        var c0 = A0 ? A0.ctx : null, ctx = { halal: c0 ? c0.halal : halalFor(key, series), holding: c0 ? c0.holding : false, portfolioValue: c0 ? c0.portfolioValue : null, maxSingleFrac: c0 ? c0.maxSingleFrac : 0.2 };
        var Ai = AN.analyze(series, ctx); Ai.series = series; Ai.ctx = ctx; Ai.at = new Date().toISOString(); cacheI[ik] = Ai; X.render();
      }, function (e) { cacheI[ik] = { error: e.message || String(e) }; X.render(); });
    }
    function tfSeg(A) {
      var ok = tfAllowed(A.key), why = A.kind === 'fund' ? 'Fonlar günde bir fiyat açıklar' : 'Bu varlık için gün içi veri kaynağı yok';
      return '<div class="seg tf" role="group" aria-label="Zaman dilimi">' + TFS.map(function (x) { var dis = x[0] !== '1d' && !ok; return '<button type="button" data-act="a-tf" data-v="' + x[0] + '" aria-pressed="' + (cur.view.tf === x[0]) + '"' + (dis ? ' disabled title="' + esc(why) + '"' : '') + '>' + x[1] + '</button>'; }).join('') + '</div>';
    }
    function intraCard(Ai) {
      var tfl = TF_LABEL[Ai.tf] || Ai.tf, p = Ai.plans && Ai.plans[cur.view.lens], ks = ['trend', 'momentum', 'risk'];
      var h = '<section class="card a-intra"><h2>Gün içi görünüm (' + esc(tfl) + ') ' + tip('Aynı yöntem (yapı, göstergeler, formasyonlar) ' + tfl + ' mumlara uygulanır. Yalnız teknik: trend, momentum, risk. Varlığın ana skoru ve ana planı günlük analizden gelir; gün içi görünüm giriş/çıkış zamanlaması içindir.') + '</h2>';
      if (Ai.blocked) h += '<div class="notice warn"><b>Gün içi sinyal yok.</b> ' + esc(Ai.blockReasons.join(' ')) + '</div>';
      h += '<div class="hrow"><div class="hbars">' + bar(Ai.total, 'Kısa vade teknik skor') + ks.map(function (k) { var x = Ai.scores[k]; return bar(x ? x.score : null, AN.SUB_LABEL[k]); }).join('') + '</div>' +
        '<div class="stance st-' + Ai.stance.code + '"><b>' + esc(Ai.stance.label) + '</b><div class="hint">Güven ' + Ai.confidence + '/100</div></div></div>';
      if (p) h += '<div class="plan' + (!Ai.halalOk || Ai.blocked ? ' dim' : '') + '"><div class="plan-h"><b>' + esc(p.how) + '</b> ' + pill(p.ok ? 'ok' : 'warn', p.verdict) + '</div>' + levelRows(Ai, p, ' (' + tfl + ')') + '</div>';
      else h += '<p class="muted">' + esc((Ai.plans && Ai.plans.notes || []).join(' ') || 'Bu mercek için gün içi yapısal plan yok.') + '</p>';
      var warns = (Ai.series.checks || []).filter(function (c) { return c.level === 'warn' || c.level === 'fail'; });
      if (warns.length) h += '<ul class="ev small">' + warns.map(function (c) { return '<li>' + pill(c.level, c.level === 'fail' ? 'hata' : 'uyarı') + ' ' + esc(c.msg) + '</li>'; }).join('') + '</ul>';
      return h + '<p class="hint">Kaynak: ' + esc(Ai.series.histSource ? Ai.series.histSource.label : '') + (Ai.series.histSource && Ai.series.histSource.at ? ' · derlendi ' + when(Ai.series.histSource.at) : '') + ' · son mum ' + esc(Ai.lastDate || '—') + ' TSİ</p></section>';
    }
    // Seviye satırları (giriş/stop/hedefler) + her birinde "uyarı kur" düğmesi
    function levelRows(A, p, ctxLabel) {
      var lens = cur.view.lens === 'aggressive' ? 'Atak' : 'Temkinli', sfx = ' — ' + lens + (ctxLabel || '');
      function bell(price, label) { return canAlert(A) ? '<button type="button" class="bell" data-act="a-alert" data-p="' + price + '" data-l="' + esc(label + sfx) + '" title="Bu seviyeye fiyat uyarısı kur" aria-label="' + esc(label) + ' için uyarı kur">🔔</button>' : '<span></span>'; }
      return '<div class="lv"><span>Giriş</span><b>' + money(p.entryLo, A.currency) + (p.entryHi !== p.entryLo ? ' – ' + money(p.entryHi, A.currency) : '') + '</b><i></i>' + bell(p.entryHi, 'Giriş bölgesi') + '</div>' +
        '<div class="lv stop"><span>' + esc(p.stopLabel) + '</span><b>' + money(p.stop, A.currency) + '</b><i>−' + pc(p.riskPct) + '%</i>' + bell(p.stop, 'Stop') + '</div>' +
        p.targets.map(function (t, i) { return '<div class="lv tgt' + (t.minor ? ' minor' : '') + '"><span>Hedef ' + (i + 1) + (t.minor ? ' (ara)' : '') + '</span><b>' + money(t.p, A.currency) + '</b><i>R/Ö ' + (t.rr != null ? t.rr.toFixed(2).replace('.', ',') : '—') + '</i>' + bell(t.p, 'Hedef ' + (i + 1)) + '</div>'; }).join('');
    }

    /* ---------- Seviye uyarıları ---------- */
    function alertsList() { return (an().alerts || []); }
    function canAlert(A) { var k = A.key.split(':')[0]; return !!AL && k !== 'imp' && !(k === 'td' && !window.MData.TV_US[A.key.slice(3)]); }
    function notifyOn() { try { return localStorage.getItem(NOTIFY_KEY) === '1'; } catch (e) { return false; } }
    function alertPrice(key, q, lastBar) { // analizden gelen fiyatı uyarılara uygula (ek ağ isteği yok)
      alertLast[key] = q; var act = AL ? AL.active(alertsList()).filter(function (a) { return a.key === key; }) : [];
      if (act.length) applyPrices((function () { var o = {}; o[key] = q; return o; })(), 'analiz');
    }
    function quickPrice(a) {
      var k = a.key.split(':')[0], s = a.key.slice(k.length + 1), TV = function (sym) { return MD.tvLive(sym).then(function (x) { return { price: x.c, at: x.at, source: x.source || MD.SOURCES.tv }; }); };
      if (k === 'bist' || k === 'idx') return TV('BIST:' + s);
      if (k === 'us' || k === 'td') { var um = MD.usInfoMap && MD.usInfoMap(), tvs = MD.TV_US[s] || (um && um[s] && um[s].tv) || (a.series && a.series.tvSymbol); return tvs ? TV(tvs) : Promise.reject(new Error('kaynak yok')); } // v8.8.2: ABD hissesi de canlı yenilenir
      if (k === 'macro') return TV(MD.TV_MACRO[s]);
      if (k === 'fx') return TV(MD.TV_MACRO[s + 'TRY']);
      if (k === 'metal') return Promise.all([MD.tvLive(MD.TV_MACRO[s === 'XAU' ? 'XAUUSD' : 'XAGUSD']), MD.tvLive(MD.TV_MACRO.USDTRY)]).then(function (r) { return { price: r[0].c * r[1].c / 31.1034768, at: r[0].at, source: 'TradingView (ons × USD/TL ÷ 31,1035, türetilmiş)' }; });
      if (k === 'cg') { var pair = MD.cryptoPair(s, a.sym); if (!pair) return Promise.reject(new Error('parite bilinmiyor')); return MD.fetchJson('https://data-api.binance.vision/api/v3/ticker/price?symbol=' + pair, { timeout: 12000 }).then(function (j) { var v = +j.price; if (!(v > 0)) throw new Error('fiyat yok'); return { price: v, at: new Date().toISOString(), source: 'Binance spot (' + pair + ')' }; }); }
      if (k === 'tefas') return MD.fetchJson(MD.URL.tefas(s, 0), { timeout: 15000 }).then(function (j) { if (!(j && j.price > 0)) throw new Error('fiyat yok'); return { price: j.price, at: j.data_date ? j.data_date + 'T18:00:00+03:00' : new Date().toISOString(), source: MD.SOURCES.tefas }; });
      return Promise.reject(new Error('kaynak yok'));
    }
    function applyPrices(prices, why) {
      var now = new Date().toISOString(), ev = AL.evaluate(alertsList(), prices, now);
      Object.keys(prices).forEach(function (k) { alertLast[k] = prices[k]; });
      if (!ev.fired.length) return 0;
      var ids = {}; ev.alerts.forEach(function (a) { ids[a.id] = a; });
      X.mutate(function (s) { s.analysis = s.analysis || { watchlist: [], profile: {} }; s.analysis.alerts = (s.analysis.alerts || []).map(function (a) { return ids[a.id] && ids[a.id].triggeredAt && !a.triggeredAt ? ids[a.id] : a; }); });
      ev.fired.forEach(function (a) {
        var msg = a.name + ': ' + a.label + ' ' + fp(a.price) + (a.dir === 'above' ? ' yukarı kesildi' : ' aşağı kesildi') + ' (fiyat ' + fp(a.firedPrice) + ', ' + (a.firedSource || '') + ')';
        X.toast('🔔 ' + msg);
        if (notifyOn() && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          var opt = { body: msg + '. Satış/alım kararı için önce güncel analizi aç.', tag: 'fp-' + a.id, icon: undefined };
          (navigator.serviceWorker && navigator.serviceWorker.getRegistration ? navigator.serviceWorker.getRegistration().then(function (r) { if (r && r.showNotification) return r.showNotification('Finans Pusulası — seviye uyarısı', opt); throw new Error('sw yok'); }) : Promise.reject(new Error('sw yok')))
            .catch(function () { try { new Notification('Finans Pusulası — seviye uyarısı', opt); } catch (e) { /* bildirim desteklenmiyor */ } });
        }
      });
      return ev.fired.length;
    }
    function checkAlerts(why) {
      if (!AL || alertBusy) return Promise.resolve(); var act = AL.active(alertsList()); if (!act.length) return Promise.resolve();
      alertBusy = true; var keys = {}, jobs = [], prices = {}, errs = [];
      act.forEach(function (a) { if (keys[a.key]) return; keys[a.key] = 1; jobs.push(quickPrice(a).then(function (q) { prices[a.key] = q; }, function (e) { errs.push(a.name + ': ' + e.message); })); });
      return Promise.all(jobs).then(function () {
        alertBusy = false; var n = applyPrices(prices, why);
        alertMsg = { at: new Date().toISOString(), why: why, checked: Object.keys(prices).length, total: Object.keys(keys).length, fired: n, errs: errs };
        if (X.tab() === 'analiz') X.render();
      });
    }
    function startAlerts() {
      window.__fpCheckAlerts = checkAlerts;
      setTimeout(function () { checkAlerts('uygulama açılışı'); }, 3500);
      clearInterval(alertTimer); alertTimer = setInterval(function () { if (!document.hidden) checkAlerts('10 dakikalık kontrol'); }, 10 * 60000);
    }
    function alertRow(a, showName) {
      var q = alertLast[a.key] || (a.lastPrice != null ? { price: a.lastPrice, at: a.lastAt, source: a.lastSource } : null), dist = q ? AL.distancePct(a, q.price) : null;
      return '<li class="al-row' + (a.triggeredAt ? ' fired' : '') + '"><div><b>' + (showName ? '<a href="#analiz/varlik/' + esc(a.key) + '">' + esc(a.name) + '</a> · ' : '') + esc(a.label) + '</b> ' + (a.dir === 'above' ? '↑ ' : '↓ ') + money(a.price, a.cur) +
        '<div class="hint">' + (a.triggeredAt ? '🔔 Tetiklendi ' + when(a.triggeredAt) + ' — fiyat ' + money(a.firedPrice, a.cur) + (a.firedSource ? ' (' + esc(a.firedSource) + ')' : '') : (a.dir === 'above' ? 'Fiyat bu seviyenin üstüne çıkarsa' : 'Fiyat bu seviyenin altına inerse') + (q ? ' · şu an ' + money(q.price, a.cur) + (dist != null ? ' (seviyeye %' + pc(Math.abs(dist) / 100) + ')' : '') + ' · ' + when(q.at) : ' · fiyat henüz kontrol edilmedi')) + '</div></div>' +
        '<div class="al-act">' + (a.triggeredAt ? '<button type="button" class="btn small" data-act="a-al-rearm" data-id="' + esc(a.id) + '">Yeniden kur</button> ' : '') + '<button type="button" class="btn small" data-act="a-al-del" data-id="' + esc(a.id) + '" aria-label="Uyarıyı sil">Sil</button></div></li>';
    }
    function notifyControls() {
      var sup = typeof Notification !== 'undefined', perm = sup ? Notification.permission : 'unsupported', on = notifyOn() && perm === 'granted';
      return '<div class="row al-notify"><label class="al-switch"><input type="checkbox" data-act="a-al-notify"' + (on ? ' checked' : '') + (sup ? '' : ' disabled') + '> Tarayıcı bildirimi</label> <span class="hint">' + (!sup ? 'Bu tarayıcı bildirim desteklemiyor; uyarılar uygulama içinde gösterilir.' : perm === 'denied' ? 'Bildirim izni tarayıcıda reddedilmiş; site ayarlarından açabilirsin.' : on ? 'Açık — uyarı tetiklenince bu cihazda bildirim gelir.' : 'Kapalı — uyarılar uygulama içinde gösterilir.') + '</span></div>';
    }
    function alertsCard(A) {
      if (!canAlert(A)) return '';
      var mine = alertsList().filter(function (a) { return a.key === A.key; });
      return '<section class="card a-alerts"><h2>Fiyat uyarıları ' + tip('Plan seviyelerindeki 🔔 düğmesiyle veya aşağıya fiyat yazarak uyarı kur. Uygulama açılınca, 10 dakikada bir (sekme açıkken), varlığı analiz edince ve Yönetim\'de fiyatları güncelleyince kontrol edilir. Uygulama kapalıyken kontrol yapılmaz. Uyarı bir kez tetiklenir; satış için önce güncel analiz gerekir.') + '</h2>' +
        (mine.length ? '<ul class="al-list">' + mine.map(function (a) { return alertRow(a, false); }).join('') + '</ul>' : '<p class="muted">Bu varlık için uyarı yok.</p>') +
        '<form id="a-al-form" class="row"><label for="a-al-p" class="sr">Uyarı fiyatı</label><input id="a-al-p" inputmode="decimal" placeholder="Fiyat (ör. ' + esc(fp(A.price)) + ')" maxlength="20" style="max-width:11em"> <button class="btn small" type="submit">Uyarı ekle</button></form>' + notifyControls() + '</section>';
    }
    function alertsOverview() {
      var all = alertsList(); if (!all.length) return '';
      var act = all.filter(function (a) { return !a.triggeredAt; }), fired = all.filter(function (a) { return a.triggeredAt; });
      return '<section class="card a-alerts"><h2>Fiyat uyarıları <span class="hint">' + act.length + ' bekleyen' + (fired.length ? ' · ' + fired.length + ' tetiklenen' : '') + '</span></h2><ul class="al-list">' + fired.concat(act).map(function (a) { return alertRow(a, true); }).join('') + '</ul>' +
        '<div class="row"><button type="button" class="btn small" data-act="a-al-check"' + (alertBusy ? ' disabled' : '') + '>' + (alertBusy ? 'Kontrol ediliyor…' : 'Şimdi kontrol et') + '</button>' + (alertMsg ? ' <span class="hint">Son kontrol ' + when(alertMsg.at) + ' (' + esc(alertMsg.why) + '): ' + alertMsg.checked + '/' + alertMsg.total + ' varlığın fiyatı alındı' + (alertMsg.errs.length ? ' — alınamayan: ' + esc(alertMsg.errs.slice(0, 3).join('; ')) : '') + '</span>' : '') + '</div>' + notifyControls() + '</section>';
    }
    function addAlert(A, price, label) {
      try {
        var q = alertLast[A.key], ref = q && q.price > 0 ? q.price : A.price, a = AL.make({ key: A.key, name: String(A.name).split(' — ')[0], sym: A.series && A.series.pair ? A.series.pair.replace(/USDT$/, '') : null, cur: A.currency === 'USD' ? 'USD' : 'TRY', price: price, label: label, refPrice: ref }, new Date().toISOString());
        if (alertsList().length >= AL.MAX) throw new Error('En fazla ' + AL.MAX + ' uyarı');
        if (alertsList().some(function (x) { return x.key === a.key && !x.triggeredAt && Math.abs(x.price - a.price) / a.price < 1e-6; })) throw new Error('Bu seviyede zaten bekleyen bir uyarı var');
        X.mutate(function (s) { s.analysis = s.analysis || { watchlist: [], profile: {} }; s.analysis.alerts = (s.analysis.alerts || []).concat([a]); }, 'Uyarı kuruldu: ' + a.label + ' ' + fp(a.price) + (a.dir === 'above' ? ' (yukarı keserse)' : ' (aşağı keserse)'));
      } catch (e) { X.toast('Uyarı kurulamadı: ' + e.message); }
    }

    /* ---------- KAP bildirimleri ve haberler (önbellek: market-data dalı) ---------- */
    function ix() { if (!mdIx && !mdIxP) { mdIxP = MD.mdIndex().then(function (j) { mdIx = j; X.render(); }, function () { mdIxP = null; }); } return mdIx; }
    function kapCard(A) {
      var sym = A.key.slice(5), K = kapBy[sym], I0 = ix();
      if (!K) { kapBy[sym] = { loading: true }; MD.kap(sym).then(function (j) { kapBy[sym] = j; X.render(); }, function (e) { kapBy[sym] = { error: e.message }; X.render(); }); K = kapBy[sym]; }
      var h = '<section class="card a-kap"><h2>KAP bildirimleri ' + tip('Kamuyu Aydınlatma Platformu\'ndaki son 30 günün bildirimleri (şirketin kendi ve ilgili olduğu). Sunucu tarafında derlenir. Etiketler konu başlığından çıkarılır; skora katılmaz — önemli bildirimi KAP\'ta oku.') + '</h2>';
      if (K.loading) return h + '<p class="loading-line">KAP bildirimleri alınıyor…</p></section>';
      if (K.error) return h + '<p class="muted">KAP önbelleği alınamadı (' + esc(K.error) + '). Uydurma bildirim gösterilmez. <a href="https://www.kap.org.tr/tr/bildirim-sorgu" target="_blank" rel="noopener noreferrer">KAP\'ta ara</a></p></section>';
      var its = K.items || [];
      if (!its.length) return h + '<p class="muted">' + (I0 && I0.kap && I0.kap.ok ? 'Son 30 günde bu hisse için KAP bildirimi yok.' : 'KAP verisi henüz derlenmedi.') + '</p>' + (I0 && I0.kap ? '<p class="hint">Derleme: ' + when(I0.kap.generatedAt) + '</p>' : '') + '</section>';
      var pos = its.filter(function (x) { return x.tone === 'pos'; }).length, neg = its.filter(function (x) { return x.tone === 'neg'; }).length;
      h += '<p class="kap-sum">' + its.length + ' bildirim' + (pos ? ' · ' + pill('ok', pos + ' olumlu olabilir') : '') + (neg ? ' · ' + pill('danger', neg + ' dikkat') : '') + '</p><ul class="news">' + its.slice(0, 10).map(function (x) {
        return '<li><span class="pill ' + (x.tone === 'pos' ? 'ok' : x.tone === 'neg' ? 'err' : 'info') + '">' + esc(x.tag) + '</span> <a href="https://www.kap.org.tr/tr/Bildirim/' + encodeURIComponent(x.i) + '" target="_blank" rel="noopener noreferrer">' + esc(x.sum || x.subj) + '</a>' +
          '<div class="hint">' + esc(x.subj) + (x.related ? ' · ilgili bildirim (başka kurumca)' : '') + (x.late ? ' · geç bildirim' : '') + (x.fix ? ' · düzeltme' : '') + ' · ' + when(x.at) + '</div></li>';
      }).join('') + '</ul><p class="hint">Kaynak: KAP (kap.org.tr), ' + when(K.generatedAt) + ' derlendi.</p></section>';
      return h;
    }
    var SUBS = [['', 'Genel bakış'], ['varlik', 'Varlık analizi'], ['olustur', 'Portföy oluşturucu'], ['portfoylerim', 'Kayıtlı portföylerim'], ['senaryolar', 'Gelişmeler ve senaryolar'], ['yontem', 'Yöntem ve doğrulama']];
    function render() {
      var sub = X.sub(), h = '<h1>Portföy Analizi</h1>' + X.subtabs('analiz', SUBS);
      if (sub === 'varlik') { var hk = decodeURIComponent(location.hash.split('/')[2] || ''); if (hk && hk !== cur.key && !cur.loading) { setTimeout(function () { open(hk); }, 0); cur.key = hk; cur.loading = true; cur.error = null; } }
      try { h += ({ '': overview, varlik: assetPage, olustur: builderPage, portfoylerim: labPage, senaryolar: function () { return TUIx ? TUIx.scenPage() : '<p class="muted">Senaryo bölümü yüklenemedi.</p>'; }, yontem: methodPage }[sub] || overview)(); }
      catch (e) { console.error(e); h += '<div class="notice danger">Bu bölüm gösterilemedi: ' + esc(e.message) + '</div>'; }
      return h + '<p class="hint disc-a">Analizler hesaplama ve eğitim amaçlıdır, yatırım tavsiyesi değildir. Her sayı kaynağı ve saatiyle gösterilir; veri yetersizse sinyal verilmez.</p>';
    }
    /* ---------- v8.8.2: Anında arama (yazarken açılır liste). Sıralama mdata.js searchRank'te (testli); ağ yalnız TEFAS/kripto ekleri için. ---------- */
    var sugg = { q: '', items: [], active: -1, timer: null, rtimer: null, seq: 0, focused: false, waitIdx: false, remote: false };
    function hlLabel(label, q) { // sembol öneki vurgulanır (sa → <mark>SA</mark>SA)
      var L = String(label || ''), f = MD.foldTr ? MD.foldTr(q).replace(/ /g, '') : '', sym = L.split(' — ')[0];
      if (f && sym.length >= f.length && /^[A-Za-z0-9]+$/.test(sym.slice(0, f.length)) && MD.foldSym(sym).indexOf(f) === 0) return '<mark>' + esc(L.slice(0, f.length)) + '</mark>' + esc(L.slice(f.length));
      return esc(L);
    }
    function suggHtml() {
      var q = sugg.q;
      var rows = sugg.items.map(function (x, i) { return '<li id="a-sg-' + i + '" role="option" class="sg' + (i === sugg.active ? ' on' : '') + '" aria-selected="' + (i === sugg.active) + '" data-i="' + i + '"><b>' + hlLabel(x.label, q) + '</b><span class="muted">' + esc(x.sub || KIND_LABEL[x.kind] || '') + '</span></li>'; }).join('');
      if (sugg.waitIdx) rows += '<li class="sg-note" role="presentation">Hisse listesi yükleniyor…</li>';
      else if (sugg.remote) rows += '<li class="sg-note" role="presentation">Fon ve kripto da aranıyor…</li>';
      else if (!sugg.items.length) rows += '<li class="sg-note" role="presentation">Eşleşme yok. Enter ile tam arama yap ya da başka bir kod dene.</li>';
      return rows;
    }
    function renderSugg() {
      var ul = document.getElementById('a-sugg'), inp = document.getElementById('a-q'); if (!ul || !inp) return;
      var show = sugg.focused && !!sugg.q;
      var html = show ? suggHtml() : ''; ul.hidden = !show; if (ul.innerHTML !== html) ul.innerHTML = html; inp.setAttribute('aria-expanded', show ? 'true' : 'false');
      if (show && sugg.active >= 0) { inp.setAttribute('aria-activedescendant', 'a-sg-' + sugg.active); var on = document.getElementById('a-sg-' + sugg.active); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' }); }
      else inp.removeAttribute('aria-activedescendant');
    }
    function runSuggest() {
      var my = ++sugg.seq, q = sugg.q.trim(); clearTimeout(sugg.rtimer); sugg.remote = false;
      if (!q) { sugg.items = []; sugg.active = -1; renderSugg(); return; }
      var r = MD.suggest(q, 10); sugg.items = r.items; sugg.active = -1; sugg.waitIdx = !r.ready; renderSugg();
      if (!r.ready) MD.searchReady().then(function () { if (my === sugg.seq) { sugg.waitIdx = false; runSuggest(); } });
      else if (q.length >= 2) { // ek kaynaklar (ağ): yazmayı bırakınca, yalnız son sorgu için
        sugg.remote = true; renderSugg();
        sugg.rtimer = setTimeout(function () {
          MD.remoteSearch(q, sugg.items).then(function (more) { if (my !== sugg.seq) return; sugg.remote = false; if (more.length) sugg.items = sugg.items.concat(more).slice(0, 14); renderSugg(); }, function () { if (my === sugg.seq) { sugg.remote = false; renderSugg(); } });
        }, 350);
      }
    }
    function pickSugg(i) {
      var x = sugg.items[i]; if (!x) return;
      sugg.focused = false; sugg.items = []; sugg.active = -1; ++sugg.seq; clearTimeout(sugg.timer); clearTimeout(sugg.rtimer);
      var inp = document.getElementById('a-q'); search.q = x.label.split(' — ')[0]; if (inp) { inp.value = search.q; inp.blur(); }
      search.results = null; renderSugg(); open(x.key, { symbol: x.symbol });
    }
    document.addEventListener('input', function (e) {
      if (!e.target || e.target.id !== 'a-q') return;
      search.q = e.target.value; sugg.q = e.target.value; sugg.focused = true; clearTimeout(sugg.timer);
      if (!sugg.q.trim()) { runSuggest(); return; }
      sugg.timer = setTimeout(runSuggest, 150);
    });
    document.addEventListener('focusin', function (e) {
      if (!e.target || e.target.id !== 'a-q') return;
      sugg.focused = true; MD.searchReady(); // dizini önceden getir (ilk harfte bekleme olmasın)
      if (e.target.value.trim() && !sugg.items.length) { sugg.q = e.target.value; runSuggest(); } else renderSugg();
    });
    document.addEventListener('focusout', function (e) {
      var t = e.target; if (!t || t.id !== 'a-q') return;
      setTimeout(function () { if (!document.body.contains(t)) return; /* sayfa yeniden çizildi: afterRender odağı geri verir */ if (document.activeElement === t) return; sugg.focused = false; renderSugg(); }, 220);
    });
    document.addEventListener('keydown', function (e) {
      if (!e.target || e.target.id !== 'a-q') return;
      var n = sugg.items.length, open1 = sugg.focused && sugg.q.trim();
      if (e.key === 'ArrowDown' && open1 && n) { e.preventDefault(); sugg.active = (sugg.active + 1) % n; renderSugg(); }
      else if (e.key === 'ArrowUp' && open1 && n) { e.preventDefault(); sugg.active = sugg.active <= 0 ? n - 1 : sugg.active - 1; renderSugg(); }
      else if (e.key === 'Enter' && open1 && sugg.active >= 0) { e.preventDefault(); pickSugg(sugg.active); }
      else if (e.key === 'Escape' && open1) { e.preventDefault(); sugg.focused = false; renderSugg(); }
    });
    document.addEventListener('mousedown', function (e) { var li = e.target && e.target.closest && e.target.closest('#a-sugg li[data-i]'); if (li) e.preventDefault(); }); // odak kutuda kalsın
    // Dokunmatik: parmak basılıyken liste yenilenirse (ek kaynak sonuçları) tıklama listenin kendisine düşer → basılan satır hatırlanır
    document.addEventListener('pointerdown', function (e) { var li = e.target && e.target.closest && e.target.closest('#a-sugg li[data-i]'); sugg.down = li ? { i: +li.dataset.i, key: (sugg.items[+li.dataset.i] || {}).key, at: Date.now() } : null; }, true);
    document.addEventListener('click', function (e) {
      var li = e.target && e.target.closest && e.target.closest('#a-sugg li[data-i]'), ul = !li && e.target && e.target.closest && e.target.closest('#a-sugg');
      if (li) { e.preventDefault(); e.stopPropagation(); pickSugg(+li.dataset.i); }
      else if (ul && sugg.down && Date.now() - sugg.down.at < 1500) { var i = sugg.items.map(function (x) { return x.key; }).indexOf(sugg.down.key); e.preventDefault(); e.stopPropagation(); if (i >= 0) pickSugg(i); }
    }, true);
    function searchBox() {
      var r = search.results;
      return '<form class="asearch" id="a-search" role="search"><label for="a-q" class="sr">Varlık ara</label><div class="acombo"><input id="a-q" type="search" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="a-sugg" placeholder="Kod veya isim yaz: sa → SASA, AAPL, SPUS, KTV, altın…" value="' + esc(search.q) + '" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search">' +
        '<ul id="a-sugg" class="asugg" role="listbox" aria-label="Arama önerileri" hidden></ul></div>' +
        '<button class="btn primary" type="submit"' + (search.loading ? ' disabled' : '') + '>' + (search.loading ? 'Aranıyor…' : 'Analiz et') + '</button></form>' +
        '<p class="hint asearch-hint">Yazdıkça sonuçlar listelenir (BIST\'in tüm hisseleri, ABD hisseleri, yabancı ETF\'ler, TEFAS fonları, altın, döviz, kripto). ↑ ↓ ile seç, Enter ile aç.</p>' +
        (r ? (r.length ? '<div class="sresults">' + r.map(function (x) { return '<button type="button" class="sres" data-act="a-open" data-key="' + esc(x.key) + '"' + (x.symbol ? ' data-sym="' + esc(x.symbol) + '"' : '') + '><b>' + esc(x.label) + '</b><span class="muted">' + esc(x.sub || KIND_LABEL[x.kind] || '') + '</span></button>'; }).join('') + '</div>'
          : '<p class="hint">Sonuç yok. BIST kodu (ASELS), TEFAS kodu (KTV), kripto (BTC, SOL), altın/gümüş/dolar, ABD hissesi (AAPL) veya yabancı ETF (SPUS) dene. Başka bir varlık için Varlık analizi sekmesinden OHLCV verisi yükleyebilirsin.</p>') : '');
    }

    /* ----- Genel bakış ----- */
    function healthInput() {
      var h = holdings(), c = h.c; if (!c) return null;
      var s = st(), sm = c.sm, R = Object.assign({}, PF.DEFAULT_RULES, (s.settings && s.settings.riskRules) || {}), rr = null; try { rr = PF.returnsReport(s, c.today); } catch (e) { rr = null; }
      var bench = null; if (rr && !rr.empty && rr.benchmarks) { var b = rr.benchmarks.filter(function (x) { return x.sim && x.sim.xirr != null && x.halal; })[0]; if (b) bench = { v: b.sim.xirr, label: b.label }; }
      var prof = (an().profile && an().profile.risk) || ({ conservative: 'low', standard: 'medium', aggressive: 'high' }[(s.goals && s.goals[0] && s.goals[0].glide) || 'standard'] || 'medium');
      return { positions: c.pos.filter(function (p) { return p.valueTL > 0; }).map(function (p) { return { name: p.name, value: p.valueTL, tier: p.tier, halal: p.halal, liquid: !!(p.asset && p.asset.tracking === 'trades') || (p.isAccount && !p.synthetic) }; }),
        target: c.an.targetAlloc, current: c.an.currentAlloc, emergency: { have: c.an.emergency.current, need: c.an.emergency.target }, rules: { ok: c.risk.ok, total: c.risk.total },
        fees: sm.feesTL, invested: sm.boughtTL, perf: rr && !rr.empty && bench && rr.xirr != null ? { xirr: rr.xirr, bench: bench.v, benchLabel: bench.label } : null, profile: prof, maxSingleBp: R.maxAssetBp, corr: corr && !corr.error ? corr : null };
    }
    function overview() {
      var h = searchBox(), inp = healthInput(), H = inp ? AN.health(inp) : null, S = sumsAll(), hl = holdings();
      if (st().isExample) h += '<p class="hint">Örnek portföy üzerinde gösteriliyor. Piyasa verileri ise <b>gerçek ve canlıdır</b>.</p>';
      h += '<div class="grid two a-top">';
      h += '<section class="card a-health"><h2>Portföy sağlık skoru ' + tip('10 ölçütün belgeli ağırlıklarla ortalaması: çeşitlendirme (korelasyon dahil), yoğunlaşma, risk dağılımı uyumu, oynaklık/düşüş, acil fon, helal uyum, likidite, maliyet, performans, kural uyumu. Hesaplanamayan ölçütün ağırlığı diğerlerine dağıtılır.') + '</h2>';
      if (H) {
        h += '<div class="hrow"><div class="hg">' + gaugeHtml('a-hg', H.total, 'Sağlık · ' + H.grade, 170) + '</div><div class="hbars">' + Object.keys(AN.HEALTH_W).map(function (k) { var x = H.scores[k]; return bar(x ? x.score : null, AN.HEALTH_LABEL[k]); }).join('') + '</div></div>';
        if (H.missing.length) h += '<p class="hint">Hesaplanamayan: ' + esc(H.missing.map(function (k) { return AN.HEALTH_LABEL[k] || k; }).join(', ')) + ' (kapsam %' + Math.round(H.coverage * 100) + ').</p>';
        h += '<div class="btnrow"><button class="btn small" type="button" data-act="a-corr"' + (corrBusy ? ' disabled' : '') + '>' + (corrBusy ? 'Hesaplanıyor…' : 'Korelasyon ve oynaklığı hesapla') + '</button>' + (corr ? (corr.error ? ' <span class="hint">' + esc(corr.error) + '</span>' : ' <span class="hint">' + corr.days + ' ortak gün (' + corr.from + ' → ' + corr.to + '), ' + corr.used + '/' + corr.total + ' varlık</span>') : '') + '</div>';
        if (H.fixes.length) h += '<h3>Önce bunları düzelt</h3><ol class="fixes">' + H.fixes.slice(0, 4).map(function (f) { return '<li><b>' + esc(AN.HEALTH_LABEL[f.k]) + ' (' + f.score + ')</b> — ' + esc(f.text) + ' <a href="' + f.link + '">git →</a></li>'; }).join('') + '</ol>';
        else h += '<p class="ok-line">✓ Belirgin bir sağlık sorunu yok.</p>';
        h += '<details class="detail-only"><summary>Ölçütlerin ayrıntısı</summary><ul class="ev">' + Object.keys(AN.HEALTH_W).map(function (k) { var x = H.scores[k]; return '<li><b>' + esc(AN.HEALTH_LABEL[k]) + '</b> (ağırlık ' + AN.HEALTH_W[k] + '): ' + esc(x ? x.ev.join(' · ') : 'hesaplanamadı') + '</li>'; }).join('') + '</ul></details>';
      } else h += '<p class="muted">Portföy hesaplanamadı.</p>';
      h += '</section>';
      var rows = hl.list.filter(function (x) { return x.key; }), noKey = hl.list.filter(function (x) { return !x.key; });
      h += '<section class="card"><h2>Varlıklarının skorları ' + tip('Her varlık kendi türüne uygun yöntemle analiz edilir. Skor 0-100; güven düzeyi veri kalitesine ve göstergelerin TradingView ile uyumuna göre belirlenir.') + '</h2>';
      if (rows.length) {
        h += '<div class="btnrow"><button class="btn small primary" type="button" data-act="a-bulk"' + (bulk && bulk.running ? ' disabled' : '') + '>' + (bulk && bulk.running ? 'Analiz ediliyor… ' + bulk.done + '/' + bulk.total : 'Tümünü analiz et') + '</button></div>';
        h += '<table class="atable"><thead><tr><th>Varlık</th><th>Skor</th><th>Durum</th><th class="detail-only">Güven</th></tr></thead><tbody>' + rows.map(function (x) { var s = S[x.key]; return '<tr><td><a href="#analiz/varlik/' + esc(x.key) + '">' + esc(x.name) + '</a><div class="hint">' + esc(x.key) + (s ? ' · ' + when(s.at) + (s.server ? ' · sunucu' : '') : '') + '</div></td><td>' + scoreBadge(s ? s.total : null) + '</td><td>' + (s ? esc(s.hold || s.stance) : '<span class="muted">analiz edilmedi</span>') + '</td><td class="detail-only">' + (s ? esc(s.confLabel) : '—') + '</td></tr>'; }).join('') + '</tbody></table>';
        if (bulk && bulk.errors.length) h += '<p class="hint">Alınamayanlar: ' + esc(bulk.errors.join(' · ')) + '</p>';
      } else h += '<p class="muted">Analiz edilebilecek varlık yok.</p>';
      if (noKey.length) h += '<p class="hint">Piyasa verisi eşleşmeyen: ' + esc(noKey.map(function (x) { return x.name; }).join(', ')) + '. Varlığa kod (ör. ASELS, KTV) veya fiyat kaynağı ekleyince analiz edilir. <a href="#portfoy/varliklar">Varlıklar →</a></p>';
      h += '</section></div>';
      var wl = an().watchlist || [];
      h += srvCard();
      h += alertsOverview();
      h += '<section class="card"><h2>İzleme listesi ' + tip('Takip etmek istediğin varlıklar. Varlık analizinde "İzlemeye al" ile eklenir; eşitleme açıksa tüm cihazlarına taşınır.') + '</h2>';
      if (wl.length) h += '<div class="wl">' + wl.map(function (w) { var s = S[w.key]; return '<a class="wcard" href="#analiz/varlik/' + esc(w.key) + '"><div class="wl-h"><b>' + esc(w.name || w.key) + '</b>' + scoreBadge(s ? s.total : null) + '</div><div class="hint">' + esc(s ? (s.stance + ' · ' + money(s.price, s.cur)) : 'henüz analiz edilmedi') + '</div><div class="hint">' + (s ? when(s.at) : '') + '</div></a>'; }).join('') + '</div>';
      else h += '<p class="muted">Liste boş. Bir varlığı analiz edip "İzlemeye al"a dokun.</p>';
      return h + '</section>';
    }

    /* ----- Varlık analizi ----- */
    function assetPage() {
      var h = searchBox();
      if (!cur.key) return h + '<section class="card"><h2>Nasıl çalışır?</h2><ul class="ev"><li>Yazdığın varlığın <b>güncel</b> fiyat geçmişi kaynağından çekilir (BIST 15 dk gecikmeli, kripto anlık).</li><li>Göstergeler (RSI, MACD, ADX, Ichimoku, Supertrend, Bollinger, OBV…) hesaplanır ve TradingView\'in kendi değerleriyle karşılaştırılarak doğrulanır.</li><li>Grafikteki tepe/dip noktalarından destek-direnç bölgeleri, trend çizgileri, Fibonacci ve formasyonlar bulunur.</li><li>Alım bölgesi, stop ve hedefler bu yapıdan çıkar — sabit yüzde kullanılmaz. Risk/ödül 1,5\'in altındaysa "bekle" denir.</li></ul>' +
        '<div class="btnrow">' + [['bist:ASELS', 'ASELS'], ['tefas:KTV', 'KTV fonu'], ['cg:bitcoin', 'Bitcoin'], ['metal:XAU', 'Gram altın'], ['us:SPUS', 'SPUS']].map(function (x) { return '<button class="btn small" type="button" data-act="a-open" data-key="' + x[0] + '">' + x[1] + '</button>'; }).join(' ') + '</div></section>' + importCard();
      if (cur.loading) return h + snapCard(cur.key, null) + '<section class="card"><p class="loading-line">⏳ ' + esc(cur.key) + ' için güncel veri alınıyor ve analiz ediliyor…</p></section>';
      if (cur.error) return h + snapCard(cur.key, null) + '<div class="notice danger"><b>' + esc(cur.key) + ' analiz edilemedi:</b> ' + esc(cur.error) + '<br>Uydurma veri kullanılmaz. Kaynağa ulaşılamıyorsa biraz sonra tekrar dene ya da OHLCV verisi yükle.</div>' + importCard();
      var A = cacheA[cur.key]; if (!A) return h;
      if (!A.col) return h + '<div class="notice danger"><b>' + esc(A.name || A.key) + ':</b> ' + esc(A.blockReasons.join(' ')) + ' Analiz için en az 30 günlük veri gerekir; sinyal üretilmedi.</div>';
      return h + snapCard(cur.key, A) + assetView(A) + (TUIx ? TUIx.assetCard(cur.key, A) : '');
    }
    function assetView(A) {
      var S = A.series, h = '', inWl = (an().watchlist || []).some(function (w) { return w.key === A.key; }), ccy = A.currency;
      var prev = A.col.c.length > 1 ? A.col.c[A.col.c.length - 2] : null, chg = prev ? (A.price / prev - 1) * 100 : null, hs = A.ctx.halal.status;
      h += '<section class="card a-head"><div class="ah-l"><div class="ah-k">' + esc(kindLabel(A)) + ' · ' + pill(hs === 'uygun' ? 'ok' : hs === 'uygun_degil' ? 'danger' : 'warn', 'Helal: ' + A.ctx.halal.label) + ' <span class="hint">' + esc(A.ctx.halal.reason) + '</span></div><h2 class="ah-n">' + esc(A.name) + '</h2>' +
        '<div class="ah-p"><span class="num big">' + money(A.price, ccy) + '</span> ' + (chg != null ? '<span class="chg ' + (chg >= 0 ? 'pos' : 'neg') + '">' + (chg >= 0 ? '▲ +%' : '▼ −%') + Math.abs(chg).toFixed(2).replace('.', ',') + '</span>' : '') + '</div>' +
        '<div class="hint">' + (S.live ? '<span class="live-dot" aria-hidden="true"></span>Son fiyat: ' + esc(S.live.source) + ' · ' + when(S.live.at) : 'Son kapanış ' + esc(A.lastDate)) + ' · Geçmiş: ' + esc(S.histSource ? S.histSource.label : '') + (S.histSource && S.histSource.at ? ' (' + when(S.histSource.at) + ')' : '') + '</div></div>' +
        '<div class="ah-r"><button class="btn small" type="button" data-act="a-refresh">↻ Yenile</button> <button class="btn small" type="button" data-act="a-watch" aria-pressed="' + inWl + '">' + (inWl ? '★ İzlemede' : '☆ İzlemeye al') + '</button> <button class="btn small" type="button" data-act="a-ask">Asistana sor</button></div></section>';
      if (A.blocked) h += '<div class="notice danger"><b>Sinyal üretilmedi.</b> ' + esc(A.blockReasons.join(' ')) + '</div>';
      h += '<div class="grid two a-score"><section class="card"><h2>Skor ' + tip('Alt skorların belgeli ağırlıklarla ortalaması (Yöntem ve doğrulama sekmesinde tablo). Helal durumu skora katılmaz; alım planı için kapıdır.') + '</h2><div class="hrow"><div class="hg">' + gaugeHtml('a-sg', A.total, A.confLabel + ' güven', 160) + '</div><div class="hbars">' +
        Object.keys(AN.WEIGHTS[A.kind] || {}).map(function (k) { var x = A.scores[k]; return bar(x ? x.score : null, AN.SUB_LABEL[k]); }).join('') + bar(A.scores.halal ? A.scores.halal.score : null, 'Helal (kapı)') + '</div></div>' +
        '<div class="stance st-' + A.stance.code + '"><b>' + esc(A.stance.label) + '</b>' + (A.stance.hold ? '<div class="hold"><b>Elindeki pozisyon için: ' + esc(A.stance.hold.label) + '</b><div class="hint">' + esc(A.stance.hold.why.join(' · ')) + '</div></div>' : '') + '</div>' +
        '<p class="hint">Güven ' + A.confidence + '/100' + (A.confReasons.length ? ' — ' + esc(A.confReasons.slice(0, 3).join(' · ')) : '') + '</p></section>';
      h += planCards(A) + '</div>';
      var Ai = cur.view.tf !== '1d' ? cacheI[A.key + '|' + cur.view.tf] : null;
      if (Ai && Ai.col) h += intraCard(Ai);
      h += chartCard(A);
      h += alertsCard(A);
      h += '<div class="grid two">' + evidenceCard(A) + structureCard(A) + '</div>';
      if (A.kind === 'stock' && A.key.indexOf('bist:') === 0) h += fundCardStock(A);
      if (A.kind === 'fund' && S.fund) h += fundCardTefas(A);
      if (A.kind === 'crypto' && A.key.indexOf('cg:') === 0) h += cryptoCard(A);
      if (S.derived) h += '<p class="hint">Bu seri türetilmiştir: ' + esc(S.derived) + '. Mum (açılış/en yüksek/en düşük) yok; teknik analiz kapanışla sınırlıdır. Tam mum analizi için "ons altın" ara.</p>';
      if (hubUI) { try { h += hubUI.assetCard(A); } catch (e) { console.error(e); } }
      h += '<div class="grid two">' + (A.key.indexOf('bist:') === 0 ? kapCard(A) + newsCard(A) : verifyCard(A) + newsCard(A)) + '</div>';
      if (A.key.indexOf('bist:') === 0) h += '<div class="grid two">' + verifyCard(A) + '<div></div></div>';
      return h;
    }
    function planCards(A) {
      var P = A.plans, h = '<section class="card a-plans"><h2>Alım planı ' + tip('Seviyeler grafikteki yapıdan hesaplanır: giriş = destek bölgesi veya direnç kırılımı; stop = yapısal dip altı + ATR tamponu; hedefler = sonraki direnç bölgeleri, ölçülen hareket ve Fibonacci uzantıları. R/Ö = (hedef − giriş) / (giriş − stop).') + '</h2>';
      if (P.halalNote) h += '<div class="notice warn">' + esc(P.halalNote) + '</div>';
      if (P.blockedNote) h += '<div class="notice warn">' + esc(P.blockedNote) + '</div>';
      h += '<div class="seg lens" role="group" aria-label="Risk merceği"><button type="button" data-act="a-lens" data-v="conservative" aria-pressed="' + (cur.view.lens === 'conservative') + '">Temkinli (düşük risk)</button><button type="button" data-act="a-lens" data-v="aggressive" aria-pressed="' + (cur.view.lens === 'aggressive') + '">Atak (yüksek risk)</button></div>';
      var p = P[cur.view.lens];
      if (!p) h += '<p class="muted">' + esc(P.notes.join(' ') || 'Bu mercek için yapısal bir plan yok.') + '</p>';
      else {
        var dim = !A.halalOk || A.blocked;
        h += '<div class="plan' + (dim ? ' dim' : '') + '"><div class="plan-h"><b>' + esc(p.how) + '</b> ' + pill(p.ok ? 'ok' : 'warn', p.verdict) + '</div>' +
          levelRows(A, p) +
          (p.size ? '<p class="hint">Pozisyon büyüklüğü (portföyün %' + pc(p.riskFrac) + '\'i riske edilerek): ≈ ' + tl(Math.round(p.size.value * 100)) + (A.kind === 'stock' ? ' (' + Math.floor(p.size.units) + ' adet)' : '') + (p.size.capped ? ' — tek varlık sınırıyla kırpıldı' : '') + '</p>' : '') +
          '<ul class="ev small">' + p.why.concat(p.targets.map(function (t, i) { return 'Hedef ' + (i + 1) + ': ' + t.why; })).map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul></div>';
        if (P.notes.length) h += '<p class="hint">' + esc(P.notes.join(' ')) + '</p>';
      }
      return h + '</section>';
    }
    function chartCard(A0) {
      var v = cur.view, ov = v.overlays, A = A0, intra = v.tf !== '1d' && tfAllowed(A0.key);
      if (intra) {
        var Ai = cacheI[A0.key + '|' + v.tf];
        if (!Ai) { setTimeout(function () { loadIntra(A0.key, v.tf); X.render(); }, 0); Ai = { loading: true }; }
        var head = '<section class="card a-chart"><div class="ch-h"><h2>Grafik</h2>' + tfSeg(A0) + '</div>';
        if (Ai.loading) return head + '<p class="loading-line">⏳ ' + esc(TF_LABEL[v.tf]) + ' mumlar alınıyor ve analiz ediliyor…</p></section>';
        if (Ai.error) return head + '<div class="notice warn">Gün içi veri alınamadı: ' + esc(Ai.error) + ' Uydurma veri kullanılmaz; günlük grafiğe dön.</div></section>';
        if (!Ai.col) return head + '<div class="notice warn">' + esc(Ai.blockReasons.join(' ')) + '</div></section>';
        A = Ai;
      }
      var plan = A.plans[v.lens];
      var chips = [['ma', 'Ortalamalar'], ['structure', 'Destek/direnç + trend'], ['plan', 'Plan seviyeleri'], ['patterns', 'Formasyon/uyumsuzluk'], ['fib', 'Fibonacci'], ['bb', 'Bollinger'], ['ichimoku', 'Ichimoku'], ['supertrend', 'Supertrend'], ['vwap', 'VWAP']]
        .filter(function (c) { return !(A.closeOnly && (c[0] === 'ichimoku' || c[0] === 'supertrend' || c[0] === 'vwap')); });
      var lowers = [['volume', 'Hacim'], ['rsi', 'RSI'], ['macd', 'MACD'], ['stoch', 'Stok. RSI'], ['adx', 'ADX']].filter(function (x) { return !(x[0] === 'volume' && !A.ind.hasVol) && !(x[0] === 'adx' && A.closeOnly); });
      if (!lowers.some(function (x) { return x[0] === v.lower; })) v.lower = lowers[0][0];
      var last = A.col.bars[A.col.bars.length - 1];
      return '<section class="card a-chart"><div class="ch-h"><h2>Grafik ' + tip('Fare tekerleği veya iki parmakla yakınlaştır, sürükleyerek kaydır. Üzerine gelince o günün fiyatları görünür. Çizimler analizden gelir: yeşil = destek, kırmızı = direnç, kesikli = trend çizgisi/kanal.') + '</h2>' +
        tfSeg(A0) + '<div class="seg" role="group" aria-label="Görünen aralık">' + Object.keys(intra ? TC.RANGES_I : TC.RANGES).map(function (r) { var R = intra ? TC.RANGES_I : TC.RANGES, act = v.range === r || (!(v.range in R) && r === (intra ? '1A' : '1Y')); return '<button type="button" data-act="a-range" data-v="' + r + '" aria-pressed="' + act + '">' + r + '</button>'; }).join('') + '</div></div>' +
        '<div class="chips" role="group" aria-label="Göstergeler">' + chips.map(function (c) { return '<button type="button" class="chip" data-act="a-ov" data-v="' + c[0] + '" aria-pressed="' + !!ov[c[0]] + '">' + c[1] + '</button>'; }).join('') + '</div>' +
        (window.Charts ? window.Charts.custom('a-px', window.innerWidth < 560 ? 430 : 560, A.name + ' fiyat grafiği', function (t) { return TC.build(A, { range: intra ? (v.range in TC.RANGES_I ? v.range : '1A') : (v.range in TC.RANGES ? v.range : '1Y'), overlays: ov, lower: v.lower, plan: plan }, t); }, 'pxchart') : '<p class="muted">Grafik kütüphanesi yüklenemedi.</p>') +
        '<div class="seg low" role="group" aria-label="Alt panel">' + lowers.map(function (x) { return '<button type="button" data-act="a-lower" data-v="' + x[0] + '" aria-pressed="' + (v.lower === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>' +
        '<p class="hint">' + A.n + (intra ? ' adet ' + esc(TF_LABEL[v.tf]) + ' mum (TSİ)' : ' günlük veri') + ' · son mum ' + esc(A.lastDate) + (last.live ? ' (canlı/gecikmeli)' : last.partial ? (intra ? ' (kapanmamış mum)' : ' (gün içi, kapanmadı)') : '') + ' · ATR(14) ' + fp(A.atr) + (A.ind.atrApprox ? ' (yaklaşık: kapanış değişimlerinden)' : '') + '</p></section>';
    }
    function evidenceCard(A) {
      var ks = Object.keys(AN.WEIGHTS[A.kind] || {}), all = [];
      ks.forEach(function (k) { var x = A.scores[k]; if (x) x.ev.forEach(function (e) { all.push({ k: k, t: e.t, p: e.p }); }); });
      var pos = all.filter(function (e) { return e.p > 0; }).sort(function (a, b) { return b.p - a.p; }).slice(0, 5), neg = all.filter(function (e) { return e.p < 0; }).sort(function (a, b) { return a.p - b.p; }).slice(0, 5);
      var h = '<section class="card"><h2>Neden bu skor? ' + tip('Her alt skorun kanıtları ve puan katkıları. Artı puanlar olumlu, eksi puanlar olumsuz etkiler.') + '</h2>';
      h += '<div class="pn"><div><h3 class="pos">Olumlu</h3><ul class="ev">' + (pos.length ? pos.map(function (e) { return '<li>' + esc(e.t) + '</li>'; }).join('') : '<li class="muted">—</li>') + '</ul></div><div><h3 class="neg">Olumsuz</h3><ul class="ev">' + (neg.length ? neg.map(function (e) { return '<li>' + esc(e.t) + '</li>'; }).join('') : '<li class="muted">—</li>') + '</ul></div></div>';
      h += '<details class="detail-only"><summary>Tüm kanıtlar ve sentez tablosu</summary>' + ks.map(function (k) { var x = A.scores[k]; return '<h4>' + esc(AN.SUB_LABEL[k]) + ' — ' + (x ? x.score : 'hesaplanamadı') + '</h4>' + (x ? '<ul class="ev small">' + x.ev.map(function (e) { return '<li>' + esc(e.t) + (e.p ? ' <b class="' + (e.p > 0 ? 'pos' : 'neg') + '">' + (e.p > 0 ? '+' : '') + Math.round(e.p) + '</b>' : '') + '</li>'; }).join('') + '</ul>' + (x.note ? '<p class="hint">' + esc(x.note) + '</p>' : '') : ''); }).join('') +
        '<table class="mini"><thead><tr><th>Alt skor</th><th>Ağırlık</th><th>Skor</th><th>Katkı</th></tr></thead><tbody>' + A.synthesis.parts.map(function (p) { return '<tr><td>' + esc(p.label) + '</td><td>%' + Math.round(p.wEff * 100) + '</td><td>' + p.s + '</td><td>' + p.contrib.toFixed(1).replace('.', ',') + '</td></tr>'; }).join('') + '<tr><td><b>Toplam</b></td><td></td><td></td><td><b>' + (A.total == null ? '—' : A.total) + '</b></td></tr></tbody></table>' +
        (A.synthesis.missing.length ? '<p class="hint">Eksik (ağırlığı dağıtıldı): ' + esc(A.synthesis.missing.join(', ')) + '</p>' : '') + '</details>';
      return h + '</section>';
    }
    function structureCard(A) {
      var h = '<section class="card"><h2>Grafik yapısı ' + tip('Tepe/dip noktaları ATR tabanlı zikzakla bulunur; yakın noktalar 1 ATR genişliğinde bölgelerde kümelenir. Trend çizgileri en az iki dip/tepeden geçer ve kapanışlarla ihlal edilmemiştir.') + '</h2>';
      var sup = A.zones.filter(function (z) { return z.hi < A.price; }).slice(-3).reverse(), res = A.zones.filter(function (z) { return z.lo > A.price; }).slice(0, 3), inZ = A.zones.filter(function (z) { return z.lo <= A.price && z.hi >= A.price; });
      h += '<table class="mini levels"><thead><tr><th>Seviye</th><th>Bölge</th><th>Dokunuş</th></tr></thead><tbody>' + res.slice().reverse().map(function (z) { return '<tr class="res"><td>Direnç' + (z.extreme ? ' (52h)' : '') + '</td><td>' + fp(z.lo) + ' – ' + fp(z.hi) + '</td><td>' + z.touches + '</td></tr>'; }).join('') +
        '<tr class="now"><td>Fiyat' + (inZ.length ? ' (bölge içinde)' : '') + '</td><td><b>' + fp(A.price) + '</b></td><td></td></tr>' + sup.map(function (z) { return '<tr class="sup"><td>Destek' + (z.extreme ? ' (52h)' : '') + '</td><td>' + fp(z.lo) + ' – ' + fp(z.hi) + '</td><td>' + z.touches + '</td></tr>'; }).join('') + '</tbody></table>';
      var T = A.trendlines || {};
      if (T.support) h += '<p>📈 Yükselen trend desteği: ' + T.support.touches + ' dokunuş, bugün ' + fp(T.support.value) + (T.channelFromSupport && T.channelFromSupport.valid ? ' · kanal üst bandı ' + fp(T.channelFromSupport.value) : '') + '</p>';
      if (T.resistance) h += '<p>📉 Düşen trend direnci: ' + T.resistance.touches + ' dokunuş, bugün ' + fp(T.resistance.value) + '</p>';
      if (A.patterns.length) h += '<h3>Formasyonlar</h3><ul class="ev">' + A.patterns.map(function (p) { return '<li><b>' + esc(p.name) + '</b> — ' + esc(p.status) + ', güven %' + p.conf + (p.target ? ', hedef ' + fp(p.target) : '') + '<div class="hint">' + esc(p.why.join(' · ')) + (p.invalidation ? ' · geçersizlik ' + fp(p.invalidation) : '') + '</div></li>'; }).join('') + '</ul>';
      else if (!A.closeOnly) h += '<p class="hint">Belirgin formasyon yok (ikili tepe/dip, OBO/TOBO, üçgen, bayrak arandı).</p>';
      if (A.divergences.length) h += '<p>' + A.divergences.map(function (d) { return (d.type === 'bull' ? '🟢 ' : '🔴 ') + esc(d.name) + ' (' + d.age + ' mum önce' + (d.fresh ? ', güncel' : ', eski') + ')'; }).join('<br>') + '</p>';
      if (A.fib) h += '<p class="hint">Fibonacci (' + fp(A.fib.from.p) + ' → ' + fp(A.fib.to.p) + '): ' + A.fib.retr.filter(function (r) { return r.r === 0.382 || r.r === 0.5 || r.r === 0.618; }).map(function (r) { return '%' + (r.r * 100).toFixed(1).replace('.', ',').replace(',0', '') + ' ' + fp(r.p); }).join(' · ') + '</p>';
      if (A.ind.vp) h += '<p class="hint detail-only">Hacim profili (son 120 gün): en çok işlem gören fiyat (POC) ' + fp(A.ind.vp.poc) + ', değer alanı ' + fp(A.ind.vp.vaLow) + ' – ' + fp(A.ind.vp.vaHigh) + '</p>';
      return h + '</section>';
    }
    function fundCardStock(A) {
      var F = A.ctx.fundamentals, f = F && F.self, P = F && F.peers;
      if (!f) return '<section class="card"><h2>Temel analiz</h2><p class="muted">Temel veri alınamadı' + (A.ctx.fundErr ? ' (' + esc(A.ctx.fundErr) + ')' : '') + '. Skor temel veri olmadan hesaplandı ve güven düşürüldü.</p></section>';
      function row(lbl, v, m, sfx, dec) { var d = dec == null ? 1 : dec, fm = function (x) { return x == null || !isFinite(x) ? '—' : x.toFixed(d).replace('.', ',') + (sfx || ''); }; return '<tr><td>' + lbl + '</td><td><b>' + fm(v) + '</b></td><td>' + fm(m) + '</td></tr>'; }
      return '<section class="card"><h2>Temel analiz</h2><p class="hint">Sektör: ' + esc(f.sector || '—') + ' / ' + esc(f.industry || '—') + ' · Piyasa değeri ' + AN.fmtBig(f.market_cap_basic) + ' TL · Kaynak: ' + esc(F.source || 'TradingView') + ', ' + when(F.at) + '</p>' +
        '<div class="tscroll"><table class="mini"><thead><tr><th>Oran</th><th>Şirket</th><th>Sektör medyanı' + (P && P.n ? ' (' + P.n + ' şirket)' : '') + '</th></tr></thead><tbody>' +
        row('F/K', f.price_earnings_ttm, P && P.price_earnings_ttm) + row('PD/DD', f.price_book_fq, P && P.price_book_fq, '', 2) + row('FD/FAVÖK', f.enterprise_value_ebitda_ttm, P && P.enterprise_value_ebitda_ttm) +
        row('Özsermaye kârlılığı', f.return_on_equity, P && P.return_on_equity, '%') + row('Net marj', f.net_margin, P && P.net_margin, '%') + row('Satış büyümesi (yıllık)', f.total_revenue_yoy_growth_ttm, P && P.total_revenue_yoy_growth_ttm, '%') +
        row('Net kâr büyümesi', f.net_income_yoy_growth_ttm, null, '%') + row('Borç / özsermaye', f.debt_to_equity, P && P.debt_to_equity, '', 2) + row('Cari oran', f.current_ratio, null, '', 2) + row('Temettü verimi', f.dividend_yield_recent, null, '%') + '</tbody></table></div>' +
        '<p class="hint">Türkiye\'de yüksek enflasyon nedeniyle nominal büyüme ve kârlılık sektör medyanıyla kıyaslanır. Finans şirketlerinde borç oranı değerlendirilmez.</p></section>';
    }
    function fundCardTefas(A) {
      var f = A.series.fund, R = f.returns || {}, B = f.benchmarks || {}, keys = [['m1', '1 ay'], ['m3', '3 ay'], ['m6', '6 ay'], ['ytd', 'Yıl başı'], ['y1', '1 yıl'], ['y3', '3 yıl']];
      function v(x) { return x == null || !isFinite(x) ? '—' : (x >= 0 ? '+%' : '−%') + Math.abs(+x).toFixed(1).replace('.', ','); }
      var h = '<section class="card"><h2>Fon analizi — ' + esc(f.type || '') + '</h2><p class="hint">' + esc(f.founder || '') + ' · ' + AN.fmtBig(f.size) + ' TL · ' + (f.investors != null ? f.investors.toLocaleString('tr-TR') : '—') + ' yatırımcı · TEFAS risk değeri ' + (f.risk && f.risk.score ? f.risk.score : '—') + '/7 · Kaynak: TEFAS (fon.yourapiservice.com)</p>' +
        '<div class="tscroll"><table class="mini"><thead><tr><th>Dönem</th><th>Fon</th>' + Object.keys(B).map(function (k) { return '<th>' + esc(B[k].name || k) + '</th>'; }).join('') + '</tr></thead><tbody>' + keys.map(function (k) { return '<tr><td>' + k[1] + '</td><td><b>' + v(R[k[0]]) + '</b></td>' + Object.keys(B).map(function (b) { return '<td>' + v(B[b].returns && B[b].returns[k[0]]) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
      var c = A.col.c.slice(-253), sh = TA.sharpe(c, 0), so = TA.sortino(c, 0), md = TA.maxDrawdown(c), vo = TA.annVol(c, 252), low = vo != null && vo < 0.04;
      h += '<p>Yıllık oynaklık %' + pc(vo) + ' · 1 yılda en büyük düşüş %' + pc(md.mdd) + (low ? ' · Sharpe/Sortino: oynaklık çok düşük olduğu için anlamlı değil' : ' · Sharpe ' + (sh != null ? sh.toFixed(2).replace('.', ',') : '—') + ' · Sortino ' + (so != null ? so.toFixed(2).replace('.', ',') : '—') + ' <span class="hint">(risksiz oran 0 varsayımı; TL bazında)</span>') + '</p>';
      var al = (f.allocation && f.allocation.items) || [], hd = (f.holdings && f.holdings.items) || [];
      h += '<div class="grid two">';
      if (al.length && window.Charts) h += '<div><h3>Varlık dağılımı</h3>' + window.Charts.donut('a-falloc', { h: 210, label: 'Fon varlık dağılımı', items: al.filter(function (x) { return x.pct > 0; }).map(function (x) { return { name: x.name, value: Math.round(x.pct * 100) }; }) }) + '</div>';
      h += '<div><h3>En büyük pozisyonlar</h3>' + (hd.length ? '<table class="mini"><tbody>' + hd.slice(0, 8).map(function (x) { return '<tr><td>' + esc(x.ticker || x.code || x.name || '') + '</td><td>%' + (x.weight != null ? (+x.weight).toFixed(1).replace('.', ',') : '—') + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="hint">Hisse pozisyonu bildirimi yok (fon hisse taşımıyor olabilir).</p>') + '</div></div>';
      if (f.liquidation_notice) h += '<div class="notice danger">Tasfiye duyurusu var.</div>';
      return h + '<p class="hint">Fonlarda stop emri verilemez; plan seviyeleri "gözden geçirme" noktasıdır. Fon fiyatı günde bir kez açıklanır.</p></section>';
    }
    function cryptoCard(A) {
      var S = A.series, h = '<section class="card"><h2>Kripto piyasa göstergeleri</h2>';
      if (S.funding) h += '<p>Fonlama oranı (vadeli, 8 saatlik): <b>' + (S.funding.rate * 100).toFixed(4).replace('.', ',') + '%</b> ' + (S.funding.rate > 0.0005 ? pill('warn', 'kaldıraçlı alıcılar aşırı') : S.funding.rate < 0 ? pill('info', 'açığa satış baskın') : pill('ok', 'dengeli')) + ' <span class="hint">' + esc(S.funding.source || 'Binance') + ', ' + when(S.funding.at) + '</span></p>';
      else h += '<p class="hint">Fonlama oranı alınamadı (bu paritenin vadeli piyasası olmayabilir).</p>';
      if (S.fng && S.fng.values && S.fng.values.length) { var f0 = S.fng.values[0]; h += '<p>Korku & Açgözlülük endeksi: <b>' + f0.v + '</b> (' + esc(f0.c) + ', ' + esc(f0.d) + ') <span class="hint">' + esc(S.fng.source || 'alternative.me') + ' — tüm kripto piyasası için</span></p>'; }
      return h + '<p class="hint">Analiz USDT paritesiyle yapılır (en derin piyasa). Helal durumu tartışmalı (şüpheli) olduğu için alım planı önerilmez; grafik ve skor piyasa okuması içindir.</p></section>';
    }
    function verifyCard(A) {
      var h = '<section class="card"><h2>Doğrulama ' + tip('1) Veri kontrolleri: tarih sırası, mum tutarlılığı, boşluk, BIST %10 fiyat sınırı, aykırı hareket, güncellik, ikinci kaynakla kapanış uyumu. 2) Göstergelerimiz TradingView\'in aynı gün için hesapladığı değerlerle karşılaştırılır. 3) Gösterge kütüphanesi TA-Lib referans değerleriyle birim testinden geçer (Yöntem ve doğrulama sekmesi).') + '</h2>';
      h += '<ul class="checks">' + A.checks.map(function (c) { return '<li class="ck-' + c.level + '"><span aria-hidden="true">' + (c.level === 'ok' ? '✓' : c.level === 'info' ? 'ℹ' : c.level === 'warn' ? '⚠' : '✗') + '</span> ' + esc(c.msg) + '</li>'; }).join('') + '</ul>';
      var x = A.xcheck || {};
      h += '<h3>TradingView ile karşılaştırma ' + (x.compared ? pill(x.ok === x.compared ? 'ok' : 'warn', x.ok + '/' + x.compared + ' uyumlu') : '') + '</h3>';
      if (x.compared) h += '<div class="tscroll"><table class="mini"><thead><tr><th>Gösterge</th><th>Bizim</th><th>TradingView</th><th></th></tr></thead><tbody>' + x.rows.map(function (r) { return '<tr><td>' + esc(r.name) + '</td><td>' + fp(r.ours) + '</td><td>' + fp(r.theirs) + '</td><td>' + (r.ok ? '✓' : '⚠ fark') + '</td></tr>'; }).join('') + '</tbody></table></div>';
      else h += '<p class="hint">' + esc(x.note || 'Karşılaştırma yapılamadı.') + '</p>';
      h += '<p class="hint">Kaynaklar: ' + esc(A.series.histSource ? A.series.histSource.label : '') + (A.series.tvSymbol ? ' · TradingView ' + esc(A.series.tvSymbol) : '') + '. Analiz zamanı ' + when(A.at) + '.</p>';
      return h + '</section>';
    }
    function newsQuery(A) { var k = A.key.split(':'); if (k[0] === 'bist') { var nm = (A.name.split(' — ')[1] || '').split(' ')[0]; return nm && nm.length > 3 ? nm : k[1]; } if (k[0] === 'cg') return A.name.split(' ')[0] + ' crypto'; if (k[0] === 'metal' || k[0] === 'macro') return 'gold price'; if (k[0] === 'fx') return 'Turkish lira'; return A.name.split(' — ')[0]; }
    var POSW = /(rekor|yüksel|artış|büyüme|kâr açıkla|anlaşma|ihale kazan|sipariş|onay|surge|rally|gain|record|growth|beat|upgrade|profit|deal|wins)/i, NEGW = /(düş|kayıp|zarar|ceza|soruşturma|dava|iflas|gerile|plunge|fall|loss|lawsuit|probe|downgrade|crash|drop|fraud|ban)/i;
    function sentiment(t) { var p = POSW.test(t || ''), n = NEGW.test(t || ''); return p && !n ? { c: 'pos', i: '▲', t: 'olumlu kelimeler' } : n && !p ? { c: 'neg', i: '▼', t: 'olumsuz kelimeler' } : { c: 'neu', i: '•', t: 'nötr/karışık' }; }
    function newsCard(A) {
      var key = A.key, topic = MD.newsTopicOf(key), hasCache = key.indexOf('bist:') === 0 || !!topic, N = newsBy[key], G = newsG[key], I0 = ix();
      if (hasCache && !N) { newsBy[key] = N = { loading: true }; MD.newsCached(key).then(function (j) { newsBy[key] = j || { items: [], none: true }; X.render(); }, function (e) { newsBy[key] = { error: e.message }; X.render(); }); }
      var h = '<section class="card"><h2>Haberler ' + tip('Türk ekonomi haber kaynaklarının (RSS) son 14 günlük başlıkları sunucu tarafında taranır; başlığında şirketin adı/kodu geçenler listelenir. Duygu etiketi basit kelime eşleştirmesidir, skora katılmaz. "Dünya basınında ara" GDELT açık veritabanını sorgular.') + '</h2>';
      function list(items, srcLine) { return '<ul class="news">' + items.slice(0, 8).map(function (it) { var s2 = sentiment(it.title); return '<li><span class="sent ' + s2.c + '" title="' + s2.t + '">' + s2.i + '</span> <a href="' + esc(it.url) + '" target="_blank" rel="noopener noreferrer">' + esc(it.title) + '</a><div class="hint">' + esc(it.src || it.domain || '') + ' · ' + (it.at ? when(it.at) : esc(it.d || '')) + (it.match ? ' · eşleşme: “' + esc(it.match) + '”' : '') + '</div></li>'; }).join('') + '</ul><p class="hint">' + srcLine + '</p>'; }
      if (hasCache) {
        if (N.loading) h += '<p class="loading-line">Haberler alınıyor…</p>';
        else if (N.error) h += '<p class="muted">Haber önbelleği alınamadı (' + esc(N.error) + '). Haber uydurulmaz.</p>';
        else if (!N.items.length) { var nf = I0 && I0.news && I0.news.feeds ? Object.keys(I0.news.feeds).filter(function (k) { return k !== 'GDELT' && I0.news.feeds[k].ok; }).length : null; h += '<p class="muted">Son 14 günde ' + (topic ? 'bu konuda' : 'başlığında bu şirketin adı geçen') + ' haber yok' + (nf ? ' (' + nf + ' Türk ekonomi kaynağı tarandı)' : (I0 && !I0.news ? ' — haber derlemesi henüz çalışmadı' : '')) + '.</p>'; }
        else h += list(N.items, 'Kaynak: Türk ekonomi RSS akışları' + (N.keywords && N.keywords.length ? ' · aranan: ' + esc(N.keywords.join(', ')) : '') + ' · ' + when(N.at) + ' derlendi');
      }
      h += '<div class="row">';
      if (!G) h += '<button class="btn small" type="button" data-act="a-news">Dünya basınında ara (GDELT)</button> <span class="hint">Sorgu: ' + esc(newsQuery(A)) + '</span>';
      else if (G.loading) h += '<p class="loading-line">GDELT sorgulanıyor…</p>';
      h += '</div>';
      if (G && G.error) h += '<p class="muted">GDELT yanıt vermedi (' + esc(/fetch|network|ağ hatası|cors/i.test(G.error) ? 'bağlantı reddedildi — GDELT yoğunken veya 5 sn\'de birden fazla istekte erişimi kısıtlar' : G.error) + '). <button class="btn small" type="button" data-act="a-news">Tekrar dene</button></p>';
      else if (G && G.items && !G.items.length) h += '<p class="muted">GDELT: son 14 günde sonuç yok.</p>';
      else if (G && G.items) h += list(G.items, 'Kaynak: ' + esc(G.source || 'GDELT') + ', ' + when(G.at));
      return h + '</section>';
    }
    function importCard() {
      var im = imports(), ks = Object.keys(im);
      return '<section class="card"><h2>Kendi verini yükle (OHLCV) ' + tip('Veri kaynağı olmayan bir varlık için (ör. yurt dışı hisse) CSV/Excel\'den kopyala-yapıştır. Sütunlar: Tarih, Açılış, En yüksek, En düşük, Kapanış, Hacim. Yalnız Tarih + Kapanış da olur; o zaman mum analizi yapılmaz.') + '</h2>' +
        '<form id="a-imp"><div class="grid two"><div class="field"><label for="a-imp-n">Varlık adı</label><input id="a-imp-n" required maxlength="40" placeholder="ör. AAPL"></div><div class="field"><label for="a-imp-k">Tür</label><select id="a-imp-k"><option value="stock">Hisse</option><option value="fund">Fon</option><option value="crypto">Kripto</option><option value="import">Diğer</option></select></div></div>' +
        '<div class="field"><label for="a-imp-t">Veri (başlık satırı dahil)</label><textarea id="a-imp-t" rows="4" placeholder="Tarih;Açılış;En Yüksek;En Düşük;Kapanış;Hacim&#10;17.11.2026;351,75;353,75;340,5;341,5;30164715"></textarea></div><button class="btn" type="submit">Yükle ve analiz et</button></form>' +
        (ks.length ? '<p class="hint">Yüklenenler: ' + ks.map(function (k) { return '<a href="#analiz/varlik/imp:' + esc(k) + '">' + esc(im[k].name) + '</a>'; }).join(', ') + '</p>' : '') + '</section>';
    }

    /* ----- Portföy oluşturucu (v8.8: lab-ui.js) ----- */
    function prof() { var p = Object.assign({ horizon: 'medium', risk: 'medium', halal: true, usd: true }, an().profile || {}); p.halal = true; return p; }
    var TUIx = null; // v8.11.0: Bugün paneli / senaryolar / nakit (today-ui.js) — app.js sonradan bağlar
    var LUI = window.LabUI ? window.LabUI(X, { when: when, pill: pill, scoreBadge: scoreBadge, bar: bar, gaugeHtml: gaugeHtml, halalOverride: halalOverride, twelveKey: twelveKey, applyLab: applyLab,
      cashHint: function () { return TUIx ? TUIx.cashHint() : ''; }, cashCard: function (P, V) { return TUIx ? TUIx.vCashCard(P, V) : ''; } }) : null;
    var LCLS = { bist: 'katilim_stock', fund: 'katilim_fund', gold: 'gold', etf: 'halal_etf', usstock: 'other' }; // v8.9.1: Şer'i listedeki ABD hisseleri de hedefe uygulanır (önceden sessizce atlanıyordu)
    // Kayıtlı (sanal) portföyü İSTEĞE BAĞLI olarak gerçek portföyün hedef dağılımına uygula (eski "Yönetim'e uygula" davranışı; işlem/adet eklenmez)
    function applyLab(P) {
      var blocks = P.positions.filter(function (p) { return LCLS[p.cls] && p.halal && p.halal.status === 'uygun'; }).map(function (p) {
        var tw = P.positions.filter(function (q) { return q.tier === p.tier; }).reduce(function (s, q) { return s + q.weightBp; }, 0);
        var sym = p.key.split(':')[1], cls = p.cls === 'fund' && /kira/i.test(p.name) ? 'sukuk' : LCLS[p.cls];
        return { tier: p.tier, shareOfTier: tw ? Math.round(p.weightBp * 10000 / tw) : 0, item: { key: p.key, priceKey: p.cls === 'etf' || p.cls === 'usstock' ? 'td:' + sym : p.key, symbol: sym, name: p.name, cls: cls, currency: p.cur === 'USD' ? 'USD' : 'TRY', lot: p.cls === 'bist' ? 'whole' : 'fraction' } };
      });
      var skipped = P.positions.length - blocks.length;
      if (!blocks.length) { X.toast('Bu portföyde gerçek portföye hedef olarak uygulanabilecek (helal uygun hisse/fon/altın/ETF) varlık yok.'); return; }
      applyBlocks(blocks, P.glide || AN.GLIDE_FOR_RISK[P.filters.risk], skipped ? skipped + ' varlık (döviz, kripto ya da helal uygunluğu "uygun" olmayan) hedefe eklenmez.' : '');
    }
    function applyBlocks(blocks, glide, extra) {
      var n = blocks.length;
      if (!confirm('Bu dağılım GERÇEK portföyünün hedefi olarak uygulansın mı?\n\n• Listede olmayan araçların varlık kaydı (adet 0) oluşturulur (' + n + ' araç). Alım-satım/işlem EKLENMEZ.\n• Grup içi hedef payları bu dağılıma göre ayarlanır; aynı gruptaki diğer varlıkların grup içi hedefi 0 olur (satış önerilmez).\n• Hedeflerin risk yolu "' + (PF.GLIDES[glide] ? PF.GLIDES[glide].label : glide) + '" yapılır.' + (extra ? '\n• ' + extra : '') + '\n\nÖnce otomatik yedek alınır.')) return;
      var go = function () {
        X.mutate(function (s) {
          var byTier = { safe: [], medium: [], risky: [] };
          s.assets = s.assets || [];
          blocks.forEach(function (b) {
            if (!b.item.key) return;
            var pk = b.item.priceKey || b.item.key, sym = b.item.symbol || pk.split(':')[1];
            var a = s.assets.find(function (x) { return x.priceKey === pk || keyOfAsset(x) === b.item.key; });
            if (!a) { a = PF.newAssetFromSymbol(sym, b.item.currency || 'TRY', function () { return 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }); a.name = String(b.item.name).slice(0, 80); s.assets.push(a); }
            a.priceKey = pk; a.cls = b.item.cls; a.risk = b.tier; a.lot = b.item.lot || (b.item.cls === 'katilim_stock' || b.item.cls === 'halal_etf' ? 'whole' : 'fraction'); if (b.item.currency) a.currency = b.item.currency;
            if (!a.halal || a.halal.status !== 'uygun') a.halal = { status: 'uygun', note: 'Portföy oluşturucu: ' + (b.item.cls === 'katilim_stock' ? 'Katılım Tüm endeksinde' : b.item.cls === 'halal_etf' ? 'Şer\'i endeks ETF' : b.item.cls === 'gold' ? 'Fiziki/peşin altın' : b.item.cls === 'other' && b.item.currency === 'USD' ? 'SP Funds Şer\'i ETF portföyünde (ABD hissesi)' : 'TEFAS İslami (katılım) etiketi'), source: 'Finans Pusulası analiz', date: X.today() };
            byTier[b.tier].push({ a: a, w: b.shareOfTier });
          });
          ['safe', 'medium', 'risky'].forEach(function (k) {
            if (!byTier[k].length) return; var ids = byTier[k].map(function (x) { return x.a.id; });
            s.assets.forEach(function (a) { if ((a.risk || 'medium') === k && ids.indexOf(a.id) < 0 && !a.emergency) a.withinTierBp = 0; });
            var tw = byTier[k].reduce(function (q, x) { return q + x.w; }, 0), acc = 0;
            byTier[k].forEach(function (x, i) { var v = i === byTier[k].length - 1 ? 10000 - acc : Math.round(x.w * 10000 / tw); x.a.withinTierBp = v; acc += v; });
          });
          (s.goals || []).forEach(function (g) { g.glide = glide; });
          s.analysis = s.analysis || { watchlist: [], profile: {} }; s.analysis.profile = Object.assign({}, prof());
        }, 'Dağılım Portföy Yönetimi\'ne hedef olarak uygulandı. Dengeleme bu hedeflere göre öneri yapar.');
        location.hash = '#portfoy/dengeleme';
      };
      if (X.snapshot) X.snapshot('Portföy oluşturucu uygulanmadan önce').then(go, go); else go();
    }
    function builderPage() { return LUI ? searchBox() + LUI.builderPage() : '<div class="notice danger">Portföy oluşturucu yüklenemedi.</div>'; } // v8.8.2: tek bir varlığa hızlı bakmak için aynı anında arama
    function labPage() { var id = decodeURIComponent(location.hash.split('/')[2] || ''); return LUI ? (id ? LUI.detailPage(id) : LUI.listPage()) : ''; }

    /* ----- Yöntem ve doğrulama ----- */
    function methodPage() {
      var subs = Object.keys(AN.SUB_LABEL).filter(function (k) { return k !== 'halal'; });
      var h = '<section class="card"><h2>Skor ağırlıkları (varlık türüne göre)</h2><div class="tscroll"><table class="mini"><thead><tr><th>Tür</th>' + subs.map(function (k) { return '<th>' + esc(AN.SUB_LABEL[k]) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        Object.keys(AN.WEIGHTS).filter(function (k) { return k !== 'import'; }).map(function (k) { return '<tr><td>' + esc(KIND_LABEL[k] || k) + '</td>' + subs.map(function (s) { return '<td>' + (AN.WEIGHTS[k][s] ? '%' + AN.WEIGHTS[k][s] : '—') + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>' +
        '<p class="hint">Helal durumu skora katılmaz; "Uygun" olmayan varlıkta alım planı gösterilmez. Eksik alt skorun ağırlığı diğerlerine orantılı dağıtılır ve güven düşer. Portföy sağlık skoru ağırlıkları: ' + Object.keys(AN.HEALTH_W).map(function (k) { return esc(AN.HEALTH_LABEL[k]) + ' ' + AN.HEALTH_W[k]; }).join(' · ') + '.</p></section>';
      h += '<section class="card"><h2>Kurallar</h2><ul class="ev">' +
        '<li><b>Trend</b>: fiyatın SMA20/50/200 ve EMA20\'ye göre yeri, SMA50/200 kesişimi, ADX(14) ≥ 25 ve ±DI, Supertrend(10,3), Ichimoku bulutu ve Tenkan/Kijun, zikzak tepe-dip yapısı, trend çizgileri.</li>' +
        '<li><b>Momentum</b>: RSI(14) bölgeleri, MACD(12,26,9) kesişim/sıfır/histogram, Stokastik RSI(14,14,3,3), 20 günlük değişim, güncel RSI uyumsuzlukları, OBV eğimi.</li>' +
        '<li><b>Risk</b>: 60 günlük yıllık oynaklığın varlık sınıfı tabanına oranı, 52 haftalık zirveden uzaklık, Bollinger genişliği; fonlarda TEFAS risk değeri.</li>' +
        '<li><b>Temel</b> (hisse): F/K, PD/DD, FD/FAVÖK sektör medyanına göre; özsermaye kârlılığı, satış büyümesi, net marj, borç/özsermaye (finans hariç), serbest nakit akışı. <b>Fon kalitesi</b>: kategori içi 1 yıl ve 6 ay getiri sırası, Sharpe/Sortino, dolar ve altına göre getiri, yatırımcı sayısı, para girişi.</li>' +
        '<li><b>Göreli güç</b>: 3 ve 6 aylık getiri farkı (hisse: BIST 100 ve Katılım Tüm; kripto: Bitcoin; altın: dolar). <b>Likidite</b>: 30 günlük ortalama işlem hacmi veya fon büyüklüğü.</li>' +
        '<li><b>Seviyeler</b>: zikzak eşiği ATR tabanlı; bölge = 1×ATR penceresinde kümelenen pivotlar (≥2 dokunuş; ≥3 veya 52 hafta uç = güçlü). Temkinli stop = destek altı − 1×ATR (veya yapısal dip − 0,5×ATR); atak giriş = direnç üstü + 0,2×ATR, stop = direnç altı − 0,5×ATR. R/Ö ilk güçlü hedefe göre; < 1,5 ise "bekle".</li>' +
        '<li><b>Satış kuralı</b>: "Azalt" yalnızca fiyat direnç bölgesindeyken en az iki yorulma kanıtı varsa (negatif uyumsuzluk, RSI aşırı alımdan dönüş, MACD aşağı kesişim, Supertrend dönüşü, onaylı düşüş formasyonu). Direnç kırılmış ve trend güçlüyse "tut, hedefi yükselt, stopu yukarı çek".</li>' +
        '<li><b>Güven</b>: veri uyarıları, yalnız kapanış verisi, kısa geçmiş, eksik alt skor, TradingView farkları ve trend/momentum çelişkisi düşürür. Güven < 35 veya veri hatası → sinyal verilmez.</li></ul></section>';
      h += '<section class="card"><h2>Gösterge doğrulaması (TA-Lib referansı) ' + tip('Gösterge kütüphanemiz, endüstri standardı TA-Lib 0.8.3 ve bağımsız uygulamalarla üretilmiş referans değerlerle (ASELS ve BTC/USDT gerçek verisi, 400+ gün) karşılaştırılır. Düğme testi tarayıcında yeniden çalıştırır.') + '</h2>';
      h += '<button class="btn small" type="button" data-act="a-verify"' + (verifyRun && verifyRun.running ? ' disabled' : '') + '>' + (verifyRun && verifyRun.running ? 'Çalışıyor…' : 'Testi şimdi çalıştır') + '</button>';
      if (verifyRun && verifyRun.error) h += '<p class="muted">' + esc(verifyRun.error) + '</p>';
      if (verifyRun && verifyRun.rows) h += '<p>' + pill(verifyRun.fail ? 'warn' : 'ok', verifyRun.pass + '/' + verifyRun.rows.length + ' gösterge serisi eşleşti') + ' <span class="hint">' + esc(verifyRun.gen) + '</span></p><div class="tscroll"><table class="mini"><thead><tr><th>Seri</th><th>Gösterge</th><th>Nokta</th><th>En büyük göreli fark</th><th></th></tr></thead><tbody>' + verifyRun.rows.map(function (r) { return '<tr><td>' + esc(r.s) + '</td><td>' + esc(r.k) + '</td><td>' + r.n + '</td><td>' + r.max.toExponential(1) + '</td><td>' + (r.ok ? '✓' : '✗') + '</td></tr>'; }).join('') + '</tbody></table></div>';
      h += '</section>';
      h += '<section class="card"><h2>Veri kaynakları</h2><ul class="ev">' +
        '<li><b>BIST hisseleri, BIST 100/30, altın/gümüş ons, USD/EUR-TL, helal ABD ETF\'leri</b>: her iş günü 18:40 ve 10:30 TSİ\'de GitHub Actions ile Yahoo Finance\'tan derlenir (3 yıl günlük), BIST kapanışları İş Yatırım ile karşılaştırılır. Gün içi son fiyat TradingView\'den (BIST 15 dk gecikmeli).</li>' +
        '<li><b>ABD hisseleri (S&amp;P 500 + Nasdaq-100, ~518 şirket)</b>: aynı iş akışında listesi TradingView\'den, günlük mumları Yahoo Finance\'tan alınır; analizde son fiyat TradingView\'den eklenir. Şer\'i etiket: SP Funds Şer\'i ETF\'lerinin (SPUS, SPTE, SPRE) güncel portföyünde olan → <b>Uygun</b>; banka, sigorta, alkol, kumar, tütün iş kolundaki → <b>Uygun değil</b>; kaynağı olmayan → <b>Belirsiz</b> (helal filtresinden geçmez). Fiyatlar USD; portföyde TL karşılığı anlık USD/TL ile.</li>' +
        '<li><b>Temel oranlar, sektör medyanları ve Katılım endeksi üyeleri</b> (Katılım Tüm/100/50/30): TradingView tarayıcı.</li>' +
        '<li><b>TEFAS fonları</b>: fon.yourapiservice.com (TEFAS verisi: fiyat geçmişi, getiriler, risk, dağılım, portföy, İslami etiket).</li>' +
        '<li><b>Kripto</b>: Binance (USDT mumları, vadeli fonlama oranı), alternative.me (Korku & Açgözlülük), CoinGecko (arama).</li>' +
        '<li><b>Gün içi (1S/4S)</b>: BIST (Katılım Tüm ∪ BIST 100 ∪ BIST 30 üyeleri), endeksler, makro ve ABD ETF\'leri için Yahoo Finance saatlik mumları seans boyunca saatte bir derlenir; 4S mumlar seansın 10:00–13:30 / 13:30–18:00 TSİ yarılarından oluşturulur. Kripto gün içi doğrudan Binance\'tan. Gram altın gün içi XAU/USD × USD/TRY\'den türetilir (yalnız kapanış).</li>' +
        '<li><b>Katılım endeksi geçmişi</b> (XKTUM/XK100/XK050/XK030): Yahoo bu endeksler için günlük geçmiş vermez; günlük mumlar, endeksin kendi 730 günlük saatlik verisinden (gün içi ilk açılış, en yüksek, en düşük, son kapanış) derlenir. Kontrol: üyelerin eşit ağırlıklı getirisiyle korelasyon (bugünkü üye listesi kullanıldığı için hayatta kalma yanlılığı içerir). Katılım hisselerinde göreli güç bu endekse göre ölçülür.</li>' +
        '<li><b>KAP bildirimleri</b>: kap.org.tr\'nin web sitesinin kullandığı açık (resmî olmayan) uç noktadan son 30 gün, sunucu tarafında derlenir. Skora katılmaz.</li>' +
        '<li><b>Haberler</b>: Türk ekonomi RSS akışları (Dünya, Habertürk, Ekonomim, TRT Haber, Bloomberg HT, Hürriyet, ForInvest, Borsa Gündem) — yalnız başlık ve bağlantı; başlıkta şirket adı/kodu geçenler eşleştirilir. GDELT DOC 2.0 isteğe bağlı ek arama (yanıt vermezse gösterilmez).</li>' +
        '<li>Kaynaklar resmî değildir; kesinti olursa veri "alınamadı" diye gösterilir, eski veri yeni gibi sunulmaz.</li></ul></section>';
      return h;
    }
    function runVerify() {
      if (location.protocol === 'file:') { verifyRun = { error: 'Sayfa dosyadan (file://) açıldığı için tarayıcı referans dosyasını okuyamaz; siteyi http(s) üzerinden aç. Birim testleri: node tests/run-tests.js' }; X.render(); return; }
      verifyRun = { running: true }; X.render();
      fetch('tests/fixtures/ta-reference.json', { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (R) {
        var rows = [];
        Object.keys(R.series).forEach(function (sn) {
          var I = R.series[sn].input, f = R.series[sn].ref, m = TA.macd(I.c), bb = TA.bollinger(I.c, 20, 2), ad = TA.adx(I.h, I.l, I.c, 14), sr = TA.stochRsi(I.c, 14, 14, 3, 3), ich = TA.ichimoku(I.h, I.l, I.c), su = TA.supertrend(I.h, I.l, I.c, 10, 3);
          var ours = { SMA20: TA.sma(I.c, 20), EMA20: TA.ema(I.c, 20), EMA50: TA.ema(I.c, 50), RSI14: TA.rsi(I.c, 14), MACD: m.macd, MACDsignal: m.signal, ATR14: TA.atr(I.h, I.l, I.c, 14), BBupper: bb.upper, BBlower: bb.lower, ADX14: ad.adx, PLUS_DI14: ad.pdi, MINUS_DI14: ad.mdi, STOCHRSIfastd: sr.k, OBV: TA.obv(I.c, I.v), CCI20: TA.cci(I.h, I.l, I.c, 20), MFI14: TA.mfi(I.h, I.l, I.c, I.v, 14), ICH_spanA: ich.senkouA, ICH_spanB: ich.senkouB, ST10_3: su.line };
          Object.keys(ours).forEach(function (k) {
            var a = ours[k], b = f[k]; if (!a || !b) return; var mx = 0, n = 0, miss = 0;
            for (var i = 0; i < b.length; i++) { if (b[i] == null) continue; if (a[i] == null) { miss++; continue; } var d = Math.abs(a[i] - b[i]) / Math.max(1, Math.abs(b[i])); if (d > mx) mx = d; n++; }
            rows.push({ s: sn, k: k, n: n, max: mx, ok: mx < 1e-6 && miss === 0 && n > 50 });
          });
        });
        verifyRun = { rows: rows, pass: rows.filter(function (r) { return r.ok; }).length, fail: rows.filter(function (r) { return !r.ok; }).length, gen: R.generator }; X.render();
      }).catch(function (e) { verifyRun = { error: 'Referans dosyası okunamadı (' + e.message + '). Sayfa dosyadan (file://) açıldıysa tarayıcı yerel dosya okumayı engeller; siteyi http(s) üzerinden aç. Birim testleri: node tests/run-tests.js' }; X.render(); });
    }

    /* ---------- Ana sayfa kartı ---------- */
    function homeCard() {
      var H = null; try { var inp = healthInput(); H = inp ? AN.health(inp) : null; } catch (e) { console.error(e); }
      var S = sumsAll(), hk = holdings().list.map(function (x) { return x.key; }), wk = (an().watchlist || []).map(function (w) { return w.key; });
      var ks = Object.keys(S).map(function (k) { return S[k]; }).filter(function (x) { return x.total != null && (hk.indexOf(x.key) >= 0 || wk.indexOf(x.key) >= 0); }).sort(function (a, b) { return b.total - a.total; });
      var best = ks[0], worst = ks.length > 1 ? ks[ks.length - 1] : null;
      function nm(x) { return esc(String(x.name).split(' — ')[0]); }
      return '<a class="area card" href="#analiz"><div class="area-h"><span class="area-ic" aria-hidden="true">🔎</span><b>Portföy Analizi</b></div>' +
        '<div class="area-v">' + (H && H.total != null ? '<span class="score big ' + scoreCls(H.total) + '">' + H.total + '</span> <small class="muted">/100 sağlık · ' + H.grade + '</small>' : '<span class="muted">—</span>') + '</div>' +
        '<div class="hint">' + (best ? 'En güçlü: ' + nm(best) + ' (' + best.total + ')' + (worst ? ' · en zayıf: ' + nm(worst) + ' (' + worst.total + ')' : '') : 'Varlık skorları için Analiz\'e gir') + '</div>' +
        '<div class="area-f">' + (H && H.fixes.length ? pill('warn', H.fixes.length + ' iyileştirme önerisi') : H ? pill('ok', 'Belirgin sorun yok') : '') + '</div></a>';
    }

    /* ---------- Olaylar ---------- */
    function calcCorr() {
      var hl = holdings().list.filter(function (x) { return x.key; }); if (hl.length < 2) { X.toast('Korelasyon için piyasa verisi olan en az iki varlık gerekli.'); return; }
      corrBusy = true; X.render();
      Promise.all(hl.map(function (x) { return MD.load(x.key).catch(function () { return null; }); }).concat([MD.load('fx:USD').catch(function () { return null; })])).then(function (ss) {
        var usd = ss.pop(), um = {}; if (usd) usd.bars.forEach(function (b) { um[b.d] = b.c; });
        var list = [], w = [];
        ss.forEach(function (s, i) { if (!s || s.bars.length < 60) return; list.push(s.currency === 'USD' ? s.bars.filter(function (b) { return um[b.d]; }).map(function (b) { return { d: b.d, c: b.c * um[b.d] }; }) : s.bars); w.push(hl[i].value); });
        var r = list.length >= 2 ? AN.portfolioRisk(list, w) : { error: 'En az iki varlığın fiyat geçmişi gerekli' };
        r.used = list.length; r.total = hl.length; corr = r; corrBusy = false; X.render();
      }, function (e) { corr = { error: e.message }; corrBusy = false; X.render(); });
    }
    function bulkAnalyze() {
      var hl = holdings().list.filter(function (x) { return x.key; }), seen = {}; hl = hl.filter(function (x) { if (seen[x.key]) return false; seen[x.key] = 1; return true; });
      bulk = { running: true, done: 0, total: hl.length, errors: [] }; X.render();
      var i = 0; (function next() { if (i >= hl.length) { bulk.running = false; X.render(); return; } var x = hl[i++]; runAnalysis(x.key).then(function () { bulk.done++; X.render(); next(); }, function (e) { bulk.done++; bulk.errors.push(x.name + ': ' + e.message); X.render(); next(); }); })();
    }
    function contextText(A) {
      var p = A.plans[cur.view.lens] || A.plans.conservative;
      return 'Analiz bağlamı (' + when(A.at) + '): ' + A.name + ' (' + A.key + '), fiyat ' + fp(A.price) + ' ' + (A.currency || '') + ', skor ' + A.total + '/100, güven ' + A.confLabel + ', durum: ' + A.stance.label + '. Alt skorlar: ' + Object.keys(AN.WEIGHTS[A.kind] || {}).map(function (k) { return AN.SUB_LABEL[k] + ' ' + (A.scores[k] ? A.scores[k].score : '—'); }).join(', ') +
        '. Destekler: ' + A.zones.filter(function (z) { return z.hi < A.price; }).slice(-2).map(function (z) { return fp(z.lo) + '-' + fp(z.hi); }).join(', ') + '; dirençler: ' + A.zones.filter(function (z) { return z.lo > A.price; }).slice(0, 2).map(function (z) { return fp(z.lo) + '-' + fp(z.hi); }).join(', ') +
        (p ? '. Plan: giriş ' + fp(p.entryLo) + '-' + fp(p.entryHi) + ', stop ' + fp(p.stop) + ', hedefler ' + p.targets.map(function (t) { return fp(t.p); }).join('/') + ', R/Ö ' + (p.rr != null ? p.rr.toFixed(2) : '—') : '') + '. Helal: ' + A.ctx.halal.label + '.';
    }
    function actions(t) {
      var o = {
        'a-open': function () { search.results = null; open(t.dataset.key, { symbol: t.dataset.sym }); },
        'a-refresh': function () { if (cur.key) { var k0 = cur.key; delete cacheA[k0]; Object.keys(cacheI).forEach(function (k) { if (k.indexOf(k0 + '|') === 0) delete cacheI[k]; }); delete newsBy[k0]; delete kapBy[k0.slice(5)]; open(k0); } },
        'a-tf': function () { if (t.disabled) return; cur.view.tf = t.dataset.v; X.render(); },
        'a-alert': function () { var A = cacheA[cur.key]; if (!A) return; addAlert(A, +t.dataset.p, t.dataset.l || 'Seviye'); },
        'a-al-del': function () { var id = t.dataset.id; X.mutate(function (s) { if (s.analysis && s.analysis.alerts) s.analysis.alerts = s.analysis.alerts.filter(function (a) { return a.id !== id; }); }, 'Uyarı silindi.'); },
        'a-al-rearm': function () { var id = t.dataset.id, a = alertsList().filter(function (x) { return x.id === id; })[0]; if (!a) return; quickPrice(a).then(function (q) { try { var b = AL.rearm(a, q.price, new Date().toISOString()); X.mutate(function (s) { s.analysis.alerts = s.analysis.alerts.map(function (x) { return x.id === id ? b : x; }); }, 'Uyarı yeniden kuruldu (' + (b.dir === 'above' ? 'yukarı keserse' : 'aşağı keserse') + ').'); } catch (e) { X.toast(e.message); } }, function (e) { X.toast('Güncel fiyat alınamadı, uyarı yeniden kurulmadı: ' + e.message); }); },
        'a-al-check': function () { checkAlerts('elle kontrol'); X.render(); },
        'a-al-notify': function () { var on = t.checked; if (!on) { try { localStorage.setItem(NOTIFY_KEY, '0'); } catch (e) { } X.render(); return; } if (typeof Notification === 'undefined') { t.checked = false; return; } Notification.requestPermission().then(function (p) { try { localStorage.setItem(NOTIFY_KEY, p === 'granted' ? '1' : '0'); } catch (e) { } if (p !== 'granted') X.toast('Bildirim izni verilmedi; uyarılar uygulama içinde gösterilecek.'); X.render(); }); },
        'a-watch': function () {
          var A = cacheA[cur.key]; if (!A) return;
          X.mutate(function (s) { s.analysis = s.analysis || { watchlist: [], profile: {} }; var wl = s.analysis.watchlist = s.analysis.watchlist || []; var i = wl.findIndex(function (w) { return w.key === A.key; }); if (i >= 0) wl.splice(i, 1); else if (wl.length < 50) wl.push({ key: A.key, name: String(A.name).slice(0, 80), addedAt: X.today() }); }, 'İzleme listesi güncellendi.');
        },
        'a-ask': function () { var A = cacheA[cur.key]; if (!A) return; window.__analysisContext = contextText(A); location.hash = '#asistan'; setTimeout(function () { var i = document.getElementById('chat-in'); if (i) { i.value = A.name.split(' — ')[0] + ' için yaptığın analizi değerlendir: son haberler ve riskler neler, seviyeler mantıklı mı?'; i.focus(); } }, 250); },
        'a-lens': function () { cur.view.lens = t.dataset.v; X.render(); },
        'a-range': function () { cur.view.range = t.dataset.v; X.render(); },
        'a-lower': function () { cur.view.lower = t.dataset.v; X.render(); },
        'a-ov': function () { cur.view.overlays[t.dataset.v] = !cur.view.overlays[t.dataset.v]; X.render(); },
        'a-news': function () { var A = cacheA[cur.key]; if (!A) return; var k = A.key; newsG[k] = { loading: true }; X.render(); MD.news(newsQuery(A)).then(function (n) { newsG[k] = n; X.render(); }, function (e) { newsG[k] = { error: e.message }; X.render(); }); },
        'a-prof': function () { var f = t.dataset.f, v = t.dataset.v; X.mutate(function (s) { s.analysis = s.analysis || { watchlist: [], profile: {} }; s.analysis.profile = s.analysis.profile || {}; s.analysis.profile[f] = v === 'true' ? true : v === 'false' ? false : v; }); },
        'a-verify': runVerify, 'a-corr': calcCorr, 'a-bulk': bulkAnalyze, 'a-srvall': function () { srvUi.all = !srvUi.all; X.render(); }
      };
      if (LUI) { var LA = LUI.actions(t); Object.keys(LA).forEach(function (k) { o[k] = LA[k]; }); }
      return o;
    }
    function onLabChange(el) { return LUI ? LUI.onChange(el) : false; }
    function onSubmit(e) {
      if (e.target.id === 'a-search') {
        e.preventDefault(); var q = document.getElementById('a-q').value.trim(); search.q = q; if (!q) return true;
        search.loading = true; search.results = null; X.render();
        sugg.focused = false; ++sugg.seq; clearTimeout(sugg.timer); clearTimeout(sugg.rtimer);
        MD.resolve(q).then(function (r) { search.loading = false; var ex = r.filter(function (x) { return x.exact; }); if (r.length === 1 || ex.length === 1) { var pick = r.length === 1 ? r[0] : ex[0]; search.results = null; open(pick.key, { symbol: pick.symbol }); } else { search.results = r; X.render(); } }, function (err) { search.loading = false; search.results = []; X.toast('Arama yapılamadı: ' + err.message); X.render(); });
        return true;
      }
      if (e.target.id === 'a-al-form') {
        e.preventDefault(); var A = cacheA[cur.key], v = MD.parseNumLoose(document.getElementById('a-al-p').value);
        if (!A) return true; if (v == null || !(v > 0)) { X.toast('Geçerli bir fiyat yaz.'); return true; }
        addAlert(A, v, 'Elle girilen seviye'); return true;
      }
      if (e.target.id === 'a-imp') {
        e.preventDefault();
        try {
          var name = document.getElementById('a-imp-n').value.trim(), kind = document.getElementById('a-imp-k').value, r = MD.parseOhlcText(document.getElementById('a-imp-t').value);
          if (r.bars.length < 30) throw new Error('En az 30 satır gerekli (' + r.bars.length + ' okundu)');
          var id = name.replace(/[^A-Za-z0-9]/g, '').slice(0, 20) || ('veri' + Date.now()), im = imports();
          im[id] = { name: name, kind: kind, bars: r.bars, closeOnly: r.closeOnly, at: new Date().toISOString(), skipped: r.skipped };
          try { localStorage.setItem(IMP_KEY, JSON.stringify(im)); } catch (e2) { throw new Error('Tarayıcı depolaması dolu'); }
          X.toast(r.bars.length + ' satır yüklendi' + (r.skipped ? ', ' + r.skipped + ' satır atlandı' : '') + '.');
          delete cacheA['imp:' + id]; open('imp:' + id);
        } catch (err) { X.toast('Yüklenemedi: ' + err.message); }
        return true;
      }
      return false;
    }
    function afterRender() {
      if (sugg.focused) { var qi = document.getElementById('a-q'); if (qi && document.activeElement !== qi) { try { qi.focus({ preventScroll: true }); var L0 = qi.value.length; qi.setSelectionRange(L0, L0); } catch (e) { /* */ } } if (qi) renderSugg(); else sugg.focused = false; }
      // Canlı yenileme: varlık sayfası açıkken 60 sn'de bir son fiyat (TradingView/Binance) yenilenir; sekme gizliyse beklenir
      clearTimeout(liveTimer);
      if (X.tab() !== 'analiz' || X.sub() !== 'varlik' || !cur.key || cur.loading) return;
      var A = cacheA[cur.key]; if (!A || !(A.series.tvSymbol || A.kind === 'crypto')) return;
      liveTimer = setTimeout(function () {
        if (cacheA[cur.key] !== A || X.tab() !== 'analiz') return;
        if (document.hidden) return afterRender();
        if (cur.view.tf !== '1d' && A.kind === 'crypto') { delete cacheI[cur.key + '|' + cur.view.tf]; }
        runAnalysis(cur.key).then(function () { if (X.tab() === 'analiz' && X.sub() === 'varlik' && !document.querySelector('.a-chart :focus') && !sugg.focused) X.render(); }, function () { afterRender(); });
      }, 60000);
    }
    var hubUI = null;
    function setHub(h) { hubUI = h; }
    function health() { try { var inp = healthInput(); return inp ? AN.health(inp) : null; } catch (e) { return null; } }
    document.addEventListener('change', function (e) { var el = e.target; if (el && el.dataset && el.dataset.asrv) { srvUi[el.dataset.asrv] = el.value; X.render(); } });
    return { lab: function () { return LUI; }, setToday: function (t) { TUIx = t; }, refreshLab: function (id) { return LUI && LUI.refreshOne ? LUI.refreshOne(id) : Promise.resolve(); }, halalOverride: halalOverride, twelveKey: twelveKey, setHub: setHub, health: health, render: render, homeCard: homeCard, actions: actions, onChange: onLabChange, onSubmit: onSubmit, afterRender: afterRender, startAlerts: startAlerts, checkAlerts: checkAlerts, keyOfAsset: keyOfAsset, halalFor: halalFor, open: open, _cache: cacheA, _sums: sums };
  };
})();
