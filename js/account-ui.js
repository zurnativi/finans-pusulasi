/* account-ui.js — v8.12.0: Kullanıcı hesabı arayüzü (Supabase Auth + bulut eşitleme), yatırımcı profili anketi,
 * yeni kullanıcı paneli (profilden hazır portföyler + başlangıç listesi) ve misafir tanıtımı.
 * - Site giriş yapmadan da tamamen kullanılır (misafir: veriler yalnızca bu cihazda). Giriş ekranı zorla açılmaz.
 * - supabase-js yalnızca gerektiğinde yüklenir (kayıtlı oturum, doğrulama dönüşü ya da "Giriş yap" tıklaması).
 * - Buluta yalnızca uygulama verisi gider; sırlar (API anahtarları, parolalar, eşitleme/kutu anahtarları) ve bildirim ayarları gitmez.
 * - Mantık account.js'te (saf, testli). */
(function () {
  'use strict';
  var A = window.Account, CFG = A.CONFIG;
  var INITIAL_HASH = (typeof location !== 'undefined' && location.hash) || '';
  var META_KEY = 'finans-pusulasi:bulut', PROF_KEY = 'finans-pusulasi:yatirimci-profili', HERO_KEY = 'finans-pusulasi:tanitim-kapali', PEND_KEY = 'finans-pusulasi:kayit-bekliyor', CONF_KEY = 'finans-pusulasi:bulut-cakismalar', TODO_KEY = 'finans-pusulasi:baslangic';
  var AUTH_STORE = 'fp-auth';
  function lsGet(k, d) { try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* */ } }

  window.AccountUI = function (X) {
    var esc = X.esc, S = X.S, SM = X.SM;
    var sb = null, sbP = null, user = null, meta = lsGet(META_KEY, {}) || {}, prof = lsGet(PROF_KEY, null), timer = null, busy = false, poll = null;
    var status = { kind: 'guest', msg: '' }, menuOpen = false, signedHandled = null, models = { runId: 0, items: null, amountK: null, started: false };

    /* ---------- Supabase istemcisi (tembel) ---------- */
    function client() {
      if (sbP) return sbP;
      sbP = (window.supabase && window.supabase.createClient ? Promise.resolve() : X.loadScript('vendor/supabase.min.js', 30000)).then(function () {
        if (!window.supabase || !window.supabase.createClient) throw new Error('Hesap kütüphanesi yüklenemedi');
        sb = window.supabase.createClient(CFG.url, CFG.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: AUTH_STORE, flowType: 'implicit' } });
        sb.auth.onAuthStateChange(function (ev, session) { setTimeout(function () { onAuth(ev, session); }, 0); });
        return sb;
      });
      sbP.catch(function () { sbP = null; });
      return sbP;
    }
    function hasStoredSession() { try { return !!localStorage.getItem(AUTH_STORE); } catch (e) { return false; } }
    function device() { var ua = (navigator.userAgent || ''); return (/iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Tarayıcı').slice(0, 60); }
    function saveMeta() { lsSet(META_KEY, meta); }

    /* ---------- v8.14.0: oturumsuz mod yalnızca tanıtım/örnek veri gösterir ----------
     * Kişisel veri yalnızca giriş yapılınca (bulutan) görünür. Bu cihazda oturumsuz bulunan gerçek veri silinmez: şifreli "gizli yedek"e alınır
     * (Store gizli kaydı), ekranda örnek veri gösterilir; giriş yapınca hesaba aktarılır / bulutla karşılaştırılır (mevcut çakışma akışı). */
    var VAULT = 'fp-gizli-yedek', VMAX = 6, SNAP_MAX = 8;
    var PERSONAL_LS = ['finans-pusulasi:degisiklik-gecmisi', 'finans-pusulasi:analiz-ozet', 'finans-pusulasi:analiz-ice-aktarim', 'finans-pusulasi:bildirim', 'finans-pusulasi:uyari-bildirim', 'finans-pusulasi:lab-filtre', 'finans-pusulasi:backup-meta', 'finans-pusulasi:backup-snooze', 'finans-pusulasi:prices', 'finans-pusulasi:nw-backfill', 'finans-pusulasi:fiyat-durum', 'finans-pusulasi:fiyat-deneme', 'finans-pusulasi:hub:v1', PROF_KEY, CONF_KEY, TODO_KEY, PEND_KEY, META_KEY];
    var PERSONAL_SECRETS = ['sifirlama-oncesi-kopya', 'bgwatch-res', 'sync-conflicts', 'sync-status', 'sync'];
    function St() { return window.Store; }
    function vaultGet() { return St().getSecret(VAULT).then(function (v) { return v && Array.isArray(v.items) ? v.items : []; }).catch(function () { return []; }); }
    function vaultSet(items) { return St().setSecret(VAULT, items.length ? { items: items.slice(0, VMAX) } : null); }
    function collectSnaps() {
      return St().listSnapshots().then(function (l) { return Promise.all(l.slice(0, SNAP_MAX).map(function (r) { return St().getSnapshot(r.id).then(function (st) { return { at: r.at, reason: r.reason, state: st }; }, function () { return null; }); })); })
        .then(function (a) { return a.filter(Boolean); }).catch(function () { return []; });
    }
    function wipeTraces() { // cihazda kalan kişisel izler: otomatik kopyalar, yerel kayıtlar, sıfırlama güvenlik kopyası, eşitleme önbellekleri
      var jobs = [];
      jobs.push(St().listSnapshots().then(function (l) { return Promise.all(l.map(function (r) { return St().deleteSnapshot(r.id); })); }).catch(function () { }));
      PERSONAL_SECRETS.forEach(function (n) { jobs.push(St().setSecret(n, null).catch(function () { })); });
      try { PERSONAL_LS.forEach(function (k) { localStorage.removeItem(k); }); Object.keys(localStorage).forEach(function (k) { if (/^finans-pusulasi:(v\d+-oncesi-yedek|okunamayan-kayit-\d+)$/.test(k)) localStorage.removeItem(k); }); } catch (e) { /* */ }
      meta = {}; prof = null;
      return Promise.all(jobs);
    }
    /* Kişisel veriyi ekrandan ve cihazdan kaldırır, örnek veriyi koyar. keep: veri henüz buluta eşitlenmediyse gizli yedeğe alınır. */
    function hideLocal(o) {
      var st = X.state(), sn = o.keep ? collectSnaps() : Promise.resolve([]);
      return sn.then(function (snaps) {
        if (!o.keep) return null;
        return vaultGet().then(function (items) {
          if (o.userId) items = items.filter(function (i) { return i.userId !== o.userId; });
          items.unshift({ id: S.uid(), userId: o.userId || null, at: new Date().toISOString(), reason: o.reason || '', state: JSON.parse(JSON.stringify(st)), snaps: snaps, counts: A.counts(st) });
          return vaultSet(items);
        });
      }).then(function () { return X.demoSwap(S.exampleState()); }).then(wipeTraces);
    }
    /* v8.15.1: giriş yapılmış ve bu cihazdaki veri buluttakiyle aynıysa (eşitlenmiş) bulut zaten yedektir: "yedek al" hatırlatması gerekmez. */
    function cloudBacked() {
      if (!user || !meta.decided || meta.paused || !meta.version || !meta.pushedHash) return null;
      var st = X.state(); if (!st || st.isExample || A.payloadHash(st) !== meta.pushedHash) return null;
      return { at: meta.lastSyncAt || 0 };
    }
    function needsSync() { var st = X.state(); if (!st || st.isExample || A.realCount(st) === 0) return false; return !meta.decided || !!meta.paused || A.payloadHash(st) !== meta.pushedHash; }
    /* Açılışta (ilk çizimden önce): oturum yoksa gerçek veri gösterilmez. */
    function guard() {
      if (hasStoredSession() || /access_token=|error=/.test(INITIAL_HASH)) return Promise.resolve(false);
      var st = X.state(); if (!st || st.isExample) return Promise.resolve(false);
      var real = A.realCount(st) > 0, synced = !!(meta.userId && meta.version && meta.pushedHash && A.payloadHash(st) === meta.pushedHash);
      return hideLocal({ userId: meta.userId || null, keep: real && !synced, reason: 'oturumsuz açılış' }).then(function () {
        if (real) setTimeout(function () { X.toast('Tanıtım modu: giriş yapmadığın için örnek veri gösteriliyor. Bu cihazdaki verilerin ' + (synced ? 'hesabında güvende.' : 'gizli yedekte saklı; giriş yapınca hesabına aktarılır.')); }, 1200);
        return true;
      }).catch(function (e) { console.error(e); return false; });
    }
    function restoreSnaps(it) { return Promise.all((it.snaps || []).slice().reverse().map(function (sn) { return St().addSnapshot(sn.state, String(sn.reason || 'kopya').slice(0, 60) + ' (gizli yedekten)', SM ? SM.counts(sn.state) : null).catch(function () { return null; }); })); }
    /* Girişte gizli yedek: aynı hesabın yedeği doğrudan alınır; sahibi bilinmeyen (oturumsuz) yedek bulutla aynıysa atılır, değilse sorulur. */
    function vaultStep(remote) {
      return vaultGet().then(function (items) {
        var cur = X.state(); if (!items.length || !cur || !cur.isExample) return null;
        var mine = items.filter(function (i) { return i.userId === user.id; })[0], leg = items.filter(function (i) { return !i.userId; })[0];
        function adopt(it) { return vaultSet(items.filter(function (i) { return i !== it; })).then(function () { return restoreSnaps(it); }).then(function () { X.replaceState(S.validateState(JSON.parse(JSON.stringify(it.state)))); }); }
        if (mine) return adopt(mine);
        if (!leg) return null;
        if (remote && remote.data && A.sameContent(leg.state, remote.data)) return vaultSet(items.filter(function (i) { return i !== leg; })).then(function () { return restoreSnaps(leg); });
        var choice = null;
        return openModal('Cihazdaki gizli veriler', '<h2>Bu cihazda gizli yedekte veri var</h2><p>Giriş yapmadan önce bu cihazda girilmiş veriler tanıtım modunda gizlendi: <b>' + esc(A.countsText(leg.counts || A.counts(leg.state))) + '</b> (' + esc(new Date(leg.at).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' })) + ' TSİ).</p>' +
          '<p>Bunlar senin verilerinse bu hesaba aktarabilirsin; hesabındaki veriyle birleştirme ya da seçim sorusu ardından gelir. Başkasına aitse gizli kalsın.</p>' +
          '<div class="row"><button type="button" class="btn primary" data-m="adopt">Evet, bu hesaba aktar</button><button type="button" class="btn" data-m="keep">Hayır, gizli kalsın</button></div>', function (act) {
          if (act === 'adopt') { choice = 'adopt'; closeModal(); } else if (act === 'keep') closeModal();
        }).then(function () { return choice === 'adopt' ? adopt(leg) : null; });
      }).catch(function (e) { console.error(e); });
    }

    /* ---------- Oturum olayları ---------- */
    function onAuth(ev, session) {
      if (ev === 'PASSWORD_RECOVERY') { newPasswordModal(); }
      var u = session && session.user || null;
      if (u && (!user || user.id !== u.id)) { user = u; afterSignIn(); }
      else if (u) { user = u; }
      if (!u && (ev === 'SIGNED_OUT' || ev === 'INITIAL_SESSION')) { user = null; status = { kind: 'guest', msg: '' }; stopPoll(); }
      paint();
    }
    function afterSignIn() {
      if (signedHandled === user.id) return; signedHandled = user.id;
      if (meta.userId && meta.userId !== user.id) { meta = {}; saveMeta(); } // bu cihaz başka bir hesaba bağlıydı: yeniden karar sorulur
      var pend = lsGet(PEND_KEY, {}) || {};
      syncProfile().then(function () {
        if (pend.onboard && !(prof && (prof.result || prof.skipped))) { lsSet(PEND_KEY, null); return profileModal({ fromSignup: true }).then(function () { return initial(); }); }
        lsSet(PEND_KEY, null);
        return initial();
      });
      startPoll();
    }

    /* ---------- Durum ve başlık düğmesi ---------- */
    function setStatus(kind, msg) { status = { kind: kind, msg: msg || '', at: Date.now() }; paint(); }
    function statusText() {
      var k = status.kind;
      if (!user) return 'Misafir — veriler yalnızca bu cihazda';
      return { idle: 'Bağlanıyor…', syncing: 'Eşitleniyor…', ok: 'Eşitlendi' + (meta.lastSyncAt ? ' · ' + ago(meta.lastSyncAt) : ''), pending: 'Değişiklikler gönderilecek…', offline: 'Çevrimdışı — değişiklikler bekliyor', error: 'Eşitlenemedi', 'not-ready': 'Hesap sistemi hazırlanıyor', paused: 'Eşitleme bekliyor — verilerin hesaba yüklenmedi', guest: 'Bağlanıyor…' }[k] || '';
    }
    function dotCls() { return { ok: 'ok', syncing: 'busy', pending: 'busy', idle: 'busy', offline: 'warn', paused: 'warn', 'not-ready': 'warn', error: 'err' }[status.kind] || 'off'; }
    function ago(ms) { var s = Math.round((Date.now() - ms) / 1000); if (s < 60) return 'az önce'; if (s < 3600) return Math.round(s / 60) + ' dk önce'; if (s < 86400) return Math.round(s / 3600) + ' sa önce'; return new Date(ms).toLocaleDateString('tr-TR'); }
    function shortName() { var e = (user && user.email) || ''; return e.split('@')[0].slice(0, 18) || 'Hesabım'; }
    function headerHtml() {
      if (!user) return '<button type="button" class="acct-btn" data-acc="open" aria-haspopup="dialog"><span class="acct-ic" aria-hidden="true">👤</span><span class="acct-long">Giriş yap / Kayıt ol</span><span class="acct-short">Giriş</span></button>';
      var h = '<button type="button" class="acct-btn in" data-acc="menu" aria-haspopup="true" aria-expanded="' + menuOpen + '" title="' + esc(statusText()) + '"><span class="acct-dot ' + dotCls() + '" aria-hidden="true"></span><span class="acct-long">' + esc(shortName()) + '</span><span class="acct-short">Hesap</span><span class="sr">, ' + esc(statusText()) + '</span></button>';
      if (menuOpen) {
        h += '<div class="acct-menu card" role="menu"><p class="acct-mail"><b>' + esc(user.email || '') + '</b></p><p class="hint acct-st"><span class="acct-dot ' + dotCls() + '" aria-hidden="true"></span> ' + esc(statusText()) + (status.kind === 'error' && status.msg ? '<br>' + esc(status.msg) : '') + '</p>' +
          (meta.paused ? '<button type="button" class="btn small primary" role="menuitem" data-acc="upload">Verilerimi hesabıma yükle</button>' : '<button type="button" class="btn small" role="menuitem" data-acc="sync">' + (status.kind === 'not-ready' ? 'Yeniden dene' : 'Şimdi eşitle') + '</button>') +
          '<button type="button" class="btn small" role="menuitem" data-acc="profile">Yatırımcı profilim</button><a class="btn small" role="menuitem" href="#ayarlar" data-acc="close">Hesap ayarları</a><button type="button" class="btn small" role="menuitem" data-acc="signout">Çıkış yap</button></div>';
      }
      return h;
    }
    function paint() {
      var el = document.getElementById('acct'); if (el) el.innerHTML = headerHtml();
      if (X.tab() === 'ayarlar' || X.tab() === 'ozet') { var a = document.activeElement; if (!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) && !document.querySelector('.modal-bg')) X.render(); }
    }

    /* ---------- Modal (kendi içinde; uygulamanın genel tıklama işleyicisine karışmaz) ---------- */
    var modalEl = null;
    function closeModal() { if (modalEl) { var m = modalEl; modalEl = null; m.remove(); if (m._resolve) m._resolve(m._value); } }
    function openModal(title, html, onAct, wide) {
      closeModal();
      return new Promise(function (resolve) {
        var bg = document.createElement('div'); bg.className = 'modal-bg acct-modal-bg'; bg.setAttribute('role', 'dialog'); bg.setAttribute('aria-modal', 'true'); bg.setAttribute('aria-label', title);
        bg.innerHTML = '<div class="modal card acct-modal' + (wide ? ' wide' : '') + '"><button type="button" class="acct-x" data-m="close" aria-label="Kapat">✕</button><div class="acct-body">' + html + '</div></div>';
        bg._resolve = resolve; modalEl = bg; document.body.appendChild(bg);
        bg.addEventListener('click', function (e) {
          if (e.target === bg) { closeModal(); return; }
          var t = e.target.closest('[data-m]'); if (!t) return;
          if (t.dataset.m === 'close') { e.preventDefault(); closeModal(); return; }
          if (onAct) onAct(t.dataset.m, t, bg, e);
        });
        bg.addEventListener('submit', function (e) { e.preventDefault(); if (onAct) onAct('submit', e.target, bg, e); });
        bg.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModal(); });
        setTimeout(function () { var f = bg.querySelector('input:not([type=hidden]):not([type=radio]),button.primary'); if (f) f.focus(); }, 30);
      });
    }
    function setBody(html) { if (modalEl) { modalEl.querySelector('.acct-body').innerHTML = html; var f = modalEl.querySelector('input:not([type=radio]),button.primary'); if (f) f.focus(); } }
    function err(bg, msg) { var e = bg.querySelector('.md-err'); if (e) e.textContent = msg || ''; }
    function busyBtn(bg, on) { Array.prototype.forEach.call(bg.querySelectorAll('button[type=submit]'), function (b) { b.disabled = on; b.classList.toggle('loading', on); }); }
    var PRIVACY = 'Verilerin kendi hesabında saklanır; veritabanında satır düzeyi güvenlik (RLS) açıktır, yalnızca sen okuyup yazabilirsin. API anahtarları, parolalar ve eşitleme/kutu anahtarları buluta gönderilmez.';

    /* ---------- Giriş / kayıt / parola sıfırlama ---------- */
    function authHtml(mode, o) {
      o = o || {};
      var tabs = '<div class="acct-tabs" role="tablist"><button type="button" role="tab" data-m="mode-in" aria-selected="' + (mode === 'in') + '">Giriş yap</button><button type="button" role="tab" data-m="mode-up" aria-selected="' + (mode === 'up') + '">Kayıt ol</button></div>';
      if (mode === 'sent') return '<h2>E-postanı kontrol et</h2><p><b>' + esc(o.email) + '</b> adresine bir doğrulama bağlantısı gönderdik. Bağlantıya tıklayınca bu siteye dönersin ve otomatik giriş yaparsın.</p><ul class="hint"><li>Birkaç dakika içinde gelmezse <b>Gereksiz/Spam</b> klasörüne bak.</li><li>Bu e-postayla zaten hesabın varsa yeni e-posta gelmez: giriş yap ya da parolanı sıfırla.</li><li>Ücretsiz e-posta servisi saatte birkaç e-postayla sınırlı; çok sık "yeniden gönder" deme.</li></ul>' +
        '<p class="md-err neg" role="alert"></p><p class="md-ok pos" role="status"></p><div class="row"><button type="button" class="btn" data-m="resend" data-email="' + esc(o.email) + '">Yeniden gönder</button>' + (!(prof && prof.result) ? '<button type="button" class="btn primary" data-m="profile-now">Bu arada yatırımcı profilimi çıkar</button>' : '') + '<button type="button" class="btn" data-m="mode-in">Giriş ekranına dön</button></div>';
      if (mode === 'reset') return '<h2>Parolamı unuttum</h2><form novalidate><p>Hesabının e-postasını yaz; parola sıfırlama bağlantısı gönderelim.</p><div class="field"><label for="acc-em">E-posta</label><input id="acc-em" type="email" autocomplete="email" required value="' + esc(o.email || '') + '"></div><p class="md-err neg" role="alert"></p><p class="md-ok pos" role="status"></p><div class="row"><button class="btn primary" type="submit">Bağlantı gönder</button><button type="button" class="btn" data-m="mode-in">Geri</button></div></form>';
      var up = mode === 'up';
      return tabs + '<h2>' + (up ? 'Ücretsiz hesap aç' : 'Hesabına giriş yap') + '</h2>' +
        (up ? '<p class="hint">Hesapla verilerin tüm cihazlarında eşitlenir ve yedeklenir. Hesap açmadan da siteyi kullanabilirsin.</p>' : '') +
        '<form novalidate data-mode="' + mode + '"><div class="field"><label for="acc-em">E-posta</label><input id="acc-em" type="email" autocomplete="email" required value="' + esc(o.email || '') + '"></div>' +
        '<div class="field"><label for="acc-pw">Parola</label><input id="acc-pw" type="password" autocomplete="' + (up ? 'new-password' : 'current-password') + '" required minlength="' + (up ? 8 : 1) + '">' + (up ? '<span class="hint">En az 8 karakter; harf ve rakam birlikte.</span>' : '') + '</div>' +
        (up ? '<div class="field"><label for="acc-pw2">Parola (tekrar)</label><input id="acc-pw2" type="password" autocomplete="new-password" required></div><label class="chk"><input type="checkbox" id="acc-onb" checked> Kayıttan sonra yatırımcı profilimi çıkar (10 kısa soru, atlanabilir)</label>' : '') +
        '<p class="md-err neg" role="alert"></p><div class="row"><button class="btn primary" type="submit">' + (up ? 'Kayıt ol' : 'Giriş yap') + '</button>' + (up ? '' : '<button type="button" class="btn link" data-m="mode-reset">Parolamı unuttum</button>') + '</div></form>' +
        '<p class="hint acct-priv">🔒 ' + PRIVACY + '</p>';
    }
    var cooldown = 0;
    function authModal(mode) {
      menuOpen = false; paint();
      var cur = { mode: mode || 'in', email: '' };
      client().catch(function (e) { X.toast('Hesap sistemi yüklenemedi: ' + e.message + ' (internet bağlantısını kontrol et). Site misafir olarak çalışmaya devam eder.'); closeModal(); });
      return openModal('Giriş yap veya kayıt ol', authHtml(cur.mode), function (act, t, bg) {
        var emEl = bg.querySelector('#acc-em'); if (emEl) cur.email = emEl.value.trim();
        if (act === 'mode-in' || act === 'mode-up' || act === 'mode-reset') { cur.mode = act.slice(5); setBody(authHtml(cur.mode, cur)); return; }
        if (act === 'profile-now') { closeModal(); lsSet(PEND_KEY, Object.assign({}, lsGet(PEND_KEY, {}), { onboard: true })); profileModal({ fromSignup: true }); return; }
        if (act === 'resend') {
          if (Date.now() < cooldown) { err(bg, 'Yeniden göndermek için ' + Math.ceil((cooldown - Date.now()) / 1000) + ' sn bekle.'); return; }
          cooldown = Date.now() + 60000;
          client().then(function (c) { return c.auth.resend({ type: 'signup', email: t.dataset.email, options: { emailRedirectTo: CFG.siteUrl } }); }).then(function (r) {
            if (r && r.error) throw r.error; err(bg, ''); var ok = bg.querySelector('.md-ok'); if (ok) ok.textContent = 'Doğrulama e-postası yeniden gönderildi.';
          }).catch(function (e) { err(bg, A.authMessage(e).msg); });
          return;
        }
        if (act !== 'submit') return;
        var em = (bg.querySelector('#acc-em') || {}).value || '', pw = (bg.querySelector('#acc-pw') || {}).value || '';
        if (!A.validEmail(em)) { err(bg, 'Geçerli bir e-posta adresi yaz.'); return; }
        em = em.trim();
        if (cur.mode === 'reset') {
          busyBtn(bg, true);
          client().then(function (c) { return c.auth.resetPasswordForEmail(em, { redirectTo: CFG.siteUrl }); }).then(function (r) {
            busyBtn(bg, false); if (r && r.error) throw r.error; err(bg, ''); var ok = bg.querySelector('.md-ok'); if (ok) ok.textContent = 'Hesap varsa ' + em + ' adresine sıfırlama bağlantısı gönderildi. Bağlantı seni buraya getirir ve yeni parola sorar.';
          }).catch(function (e) { busyBtn(bg, false); err(bg, A.authMessage(e).msg); });
          return;
        }
        if (cur.mode === 'up') {
          var pi = A.passwordIssue(pw); if (pi) { err(bg, pi); return; }
          if (pw !== ((bg.querySelector('#acc-pw2') || {}).value || '')) { err(bg, 'Parolalar aynı değil.'); return; }
          var onb = !!(bg.querySelector('#acc-onb') || {}).checked;
          busyBtn(bg, true);
          client().then(function (c) { return c.auth.signUp({ email: em, password: pw, options: { emailRedirectTo: CFG.siteUrl } }); }).then(function (r) {
            busyBtn(bg, false); if (r.error) throw r.error;
            lsSet(PEND_KEY, { onboard: onb, at: Date.now() });
            if (r.data && r.data.session) { closeModal(); X.toast('Hesabın açıldı, hoş geldin!'); return; } // doğrulama kapalıysa doğrudan giriş (afterSignIn anketi açar)
            cur.mode = 'sent'; setBody(authHtml('sent', { email: em }));
          }).catch(function (e) { busyBtn(bg, false); var m = A.authMessage(e); err(bg, m.msg); });
          return;
        }
        busyBtn(bg, true);
        client().then(function (c) { return c.auth.signInWithPassword({ email: em, password: pw }); }).then(function (r) {
          busyBtn(bg, false); if (r.error) throw r.error; closeModal(); X.toast('Giriş yapıldı: ' + em);
        }).catch(function (e) {
          busyBtn(bg, false); var m = A.authMessage(e); err(bg, m.msg);
          if (m.code === 'unconfirmed') { var row = bg.querySelector('.row'); if (row && !row.querySelector('[data-m=resend]')) row.insertAdjacentHTML('beforeend', '<button type="button" class="btn" data-m="resend" data-email="' + esc(em) + '">Doğrulama e-postasını yeniden gönder</button>'); }
        });
      });
    }
    function newPasswordModal() {
      return openModal('Yeni parola belirle', '<h2>Yeni parola belirle</h2><form novalidate><div class="field"><label for="acc-np">Yeni parola</label><input id="acc-np" type="password" autocomplete="new-password" required></div><div class="field"><label for="acc-np2">Yeni parola (tekrar)</label><input id="acc-np2" type="password" autocomplete="new-password" required></div><p class="md-err neg" role="alert"></p><div class="row"><button class="btn primary" type="submit">Parolayı kaydet</button></div></form>', function (act, t, bg) {
        if (act !== 'submit') return;
        var p1 = bg.querySelector('#acc-np').value, p2 = bg.querySelector('#acc-np2').value, pi = A.passwordIssue(p1);
        if (pi) { err(bg, pi); return; } if (p1 !== p2) { err(bg, 'Parolalar aynı değil.'); return; }
        busyBtn(bg, true);
        client().then(function (c) { return c.auth.updateUser({ password: p1 }); }).then(function (r) { busyBtn(bg, false); if (r.error) throw r.error; closeModal(); X.toast('Parolan değişti.'); }).catch(function (e) { busyBtn(bg, false); err(bg, A.authMessage(e).msg); });
      });
    }
    function signOutModal(forceKeep) {
      menuOpen = false; paint();
      var unsynced = needsSync();
      var html = forceKeep
        ? '<h2>Değişikliklerin henüz hesabına gönderilemedi</h2><p class="notice warn">Bağlantı sorunu olabilir. Yine de çıkarsan bu cihazdaki değişikliklerin <b>şifreli gizli yedekte</b> saklanır ve bir sonraki girişinde hesabınla birleştirilir; hiçbir şey kaybolmaz. Ekranda yalnızca örnek veri görünür.</p>'
        : '<h2>Çıkış yapılsın mı?</h2><p>Çıkınca kişisel verilerin bu cihazın ekranından ve depolamasından kaldırılır; yalnızca örnek/tanıtım verisi görünür. Verilerin hesabında güvende; tekrar giriş yapınca geri gelir.</p>' + (unsynced ? '<p class="notice warn">Henüz buluta gönderilmemiş değişiklikler var. Çıkmadan önce eşitlenmeye çalışılacak.</p>' : '');
      return openModal('Çıkış yap', html + '<p class="md-err neg" role="alert"></p><div class="row"><button type="button" class="btn primary" data-m="do">' + (forceKeep ? 'Yine de çık (gizli yedekle)' : 'Çıkış yap') + '</button><button type="button" class="btn" data-m="close">Vazgeç</button></div>', function (act, t, bg) {
        if (act !== 'do') return;
        t.disabled = true; var uid = user && user.id;
        var pre = !forceKeep && unsynced && meta.decided && !meta.paused && navigator.onLine !== false
          ? syncNow().then(function () { if (busy) return new Promise(function (r) { setTimeout(r, 2500); }).then(syncNow); }).catch(function () { }) : Promise.resolve();
        pre.then(function () {
          if (!forceKeep && needsSync()) { closeModal(); setTimeout(function () { signOutModal(true); }, 50); return null; }
          var keep = needsSync();
          return client().then(function (c) { return c.auth.signOut({ scope: 'local' }); }).catch(function () { }).then(function () {
            user = null; signedHandled = null; status = { kind: 'guest' }; stopPoll();
            try { localStorage.removeItem(AUTH_STORE); } catch (e) { /* */ }
            closeModal();
            return hideLocal({ userId: uid, keep: keep, reason: 'çıkış (eşitlenmemiş değişiklikler)' });
          }).then(function () { X.toast('Çıkış yapıldı. Kişisel verilerin bu cihazdan kaldırıldı.'); setTimeout(function () { location.reload(); }, 700); });
        });
      });
    }

    /* ---------- Yatırımcı profili ---------- */
    function profileHtml(a, missingIds) {
      a = Object.assign(A.defaults(), a || {});
      var miss = {}; (missingIds || []).forEach(function (m) { miss[m] = 1; });
      var h = '<h2>Yatırımcı profilin</h2><p class="hint">10 kısa soru. Cevaplarına göre risk puanın ve profilin (Muhafazakâr / Dengeli / Agresif) çıkar; sana uygun hazır portföyler bu profille oluşturulur. İstediğin zaman Ayarlar\'dan değiştirebilirsin.</p><form class="acct-quiz" novalidate>';
      A.QUESTIONS.forEach(function (q, i) {
        h += '<fieldset class="acct-q' + (miss[q.id] ? ' miss' : '') + '"><legend><span class="qn">' + (i + 1) + '</span> ' + esc(q.q) + '</legend>' + q.opts.map(function (o) {
          return '<label class="acct-opt"><input type="radio" name="q-' + q.id + '" value="' + esc(o[0]) + '"' + (a[q.id] === o[0] ? ' checked' : '') + '> <span>' + esc(o[1]) + '</span></label>';
        }).join('') + '</fieldset>';
      });
      h += '<fieldset class="acct-q"><legend><span class="qn">11</span> Yaklaşık ne kadarla başlamayı düşünüyorsun? <small>(isteğe bağlı)</small></legend><input id="acc-amt" inputmode="decimal" placeholder="ör. 100.000 TL — boş bırakırsan portföyler yüzde olarak gösterilir" value="' + (a.amountK ? esc(window.Money.format(a.amountK, { symbol: false, noDecimals: true })) : '') + '"></fieldset>';
      h += '<p class="md-err neg" role="alert">' + (missingIds && missingIds.length ? missingIds.length + ' soru cevapsız (kırmızı işaretli).' : '') + '</p><div class="row"><button class="btn primary" type="submit">Profilimi oluştur</button><button type="button" class="btn" data-m="skip">Şimdilik geç</button></div></form>';
      return h;
    }
    function readAnswers(bg) {
      var a = {}; A.QUESTIONS.forEach(function (q) { var c = bg.querySelector('input[name="q-' + q.id + '"]:checked'); if (c) a[q.id] = c.value; });
      var t = (bg.querySelector('#acc-amt') || {}).value || ''; if (t.trim()) { var k = window.Money.parse(t); if (k != null && k >= 100000) a.amountK = k; else a.amountBad = true; }
      return a;
    }
    function resultHtml(r) {
      var pos = Math.max(2, Math.min(98, r.riskScore));
      return '<h2>Profilin: ' + esc(r.label) + '</h2><div class="acct-gauge" aria-label="Risk puanı ' + r.riskScore + ' / 100"><div class="acct-gbar"><span style="left:' + pos + '%"></span></div><div class="acct-glab"><span>Muhafazakâr</span><span>Dengeli</span><span>Agresif</span></div></div>' +
        '<p><b>Risk puanı: ' + r.riskScore + ' / 100</b> · ' + esc(r.mix) + '</p><ul>' + r.explain.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
        '<p class="hint">Bu bir yönlendirmedir, yatırım tavsiyesi değildir. Profilini istediğin zaman Ayarlar → Yatırımcı profilim\'den güncelleyebilirsin.</p>';
    }
    function compactResult(r) { return { profile: r.profile, label: r.label, riskScore: r.riskScore, raw: r.raw, capped: r.capped, explain: r.explain, mix: r.mix, at: new Date().toISOString() }; }
    function profileModal(o) {
      o = o || {}; menuOpen = false; paint();
      return openModal('Yatırımcı profili', profileHtml(prof && prof.answers), function (act, t, bg) {
        if (act === 'skip') { if (!(prof && prof.result)) { prof = { skipped: true, at: new Date().toISOString() }; lsSet(PROF_KEY, prof); pushProfile(); } closeModal(); if (o.fromSignup) X.toast('Profil sorularını istediğin zaman Ayarlar → Yatırımcı profilim\'den doldurabilirsin.'); return; }
        if (act === 'models') { closeModal(); models.started = false; models.items = null; location.hash = '#ozet'; X.render(); setTimeout(function () { var el = document.getElementById('acct-models'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); }, 80); return; }
        if (act !== 'submit') return;
        var a = readAnswers(bg); if (a.amountBad) { err(bg, 'Başlangıç tutarı en az 1.000 TL olmalı ya da boş bırak.'); return; }
        var r = A.score(a);
        if (!r.ok) { setBody(profileHtml(a, r.missing)); var first = modalEl && modalEl.querySelector('.acct-q.miss'); if (first && first.scrollIntoView) first.scrollIntoView({ block: 'center' }); return; }
        prof = { answers: r.answers, result: compactResult(r), at: new Date().toISOString(), skipped: false };
        lsSet(PROF_KEY, prof); pushProfile(); models.items = null; models.started = false;
        setBody(resultHtml(r) + '<div class="row"><button type="button" class="btn primary" data-m="models">Profilime uygun hazır portföyleri gör</button><button type="button" class="btn" data-m="close">Kapat</button></div>');
        X.render();
      }, true);
    }
    function profRow(r) { return { user_id: user.id, answers: (prof && prof.answers) || {}, result: (prof && prof.result) || {}, profile: prof && prof.result ? prof.result.profile : null, risk_score: prof && prof.result ? prof.result.riskScore : null, skipped: !!(prof && prof.skipped && !prof.result) }; }
    function pushProfile() {
      if (!user || !sb || !prof) { if (prof) { prof.pendingPush = true; lsSet(PROF_KEY, prof); } return Promise.resolve(); }
      return sb.from(CFG.profileTable).upsert(profRow(), { onConflict: 'user_id' }).then(function (r) {
        if (r.error) throw r.error; prof.pendingPush = false; prof.userId = user.id; lsSet(PROF_KEY, prof);
      }).catch(function (e) { prof.pendingPush = true; lsSet(PROF_KEY, prof); var c = A.classify(e); if (c.kind === 'not-ready') setStatus('not-ready', c.msg); else console.warn('profil', c.msg); });
    }
    /* Girişte: buluttaki profil daha yeniyse al; yereldeki yeniyse (ya da bulutta yoksa) gönder */
    function syncProfile() {
      if (!user || !sb) return Promise.resolve();
      if (prof && prof.userId && prof.userId !== user.id) { prof = null; lsSet(PROF_KEY, null); }
      return sb.from(CFG.profileTable).select('answers,result,profile,risk_score,skipped,updated_at').eq('user_id', user.id).maybeSingle().then(function (r) {
        if (r.error) throw r.error;
        var row = r.data, cloudAt = row && row.result && row.result.at ? Date.parse(row.result.at) : row ? Date.parse(row.updated_at) : 0, localAt = prof && prof.at ? Date.parse(prof.at) : 0;
        if (row && (row.profile || row.skipped) && (!prof || cloudAt > localAt && !prof.pendingPush)) { prof = { answers: row.answers || {}, result: row.profile ? row.result : null, skipped: !!row.skipped, at: row.result && row.result.at || row.updated_at, userId: user.id }; lsSet(PROF_KEY, prof); return; }
        if (prof && (prof.result || prof.skipped)) return pushProfile();
      }).catch(function (e) { var c = A.classify(e); if (c.kind === 'not-ready') setStatus('not-ready', c.msg); });
    }

    /* ---------- Bulut eşitleme ---------- */
    function api() {
      var uid = user.id, T = CFG.stateTable;
      return {
        get: function () { return sb.from(T).select('data,version,updated_at').eq('user_id', uid).maybeSingle().then(function (r) { if (r.error) throw r.error; return r.data; }); },
        insert: function (data, c) { return sb.from(T).insert({ user_id: uid, data: data, version: 1, schema: data.schema || null, device: device(), counts: c }).select('version').single().then(function (r) { if (r.error) { if (r.error.code === '23505') return null; throw r.error; } return r.data; }); },
        update: function (data, c, v) { return sb.from(T).update({ data: data, version: v + 1, schema: data.schema || null, device: device(), counts: c }).eq('user_id', uid).eq('version', v).select('version').then(function (r) { if (r.error) { if (r.error.code === '40001') return null; throw r.error; } return r.data && r.data.length ? r.data[0] : null; }); }
      };
    }
    function schedule(ms) { clearTimeout(timer); timer = setTimeout(function () { syncNow().catch(function () { }); }, ms); }
    function onSaved() { if (!user || !meta.decided || meta.paused || busy) return; if (status.kind !== 'pending') { status = { kind: navigator.onLine === false ? 'offline' : 'pending' }; var el = document.getElementById('acct'); if (el) el.innerHTML = headerHtml(); } schedule(2500); }
    function failed(e) {
      busy = false; var c = A.classify(e);
      setStatus(c.kind === 'offline' ? 'offline' : c.kind === 'not-ready' ? 'not-ready' : 'error', c.msg);
      if (c.kind === 'conflict' || c.kind === 'offline') schedule(30000);
      if (c.kind === 'auth' && sb) sb.auth.refreshSession().then(function (r) { if (!r.error) schedule(1000); }).catch(function () { });
      return null;
    }
    function syncNow() {
      if (!user || !sb) return Promise.resolve(null);
      if (busy) { schedule(1500); return Promise.resolve(null); }
      if (navigator.onLine === false) { setStatus('offline'); return Promise.resolve(null); }
      if (!meta.decided) return initial();
      if (meta.paused) return Promise.resolve(null);
      busy = true; if (status.kind !== 'syncing') setStatus('syncing');
      var before = JSON.stringify(X.state()), startMeta = Object.assign({}, meta);
      return A.syncRound({ local: X.state(), meta: startMeta, api: api(), SM: SM, validate: function (s) { return S.validateState(s); }, now: Date.now(), allowCreate: true }).then(function (res) {
        if (res.state) {
          if (JSON.stringify(X.state()) !== before) { busy = false; schedule(400); return null; } // eşitleme sırasında değişiklik yapıldı: bir sonraki turda birleşir
          return X.snapshot('Bulut eşitlemesi öncesi').then(function () { X.replaceState(res.state); return finish(res); });
        }
        return finish(res);
      }).catch(failed);
    }
    function finish(res) {
      meta = Object.assign(meta, res.meta, { userId: user.id, decided: true }); delete meta.paused; saveMeta();
      if (res.conflicts && res.conflicts.length) {
        var list = res.conflicts.map(function (c) { return { at: Date.now(), label: c.label, kept: c.kept, reason: c.reason, local: c.local, remote: c.remote }; }).concat(lsGet(CONF_KEY, [])).slice(0, 100); lsSet(CONF_KEY, list);
        X.toast(res.conflicts.length + ' kayıt iki yerde farklı değiştirilmişti: yenisi tutuldu, diğeri Ayarlar → Hesap\'taki çakışma listesinde saklı.');
      } else if (res.action === 'pulled' || (res.action === 'merged' && res.state)) X.toast('Diğer cihazındaki değişiklikler alındı.');
      busy = false; setStatus('ok'); if (prof && prof.pendingPush) pushProfile(); return res;
    }
    /* İlk giriş: buluttaki ve bu cihazdaki veriye göre karar (veri asla sessizce kaybolmaz) */
    function initial() {
      if (!user || !sb) return Promise.resolve(null);
      busy = true; setStatus('syncing', 'Hesabın kontrol ediliyor…');
      return api().get().then(function (remote) { busy = false; return vaultStep(remote).then(function () { return remote; }); }).then(function (remote) {
        var local = X.state(), d = A.decideInitial({ local: local, remote: remote, meta: meta, userId: user.id });
        var base = { userId: user.id, decided: true, lastSyncAt: 0 };
        if (d.action === 'sync') { meta.decided = true; saveMeta(); return syncNow(); }
        if (d.action === 'new') {
          var p = local.isExample ? X.snapshot('Hesaba geçmeden önce (örnek veri)').then(function () { X.replaceFresh(S.emptyState(), null); }) : Promise.resolve();
          return p.then(function () { meta = Object.assign(base, { version: 0, pushedHash: null }); saveMeta(); return syncNow(); });
        }
        if (d.action === 'bind-empty') {
          var p2 = local.isExample ? X.snapshot('Hesaba geçmeden önce (örnek veri)').then(function () { X.replaceState(A.withLocal(S.validateState(JSON.parse(JSON.stringify(remote.data))), local)); }) : Promise.resolve();
          return p2.then(function () { meta = Object.assign(base, { version: remote.version, pushedHash: A.payloadHash(X.state()) }); saveMeta(); setStatus('ok'); });
        }
        if (d.action === 'pull' || d.action === 'same-content') {
          return X.snapshot('Hesaptaki veri alınmadan önce').then(function () {
            var st = A.withLocal(S.validateState(JSON.parse(JSON.stringify(remote.data))), local); if (remote.data._sync) st._sync = remote.data._sync;
            X.replaceState(st); meta = Object.assign(base, { version: remote.version, pushedHash: A.payloadHash(X.state()), lastSyncAt: Date.now() }); saveMeta(); setStatus('ok');
            X.toast('Hesabındaki veriler bu cihaza alındı (' + A.countsText(d.remote) + ').');
          });
        }
        if (d.action === 'bind') { meta = Object.assign(base, { version: remote.version, pushedHash: A.payloadHash(local), lastSyncAt: Date.now() }); saveMeta(); setStatus('ok'); return null; }
        if (d.action === 'offer-upload') return uploadModal(d, remote);
        if (d.action === 'choose') return chooseModal(d, remote);
        return null;
      }).catch(failed);
    }
    function uploadModal(d, remote) {
      return openModal('Verilerini hesabına yükle', '<h2>Bu cihazdaki verilerin hesabına yüklensin mi?</h2><p>Bu cihazda <b>' + esc(A.countsText(d.local)) + '</b> var. Hesabın şu an boş.</p><p>Yüklersen verilerin bulutta yedeklenir ve diğer cihazlarında da görünür; bundan sonra değişiklikler kendiliğinden eşitlenir. Bu cihazdaki verilerin olduğu gibi kalır.</p><p class="hint">🔒 ' + PRIVACY + '</p>' +
        '<div class="row"><button type="button" class="btn primary" data-m="up">Hesabıma yükle (önerilen)</button><button type="button" class="btn" data-m="later">Şimdilik yükleme</button></div>', function (act) {
        if (act === 'up') { closeModal(); X.snapshot('Hesaba yüklemeden önce').then(function () { meta = { userId: user.id, decided: true, version: remote ? remote.version : 0, pushedHash: null, lastSyncAt: 0 }; saveMeta(); return syncNow(); }).then(function (r) { if (r && r.pushed) X.toast('Verilerin hesabına yüklendi (' + A.countsText(d.local) + ').'); }); }
        if (act === 'later') { closeModal(); meta = { userId: user.id, paused: true }; saveMeta(); setStatus('paused'); X.toast('Veriler yalnızca bu cihazda. İstediğin zaman hesap menüsünden "Verilerimi hesabıma yükle" diyebilirsin.'); }
      }).then(function () { if (!meta.decided && !meta.paused && user) { meta = { userId: user.id, paused: true }; saveMeta(); setStatus('paused'); } });
    }
    function chooseModal(d, remote) {
      var when = d.remoteAt ? new Date(d.remoteAt).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' }) + ' TSİ' : '—';
      return openModal('Hangi veriler kullanılsın?', '<h2>Hem bu cihazda hem hesabında veri var</h2><table class="acct-cmp"><tr><th>Bu cihazda</th><td>' + esc(A.countsText(d.local)) + '</td></tr><tr><th>Hesabında</th><td>' + esc(A.countsText(d.remote)) + ' <span class="hint">(son değişiklik ' + esc(when) + ')</span></td></tr></table>' +
        '<p>Ne seçersen seç, önce bu cihazın otomatik kopyası alınır; hiçbir veri sessizce kaybolmaz.</p>' +
        '<div class="acct-choices"><button type="button" class="btn primary" data-m="merge"><b>Birleştir (önerilen)</b><span>İki taraftaki tüm kayıtlar tutulur. Aynı kayıt iki yerde farklıysa yenisi kalır, diğeri çakışma listesinde saklanır.</span></button>' +
        '<button type="button" class="btn" data-m="cloud"><b>Hesabımdakini kullan</b><span>Bu cihazdaki veri, hesabındakiyle değiştirilir (bu cihazınki otomatik kopyada kalır).</span></button>' +
        '<button type="button" class="btn" data-m="local"><b>Bu cihazdakini kullan</b><span>Hesabındaki veri, bu cihazdakiyle değiştirilir (hesaptaki eski hâl bu cihazın otomatik kopyalarına kaydedilir).</span></button></div>' +
        '<div class="row"><button type="button" class="btn link" data-m="later">Şimdi karar verme (eşitleme bekler)</button></div>', function (act) {
        if (act === 'merge') { closeModal(); X.snapshot('Hesapla birleştirmeden önce').then(function () { meta = { userId: user.id, decided: true, version: -1, lastSyncAt: 0, pushedHash: null }; saveMeta(); return syncNow(); }).then(function (r) { if (r) X.toast('Birleştirildi: ' + A.countsText(A.counts(X.state())) + '.'); }); }
        if (act === 'cloud') {
          if (!confirm('Bu cihazdaki veri, hesabındakiyle değiştirilsin mi? (Bu cihazınki önce otomatik kopyaya alınır.)')) return;
          closeModal(); var local = X.state();
          X.snapshot('Hesaptaki veri alınmadan önce (bu cihazdaki veri)').then(function () { var st = A.withLocal(S.validateState(JSON.parse(JSON.stringify(remote.data))), local); if (remote.data._sync) st._sync = remote.data._sync; X.replaceState(st); meta = { userId: user.id, decided: true, version: remote.version, pushedHash: A.payloadHash(X.state()), lastSyncAt: Date.now() }; saveMeta(); setStatus('ok'); X.toast('Hesabındaki veriler bu cihaza alındı.'); });
        }
        if (act === 'local') {
          if (!confirm('Hesabındaki veri, bu cihazdakiyle değiştirilsin mi? (Hesaptaki eski hâl bu cihazın otomatik kopyalarına kaydedilir.)')) return;
          closeModal(); var old = null; try { old = S.validateState(JSON.parse(JSON.stringify(remote.data))); } catch (e) { old = remote.data; }
          X.addSnapshot(old, 'Hesaptaki eski veri (üzerine yazılmadan önce)').then(function () { meta = { userId: user.id, decided: true, version: remote.version, pushedHash: null, lastSyncAt: Date.now() }; saveMeta(); return syncNow(); }).then(function (r) { if (r && r.pushed) X.toast('Bu cihazdaki veriler hesabına yazıldı.'); });
        }
        if (act === 'later') closeModal();
      }, true).then(function () { if (!meta.decided && user) { meta = { userId: user.id, paused: true }; saveMeta(); setStatus('paused'); } });
    }
    function startPoll() { stopPoll(); poll = setInterval(function () { if (!user || document.hidden || busy) return; if (status.kind === 'not-ready') { if (meta.decided) syncNow(); else initial(); } else if (meta.decided && !meta.paused) syncNow(); }, 120000); }
    function stopPoll() { if (poll) clearInterval(poll); poll = null; clearTimeout(timer); }

    /* ---------- Hazır model portföyler (portföy oluşturucu ile) ---------- */
    function lab() { var a = X.aui(); return a && a.lab ? a.lab() : null; }
    function buildModels() {
      var LUI = lab(), L = window.Lab; if (!LUI || !LUI.quickBuild || !L || !(prof && prof.result)) return;
      var res = A.score(prof.answers); if (!res.ok) return;
      var vs = A.variants(res, L), run = ++models.runId, amountK = models.amountK != null ? models.amountK : (prof.answers.amountK || null);
      models.started = true; models.items = vs.map(function (v) { return { v: v, state: 'wait', step: 'Sırada…', J: null }; });
      vs.reduce(function (pr, v, i) {
        return pr.then(function () {
          if (run !== models.runId) return null;
          var it = models.items[i]; it.state = 'run'; it.step = 'Başlıyor…'; repaintModels();
          return LUI.quickBuild({ f: v.f, amountK: amountK, name: v.title, onStep: function (t) { it.step = t; repaintModels(); } }).then(function (J) {
            if (run !== models.runId) return; it.J = J; it.state = J && J.rec ? 'done' : 'err'; it.step = J && J.error || ''; repaintModels();
          });
        });
      }, Promise.resolve());
    }
    function repaintModels() { var el = document.getElementById('acct-models'); if (el) el.outerHTML = modelsHtml(false); }
    function fmtN(x) { return x == null || !isFinite(x) ? '—' : x.toLocaleString('tr-TR', { maximumFractionDigits: Math.abs(x) >= 1 ? 2 : 4 }); }
    function pctTxt(x) { return x == null || !isFinite(x) ? '—' : (x < 0 ? '−' : '') + '%' + Math.abs(x * 100).toFixed(1).replace('.', ','); }
    function modelCard(it, i) {
      var v = it.v, h = '<article class="card acct-model"><h3>' + esc(v.title) + '</h3><p class="hint">' + esc(v.why) + '</p>';
      if (it.state === 'wait' || it.state === 'run') return h + '<p class="muted"><span class="spinner"></span> ' + esc(it.step || 'Hazırlanıyor…') + '</p></article>';
      if (it.state === 'err' || !it.J || !it.J.rec) return h + '<p class="neg">' + esc(it.step || 'Oluşturulamadı.') + '</p><button type="button" class="btn small" data-acc="models-rebuild">Yeniden dene</button></article>';
      var rec = it.J.rec, sc = rec.score || {}, R = rec.risk || {}, pos = (rec.positions || []).slice().sort(function (a, b) { return b.weightBp - a.weightBp; });
      var saved = lab() && lab().isSaved && lab().isSaved(rec.id);
      h += '<div class="acct-mstats"><div><span class="hint">Skor</span><b class="acct-score g-' + esc(sc.grade || 'x') + '">' + (sc.total == null ? 'Veri yetersiz' : sc.total + ' · ' + esc(sc.grade || '')) + '</b></div><div><span class="hint">Geçmiş yıllık getiri (CAGR)</span><b>' + pctTxt(R.cagr) + '</b></div><div><span class="hint">En büyük düşüş</span><b>' + pctTxt(R.btMdd != null ? R.btMdd : R.mdd) + '</b></div><div><span class="hint">Varlık</span><b>' + pos.length + (rec.cashBp ? ' + nakit %' + Math.round(rec.cashBp / 100) : '') + '</b></div></div>';
      h += '<div class="table-wrap"><table class="stack acct-mt"><thead><tr><th>Varlık</th><th>Pay</th><th>Durum</th><th>Stop</th><th>Hedef 1</th></tr></thead><tbody>' + pos.slice(0, 8).map(function (p) {
        var e = p.entry || {}; return '<tr><td>' + esc(String(p.name).slice(0, 48)) + '</td><td>%' + (p.weightBp / 100).toFixed(1).replace('.', ',') + '</td><td><span class="pill ' + (e.code === 'now' || e.code === 'trail' ? 'ok' : 'warn') + '">' + esc(e.label || '—') + '</span></td><td>' + fmtN(e.stop) + '</td><td>' + fmtN(e.t1) + '</td></tr>';
      }).join('') + '</tbody></table></div>' + (pos.length > 8 ? '<p class="hint">+' + (pos.length - 8) + ' varlık daha (raporda).</p>' : '');
      h += '<div class="row"><button type="button" class="btn" data-acc="model-open" data-i="' + i + '">Raporu aç · geçmiş ve gelecek analizi</button>' + (saved ? '<a class="btn" href="#analiz/portfoylerim/' + esc(rec.id) + '">Kayıtlı portföyü aç</a>' : '<button type="button" class="btn primary" data-acc="model-save" data-i="' + i + '">Kaydet ve takibe al</button>') + '</div></article>';
      return h;
    }
    function modelsHtml(autostart) {
      var h = '<section class="card acct-models" id="acct-models"><h2>Profiline göre hazır portföyler</h2>';
      if (!(prof && prof.result)) return h + '<p>Yatırımcı profilini çıkarınca, portföy oluşturucu sana uygun 3 model portföyü canlı verilerle hazırlar: skorları, alım bölgeleri, stop ve hedef seviyeleriyle.</p><button type="button" class="btn primary" data-acc="profile">Yatırımcı profilimi çıkar (10 soru)</button></section>';
      if (autostart && !models.started) setTimeout(buildModels, 50);
      var amt = models.amountK != null ? models.amountK : prof.answers && prof.answers.amountK;
      h += '<p class="hint">Profilin: <b>' + esc(prof.result.label) + '</b> (risk puanı ' + prof.result.riskScore + '). Portföy oluşturucu her modeli canlı fiyatlarla kurar; ağırlıklar yüzde olarak verilir. Tutar yazarsan TL ve adet hesaplanır. Bunlar model portföylerdir, gerçek varlıklarına dokunulmaz; yatırım tavsiyesi değildir.</p>' +
        '<div class="row acct-amt"><label for="acct-mamt">Tutar (isteğe bağlı)</label><input id="acct-mamt" inputmode="decimal" placeholder="ör. 100.000" value="' + (amt ? esc(window.Money.format(amt, { symbol: false, noDecimals: true })) : '') + '"><button type="button" class="btn small" data-acc="models-rebuild">' + (models.started ? 'Yeniden oluştur' : 'Oluştur') + '</button></div>';
      if (!models.items) h += models.started ? '' : '<p class="muted">Modeller hazırlanmadı. "Oluştur"a bas.</p>';
      else h += '<div class="grid acct-mgrid">' + models.items.map(modelCard).join('') + '</div>';
      return h + '</section>';
    }

    /* ---------- Ana sayfa: misafir tanıtımı ve yeni kullanıcı paneli ---------- */
    function heroHtml() {
      var st = X.state(), ex = st && st.isExample;
      return '<section class="card acct-hero" aria-labelledby="acct-hero-h">' +
        '<h2 id="acct-hero-h">Finans Pusulası nedir?</h2><p class="acct-lead">Bütçeni, birikimini ve <b>helal (katılım esaslı)</b> portföyünü tek yerde yönet: her gün ne alıp satman, neyi beklemen gerektiğini gerekçesiyle gösterir.</p>' +
        '<ul class="acct-feats"><li><b>📌 Bugün ne yapmalıyım?</b><span>Al, ekle, azalt, bekle kararları; alım bölgesi, stop ve hedef seviyeleriyle.</span></li><li><b>🧭 Portföy oluşturucu</b><span>Profiline göre skorlu portföy, geçmiş getiri ve gelecek senaryoları.</span></li><li><b>📊 Bütçe ve hedefler</b><span>Gelir-gider, kartlar, acil fon ve hedeflerine giden yol.</span></li><li><b>📄 Raporlar</b><span>PDF ve Excel raporlar, seans raporları, haber ve uyarılar.</span></li></ul>' +
        '<p class="hint">' + (ex ? 'Şu an <b>örnek veri</b> görüyorsun; istediğin gibi gezebilirsin. ' : '') + 'Giriş yapmadan yalnızca tanıtım/örnek veri görünür; kişisel veriler gösterilmez. Giriş yapınca kendi verilerin hesabından yüklenir ve tüm cihazlarında eşitlenir. ' + (ex ? '' : '<b>Giriş yapmadan girdiğin veriler bu oturumdan sonra gösterilmez</b> (giriş yapınca hesabına aktarabilirsin).') + '</p>' +
        '<div class="row"><button type="button" class="btn primary" data-acc="open-up">Ücretsiz hesap aç</button><button type="button" class="btn" data-acc="profile">Yatırımcı profilimi çıkar</button><button type="button" class="btn" data-acc="open">Giriş yap</button></div></section>';
    }
    function todoList() {
      var s = X.state() || {}, t = lsGet(TODO_KEY, {}) || {};
      var items = [
        { done: !!(prof && prof.result), txt: 'Yatırımcı profilini çıkar', act: 'profile' },
        { done: (s.cashMoves || []).length > 0, txt: 'Yatırım nakdini gir (Portföy → Nakit)', href: '#portfoy/nakit' },
        { done: (s.trades || []).length > 0, txt: 'İlk alım-satımını ekle (ya da aracı kurum dökümünü aktar)', href: '#portfoy/islemler' },
        { done: (s.goals || []).some(function (g) { return g && g.target > 0; }), txt: 'Hedeflerini belirle (ev, emeklilik…)', href: '#portfoy/hedefler' },
        { done: !!t.today, txt: '"Bugün ne yapmalıyım?" panelini dene', act: 'todo-today' }
      ];
      var n = items.filter(function (x) { return x.done; }).length;
      return '<section class="card acct-todo"><h2>Başlangıç listesi <span class="muted">' + n + '/' + items.length + '</span></h2><div class="progress"><span style="width:' + Math.round(n / items.length * 100) + '%"></span></div><ol>' + items.map(function (x) {
        var inner = x.done ? '<s>' + esc(x.txt) + '</s>' : x.href ? '<a href="' + x.href + '">' + esc(x.txt) + '</a>' : '<button type="button" class="btn link" data-acc="' + x.act + '">' + esc(x.txt) + '</button>';
        return '<li class="' + (x.done ? 'done' : '') + '"><span class="acct-ck" aria-hidden="true">' + (x.done ? '✓' : '') + '</span>' + inner + (x.done ? ' <span class="sr">(tamam)</span>' : '') + '</li>';
      }).join('') + '</ol></section>';
    }
    function wantsWelcome() { var s = X.state(); if (!(user && s && !s.isExample)) return false; var c = A.counts(s); return Object.keys(c).every(function (k) { return k === 'sanalPortfoy' || !c[k]; }); } // yalnız kayıtlı sanal portföy varken de hoş geldin paneli kalır
    function welcomePage() {
      var h = '<h1>Hoş geldin' + (user && user.email ? ', ' + esc(shortName()) : '') + ' 👋</h1>';
      if (status.kind === 'not-ready') h += '<div class="notice warn">' + esc(status.msg || 'Hesap sistemi hazırlanıyor.') + '</div>';
      h += '<div class="grid two acct-wgrid"><section class="card"><h2>Panelin hazır</h2><p>Hesabın açık ve henüz veri yok. Aşağıda profiline göre hazır portföyler var; beğendiğini <b>Kaydet ve takibe al</b> ile izlemeye başla. Kendi varlıklarını girdikçe Ana sayfa kişisel özetine dönüşür.</p>' +
        '<div class="row"><a class="btn" href="#portfoy/nakit">Nakit ekle</a><a class="btn" href="#portfoy/islemler">Alım-satım ekle</a><a class="btn" href="#veri">Belgeden aktar</a><a class="btn" href="#butce">Gelir ve gider gir</a></div><p class="hint">🔒 ' + PRIVACY + '</p></section>' + todoList() + '</div>';
      h += modelsHtml(true);
      return h;
    }
    function homeTop() {
      if (!user) return heroHtml();
      if (user && status.kind === 'not-ready') return '<div class="notice warn">☁ ' + esc(status.msg) + '</div>';
      if (user && meta.paused) return '<div class="notice">☁ Verilerin henüz hesabına yüklenmedi; yalnızca bu cihazda. <button type="button" class="btn small primary" data-acc="upload">Hesabıma yükle</button></div>';
      return '';
    }

    /* ---------- Ayarlar kartları ---------- */
    function settingsCards() {
      var h = '<section class="card acct-set"><h2>Hesap ve bulut eşitleme</h2>';
      if (!user) h += '<p>Giriş yapmadın: yalnızca tanıtım/örnek veri gösteriliyor, kişisel veri yok. Giriş yapınca verilerin hesabından yüklenir ve tüm cihazlarında eşitlenir.</p><div class="row"><button type="button" class="btn primary" data-acc="open-up">Kayıt ol</button><button type="button" class="btn" data-acc="open">Giriş yap</button></div>';
      else {
        var conf = lsGet(CONF_KEY, []) || [];
        h += '<p>Hesap: <b>' + esc(user.email || '') + '</b></p><p><span class="acct-dot ' + dotCls() + '" aria-hidden="true"></span> ' + esc(statusText()) + (status.msg && status.kind !== 'ok' ? ' — ' + esc(status.msg) : '') + '</p>' +
          (meta.decided ? '<p class="hint">Buluttaki sürüm: ' + (meta.version > 0 ? meta.version : '—') + (meta.lastSyncAt ? ' · son eşitleme ' + esc(new Date(meta.lastSyncAt).toLocaleString('tr-TR')) : '') + ' · Bu cihazda: ' + esc(A.countsText(A.counts(X.state()))) + '</p>' : '') +
          '<div class="row">' + (meta.paused ? '<button type="button" class="btn primary" data-acc="upload">Verilerimi hesabıma yükle</button>' : '<button type="button" class="btn" data-acc="sync">Şimdi eşitle</button>') + '<button type="button" class="btn" data-acc="pw-change">Parolamı değiştir</button><button type="button" class="btn" data-acc="signout">Çıkış yap</button></div>' +
          (conf.length ? '<details class="fold"><summary>Çakışmalar (' + conf.length + ')</summary><div class="fold-body"><p class="hint">Aynı kayıt iki yerde farklı değiştirildiğinde yenisi tutuldu; diğer sürüm burada saklı.</p><ul>' + conf.slice(0, 30).map(function (c) { return '<li>' + esc(new Date(c.at).toLocaleString('tr-TR')) + ' · ' + esc(c.label) + ' — tutulan: ' + (c.kept === 'local' ? 'bu cihazdaki' : 'buluttaki') + '</li>'; }).join('') + '</ul><button type="button" class="btn small" data-acc="conf-clear">Listeyi temizle</button></div></details>' : '');
      }
      h += '<p class="hint">🔒 ' + PRIVACY + ' Bildirim ayarların, uygulama kilidi ve GitHub ile şifreli eşitleme bu cihaza özeldir.</p></section>';
      h += '<section class="card acct-set"><h2>Yatırımcı profilim</h2>';
      if (prof && prof.result) { var r = prof.result; h += '<p><b>' + esc(r.label) + '</b> · risk puanı ' + r.riskScore + ' / 100</p><ul class="hint">' + (r.explain || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul><p class="hint">Güncelleme: ' + esc(new Date(prof.at).toLocaleDateString('tr-TR')) + (user ? '' : ' · yalnızca bu cihazda (giriş yapınca hesabına kaydedilir)') + '</p><div class="row"><button type="button" class="btn" data-acc="profile">Profili düzenle</button><button type="button" class="btn" data-acc="models-here">Hazır portföyleri göster</button></div>'; }
      else h += '<p>Henüz profilin yok. 10 kısa soruyla risk puanını ve sana uygun portföy tipini çıkar.</p><button type="button" class="btn primary" data-acc="profile">Profilimi çıkar</button>';
      h += '</section>';
      if (models.showInSettings) h += modelsHtml(true);
      return h;
    }

    /* ---------- Tıklamalar ---------- */
    function onClick(e) {
      var t = e.target.closest('[data-acc]');
      if (!t) { if (menuOpen && !e.target.closest('#acct')) { menuOpen = false; paint(); } return; }
      var act = t.dataset.acc;
      if (act === 'open') return authModal('in');
      if (act === 'open-up') return authModal('up');
      if (act === 'menu') { menuOpen = !menuOpen; paint(); return; }
      if (act === 'close') { menuOpen = false; paint(); return; }
      if (act === 'sync') { menuOpen = false; client().then(function () { meta.decided ? syncNow() : initial(); }); paint(); return; }
      if (act === 'upload') { menuOpen = false; meta = { userId: user && user.id }; saveMeta(); initial(); return; }
      if (act === 'signout') return signOutModal();
      if (act === 'profile') return profileModal();
      if (act === 'pw-change') return newPasswordModal();
      if (act === 'hero-close') { lsSet(HERO_KEY, true); X.render(); return; }
      if (act === 'todo-today') { var tt = lsGet(TODO_KEY, {}) || {}; tt.today = true; lsSet(TODO_KEY, tt); location.hash = '#ozet'; X.render(); setTimeout(function () { var el = document.querySelector('.today-card,#today'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); }, 80); return; }
      if (act === 'conf-clear') { lsSet(CONF_KEY, []); X.render(); return; }
      if (act === 'models-here') { models.showInSettings = true; X.render(); setTimeout(function () { var el = document.getElementById('acct-models'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); }, 60); return; }
      if (act === 'models-rebuild') {
        var inp = document.getElementById('acct-mamt'), txt = inp ? inp.value.trim() : '';
        if (txt) { var k = window.Money.parse(txt); if (k == null || k < 100000) { X.toast('Tutar en az 1.000 TL olmalı ya da boş bırak.'); return; } models.amountK = k; } else models.amountK = 0;
        buildModels(); return;
      }
      if (act === 'model-open' || act === 'model-save') {
        var it = models.items && models.items[+t.dataset.i]; if (!it || !it.J || !it.J.rec) return; var LUI = lab(); if (!LUI) return;
        if (act === 'model-open') { LUI.adopt(it.J); location.hash = '#analiz/olustur'; setTimeout(function () { var el = document.getElementById('lab-result'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); }, 120); }
        else { if (LUI.saveJob(it.J)) repaintModels(); }
        return;
      }
    }

    /* ---------- Başlangıç ---------- */
    function start() {
      document.addEventListener('click', onClick);
      paint();
      var ah = A.parseAuthHash(INITIAL_HASH);
      if (ah) {
        try { history.replaceState(null, '', location.pathname + location.search + '#ozet'); } catch (e) { /* */ }
        if (ah.error) {
          X.toast(/expired|invalid/i.test(ah.error) ? 'Bağlantının süresi dolmuş ya da geçersiz (daha önce kullanılmış olabilir). Yeniden giriş yap veya yeni bağlantı iste.' : 'Doğrulama tamamlanamadı: ' + ah.error);
          if (hasStoredSession()) client().then(function (c) { return c.auth.getSession(); }).catch(function (e) { console.warn('oturum', e && e.message); });
        }
        else if (ah.accessToken && ah.refreshToken) {
          client().then(function (c) { return c.auth.setSession({ access_token: ah.accessToken, refresh_token: ah.refreshToken }); }).then(function (r) {
            if (r.error) throw r.error;
            if (ah.type === 'recovery') newPasswordModal();
            else if (ah.type === 'signup' || ah.type === 'email' || ah.type === 'invite') X.toast('E-posta adresin doğrulandı, giriş yapıldı. Hoş geldin!');
          }).catch(function (e) { X.toast('Oturum açılamadı: ' + A.authMessage(e).msg); });
        }
      } else if (hasStoredSession()) {
        client().then(function (c) { return c.auth.getSession(); }).catch(function (e) { console.warn('oturum', e && e.message); });
      }
      window.addEventListener('online', function () { if (user) schedule(800); });
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && user && meta.decided && !meta.paused && (!meta.lastSyncAt || Date.now() - meta.lastSyncAt > 60000)) schedule(400); });
    }
    return {
      start: start, guard: guard, onSaved: onSaved, homeTop: homeTop, wantsWelcome: wantsWelcome, welcomePage: welcomePage, settingsCards: settingsCards, signedIn: function () { return !!user; }, cloudBacked: cloudBacked,
      profile: function () { return prof; }, token: function () { return user ? client().then(function (c) { return c.auth.getSession(); }).then(function (r) { return r && r.data && r.data.session ? r.data.session.access_token : null; }).catch(function () { return null; }) : Promise.resolve(null); }, openAuth: authModal, openProfile: profileModal, syncNow: syncNow,
      _debug: function () { return { user: user, meta: meta, status: status, prof: prof, models: models, busy: busy }; }
    };
  };
})();
