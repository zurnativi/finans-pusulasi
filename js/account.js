/* account.js — v8.12.0: Kullanıcı hesabı (Supabase) için SAF mantık (ağ yok, testli):
 * yatırımcı profili anketi ve puanlama, profilden portföy oluşturucu filtreleri, bulut eşitleme kararları
 * (ilk girişte yükle / al / seç), iyimser kilitli (sürüm numaralı) eşitleme turu, sırların ayıklanması ve hata sınıflandırma.
 * Arayüz ve Supabase bağlantısı account-ui.js'te. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Account = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var CONFIG = {
    url: 'https://plsvveyupjfqmofippsz.supabase.co',
    key: 'sb_publishable_ea5Is7Qq-b_EVxWYccW5Zw_1kFQ-R_i', // herkese açık istemci anahtarı (publishable); yetki RLS ile sınırlı
    siteUrl: 'https://zurnativi.github.io/finans-pusulasi/',
    stateTable: 'user_state', profileTable: 'profiles'
  };

  /* ---------- Yatırımcı profili anketi ---------- */
  // v: puan (0–3), w: ağırlık (toplam 100). Puansız sorular (helal, döviz, tutar) yalnızca kısıt/ayar üretir.
  var QUESTIONS = [
    { id: 'goal', w: 10, q: 'Yatırımdaki ana amacın ne?', opts: [['koruma', 'Birikimimi enflasyona karşı korumak', 0], ['gelir', 'Düzenli ek gelir / kâr payı', 1], ['denge', 'Dengeli büyüme', 2], ['buyume', 'Uzun vadede servetimi büyütmek', 3]] },
    { id: 'horizon', w: 15, q: 'Bu paraya ne zaman ihtiyacın olacak (yatırım süresi)?', opts: [['lt1', '1 yıldan kısa', 0], ['1-3', '1–3 yıl', 1], ['3-7', '3–7 yıl', 2], ['7+', '7 yıldan uzun', 3]] },
    { id: 'drop', w: 20, q: '100.000 TL\'lik portföyün 3 ayda 80.000 TL\'ye düştü (−%20). Ne yaparsın?', opts: [['satarim', 'Hepsini satarım, daha fazla kaybetmek istemem', 0], ['azaltirim', 'Bir kısmını satarım', 1], ['beklerim', 'Beklerim, toparlanmasını izlerim', 2], ['eklerim', 'Fırsat bilir, ek alım yaparım', 3]] },
    { id: 'maxLoss', w: 15, q: 'Bir yıl içinde en fazla ne kadarlık geçici değer kaybına dayanabilirsin?', opts: [['5', '%5 (100.000 TL → 95.000 TL)', 0], ['10', '%10 (→ 90.000 TL)', 1], ['20', '%20 (→ 80.000 TL)', 2], ['30', '%30 ve üstü (→ 70.000 TL)', 3]] },
    { id: 'exp', w: 10, q: 'Yatırım deneyimin nedir?', opts: [['yok', 'Hiç yatırım yapmadım', 0], ['temel', 'Altın, döviz, katılım hesabı veya fon', 1], ['hisse', 'Birkaç yıldır hisse senedi', 2], ['ileri', '5 yıldan uzun, düzenli ve aktif', 3]] },
    { id: 'income', w: 10, q: 'Gelirin ne kadar düzenli?', opts: [['yok', 'Şu an düzenli gelirim yok', 0], ['degisken', 'Değişken (serbest çalışma, prim vb.)', 1], ['duzenli', 'Düzenli maaş', 2], ['guclu', 'Düzenli maaş + ek gelir', 3]] },
    { id: 'emergency', w: 10, q: 'Acil durum fonun var mı (yatırımdan ayrı, kolay ulaşılan para)?', opts: [['yok', 'Yok', 0], ['1-2', '1–2 aylık giderim kadar', 1], ['3-5', '3–5 aylık', 2], ['6+', '6 aylık veya daha fazla', 3]] },
    { id: 'liquidity', w: 10, q: 'Bu paranın bir kısmını önümüzdeki 1 yıl içinde çekmen gerekebilir mi?', opts: [['cogu', 'Evet, büyük kısmını', 0], ['bir-kismi', 'Bir kısmını gerekebilir', 1], ['hayir', 'Hayır, dokunmayacağım', 3]] },
    { id: 'halal', w: 0, q: 'Yalnızca helal (faizsiz, katılım esaslı) yatırım araçları mı önerilsin?', def: 'evet', opts: [['evet', 'Evet, yalnızca helal araçlar (önerilen)', null], ['hayir', 'Fark etmez — yine de faizli araçlar önerilmez', null]] },
    { id: 'fx', w: 0, q: 'Dolar bazlı varlıklara (ABD hisse/ETF, döviz) ne kadar yer verelim?', def: 'biraz', opts: [['tl', 'Hiç — yalnız TL araçlar', null], ['biraz', 'Biraz — en fazla %30, TL ağırlıklı', null], ['cok', 'Önemli bir kısmı — TL ve ABD birlikte', null]] }
  ];
  var QI = {}; QUESTIONS.forEach(function (q) { QI[q.id] = q; });
  var PROFILE_LABEL = { muhafazakar: 'Muhafazakâr', dengeli: 'Dengeli', agresif: 'Agresif' };
  var ORDER = ['muhafazakar', 'dengeli', 'agresif'];

  function defaults() { var a = {}; QUESTIONS.forEach(function (q) { if (q.def) a[q.id] = q.def; }); return a; }
  function optOf(qid, v) { var q = QI[qid]; if (!q) return null; for (var i = 0; i < q.opts.length; i++) if (q.opts[i][0] === v) return q.opts[i]; return null; }
  /* Cevapları temizle: bilinmeyen anahtar/değer atılır; tutar kuruş (tam sayı) olarak tutulur. */
  function cleanAnswers(a) {
    a = a && typeof a === 'object' ? a : {}; var o = {};
    QUESTIONS.forEach(function (q) { if (optOf(q.id, a[q.id])) o[q.id] = a[q.id]; else if (q.def) o[q.id] = q.def; });
    if (typeof a.amountK === 'number' && isFinite(a.amountK) && a.amountK >= 100000 && a.amountK <= 1e13) o.amountK = Math.round(a.amountK);
    return o;
  }
  function missing(a) { a = a || {}; return QUESTIONS.filter(function (q) { return q.w > 0 && !optOf(q.id, a[q.id]); }).map(function (q) { return q.id; }); }

  /* Puanlama: ağırlıklı puan 0–100 → profil; güvenlik sınırları (kısa vade, nakit ihtiyacı, acil fon yokluğu, panik satış, deneyimsizlik) profili aşağı çeker. */
  function score(aIn) {
    var a = cleanAnswers(aIn), miss = missing(a);
    if (miss.length) return { ok: false, missing: miss };
    var sum = 0, parts = [];
    QUESTIONS.forEach(function (q) { if (!q.w) return; var o = optOf(q.id, a[q.id]); var p = q.w * o[2] / 3; sum += p; parts.push({ id: q.id, w: q.w, v: o[2], pts: Math.round(p * 10) / 10 }); });
    var risk = Math.round(sum), raw = risk < 45 ? 'muhafazakar' : risk < 75 ? 'dengeli' : 'agresif', cap = 'agresif', caps = [];
    function capTo(p, why) { if (ORDER.indexOf(p) < ORDER.indexOf(cap)) cap = p; caps.push({ to: p, why: why }); }
    if (a.horizon === 'lt1') capTo('muhafazakar', 'Paraya 1 yıl içinde ihtiyacın olabilir: kısa vadede hisse ağırlıklı portföy düşüşten toparlanamayabilir.');
    if (a.liquidity === 'cogu') capTo('muhafazakar', 'Paranın büyük kısmını 1 yıl içinde çekebilirsin: likit ve düşük oynaklıklı araçlar öne alınır.');
    if (a.drop === 'satarim') capTo('muhafazakar', '%20 düşüşte hepsini satacağını söyledin: sert dalgalanan portföy seni en dipte sattırabilir.');
    if (a.emergency === 'yok') capTo('dengeli', 'Acil durum fonun yok: önce 3–6 aylık gider kadar acil fon önerilir; o zamana kadar en fazla Dengeli.');
    if (a.exp === 'yok') capTo('dengeli', 'Yatırım deneyimin yok: başlangıçta en fazla Dengeli profil önerilir.');
    if (a.horizon === '1-3' && raw === 'agresif') capTo('dengeli', '1–3 yıllık süre agresif portföy için kısa: en fazla Dengeli.');
    var prof = ORDER.indexOf(raw) > ORDER.indexOf(cap) ? cap : raw;
    var top = parts.slice().sort(function (x, y) { return (y.v / 3 * y.w) - (x.v / 3 * x.w); });
    var explain = [];
    explain.push('Risk puanın 100 üzerinden ' + risk + ' → ' + PROFILE_LABEL[raw] + (prof !== raw ? '; güvenlik sınırı nedeniyle ' + PROFILE_LABEL[prof] + ' önerildi' : '') + '.');
    caps.filter(function (c) { return ORDER.indexOf(c.to) < ORDER.indexOf(raw); }).forEach(function (c) { explain.push(c.why); });
    var hi = top.filter(function (p) { return p.v >= 2; }).slice(0, 2).map(function (p) { return label(p.id); }), lo = top.filter(function (p) { return p.v <= 1; }).slice(-2).map(function (p) { return label(p.id); });
    if (hi.length) explain.push('Risk kapasiteni artıranlar: ' + hi.join(', ') + '.');
    if (lo.length) explain.push('Temkinli olmayı gerektirenler: ' + lo.join(', ') + '.');
    explain.push(a.halal === 'evet' ? 'Yalnızca helal (faizsiz, katılım esaslı) araçlar önerilir.' : 'Helal filtresi kapalı olsa da faizli araçlar önerilmez; her varlığın helal durumu ayrıca yazılır.');
    explain.push({ tl: 'Dolar bazlı varlık girmez; yalnız TL araçlar (BIST, katılım fonu, gram altın).', biraz: 'TL ağırlıklı; dolar bazlı helal ETF en fazla %30.', cok: 'TL ve ABD (helal hisse/ETF) birlikte.' }[a.fx]);
    var mix = { muhafazakar: 'Ağırlık güvenli ve orta risk araçlarda (katılım para piyasası fonları, altın); hisse payı düşük.', dengeli: 'Güvenli, orta ve riskli araçlar dengeli; hisse ve fonlar birlikte.', agresif: 'Büyüme odaklı: hisse ve dolar bazlı helal ETF payı yüksek, düşüşler derin olabilir.' }[prof];
    return { ok: true, answers: a, riskScore: risk, raw: raw, profile: prof, label: PROFILE_LABEL[prof], capped: prof !== raw, caps: caps, parts: parts, explain: explain, mix: mix };
  }
  function label(id) { return { goal: 'amaç', horizon: 'yatırım süresi', drop: 'düşüşe tepki', maxLoss: 'kayıp toleransı', exp: 'deneyim', income: 'gelir düzeni', emergency: 'acil fon', liquidity: 'nakit ihtiyacı' }[id] || id; }

  /* Profil → portföy oluşturucu filtreleri (lab.js). 3 model: profilin kendisi, bir kademe temkinli (muhafazakârda: fon + altın ağırlıklı), döviz karışımı farklı olan. */
  function applyPrefs(L, f, a, fxMode) {
    f.halal = a.halal !== 'hayir';
    var m = fxMode || a.fx;
    if (m === 'tl') { f.tlOnly = true; f.usdEtf = false; f.fx = false; f.classes.us = false; }
    else if (m === 'biraz') { f.tlOnly = true; f.usdEtf = true; f.classes.us = false; }
    else { f.tlOnly = false; f.usdEtf = true; }
    if (a.liquidity === 'cogu') f.liquidity = 'high';
    if (a.horizon === 'lt1') f.horizon = 'short'; else if (a.horizon === '7+' && f.risk !== 'low') f.horizon = 'long';
    f.classes.crypto = false;
    return L.cleanFilters(f);
  }
  function variants(res, L) {
    if (!res || !res.ok || !L) return [];
    var a = res.answers, p = res.profile, out = [];
    function base(name) { return L.applyProfile(L.defaultFilters(), name); }
    out.push({ id: 'ana', title: PROFILE_LABEL[p] + ' (profiline göre)', why: 'Anketine göre önerilen ana model. ' + res.mix, f: applyPrefs(L, base(p), a) });
    if (p === 'muhafazakar') {
      var g = base('muhafazakar'); g.classes.bist = false; g.classes.us = false;
      out.push({ id: 'temkinli', title: 'Fon ve altın ağırlıklı (hisse yok)', why: 'Hisse senedi içermez: katılım fonları, altın ve nakit. Dalgalanması en düşük model.', f: applyPrefs(L, g, a) });
    } else {
      var lower = ORDER[ORDER.indexOf(p) - 1];
      out.push({ id: 'temkinli', title: PROFILE_LABEL[lower] + ' (bir kademe temkinli)', why: 'Aynı tercihlerle daha düşük riskli model: düşüşler daha sığ, beklenen getiri daha düşük.', f: applyPrefs(L, base(lower), a) });
    }
    var alt = a.fx === 'tl' ? 'biraz' : 'tl';
    out.push({ id: 'doviz', title: PROFILE_LABEL[p] + (alt === 'tl' ? ' · yalnız TL araçlar' : ' · döviz korumalı (en fazla %30 USD)'), why: alt === 'tl' ? 'Dolar bazlı varlık içermez; kur riskini almak istemezsen.' : 'TL ağırlıklı ama en fazla %30 dolar bazlı helal ETF ile kur riskine karşı koruma.', f: applyPrefs(L, base(p), a, alt) });
    return out;
  }

  /* ---------- Bulut verisi: ne gider, ne cihazda kalır ---------- */
  // Cihaza özel ve gizli olabilecek alanlar buluta gitmez (bildirim ayarlarında ntfy konusu olabilir).
  var LOCAL_ONLY = ['notifSettings', 'notifLog'];
  var SECRET_RE = /(token|secret|password|parola|passphrase|apikey|api_key|privatekey|pin)$/i;
  function scrub(v, depth) {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(function (x) { return scrub(x, depth + 1); });
    var o = {}; Object.keys(v).forEach(function (k) { if (SECRET_RE.test(k)) return; o[k] = depth > 6 ? v[k] : scrub(v[k], depth + 1); });
    return o;
  }
  function cloudPayload(state) {
    if (!state) return null;
    var s = scrub(JSON.parse(JSON.stringify(state)), 0);
    LOCAL_ONLY.forEach(function (k) { delete s[k]; });
    if (s.settings) delete s.settings.view;
    return s;
  }
  /* Ayıklanan (sır adlı) alanları bu cihazdaki hâlden aynı yola geri koy: bulutta hiç olmadıkları için bu cihazda kaybolmazlar */
  function reattach(dst, src, depth) {
    if (!dst || !src || typeof dst !== 'object' || typeof src !== 'object' || depth > 7) return dst;
    if (Array.isArray(src) && Array.isArray(dst)) {
      var by = {}; dst.forEach(function (x) { if (x && x.id != null) by[x.id] = x; });
      src.forEach(function (x) { if (x && x.id != null && by[x.id]) reattach(by[x.id], x, depth + 1); });
      return dst;
    }
    Object.keys(src).forEach(function (k) {
      if (SECRET_RE.test(k)) { if (!(k in dst)) dst[k] = JSON.parse(JSON.stringify(src[k])); }
      else if (src[k] && typeof src[k] === 'object' && dst[k] && typeof dst[k] === 'object') reattach(dst[k], src[k], depth + 1);
    });
    return dst;
  }
  /* Buluttan gelen hâle bu cihazın yerel alanlarını (cihaza özel alanlar, görünüm, ayıklanan sır adlı alanlar) geri koy */
  function withLocal(remote, local) {
    var s = JSON.parse(JSON.stringify(remote)); if (local) reattach(s, local, 0);
    LOCAL_ONLY.forEach(function (k) { if (local && local[k] !== undefined) s[k] = JSON.parse(JSON.stringify(local[k])); else delete s[k]; });
    if (local && !local.isExample && !local.nwExample && !s.nwExample && Array.isArray(local.nwHistory) && local.nwHistory.length) s.nwHistory = unionNw(local.nwHistory, s.nwHistory); // v8.15.1: bu cihazdaki günlük kayıtlar buluttakilerle birleşir, kaybolmaz
    var view = local && local.settings && local.settings.view; if (s.settings) s.settings.view = view || s.settings.view || 'simple';
    return s;
  }
  function stable(v) {
    if (v === undefined) return 'null';
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    return '{' + Object.keys(v).filter(function (k) { return v[k] !== undefined; }).sort().map(function (k) { return JSON.stringify(k) + ':' + stable(v[k]); }).join(',') + '}';
  }
  function hash(str) { var h = 0x811c9dc5, h2 = 0x01000193; for (var i = 0; i < str.length; i++) { var c = str.charCodeAt(i); h ^= c; h = Math.imul(h, 16777619) >>> 0; h2 = Math.imul(h2 ^ c, 2246822519) >>> 0; } return ('00000000' + h.toString(16)).slice(-8) + ('00000000' + h2.toString(16)).slice(-8) + ':' + str.length; }
  /* v8.15.1: net varlık geçmişi hash'e YALNIZ GÜN LİSTESİYLE girer: yeni bir gün kaydedilince buluta gider (çıkışta/yeni cihazda kaybolmaz), gün içi değer oynamaları ise her seferinde eşitleme tetiklemez. */
  function nwKey(state) { return state && Array.isArray(state.nwHistory) && !state.nwExample ? state.nwHistory.map(function (p) { return p && p.d; }).join(',') : ''; }
  function payloadHash(state) { var p = cloudPayload(state); if (p) { delete p._sync; delete p.updatedAt; delete p.nwHistory; p._nwDays = nwKey(state); } return p ? hash(stable(p)) : null; }
  /* Net varlık geçmişi: tarih bazında birleşim (aynı günde ilk verilen önceliklidir) */
  function unionNw(first, second) {
    var by = {}; [second, first].forEach(function (l) { (Array.isArray(l) ? l : []).forEach(function (q) { if (q && typeof q.d === 'string' && Number.isSafeInteger(q.v)) by[q.d] = { d: q.d, v: q.v }; }); });
    return Object.keys(by).sort().map(function (d) { return by[d]; });
  }
  var REAL = ['incomes', 'expenses', 'assets', 'debts', 'transactions', 'accounts', 'recurring', 'installments', 'transfers', 'trades', 'sinkingFunds', 'cashMoves', 'labPortfolios'];
  function counts(s) {
    s = s || {}; function n(k) { return Array.isArray(s[k]) ? s[k].length : 0; }
    return { alimSatim: n('trades'), varlik: n('assets'), islem: n('transactions'), hesap: n('accounts'), gelirGider: n('incomes') + n('expenses'), nakit: n('cashMoves'), sanalPortfoy: n('labPortfolios'), hedef: (s.goals || []).filter(function (g) { return g && g.target > 0; }).length };
  }
  function realCount(s) { if (!s || s.isExample) return 0; var n = 0; REAL.forEach(function (k) { if (Array.isArray(s[k])) n += s[k].filter(function (x) { return !(x && x.source === 'örnek'); }).length; }); if ((s.goals || []).some(function (g) { return g && g.target > 0; })) n++; return n; }
  function countsText(c) {
    var L = [['alimSatim', 'alım-satım'], ['varlik', 'varlık'], ['islem', 'harcama/gelir işlemi'], ['hesap', 'hesap'], ['gelirGider', 'gelir/gider kalemi'], ['nakit', 'nakit hareketi'], ['sanalPortfoy', 'kayıtlı portföy'], ['hedef', 'hedef']];
    var t = L.filter(function (x) { return c && c[x[0]]; }).map(function (x) { return c[x[0]] + ' ' + x[1]; });
    return t.length ? t.join(', ') : 'kayıt yok';
  }

  /* Aynı içerik, farklı kayıt numaraları (aynı döküm iki ayrı yerde içe aktarılmış): alım-satımlar sembol/tarih/yön/adet/fiyat/komisyon ile eşleşir ve
   * alım-satım ve varlık dışındaki hiçbir koleksiyonda kayıt yoktur. Birleştirmek kayıtları ikiye katlayacağı için bu durumda hesaptaki alınır. */
  function tradeSig(s) {
    var by = {}; (s.assets || []).forEach(function (a) { if (a) by[a.id] = a.symbol || a.ticker || a.name || a.id; });
    return (s.trades || []).map(function (t) { return [by[t.assetId] || t.assetId, t.date, t.side, t.qty, t.price, t.fee || 0, t.currency || ''].join('|'); }).sort().join('\n');
  }
  function sameContent(a, b) {
    if (!a || !b) return false; var ca = counts(a), cb = counts(b), k;
    if (!ca.alimSatim) return false;
    for (k in ca) if (ca[k] !== cb[k]) return false;
    for (k in ca) if (k !== 'alimSatim' && k !== 'varlik' && ca[k]) return false;
    return tradeSig(a) === tradeSig(b);
  }

  /* ---------- İlk giriş kararı ----------
   * local: bu cihazdaki durum; remote: buluttaki satır ({data, version} | null); meta: bu cihazın eşitleme kaydı; userId: oturum.
   * 'sync' (zaten bağlı) · 'new' (iki taraf da boş) · 'offer-upload' (yalnız cihazda veri) · 'pull' (yalnız bulutta) · 'bind' (aynı veri) · 'choose' (ikisi de farklı) */
  function decideInitial(o) {
    var meta = o.meta || {}, local = o.local, remote = o.remote;
    if (meta.userId && meta.userId === o.userId && meta.version) return { action: 'sync' };
    var lEmpty = !local || local.isExample || realCount(local) === 0;
    var rData = remote && remote.data, rEmpty = !rData || rData.isExample || realCount(rData) === 0;
    if (!remote) return { action: lEmpty ? 'new' : 'offer-upload', local: counts(local) };
    if (lEmpty) return { action: rEmpty ? 'bind-empty' : 'pull', remote: counts(rData) };
    if (rEmpty) return { action: 'offer-upload', local: counts(local), remoteRow: true };
    if (payloadHash(local) === payloadHash(rData)) return { action: 'bind' };
    if (sameContent(local, rData)) return { action: 'same-content', remote: counts(rData) };
    return { action: 'choose', local: counts(local), remote: counts(rData), remoteAt: remote.updated_at || null };
  }

  /* ---------- Eşitleme turu (iyimser kilit) ----------
   * api: { get() → {data, version, updated_at}|null, insert(data, counts) → {version}|null (çakışma), update(data, counts, expectedVersion) → {version}|null (çakışma) }
   * meta: { version, lastSyncAt, pushedHash }. Dönüş: { action, state (yerelde değişen hâl ya da null), meta, conflicts, pushed } */
  function syncRound(o) {
    var api = o.api, SM = o.SM, now = o.now || Date.now(), validate = o.validate || function (s) { return s; };
    var meta = Object.assign({ version: 0, lastSyncAt: 0, pushedHash: null }, o.meta || {}), local = o.local, tries = 0, stateOut = null, conflicts = [];
    if (!local) return Promise.reject(new Error('Yerel veri yok'));
    if (local.isExample) return Promise.resolve({ action: 'skip-example', state: null, meta: meta, conflicts: [], pushed: false });
    function done(action, newMeta, pushed) { return { action: action, state: stateOut, meta: Object.assign({}, meta, newMeta), conflicts: conflicts, pushed: !!pushed }; }
    function attempt() {
      if (++tries > 4) { var e = new Error('Bulutta veri sürekli değişiyor; birazdan yeniden denenecek.'); e.kind = 'conflict'; return Promise.reject(e); }
      var payload = cloudPayload(local), h = payloadHash(local), c = counts(local);
      return Promise.resolve(api.get()).then(function (remote) {
        if (!remote) {
          if (!o.allowCreate) return done('no-remote', {}, false);
          return Promise.resolve(api.insert(payload, c)).then(function (r) { if (!r) return attempt(); return done('created', { version: r.version, lastSyncAt: now, pushedHash: h }, true); });
        }
        if (remote.version === meta.version) {
          if (h === meta.pushedHash) return done('none', { lastSyncAt: now }, false);
          return Promise.resolve(api.update(payload, c, remote.version)).then(function (r) { if (!r) return attempt(); return done('pushed', { version: r.version, lastSyncAt: now, pushedHash: h }, true); });
        }
        var rState = validate(JSON.parse(JSON.stringify(remote.data)));
        if (meta.version && h === meta.pushedHash) { // bu cihazda değişiklik yok: buluttakini al
          stateOut = withLocal(rState, local); if (remote.data && remote.data._sync) stateOut._sync = JSON.parse(JSON.stringify(remote.data._sync));
          return done('pulled', { version: remote.version, lastSyncAt: now, pushedHash: payloadHash(stateOut) }, false);
        }
        var lc = scrub(JSON.parse(JSON.stringify(local)), 0); // karşılaştırma buluttaki (ayıklanmış) biçimle yapılır
        var mg = SM.merge(lc, rState, meta.lastSyncAt || 0, now), merged;
        try { merged = validate(JSON.parse(JSON.stringify(mg.state))); merged._sync = mg.state._sync; }
        catch (e) { var er = new Error('Birleştirilen veri doğrulanamadı, hiçbir şey değiştirilmedi: ' + e.message); er.kind = 'invalid'; throw er; }
        merged = withLocal(merged, local);
        conflicts = conflicts.concat(mg.conflicts || []);
        var nwPush = nwKey(merged) !== nwKey(rState), nwLocal = nwKey(merged) !== nwKey(local); // v8.15.1: yalnız net varlık günleri farklıysa da gönder/al
        if (mg.changedLocal || nwLocal) stateOut = merged;
        var mh = payloadHash(merged);
        if (!mg.needPush && !nwPush) return done('merged', { version: remote.version, lastSyncAt: now, pushedHash: mh }, false);
        return Promise.resolve(api.update(cloudPayload(merged), counts(merged), remote.version)).then(function (r) {
          if (!r) { local = merged; meta.lastSyncAt = meta.lastSyncAt || 0; return attempt(); }
          stateOut = (mg.changedLocal || nwLocal) ? merged : stateOut;
          return done('merged', { version: r.version, lastSyncAt: now, pushedHash: mh }, true);
        });
      });
    }
    return attempt();
  }

  /* ---------- Hata sınıflandırma (Supabase / PostgREST / Auth) ---------- */
  function classify(err) {
    var e = err || {}, code = String(e.code || e.error_code || ''), msg = String(e.message || e.msg || e.error_description || e || ''), st = +(e.status || e.statusCode || 0);
    if (code === 'PGRST205' || code === '42P01' || code === 'PGRST202' || /could not find the table|relation .* does not exist|schema cache/i.test(msg)) return { kind: 'not-ready', msg: 'Hesap sistemi hazırlanıyor: bulut tabloları henüz kurulmadı. Verilerin bu cihazda güvende; hazır olunca kendiliğinden eşitlenecek.' };
    if (code === '42501' || /row-level security|permission denied/i.test(msg) || st === 403) return { kind: 'rls', msg: 'Bulut erişimi reddedildi (yetki). Yalnızca kendi verine erişebilirsin; çıkış yapıp yeniden giriş yap.' };
    if (code === 'PGRST301' || code === 'PGRST303' || code === 'session_not_found' || code === 'bad_jwt' || st === 401 || /jwt|token is expired|invalid claim/i.test(msg)) return { kind: 'auth', msg: 'Oturumun sona ermiş. Yeniden giriş yap.' };
    if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || st === 429 || /rate limit|too many/i.test(msg)) return { kind: 'rate', msg: 'Çok sık deneme yapıldı (e-posta gönderim sınırı). Birkaç dakika sonra yeniden dene.' };
    if (code === '40001' || code === '23505' || e.kind === 'conflict') return { kind: 'conflict', msg: msg || 'Bulutta eşzamanlı değişiklik var; yeniden denenecek.' };
    if (e.kind === 'invalid') return { kind: 'invalid', msg: msg };
    if (/failed to fetch|networkerror|network request failed|load failed|fetch failed|offline|internet/i.test(msg) || e.name === 'TypeError' && /fetch/i.test(msg) || e.kind === 'offline') return { kind: 'offline', msg: 'İnternet bağlantısı yok; değişiklikler bu cihazda bekliyor, bağlanınca eşitlenecek.' };
    return { kind: 'unknown', msg: msg || 'Bilinmeyen hata' };
  }
  /* Giriş/kayıt hata mesajları (Türkçe) */
  function authMessage(err) {
    var e = err || {}, code = String(e.code || ''), msg = String(e.message || '');
    if (code === 'invalid_credentials' || /invalid login credentials/i.test(msg)) return { code: 'invalid', msg: 'E-posta veya parola hatalı.' };
    if (code === 'email_not_confirmed' || /email not confirmed/i.test(msg)) return { code: 'unconfirmed', msg: 'E-posta adresin henüz doğrulanmadı. Gelen kutundaki bağlantıya tıkla (gerekirse yeniden gönder).' };
    if (code === 'user_already_exists' || code === 'email_exists' || /already registered|already exists/i.test(msg)) return { code: 'exists', msg: 'Bu e-postayla zaten bir hesap var. Giriş yap ya da parolanı sıfırla.' };
    if (code === 'weak_password' || /password should|weak password|at least \d+ char/i.test(msg)) return { code: 'weak', msg: 'Parola çok zayıf: en az 8 karakter; harf ve rakam birlikte kullan.' };
    if (code === 'email_address_invalid' || /invalid.*email|email.*invalid/i.test(msg)) return { code: 'email', msg: 'Geçerli bir e-posta adresi yaz.' };
    if (code === 'signup_disabled') return { code: 'disabled', msg: 'Yeni kayıt şu an kapalı.' };
    if (code === 'same_password') return { code: 'same', msg: 'Yeni parola eskisiyle aynı olamaz.' };
    var c = classify(e); if (c.kind === 'rate' || c.kind === 'offline') return { code: c.kind, msg: c.msg };
    return { code: 'other', msg: msg || 'İşlem tamamlanamadı.' };
  }
  function validEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(s || '').trim()); }
  function passwordIssue(p) { p = String(p || ''); if (p.length < 8) return 'Parola en az 8 karakter olmalı.'; if (!/[A-Za-zÇĞİÖŞÜçğıöşü]/.test(p) || !/\d/.test(p)) return 'Parolada en az bir harf ve bir rakam olmalı.'; return null; }
  /* Doğrulama/sıfırlama dönüşü: adres çubuğundaki #access_token=…&type=… parçası */
  function parseAuthHash(h) {
    h = String(h || '').replace(/^#/, ''); if (!/(^|&)(access_token|error_description|error)=/.test(h)) return null;
    var o = {}; h.split('&').forEach(function (kv) { var i = kv.indexOf('='); if (i > 0) { try { o[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' ')); } catch (e) { /* */ } } });
    return { accessToken: o.access_token || null, refreshToken: o.refresh_token || null, type: o.type || null, error: o.error_description || o.error || null, errorCode: o.error_code || null };
  }

  return { CONFIG: CONFIG, QUESTIONS: QUESTIONS, PROFILE_LABEL: PROFILE_LABEL, defaults: defaults, cleanAnswers: cleanAnswers, missing: missing, score: score, variants: variants,
    LOCAL_ONLY: LOCAL_ONLY, scrub: scrub, reattach: reattach, cloudPayload: cloudPayload, withLocal: withLocal, stable: stable, hash: hash, payloadHash: payloadHash, counts: counts, realCount: realCount, countsText: countsText,
    decideInitial: decideInitial, sameContent: sameContent, syncRound: syncRound, classify: classify, authMessage: authMessage, validEmail: validEmail, passwordIssue: passwordIssue, parseAuthHash: parseAuthHash };
});
