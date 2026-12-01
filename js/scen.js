/* scen.js — v8.11.0: "Gelişmeler ve senaryolar" motoru. SAF (testli); tarayıcı ve Node aynı kod. Ağ yok, DOM yok.
 * Kullanıcı bir gelişme ekler (hazır tür + olasılık/ağırlık + vade). Etki sayıları YALNIZCA gerçek geçmiş veriden gelir:
 *  - refdata/stres.json: gerçek kriz pencereleri (2018 kur krizi, Kas-Ara 2021, 2022 ayı piyasası, Mart 2025, Covid) ve faktör getirileri (BIST 100, USD/TL, altın, S&P 500; Yahoo Finance kapanışları),
 *  - hub/analogs.json: TCMB/Fed faiz kararları ve Türkiye/küresel şok olaylarından sonra 20 işlem günü getirileri (medyan, min, maks, n).
 * TL değer kaybı: kur şoku seçilen büyüklükte (%10/20/30) alınır; BIST'in DOLAR bazındaki tepkisi analog pencerelerden ölçülür. Ölçülemeyen türler (enflasyon sürprizi, petrol)
 * yalnız YÖN çerçevesidir, sayı üretmez. Hiçbir şey olgu olarak önceden yüklenmez; olasılığı kullanıcı girer. Tahmin değildir, senaryo hesabıdır. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./perf.js'));
  else root.Scen = factory(root.Perf);
})(typeof self !== 'undefined' ? self : this, function (P) {
  'use strict';
  function num(x) { return typeof x === 'number' && isFinite(x); }
  function med(a) { a = a.filter(num).sort(function (x, y) { return x - y; }); if (!a.length) return null; var m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; }
  function mn(a) { a = a.filter(num); return a.length ? Math.min.apply(null, a) : null; }
  function mx(a) { a = a.filter(num); return a.length ? Math.max.apply(null, a) : null; }
  function r4(x) { return num(x) ? Math.round(x * 10000) / 10000 : null; }
  function foldTr(s) { return String(s || '').toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').replace(/\u0307/g, '').replace(/ş/g, 's').replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ö/g, 'o').replace(/ü/g, 'u'); }

  /* kind: 'win' = stres.json pencereleri, 'grp' = analogs grubu, 'qual' = yalnız yön çerçevesi, 'whatif' = varsayımsal şok (geçmiş veriye dayanmaz) */
  var PRESETS = {
    tl_deval: { id: 'tl_deval', label: 'TL devalüasyonu / sert değer kaybı', region: 'tr', kind: 'win', shocks: [10, 20, 30], windows: ['kur2018', 'kur2021', 'mart2025'], group: 'turkey_shock',
      what: 'USD/TL kısa sürede seçilen oranda yükselir.' },
    tcmb_hike: { id: 'tcmb_hike', label: 'TCMB faiz artışı', region: 'tr', kind: 'grp', group: 'cbrt_hike', what: 'Merkez Bankası politika faizini artırır.' },
    tcmb_cut: { id: 'tcmb_cut', label: 'TCMB faiz indirimi', region: 'tr', kind: 'grp', group: 'cbrt_cut', what: 'Merkez Bankası politika faizini indirir.' },
    infl_surprise: { id: 'infl_surprise', label: 'Enflasyon sürprizi (Türkiye, beklentiden yüksek)', region: 'tr', kind: 'qual', what: 'Aylık enflasyon beklentinin belirgin üstünde gelir.',
      tr: [['bist100', 'BIST 100', 'down', 'Faiz indirimi beklentisi zayıflar, iskonto oranı yükselir.'], ['tl_fund', 'TL katılım / para piyasası fonları', 'up', 'Yeni kâr payı oranları zamanla yükselir; fiyat riski düşüktür.'], ['gold_try', 'Gram altın (TL)', 'up', 'Reel getiri aşınınca altına talep artabilir.'], ['usdtry', 'USD/TL', 'up', 'TL\'nin reel değer kaybı baskısı artar.']],
      us: [['sp500', 'S&P 500', 'flat', 'Doğrudan etki yok.']] },
    fed_hike: { id: 'fed_hike', label: 'Fed faiz artışı', region: 'us', kind: 'grp', group: 'fed_hike', what: 'ABD Merkez Bankası politika faizini artırır.' },
    fed_cut: { id: 'fed_cut', label: 'Fed faiz indirimi', region: 'us', kind: 'grp', group: 'fed_cut', what: 'ABD Merkez Bankası politika faizini indirir.' },
    us_recession: { id: 'us_recession', label: 'ABD resesyonu / sert düşüş', region: 'us', kind: 'win', windows: ['covid2020', 'abd2022'], group: 'global_shock', factorsFromWindows: ['SPY', 'XAUUSD'],
      what: 'ABD hisseleri sert düşer (analog: Covid 2020 ve 2022 ayı piyasası).' },
    risk_off: { id: 'risk_off', label: 'Küresel risk-off (riskten kaçış)', region: 'world', kind: 'grp', group: 'global_shock', what: 'Küresel piyasalarda ani riskten kaçış.' },
    oil_spike: { id: 'oil_spike', label: 'Petrol fiyat şoku', region: 'world', kind: 'qual', what: 'Petrol fiyatı kısa sürede sert yükselir.',
      tr: [['bist100', 'BIST 100', 'down', 'Türkiye net enerji ithalatçısı: cari açık ve enflasyon baskısı artar.'], ['gold_try', 'Gram altın (TL)', 'up', 'Belirsizlikte altın ve kur yükselişi destek verir.'], ['usdtry', 'USD/TL', 'up', 'Cari açık baskısı kuru yukarı iter.'], ['tl_fund', 'TL katılım / para piyasası fonları', 'flat', 'Fiyat riski düşük.']],
      us: [['sp500', 'S&P 500', 'down', 'Maliyet baskısı ve faiz beklentisi hisseleri zayıflatabilir (enerji şirketleri hariç).']] },
    gold_strength: { id: 'gold_strength', label: 'Altın güçleniyor (varsayımsal %10)', region: 'world', kind: 'whatif', whatif: { XAUUSD: 0.10 }, what: 'Ons altın %10 yükselir (varsayım; geçmiş veriye dayanmaz).' },
    tr_political: { id: 'tr_political', label: 'Türkiye\'de siyasi / jeopolitik risk', region: 'tr', kind: 'grp', group: 'turkey_shock', what: 'Türkiye\'ye özgü ani siyasi/jeopolitik şok.' }
  };
  var ORDER = ['tl_deval', 'tcmb_hike', 'tcmb_cut', 'infl_surprise', 'fed_hike', 'fed_cut', 'us_recession', 'risk_off', 'oil_spike', 'gold_strength', 'tr_political'];
  var DIR_TR = { up: 'yukarı', down: 'aşağı', flat: 'sınırlı', mixed: 'karışık' };

  /* Serbest metin → hazır tür (anahtar kelime). Eşleşmezse null: kullanıcı türü kendisi seçer. */
  var KW = [['fed_hike', /\bfed\b.*(arti|yuksel|sikilas)|fomc.*arti/], ['fed_cut', /\bfed\b.*(indir|dus|gevsem)|fomc.*indir/], ['tl_deval', /devaluasyon|devalue|deval|kur sok|kur krizi|tl.*(deger kayb|sert dus)|dolar.*(firla|sert yuksel)|kurda sert/], ['tcmb_hike', /(tcmb|merkez bankasi|ppk|faiz).*(arti|yuksel|sikilas)|faiz artir/], ['tcmb_cut', /(tcmb|merkez bankasi|ppk|faiz).*(indir|dus|gevsem)|faiz indir/],
    ['infl_surprise', /enflasyon.*(surpriz|beklenti.*ustu|yuksek geldi|beklentinin)|tufe.*(surpriz|ustu)/],     ['us_recession', /resesyon|recession|abd.*(daral|durgun)/], ['risk_off', /risk.?off|riskten kac|kuresel.*(sok|panik|cokus)|piyasa.*(cokus|panik)/], ['oil_spike', /petrol|brent|akaryakit.*(sok|firla)|enerji.*sok/],
    ['gold_strength', /altin.*(guclen|yuksel|rekor|firla)|ons.*yuksel/], ['tr_political', /siyasi|secim|jeopolitik|darbe|yaptirim|gerginlik|savas/]];
  function mapText(text) {
    var f = foldTr(text); if (!f.trim()) return null;
    for (var i = 0; i < KW.length; i++) if (KW[i][1].test(f)) return KW[i][0];
    return null;
  }

  /* ---------- Faktörler (gerçek veriden) ---------- */
  function findWin(stres, id) { return stres && Array.isArray(stres.windows) ? stres.windows.filter(function (w) { return w.id === id; })[0] || null : null; }
  function grpD20(analogs, group, key) { var g = analogs && analogs.groups && analogs.groups[group], a = g && g.assets && g.assets[key]; return a && a.d20 && num(a.d20.median) ? a.d20 : null; }
  function grpInfo(analogs, group) {
    var ev = ((analogs && analogs.events) || []).filter(function (e) { return e.group === group; }).map(function (e) { return e.date; }).sort(), g = analogs && analogs.groups && analogs.groups[group];
    return { n: g ? g.n : ev.length, from: ev[0] || null, to: ev[ev.length - 1] || null };
  }
  function pctTxt(x) { return num(x) ? (Math.abs(x * 100).toFixed(1) === '0.0' ? '' : x > 0 ? '+' : '−') + '%' + Math.abs(x * 100).toFixed(1).replace('.', ',') : '—'; }
  /* sc: { preset, shock } → { ok, f: {XU100,USDTRY,XAUUSD,XAGUSD,SPY}, lo, hi (aynı anahtarlar; aralık), n, period, horizon, src: [...], notes: [...], qual, small } */
  function factorsFor(sc, data) {
    var p = PRESETS[sc && sc.preset]; if (!p) return { ok: false, reason: 'Bilinmeyen gelişme türü' };
    data = data || {}; var out = { ok: true, preset: p.id, label: p.label, kind: p.kind, f: { XU100: null, USDTRY: null, XAUUSD: null, XAGUSD: null, SPY: null }, lo: {}, hi: {}, src: [], notes: [], n: null, period: null, horizon: null, small: false };
    if (p.kind === 'qual') { out.qual = true; out.notes.push('Bu tür için güvenilir, ölçülebilir bir geçmiş analog verimiz yok; yalnız yön çerçevesi gösterilir, TL/USD tahmini üretilmez.'); return out; }
    if (p.kind === 'whatif') { out.f.USDTRY = 0; out.f.XU100 = 0; out.f.SPY = 0; Object.keys(p.whatif).forEach(function (k) { out.f[k] = p.whatif[k]; }); out.horizon = 'varsayımsal';
      out.notes.push('Varsayımsal şok: geçmiş veriye dayanmaz. Diğer faktörler (BIST, S&P 500, USD/TL) değişmedi varsayıldı; yalnız altın/gümüş eşlemeli varlıklar etkilenir.'); return out; }
    if (p.kind === 'win') {
      var ws = p.windows.map(function (id) { return findWin(data.stres, id); }).filter(Boolean);
      if (!ws.length) return { ok: false, reason: 'Kriz dönemi verisi (stres.json) alınamadı', preset: p.id, label: p.label };
      var per = ws.map(function (w) { return w.from + ' → ' + w.to; });
      if (p.id === 'tl_deval') {
        var s = (sc.shock || 20) / 100; if ([10, 20, 30].indexOf(sc.shock || 20) < 0) return { ok: false, reason: 'Kur şoku %10, %20 veya %30 olmalı', preset: p.id, label: p.label };
        var ux = ws.map(function (w) { return num(w.f.XU100) && num(w.f.USDTRY) ? (1 + w.f.XU100) / (1 + w.f.USDTRY) - 1 : null; }), uxm = med(ux), uxl = mn(ux), uxh = mx(ux);
        out.f.USDTRY = s; out.lo.USDTRY = s; out.hi.USDTRY = s;
        if (uxm != null) { out.f.XU100 = (1 + s) * (1 + uxm) - 1; out.lo.XU100 = (1 + s) * (1 + uxl) - 1; out.hi.XU100 = (1 + s) * (1 + uxh) - 1; }
        out.f.XAUUSD = med(ws.map(function (w) { return w.f.XAUUSD; })); out.lo.XAUUSD = mn(ws.map(function (w) { return w.f.XAUUSD; })); out.hi.XAUUSD = mx(ws.map(function (w) { return w.f.XAUUSD; }));
        out.f.SPY = med(ws.map(function (w) { return w.f.SPY; })); out.lo.SPY = mn(ws.map(function (w) { return w.f.SPY; })); out.hi.SPY = mx(ws.map(function (w) { return w.f.SPY; }));
        out.n = ws.length; out.small = true; out.period = per.join(' · '); out.horizon = '2–7 hafta (analog pencereler)';
        out.src.push('refdata/stres.json — ' + ws.map(function (w) { return w.label; }).join(', ') + ' (' + (data.stres && data.stres.source ? data.stres.source : 'Yahoo Finance günlük kapanışlar') + ')');
        out.notes.push('Kur şoku büyüklüğü SENİN girdin (%' + (s * 100) + '). BIST 100\'ün DOLAR bazındaki tepkisi bu ' + ws.length + ' dönemde ' + pctTxt(uxl) + ' ile ' + pctTxt(uxh) + ' arasında (medyan ' + pctTxt(uxm) + ') ölçüldü; TL karşılığı bu oranın kur şokuyla birleştirilmesiyle bulunur. Örnek sayısı çok az, sonuç aralığı geniş.');
        return out;
      }
      // us_recession: S&P 500 ve altın pencerelerden; BIST ve USD/TL küresel şok olaylarından
      ['SPY', 'XAUUSD'].forEach(function (k) { var v = ws.map(function (w) { return w.f[k]; }); out.f[k] = med(v); out.lo[k] = mn(v); out.hi[k] = mx(v); });
      var gx = grpD20(data.analogs, p.group, 'XU100'), gu = grpD20(data.analogs, p.group, 'USDTRY');
      if (gx) { out.f.XU100 = gx.median; out.lo.XU100 = gx.min; out.hi.XU100 = gx.max; } if (gu) { out.f.USDTRY = gu.median; out.lo.USDTRY = gu.min; out.hi.USDTRY = gu.max; }
      var gi = grpInfo(data.analogs, p.group); out.n = ws.length; out.small = true; out.period = per.join(' · ');
      out.horizon = 'S&P/altın: dönem boyunca; BIST/USDTRY: olaydan sonra 20 işlem günü';
      out.src.push('refdata/stres.json — ' + ws.map(function (w) { return w.label; }).join(', '));
      if (gx) out.src.push('hub/analogs.json — küresel şok olayları (n=' + gi.n + ', ' + gi.from + ' … ' + gi.to + '), D+20 medyan');
      out.notes.push('S&P 500 ve altın ' + ws.length + ' gerçek dönemden (medyan), BIST ve USD/TL küresel şok olaylarından alındı. Örnek sayısı çok az.');
      return out;
    }
    // grp
    var k2 = { XU100: 'XU100', USDTRY: 'USDTRY', XAUUSD: 'XAUUSD', SPY: 'SPX' }, any = false;
    Object.keys(k2).forEach(function (k) { var d = grpD20(data.analogs, p.group, k2[k]); if (d) { any = true; out.f[k] = d.median; out.lo[k] = d.min; out.hi[k] = d.max; } });
    if (!any) return { ok: false, reason: 'Benzer olay verisi (hub/analogs.json) alınamadı', preset: p.id, label: p.label };
    var gt = grpD20(data.analogs, p.group, 'XAUTRY'); if (gt) out.gt = { r: gt.median, lo: gt.min, hi: gt.max };
    var inf = grpInfo(data.analogs, p.group); out.n = inf.n; out.small = inf.n <= 5; out.period = inf.from + ' … ' + inf.to; out.horizon = 'olay gününden sonra 20 işlem günü (≈1 ay)';
    out.src.push('hub/analogs.json — ' + p.label + ' olayları, n=' + inf.n + ' (' + (data.analogs && data.analogs.generatedAt ? 'üretim ' + String(data.analogs.generatedAt).slice(0, 10) : 'tarih yok') + '; Yahoo Finance günlük kapanışlar)');
    out.notes.push('Değerler olaylardan sonraki 20 işlem günü getirilerinin MEDYANIdır; aralık = en kötü ve en iyi olay.' + (out.small ? ' Örnek sayısı az (≤5): yorum yapma.' : ''));
    return out;
  }

  /* ---------- TR / ABD etki tablosu ---------- */
  function goldTL(f) { return num(f.XAUUSD) && num(f.USDTRY) ? (1 + f.XAUUSD) * (1 + f.USDTRY) - 1 : null; }
  function usdPart(x, f) { return num(x) && num(f.USDTRY) ? (1 + x) * (1 + f.USDTRY) - 1 : null; }
  /* betas: { katilim (XKTUM/XU100), etf (SPUS/HLAL → SPY) } ölçülmüşse sayı; yoksa 1 ve not */
  function impactTable(fac, betas) {
    betas = betas || {}; var f = fac.f, lo = fac.lo || {}, hi = fac.hi || {}, p = PRESETS[fac.preset], tr = [], us = [];
    if (fac.qual) {
      (p.tr || []).forEach(function (r) { tr.push({ id: r[0], label: r[1], dir: r[2], text: r[3], qual: true }); }); (p.us || []).forEach(function (r) { us.push({ id: r[0], label: r[1], dir: r[2], text: r[3], qual: true }); });
      return { tr: tr, us: us };
    }
    function row(id, label, r, l, h, note) { return { id: id, label: label, r: r4(r), lo: r4(l), hi: r4(h), note: note || null }; }
    var kb = num(betas.katilim) ? betas.katilim : 1, eb = num(betas.etf) ? betas.etf : 1;
    if (num(f.XU100)) {
      tr.push(row('bist100', 'BIST 100 (TL)', f.XU100, lo.XU100, hi.XU100, null));
      tr.push(row('katilim', 'Katılım endeksi (TL)', kb * f.XU100, num(lo.XU100) ? kb * lo.XU100 : null, num(hi.XU100) ? kb * hi.XU100 : null, num(betas.katilim) ? 'BIST 100\'e göre ölçülen beta ' + betas.katilim.toFixed(2).replace('.', ',') : 'beta ölçülmedi, 1 varsayıldı'));
    }
    if (fac.gt) tr.push(row('gold_try', 'Altın (TL, ons × USD/TL)', fac.gt.r, fac.gt.lo, fac.gt.hi, 'olay çalışmasında doğrudan TL altın serisi'));
    else if (num(goldTL(f))) tr.push(row('gold_try', 'Gram altın (TL)', goldTL(f), fac.preset === 'tl_deval' ? usdPart(lo.XAUUSD, f) : null, fac.preset === 'tl_deval' ? usdPart(hi.XAUUSD, f) : null, 'ons × USD/TL'));
    if (num(f.USDTRY)) tr.push(row('usdtry', 'USD/TL', f.USDTRY, lo.USDTRY, hi.USDTRY, null));
    if (num(f.USDTRY)) tr.push({ id: 'tl_fund', label: 'TL katılım / para piyasası fonları', r: 0, lo: 0, hi: 0, note: 'fiyat riski düşük; DOLAR karşılığı ' + pctTxt(1 / (1 + f.USDTRY) - 1) });
    if (fac.preset === 'tl_deval') tr.push({ id: 'exp_imp', label: 'İhracatçı ve ithalatçı hisseler', dir: 'mixed', qual: true, text: 'Genel iktisat çerçevesi (ölçülmedi): döviz geliri olan ihracatçılar görece korunur; döviz borcu/girdisi olan ithalatçılar baskılanır. Kendi hissenin kura duyarlılığı için Varlık analizine bak.' });
    if (num(f.SPY)) {
      us.push(row('sp500', 'S&P 500 (USD)', f.SPY, lo.SPY, hi.SPY, null));
      var eu = eb * f.SPY; us.push(row('etf_usd', 'Helal ABD ETF — SPUS/HLAL (USD)', eu, num(lo.SPY) ? eb * lo.SPY : null, num(hi.SPY) ? eb * hi.SPY : null, num(betas.etf) ? 'S&P 500\'e göre ölçülen beta ' + betas.etf.toFixed(2).replace('.', ',') : 'beta ölçülmedi, 1 varsayıldı'));
      if (num(f.USDTRY)) us.push(row('etf_try', 'Helal ABD ETF (TL karşılığı)', usdPart(eu, f), usdPart(num(lo.SPY) ? eb * lo.SPY : null, f), usdPart(num(hi.SPY) ? eb * hi.SPY : null, f), 'USD getirisi × USD/TL'));
      us.push({ id: 'nasdaq', label: 'Nasdaq', dir: 'mixed', qual: true, text: 'Nasdaq verisi kaynaklarımızda yok; S&P 500 ile aynı yönde ama genellikle daha oynak hareket eder (ölçülmedi).' });
    }
    if (num(f.XAUUSD)) us.push(row('gold_usd', 'Altın ons (USD)', f.XAUUSD, lo.XAUUSD, hi.XAUUSD, null));
    return { tr: tr, us: us };
  }

  /* ---------- Varlık eşlemesi ve portföy etkisi ---------- */
  /* a: { key, cls ('bist'|'fund'|'gold'|'fx'|'etf'|'usstock'|'cash'|'other'), cur, tier, name, fundType, beta, ccy } → perf.js stres eşlemesi */
  function mapOf(a) {
    var c = a.cls, name = (a.name || '') + ' ' + (a.fundType || ''), b = num(a.beta) ? Math.max(0, Math.min(2.5, a.beta)) : null, meas = b != null;
    if (c === 'cash') return a.ccy === 'USD' || a.ccy === 'EUR' ? { type: 'usd', beta: 1, why: (a.ccy === 'EUR' ? 'EUR ≈ USD/TL (yaklaşık)' : 'USD/TL') } : { type: 'cash', beta: 0, why: 'TL nakit: nominal değişmez (dolar karşılığı kur şokuyla düşer)' };
    if (c === 'gold') return { type: /XAG/.test(a.key || '') ? 'silver' : 'gold', beta: 1, why: 'ons fiyatı × USD/TL' };
    if (c === 'fx') return { type: 'usd', beta: 1, why: 'USD/TL' };
    if (c === 'etf' || c === 'usstock') return { type: 'spy', beta: meas ? b : 1, why: 'S&P 500 betası ' + (meas ? b.toFixed(2).replace('.', ',') : '1 (ölçülmedi, varsayım)') + ' × USD/TL' };
    if (c === 'fund' && /altin|gold|kıymetli maden|kiymetli maden/i.test(foldTr(name))) return { type: 'gold', beta: 1, why: 'altın fonu → gram altın' };
    if (c === 'bist' || c === 'fund') return { type: 'xu100', beta: meas ? b : (c === 'fund' && a.tier === 'safe' ? 0 : 1), why: 'BIST 100 betası ' + (meas ? b.toFixed(2).replace('.', ',') : (c === 'fund' && a.tier === 'safe' ? '0 (düşük riskli fon, varsayım)' : '1 (ölçülmedi, varsayım)')), assumed: !meas };
    return { type: 'none', why: 'bu varlık türü için senaryo verisi yok' };
  }
  /* items: [{ w (TL değer), map, name }] → { r (ağırlıklı TL getiri), usd, coverage, missing, per, amountTL } */
  function portfolioImpact(items, fac) {
    if (!fac || !fac.ok || fac.qual) return { r: null, usd: null, coverage: 0, missing: (items || []).map(function (i) { return i.name; }), per: [], amountTL: null, na: true };
    var s = P.stress(items, fac.f), total = items.reduce(function (t, x) { return t + x.w; }, 0), cov = s.coverage;
    return { r: s.r, usd: s.usd, coverage: cov, missing: s.missing, per: s.per, amountTL: s.r == null ? null : s.r * total * cov, total: total, na: s.r == null };
  }
  function tiltFor(active, map, data) { // aktif senaryoların olasılık ağırlıklı beklenen TL etkisi (tek varlık)
    var parts = [], exp = 0, any = false;
    (active || []).forEach(function (sc) {
      if (sc.active === false || !(sc.prob > 0)) return; var fac = sc._fac || factorsFor(sc, data); if (!fac.ok || fac.qual) return;
      var r = P.shockOf(map, fac.f); if (!num(r)) return; parts.push({ id: sc.id, preset: sc.preset, label: labelOf(sc), prob: sc.prob, r: r }); exp += sc.prob * r; any = true;
    });
    return any ? { exp: exp, parts: parts } : null;
  }
  function labelOf(sc) { var p = PRESETS[sc.preset]; return p ? p.label + (sc.preset === 'tl_deval' && sc.shock ? ' (%' + sc.shock + ')' : '') : String(sc.preset); }
  function expectedPortfolio(items, active, data) { // Σ olasılık × senaryo etkisi (basit toplam: senaryolar birbirini dışlamaz varsayımı yok; üst üste binme netleştirilmez)
    var tot = 0, rows = [], any = false, total = items.reduce(function (t, x) { return t + x.w; }, 0);
    (active || []).forEach(function (sc) {
      if (sc.active === false || !(sc.prob > 0)) return; var fac = factorsFor(sc, data), imp = portfolioImpact(items, fac);
      rows.push({ sc: sc, fac: fac, imp: imp, weighted: imp.r != null ? sc.prob * imp.r : null }); if (imp.r != null) { tot += sc.prob * imp.r; any = true; }
    });
    return { exp: any ? tot : null, expTL: any ? tot * total : null, rows: rows, total: total };
  }

  /* "Neler yapılabilir": senaryodaki en güçlü korunma araçları; portföyün %10'u o araca kayarsa etki (aynı motor, senaryo bazlı) */
  function hedges(items, fac, total) {
    if (!fac || !fac.ok || fac.qual || !(total > 0)) return [];
    var imp = portfolioImpact(items, fac); if (imp.r == null) return [];
    var opts = [{ id: 'gold', label: 'Gram altın / altın katılım fonu', map: { type: 'gold', beta: 1 }, how: 'Altın, kur şokunda ons × USD/TL ile TL değer kazanır.' },
      { id: 'usd_etf', label: 'USD bazlı helal ETF (SPUS, HLAL…)', map: { type: 'spy', beta: 1 }, how: 'Gelir dolar bazlıdır; kur yükselince TL karşılığı artar, ama S&P 500 düşüşüne açıktır.' },
      { id: 'usd_cash', label: 'Dolar nakit (spot)', map: { type: 'usd', beta: 1 }, how: 'Doğrudan USD/TL hareketini izler; getiri yoktur, faiz de yoktur (helal).' },
      { id: 'tl_cash', label: 'TL nakit / kira sertifikası fonu', map: { type: 'cash', beta: 0 }, how: 'Nominal değişmez; dolar karşılığı kur kadar erir. Fırsat için kuru (dry powder) saklar.' }];
    return opts.map(function (o) { var r = P.shockOf(o.map, fac.f); return r == null ? null : { id: o.id, label: o.label, how: o.how, r: r, delta: 0.1 * (r - imp.r), deltaTL: 0.1 * (r - imp.r) * total }; })
      .filter(function (x) { return x && x.delta > 0.0005; }).sort(function (a, b) { return b.delta - a.delta; });
  }

  /* ---------- Ölçülen beta (iki günlük kapanış serisi) ---------- */
  function retsAligned(a, b) {
    var m = {}; (b || []).forEach(function (x) { m[x.d] = x.c; }); var ra = [], rb = [], pa = null, pb = null;
    (a || []).forEach(function (x) { var y = m[x.d]; if (!num(y) || !num(x.c)) return; if (pa != null && pa > 0 && pb > 0) { ra.push(x.c / pa - 1); rb.push(y / pb - 1); } pa = x.c; pb = y; });
    return { a: ra.slice(-756), b: rb.slice(-756) };
  }
  function betaOf(assetBars, benchBars) { var x = retsAligned(assetBars, benchBars); var b = P.beta(x.a, x.b); return num(b) ? b : null; }

  /* ---------- Kayıt (state.scenarios) doğrulama ---------- */
  function clean(list) {
    var seen = {};
    return (Array.isArray(list) ? list : []).filter(function (s) { return s && typeof s.id === 'string' && s.id.length <= 64 && !seen[s.id] && PRESETS[s.preset] && (seen[s.id] = true); }).slice(0, 20).map(function (s) {
      var p = PRESETS[s.preset], shock = p.id === 'tl_deval' ? ([10, 20, 30].indexOf(s.shock) >= 0 ? s.shock : 20) : null;
      return { id: s.id, preset: s.preset, shock: shock, prob: num(s.prob) ? Math.max(0, Math.min(1, Math.round(s.prob * 100) / 100)) : 0, horizonM: Number.isInteger(s.horizonM) && s.horizonM >= 1 && s.horizonM <= 60 ? s.horizonM : 3,
        note: typeof s.note === 'string' ? s.note.slice(0, 300) : '', active: s.active !== false, addedAt: typeof s.addedAt === 'string' ? s.addedAt.slice(0, 10) : null };
    });
  }
  return { PRESETS: PRESETS, ORDER: ORDER, DIR_TR: DIR_TR, mapText: mapText, factorsFor: factorsFor, impactTable: impactTable, mapOf: mapOf, portfolioImpact: portfolioImpact, tiltFor: tiltFor, expectedPortfolio: expectedPortfolio,
    hedges: hedges, betaOf: betaOf, retsAligned: retsAligned, clean: clean, labelOf: labelOf, pctTxt: pctTxt, med: med };
});
