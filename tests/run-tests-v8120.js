/* v8.12.0 testleri: kullanıcı hesabı (Supabase) — yatırımcı profili puanlama ve profil→portföy filtreleri, bulut verisinin ayıklanması
 * (sırlar ve cihaza özel alanlar gitmez), ilk giriş kararları, iyimser kilitli eşitleme turu (çakışma, yeniden deneme, veri kaybı yok),
 * hata sınıflandırma (tablo yok / RLS / oturum / çevrimdışı), SQL şeması (RLS her tabloda), dosya yerleşimi ve sürüm. */
'use strict';
var fs = require('fs'), path = require('path');
module.exports.run = function () {
  var A = require('../js/account.js'), S = require('../js/sample.js'), SM = require('../js/syncmerge.js'), L = require('../js/lab.js'), PF = require('../js/portfolio.js'), IB = require('../js/inbox.js'), M = require('../js/money.js'), H = require('../js/help.js');
  var ROOT = path.join(__dirname, '..'), tests = [], FILE = '/workspace/finans-import/midas-2026-11-25/finans-midas-portfoy-2026-11-25.json', TODAY = '2026-12-01';
  function test(name, fn) { tests.push({ name: name, fn: fn }); }
  function ok(c, msg) { if (!c) throw new Error(msg || 'koşul sağlanmadı'); }
  function eq(a, b, msg) { var X = JSON.stringify(a), Y = JSON.stringify(b); if (X !== Y) throw new Error((msg || '') + ' beklenen ' + Y + ', gelen ' + X); }
  function rd(f) { return fs.readFileSync(path.join(ROOT, f), 'utf8'); }
  var LOW = { goal: 'koruma', horizon: '1-3', drop: 'azaltirim', maxLoss: '5', exp: 'temel', income: 'degisken', emergency: '1-2', liquidity: 'bir-kismi' };
  var MID = { goal: 'denge', horizon: '3-7', drop: 'beklerim', maxLoss: '20', exp: 'hisse', income: 'duzenli', emergency: '3-5', liquidity: 'hayir' };
  var HIGH = { goal: 'buyume', horizon: '7+', drop: 'eklerim', maxLoss: '30', exp: 'ileri', income: 'guclu', emergency: '6+', liquidity: 'hayir' };
  function w(o, p) { return Object.assign({}, o, p); }
  function T(id, day) { return { id: id, assetId: 'a1', date: '2026-11-' + String(day).padStart(2, '0'), side: 'buy', qty: 10000000000, price: 1000000, fee: 0, currency: 'TRY', fxRate: null, note: '' }; }

  /* ---------- Profil puanlama ---------- */
  test('Profil: düşük/orta/yüksek cevaplar → Muhafazakâr / Dengeli / Agresif; puan 0–100, ağırlıklar toplamı 100', function () {
    eq(A.QUESTIONS.reduce(function (s, q) { return s + q.w; }, 0), 100);
    var l = A.score(LOW), m = A.score(MID), h = A.score(HIGH);
    eq([l.profile, m.profile, h.profile], ['muhafazakar', 'dengeli', 'agresif']); eq(h.riskScore, 100); ok(l.riskScore < 45 && m.riskScore >= 45 && m.riskScore < 75, l.riskScore + '/' + m.riskScore);
    ok(h.explain.length >= 3 && /Risk puanın 100 üzerinden 100/.test(h.explain[0])); eq(h.label, 'Agresif');
  });
  test('Profil: güvenlik sınırları — 1 yıldan kısa vade, paranın çoğu lazım, panik satış → Muhafazakâr; acil fon yok veya deneyim yok → en fazla Dengeli', function () {
    eq(A.score(w(HIGH, { horizon: 'lt1' })).profile, 'muhafazakar'); eq(A.score(w(HIGH, { liquidity: 'cogu' })).profile, 'muhafazakar'); eq(A.score(w(HIGH, { drop: 'satarim' })).profile, 'muhafazakar');
    var e = A.score(w(HIGH, { emergency: 'yok' })); eq(e.profile, 'dengeli'); eq(e.raw, 'agresif'); ok(e.capped && e.explain.some(function (x) { return /Acil durum fonun yok/.test(x); }));
    eq(A.score(w(HIGH, { exp: 'yok' })).profile, 'dengeli'); eq(A.score(w(HIGH, { horizon: '1-3' })).profile, 'dengeli');
    eq(A.score(w(LOW, { emergency: 'yok' })).profile, 'muhafazakar', 'sınır yukarı çekmez');
  });
  test('Profil: eksik cevap → ok:false ve eksik soru listesi; geçersiz değerler atılır; helal varsayılanı AÇIK, döviz varsayılanı "biraz"; tutar < 1.000 TL atılır', function () {
    var r = A.score({ goal: 'denge', horizon: 'yanlis' }); eq(r.ok, false); ok(r.missing.indexOf('horizon') >= 0 && r.missing.indexOf('drop') >= 0 && r.missing.indexOf('halal') < 0);
    var c = A.cleanAnswers({ goal: 'denge', zzz: 1, halal: 'olmaz', amountK: 50000 }); eq(c.halal, 'evet'); eq(c.fx, 'biraz'); ok(!('zzz' in c) && !('amountK' in c));
    eq(A.cleanAnswers({ amountK: 10000000 }).amountK, 10000000); eq(A.defaults(), { halal: 'evet', fx: 'biraz' });
  });
  test('Profil → portföy oluşturucu: 3 model (ana, bir kademe temkinli, farklı döviz karışımı); helal açık, kripto yok; filtreler lab.js ile geçerli', function () {
    var vs = A.variants(A.score(MID), L); eq(vs.map(function (v) { return v.id; }), ['ana', 'temkinli', 'doviz']);
    vs.forEach(function (v) { eq(L.cleanFilters(v.f), v.f, v.id + ' temiz'); ok(v.f.halal === true && v.f.classes.crypto === false, v.id); ok(v.title && v.why); });
    eq(vs[0].f.risk, 'medium'); eq(vs[1].f.risk, 'low'); ok(vs[0].f.tlOnly && vs[0].f.usdEtf && !vs[0].f.classes.us, '"biraz" → TL ağırlıklı + ETF istisnası'); ok(vs[2].f.tlOnly && !vs[2].f.usdEtf && !vs[2].f.fx, 'alternatif: yalnız TL');
    var t = A.variants(A.score(w(MID, { fx: 'tl' })), L); ok(t[0].f.tlOnly && !t[0].f.usdEtf && !t[0].f.fx); ok(t[2].f.usdEtf, 'yalnız TL seçene alternatif: döviz korumalı');
    var c = A.variants(A.score(w(HIGH, { fx: 'cok' })), L); ok(!c[0].f.tlOnly && c[0].f.classes.us && c[0].f.risk === 'high');
    var m = A.variants(A.score(LOW), L); ok(m[1].f.classes.bist === false && m[1].f.classes.us === false, 'muhafazakârın 2. modeli hissesiz');
    eq(A.variants(A.score(w(MID, { halal: 'hayir' })), L)[0].f.halal, false); eq(A.variants({ ok: false }, L), []);
    eq(A.variants(A.score(w(HIGH, { horizon: 'lt1' })), L)[0].f.horizon, 'short');
  });

  /* ---------- Bulut verisi ---------- */
  function realState() {
    var s = S.emptyState('2026-11'); s.isExample = false;
    s.assets = [{ id: 'a1', emergency: false, value: 0, tracking: 'trades', currency: 'TRY', lot: 'whole', name: 'ASELSAN', symbol: 'ASELS', cls: 'katilim_stock', risk: 'risky', valueBasis: 'market' }]; s.trades = [T('t1', 1)];
    s.notifSettings = { ntfyTopic: 'gizli-konu', on: true }; s.notifLog = [{ id: 'n1' }]; s.settings.view = 'detailed';
    s.extra = { apiToken: 'XYZ', nested: { password: 'p', ok: 1, migrateSecret: 's' } };
    return S.validateState(s);
  }
  test('Bulut verisi: bildirim ayarları/günlüğü ve görünüm cihazda kalır; *token/*password/*secret alanları ayıklanır; girdi değişmez', function () {
    var s = realState(); s.extra = { apiToken: 'XYZ', nested: { password: 'p', ok: 1, migrateSecret: 's' } }; var before = JSON.stringify(s), p = A.cloudPayload(s), txt = JSON.stringify(p);
    ok(!('notifSettings' in p) && !('notifLog' in p) && !('view' in p.settings)); ok(txt.indexOf('gizli-konu') < 0 && txt.indexOf('XYZ') < 0 && txt.indexOf('"password"') < 0 && txt.indexOf('migrateSecret') < 0);
    eq(p.extra.nested.ok, 1); eq(p.trades, s.trades); eq(JSON.stringify(s), before, 'girdi değişmedi');
    var back = A.withLocal(p, s); eq(back.notifSettings, s.notifSettings); eq(back.settings.view, 'detailed'); var g = A.withLocal(p, null); ok(!('notifSettings' in g) && g.settings.view === 'simple');
  });
  test('Bulut verisi: özet (hash) anahtar sırasından, _sync damgalarından, updatedAt ve net varlık geçmişi DEĞERLERİNDEN bağımsız; gerçek değişikliği yakalar', function () {
    var a = realState(), b = JSON.parse(JSON.stringify(a)); b._sync = { stamps: { x: 1 }, tomb: {} }; b.updatedAt = 'x'; a.nwHistory = [{ d: '2026-01-01', v: 5 }]; b.nwHistory = [{ d: '2026-01-01', v: 1 }]; b.settings.view = 'simple';
    var r = {}; Object.keys(b).reverse().forEach(function (k) { r[k] = b[k]; });
    eq(A.payloadHash(a), A.payloadHash(r)); var c = JSON.parse(JSON.stringify(a)); c.trades[0].qty = 11; ok(A.payloadHash(c) !== A.payloadHash(a));
  });
  test('Gerçek veri (Midas): buluta gidiş-dönüş (ayıkla → doğrula → yerel alanları geri koy) 54 alım-satımı ve gerçekleşen K/Z\'yi (−3.459,24 / −3.424,93) AYNEN korur', function () {
    if (!fs.existsSync(FILE)) return;
    var f = JSON.parse(fs.readFileSync(FILE, 'utf8')), s = S.emptyState('2026-11'); s.isExample = false; s.rates = { USD: { rate: 4200, date: TODAY } };
    IB.apply(s, { format: IB.FORMAT, version: 1, id: 'test-v8120-1', ops: [{ op: 'holdings-wipe' }, { op: 'broker-replace', file: f }] }, S.uid); s = S.validateState(s);
    var back = A.withLocal(S.validateState(JSON.parse(JSON.stringify(A.cloudPayload(s)))), s);
    eq(back.trades, s.trades); eq(back.assets, s.assets); eq(back.trades.length, 54);
    eq(M.sum(PF.closedPositions(back, TODAY).map(function (x) { return x.realizedTL; })), -345924); eq(PF.summary(back, TODAY).realizedTL, -342493);
    eq(A.realCount(s) >= 54, true); eq(A.counts(s).alimSatim, 54); ok(/54 alım-satım/.test(A.countsText(A.counts(s))));
    var d = A.decideInitial({ local: s, remote: null, meta: {}, userId: 'u1' }); eq(d.action, 'offer-upload', 'mevcut veri buluta ancak kullanıcı onayıyla yüklenir');
  });

  /* ---------- İlk giriş kararları ---------- */
  test('İlk giriş: boş+boş → new; yalnız cihaz → offer-upload; yalnız bulut → pull; aynı → bind; farklı → choose (sayılarla); bağlı cihaz → sync', function () {
    var empty = S.emptyState('2026-11'), ex = S.exampleState('2026-11'), real = realState(), other = realState(); other.trades.push(T('t2', 2)); other = S.validateState(other);
    eq(A.decideInitial({ local: empty, remote: null, meta: {}, userId: 'u' }).action, 'new');
    eq(A.decideInitial({ local: ex, remote: null, meta: {}, userId: 'u' }).action, 'new', 'örnek veri boş sayılır, asla yüklenmez');
    eq(A.decideInitial({ local: real, remote: null, meta: {}, userId: 'u' }).action, 'offer-upload');
    eq(A.decideInitial({ local: real, remote: { data: A.cloudPayload(empty), version: 1 }, meta: {}, userId: 'u' }).action, 'offer-upload', 'bulutta boş satır');
    var p = A.decideInitial({ local: ex, remote: { data: A.cloudPayload(real), version: 3 }, meta: {}, userId: 'u' }); eq(p.action, 'pull'); eq(p.remote.alimSatim, 1);
    eq(A.decideInitial({ local: empty, remote: { data: A.cloudPayload(empty), version: 1 }, meta: {}, userId: 'u' }).action, 'bind-empty');
    eq(A.decideInitial({ local: real, remote: { data: A.cloudPayload(real), version: 2 }, meta: {}, userId: 'u' }).action, 'bind');
    var c = A.decideInitial({ local: real, remote: { data: A.cloudPayload(other), version: 2, updated_at: '2026-12-01T10:00:00Z' }, meta: {}, userId: 'u' }); eq(c.action, 'choose'); eq([c.local.alimSatim, c.remote.alimSatim], [1, 2]); eq(c.remoteAt, '2026-12-01T10:00:00Z');
    eq(A.decideInitial({ local: real, remote: { data: A.cloudPayload(other), version: 2 }, meta: { userId: 'u', version: 2 }, userId: 'u' }).action, 'sync');
    eq(A.decideInitial({ local: real, remote: { data: A.cloudPayload(other), version: 2 }, meta: { userId: 'BASKA', version: 2 }, userId: 'u' }).action, 'choose', 'başka hesaba bağlı cihaz yeniden sorar');
  });

  /* ---------- Eşitleme turu: sahte bulut (sürüm karşılaştırmalı yazma = RLS'li tablodaki koşullu UPDATE) ---------- */
  function Cloud() {
    var row = null, calls = { get: 0, insert: 0, update: 0, conflict: 0 }, hook = null;
    function cp(x) { return JSON.parse(JSON.stringify(x)); }
    return {
      calls: calls, row: function () { return row; }, set: function (d, v) { row = { data: cp(d), version: v, updated_at: new Date().toISOString() }; }, onBeforeUpdate: function (f) { hook = f; },
      api: function () {
        return {
          get: function () { calls.get++; return Promise.resolve(row ? cp(row) : null); },
          insert: function (data) { calls.insert++; if (row) { calls.conflict++; return Promise.resolve(null); } row = { data: cp(data), version: 1 }; return Promise.resolve({ version: 1 }); },
          update: function (data, c, v) { calls.update++; if (hook) { var h = hook; hook = null; h(); } if (!row || row.version !== v) { calls.conflict++; return Promise.resolve(null); } row = { data: cp(data), version: v + 1 }; return Promise.resolve({ version: v + 1 }); }
        };
      }
    };
  }
  function run(local, meta, cloud, now, extra) { return A.syncRound(Object.assign({ local: local, meta: meta, api: cloud.api(), SM: SM, validate: function (s) { return S.validateState(s); }, now: now, allowCreate: true }, extra || {})); }
  function addTrade(s, id, t) { var n = JSON.parse(JSON.stringify(s)), prev = JSON.parse(JSON.stringify(s)); n.trades.push(T(id, n.trades.length + 1)); n = S.validateState(n); n._sync = prev._sync; SM.stamp(prev, n, t); return n; }
  test('Eşitleme: bulut boşsa oluşturur (sürüm 1); değişiklik yoksa yazmaz; yerel değişiklik → sürüm+1 ile koşullu yazar', function () {
    var cl = Cloud(), s = realState(); SM.stamp(null, s, 1000);
    return run(s, {}, cl, 2000).then(function (r) {
      eq(r.action, 'created'); eq(r.meta.version, 1); ok(r.pushed); eq(cl.row().data.trades, s.trades); ok(!('notifSettings' in cl.row().data), 'cihaza özel alan buluta gitmedi');
      return run(s, r.meta, cl, 3000);
    }).then(function (r2) {
      eq(r2.action, 'none'); eq(cl.calls.update, 0);
      var s2 = addTrade(s, 't9', 4000); return run(s2, r2.meta, cl, 5000).then(function (r3) { eq(r3.action, 'pushed'); eq(r3.meta.version, 2); eq(cl.row().version, 2); eq(cl.row().data.trades.length, 2); });
    });
  });
  test('Eşitleme: iki cihaz farklı kayıt ekler → birleşir, iki kayıt da durur (veri kaybı yok), sürüm artar', function () {
    var cl = Cloud(), base = realState(); SM.stamp(null, base, 1000);
    return run(base, {}, cl, 2000).then(function (r) {
      var mA = r.meta, mB = Object.assign({}, r.meta), A1 = addTrade(base, 'tA', 3000), B1 = addTrade(base, 'tB', 3100);
      return run(A1, mA, cl, 4000).then(function (ra) {
        eq(ra.action, 'pushed');
        return run(B1, mB, cl, 5000).then(function (rb) {
          eq(rb.action, 'merged'); ok(rb.pushed); ok(rb.state, 'B cihazı yeni hâli alır');
          var ids = rb.state.trades.map(function (t) { return t.id; }).sort(); eq(ids, ['t1', 'tA', 'tB']); eq(cl.row().data.trades.map(function (t) { return t.id; }).sort(), ['t1', 'tA', 'tB']); eq(cl.row().version, 3);
          return run(rb.state, rb.meta, cl, 6000).then(function (rb2) { eq(rb2.action, 'none'); return run(A1, ra.meta, cl, 7000); }).then(function (ra2) { eq(ra2.action, 'pulled'); eq(ra2.state.trades.length, 3); eq(ra2.state.notifSettings, A1.notifSettings, 'çekilen hâlde bu cihazın bildirim ayarları korunur'); });
        });
      });
    });
  });
  test('Eşitleme: yazma anında başka cihaz araya girerse (sürüm uyuşmazlığı) yeniden okur, birleştirir ve yeniden yazar — kimsenin değişikliği kaybolmaz', function () {
    var cl = Cloud(), base = realState(); SM.stamp(null, base, 1000);
    return run(base, {}, cl, 2000).then(function (r) {
      var mine = addTrade(base, 'tMine', 3000), theirs = addTrade(base, 'tTheirs', 3500);
      cl.onBeforeUpdate(function () { cl.set(A.cloudPayload(theirs), cl.row().version + 1); }); // araya giren yazma
      return run(mine, r.meta, cl, 4000).then(function (x) {
        ok(cl.calls.conflict >= 1, 'çakışma algılandı'); eq(x.action, 'merged'); eq(cl.row().data.trades.map(function (t) { return t.id; }).sort(), ['t1', 'tMine', 'tTheirs']); eq(x.meta.version, cl.row().version);
      });
    });
  });
  test('Eşitleme: aynı kayıt iki cihazda farklı değişirse yenisi kalır, diğer sürüm çakışma listesinde döner', function () {
    var cl = Cloud(), base = realState(); SM.stamp(null, base, 1000);
    return run(base, {}, cl, 2000).then(function (r) {
      function edit(qty, t) { var p = JSON.parse(JSON.stringify(base)), n = JSON.parse(JSON.stringify(base)); n.trades[0].qty = qty * 1e9; SM.stamp(p, n, t); return n; }
      var A1 = edit(20, 3000), B1 = edit(30, 3500);
      return run(A1, Object.assign({}, r.meta), cl, 4000).then(function () { return run(B1, Object.assign({}, r.meta), cl, 5000); }).then(function (rb) {
        eq(rb.conflicts.map(function (c) { return c.key; }), ['trades:t1']); eq(rb.conflicts[0].kept, 'local'); eq(rb.conflicts[0].remote.qty, 20e9); eq(cl.row().data.trades[0].qty, 30e9);
        ok(JSON.stringify(cl.row().data).indexOf('XYZ') < 0, 'sır buluta gitmedi'); eq((rb.state || B1).extra && (rb.state || B1).extra.apiToken, 'XYZ', 'sır bu cihazda kaldı');
      });
    });
  });
  test('Eşitleme: silme diğer cihaza geçer (silme izi); örnek veri ASLA buluta yazılmaz; doğrulanamayan birleşim hiçbir şey yazmaz', function () {
    var cl = Cloud(), base = realState(); base.trades.push(T('t2', 2)); base = S.validateState(base); SM.stamp(null, base, 1000);
    return run(base, {}, cl, 2000).then(function (r) {
      var p = JSON.parse(JSON.stringify(base)), del = JSON.parse(JSON.stringify(base)); del.trades = del.trades.filter(function (t) { return t.id !== 't2'; }); SM.stamp(p, del, 3000);
      var other = addTrade(base, 'tX', 3100);
      return run(del, Object.assign({}, r.meta), cl, 4000).then(function () { return run(other, Object.assign({}, r.meta), cl, 5000); }).then(function (ro) {
        eq(ro.state.trades.map(function (t) { return t.id; }).sort(), ['t1', 'tX'], 't2 silindi, tX eklendi');
        var cl2 = Cloud(); return run(S.exampleState('2026-11'), {}, cl2, 1000).then(function (rx) { eq(rx.action, 'skip-example'); eq(cl2.calls.get + cl2.calls.insert + cl2.calls.update, 0); });
      }).then(function () {
        var cl3 = Cloud(); cl3.set({ schema: 999, broken: true }, 5); var u0 = cl3.calls.update; var loc = addTrade(base, 'tY', 6000);
        return run(loc, { version: 1, lastSyncAt: 1, pushedHash: 'x' }, cl3, 7000).then(function () { throw new Error('hata bekleniyordu'); }, function (e) { ok(cl3.calls.update === u0, 'yazma yok'); ok(e, 'hata'); });
      });
    });
  });

  /* ---------- Hata sınıflandırma ve giriş mesajları ---------- */
  test('Hatalar: tablo yok (PGRST205/42P01) → "Hesap sistemi hazırlanıyor"; RLS (42501) → yetki; 401/JWT → oturum; 429 → sınır; ağ → çevrimdışı; 40001/23505 → çakışma', function () {
    var c = A.classify({ code: 'PGRST205', message: "Could not find the table 'public.user_state' in the schema cache" }); eq(c.kind, 'not-ready'); ok(/hazırlanıyor/.test(c.msg));
    eq(A.classify({ code: '42P01', message: 'relation "public.user_state" does not exist' }).kind, 'not-ready');
    eq(A.classify({ code: '42501', message: 'new row violates row-level security policy for table "user_state"' }).kind, 'rls');
    eq(A.classify({ status: 401, message: 'JWT expired' }).kind, 'auth'); eq(A.classify({ code: 'PGRST301' }).kind, 'auth');
    eq(A.classify({ status: 429, code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' }).kind, 'rate');
    eq(A.classify(new TypeError('Failed to fetch')).kind, 'offline'); eq(A.classify({ message: 'NetworkError when attempting to fetch resource.' }).kind, 'offline');
    eq(A.classify({ code: '40001' }).kind, 'conflict'); eq(A.classify({ code: '23505' }).kind, 'conflict'); eq(A.classify({ message: 'garip' }).kind, 'unknown');
  });
  test('Giriş: Türkçe hata mesajları, e-posta/parola kontrolleri ve doğrulama dönüşü (#access_token) ayrıştırma; uygulama sekmeleri (#portfoy/nakit) dönüş sayılmaz', function () {
    eq(A.authMessage({ code: 'invalid_credentials', message: 'Invalid login credentials' }).code, 'invalid'); eq(A.authMessage({ message: 'Email not confirmed' }).code, 'unconfirmed');
    eq(A.authMessage({ code: 'user_already_exists' }).code, 'exists'); eq(A.authMessage({ code: 'weak_password', message: 'Password should be at least 8 characters' }).code, 'weak');
    eq(A.authMessage({ status: 429, message: 'email rate limit exceeded' }).code, 'rate');
    ok(A.validEmail('a@b.co') && !A.validEmail('a@b') && !A.validEmail(''));
    ok(A.passwordIssue('kisa1')); ok(A.passwordIssue('sadeceharf')); ok(A.passwordIssue('12345678')); eq(A.passwordIssue('guclu1parola'), null);
    var h = A.parseAuthHash('#access_token=AT&expires_in=3600&refresh_token=RT&token_type=bearer&type=signup'); eq([h.accessToken, h.refreshToken, h.type], ['AT', 'RT', 'signup']);
    eq(A.parseAuthHash('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired').error, 'Email link is invalid or has expired');
    eq(A.parseAuthHash('#portfoy/nakit'), null); eq(A.parseAuthHash(''), null);
  });

  /* ---------- SQL şeması ve istemci tarafı RLS beklentileri ---------- */
  test('SQL şeması: iki tablo; RLS açık + zorunlu; her tabloda select/insert/update/delete politikası yalnız authenticated ve auth.uid() = user_id; anon yetkisi yok; herkese açık politika yok', function () {
    var q = rd('supabase/schema.sql'), body = q.replace(/--.*$/gm, '');
    ['profiles', 'user_state'].forEach(function (t) {
      ok(new RegExp('create table if not exists public\\.' + t).test(body), t); ok(new RegExp('alter table public\\.' + t + '\\s+enable row level security').test(body), t + ' RLS');
      ok(new RegExp('alter table public\\.' + t + '\\s+force row level security').test(body), t + ' force');
      ['select', 'insert', 'update', 'delete'].forEach(function (op) { var re = new RegExp('create policy "' + t + '_' + op + '_own" on public\\.' + t + ' for ' + op + ' to authenticated (using|with check) \\(\\(select auth\\.uid\\(\\)\\) = user_id\\)'); ok(re.test(body), t + ' ' + op); });
      ok(new RegExp('revoke all on table public\\.' + t + '\\s+from anon, public').test(body), t + ' anon'); ok(new RegExp('user_id\\s+uuid primary key references auth\\.users \\(id\\) on delete cascade').test(body));
    });
    ok(!/to anon|using \(true\)|with check \(true\)|to public/i.test(body), 'herkese açık politika yok'); ok(/drop policy if exists/.test(body) && /create table if not exists/.test(body), 'tekrar çalıştırılabilir');
    ok(/version must increase/.test(body) && /octet_length\(data::text\) < 8000000/.test(body));
  });
  test('İstemci: koşullu yazma (user_id + version), tablo adları, yalnız publishable anahtar; servis/gizli anahtar yok; supabase-js tembel yüklenir; sırlar ve Store sırları buluta gitmez', function () {
    var ui = rd('js/account-ui.js'), ac = rd('js/account.js'), idx = rd('index.html');
    ok(/\.update\(\{ data: data, version: v \+ 1[^}]*\}\)\.eq\('user_id', uid\)\.eq\('version', v\)/.test(ui), 'CAS güncelleme'); ok(/insert\(\{ user_id: uid, data: data, version: 1/.test(ui));
    ok(/sb_publishable_/.test(ac)); ['service_role', 'sb_secret_', 'SUPABASE_SERVICE'].forEach(function (k) { ok(ui.indexOf(k) < 0 && ac.indexOf(k) < 0 && idx.indexOf(k) < 0, k); });
    ok(idx.indexOf('vendor/supabase') < 0, 'index.html supabase-js\'i hemen yüklemez'); ok(/X\.loadScript\('vendor\/supabase\.min\.js'/.test(ui));
    ok((ui.match(/(get|set)Secret\([^)]*\)/g) || []).every(function (m) { return /^(getSecret\(VAULT\)|setSecret\(VAULT, |setSecret\(n, null\))/.test(m); }), 'Store sırlarına yalnız gizli yedek ve silme için dokunulur; buluta gitmez'); ok(/A\.syncRound\(/.test(ui) && /cloudPayload\(local\)/.test(ac), 'veri cloudPayload ile ayıklanır');
    ok(/detectSessionInUrl: false/.test(ui) && /storageKey: AUTH_STORE/.test(ui));
    ok(fs.existsSync(path.join(ROOT, 'vendor/supabase.min.js')) && fs.statSync(path.join(ROOT, 'vendor/supabase.min.js')).size > 100000 && /MIT/.test(rd('vendor/LICENSE-supabase-js.txt')));
  });
  test('Sayfa ve kabuk: account.js < account-ui.js < app.js (help.js\'ten sonra); başlıkta #acct; CSP yalnız bu Supabase projesine izin verir; çevrimdışı kabukta; sürüm 8.15.1', function () {
    var idx = rd('index.html'), sw = rd('sw.js'), i = function (n) { return idx.indexOf('js/' + n + '.js?v=8.15.1'); };
    ok(i('help') > 0 && i('account') > i('help') && i('account-ui') > i('account') && i('app') > i('account-ui'), 'sıra'); ok(/<div id="acct" class="acct"><\/div>/.test(idx));
    ok(/connect-src[^;]*https:\/\/plsvveyupjfqmofippsz\.supabase\.co/.test(idx) && !/\*\.supabase\.co/.test(idx)); ok(/'account', 'account-ui', ('assist', 'assist-ui', )?'app'/.test(sw));
    eq(IB.APP_VERSION, '8.15.1'); ok(/VERSION = '8\.15\.1'/.test(sw)); ok((idx.match(/\?v=8\.15\.1/g) || []).length >= 60 && idx.indexOf('?v=8.11') < 0);
  });
  test('Portföy oluşturucu: sessiz oluşturma (quickBuild), raporu açma (adopt) ve doğrudan kaydetme (saveJob) dışa açık; analysis-ui oluşturucuyu verir', function () {
    var lu = rd('js/lab-ui.js'), au = rd('js/analysis-ui.js');
    ok(/quickBuild: function \(o\)/.test(lu) && /adopt: function \(J\)/.test(lu) && /saveJob: function \(J\)/.test(lu) && /function create\(o\)/.test(lu)); ok(/lab: function \(\) \{ return LUI; \}/.test(au));
    ok(!/job\.dataNote|job\.amountK/.test(lu), 'create() global job yerine kendi işini kullanır');
  });
  test('Yardım kutuları: hesap, profil, hazır portföyler, başlangıç listesi ve tanıtım bölümlerinin yardımı var', function () {
    [['Hesap ve bulut eşitleme', 'ayarlar', '', 's-acct'], ['Yatırımcı profilim', 'ayarlar', '', 's-prof'], ['Profiline göre hazır portföyler', 'ozet', '', 'ozet-models'], ['Başlangıç listesi', 'ozet', '', 'ozet-start'], ['Finans Pusulası nedir?', 'ozet', '', 'ozet-hero'], ['Panelin hazır', 'ozet', '', 'ozet-welcome']].forEach(function (x) { eq(H.find(x[0], x[1], x[2]), x[3], x[0]); });
  });
  test('Dokunulmayanlar: migrate.js, arka plan izleme, kutu (inbox) aktarımı ve portföy iş akışı bu sürümde değişmedi (yalnız APP_VERSION satırı)', function () {
    var cp = require('child_process'), out, d; try { out = cp.execSync('git diff --name-only f0b6e865 -- js/migrate.js js/bgwatch.js js/bgwatch-ui.js .github/workflows/market-portfolio.yml', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); d = cp.execSync('git diff -U0 f0b6e865 -- js/inbox.js', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString(); } catch (e) { return; }
    eq(out, ''); var ch = d.split('\n').filter(function (l) { return /^[+-][^+-]/.test(l); }); ok(ch.length === 0 || (ch.length === 2 && ch.every(function (l) { return /APP_VERSION = '8\.1[12345]\.\d'/.test(l); })), ch.join(' | '));
  });
  return Promise.all(tests.map(function (t) { return Promise.resolve().then(t.fn).then(function () { return { name: t.name, ok: true }; }, function (e) { return { name: t.name, ok: false, err: e.message }; }); }));
};
if (require.main === module) module.exports.run().then(function (r) { var p = r.filter(function (x) { return x.ok; }).length; r.forEach(function (x) { console.log((x.ok ? '✓ ' : '✗ ') + x.name + (x.ok ? '' : '  → ' + x.err)); }); console.log(p + '/' + r.length); process.exit(p === r.length ? 0 : 1); });
