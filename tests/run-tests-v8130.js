/* v8.13.0 testleri: Yerleşik asistan (Assist) — niyet tanıma, rakam uydurmama (yalnız bağlamdaki sayılar), helal/spot kuralı,
 * "Açıkla" metinleri (Bugün öğesi ve senaryo), yapay zekâ bağlam metni (sır yok), Edge Function kaynağı (anahtar kodda yok, oturum ve CORS denetimi),
 * dosya yerleşimi ve sürüm. */
'use strict';
var fs = require('fs'), path = require('path');
module.exports.run = function () {
  var AS = require('../js/assist.js'), IB = require('../js/inbox.js');
  var ROOT = path.join(__dirname, '..'), tests = [];
  function test(name, fn) { tests.push({ name: name, fn: fn }); }
  function ok(c, msg) { if (!c) throw new Error(msg || 'koşul sağlanmadı'); }
  function eq(a, b, msg) { var X = JSON.stringify(a), Y = JSON.stringify(b); if (X !== Y) throw new Error((msg || '') + ' beklenen ' + Y + ', gelen ' + X); }
  function rd(f) { return fs.readFileSync(path.join(ROOT, f), 'utf8'); }
  function CTX() {
    return { today: '2026-12-01', pf: { mvTL: 101138, unrealizedTL: -1200.4, realizedTL: -3424.93, totalPLTL: -4625.33, tradeCount: 54, closedCount: 17,
      closed: [{ name: 'ENJSA', realizedTL: -912.5 }, { name: 'ASELS', realizedTL: 140 }],
      positions: [{ name: 'KTV — Kuveyt Türk Kira Sertifikaları', key: 'fund:KTV', units: 7000, mvTL: 58700, weight: 0.58, plTL: 310, plPct: 0.0053, halal: 'Uygun' }, { name: 'SPUS', key: 'us:SPUS', mvTL: 39400, weight: 0.39, plTL: -1510 }, { name: 'KRDMD', key: 'bist:KRDMD', mvTL: 3038, weight: 0.03, plTL: 0 }] },
      cash: { totalTL: 0 }, rules: { maxAssetPct: 30 },
      daily: { counts: { azalt: 2, al: 1, ekle: 1, bekle: 1 }, dataTo: '2026-12-01', cashTL: 0, total: 101138, items: [
        { id: 'd1', group: 'azalt', action: 'Azalt', name: 'KTV — Kuveyt Türk Kira Sertifikaları', key: 'fund:KTV', reasons: ['KTV: portföyün %58\'i', 'Tek varlık sınırı %30; bu varlık %58,0 ile sınırın üstünde.'], levels: { cur: 'TRY' }, price: 8.46, amountTL: 28900, amountNote: 'Sınıra inmek için 28.900 ₺', conf: { label: 'Yüksek' }, dataDate: '2026-12-01', link: '#analiz/varlik/fund:KTV' },
        { id: 'd2', group: 'ekle', action: 'Ekle', name: 'KPC', key: 'fund:KPC', reasons: ['KPC', 'Fiyat alım bölgesinde'], levels: { cur: 'TRY', lo: 17.8, hi: 18.2, stop: 17.37, t1: 19.5, rr: 2.3 }, price: 18, amountTL: 22400, units: 1244, conf: { label: 'Orta' }, dataDate: '2026-12-01', link: '#analiz/varlik/fund:KPC' },
        { id: 'd3', group: 'bekle', action: 'Bekle', name: 'KRDMD', key: 'bist:KRDMD', reasons: ['KRDMD', '39,65 TL kırılırsa alım planı var.'], levels: { cur: 'TRY', lo: 39.65, hi: 39.65 }, price: 37.34, conf: { label: 'Orta' }, dataDate: '2026-12-01' }] },
      scen: { list: [], pending: false }, saved: [{ name: 'Dengeli model', score: 82, grade: 'B', cagr: 0.434, mdd: -0.037, amountK: 0 }] };
  }
  function nums(t) { return (t.match(/\d[\d.]*,?\d*/g) || []); }

  test('Niyet: bugün / varlık (kod ve kısa ad) / kâr-zarar / nakit / risk / profil / kayıtlı / senaryo / selam / anlaşılmayan', function () {
    var c = CTX(), I = function (q) { return AS.answer(q, c).intent; };
    eq([I('Bugün ne yapmalıyım?'), I('KTV için ne yapmalıyım'), I('kpc'), I('Ne kadar kâr ettim?'), I('nakdim ne kadar'), I('risk dağılımım nasıl'), I('profilim ne'), I('kayıtlı portföylerim'), I('devalüasyon olursa ne olur'), I('merhaba'), I('hava nasıl'), I('portföyüm nasıl')],
      ['today', 'asset', 'asset', 'pl', 'cash', 'risk', 'profile', 'saved', 'scen', 'help', 'unknown', 'pf']);
  });
  test('Helal/spot kuralı: kripto, vadeli, kaldıraç, faiz soruları reddedilir ve helal alternatifler söylenir (varlık adı geçse bile)', function () {
    var c = CTX();
    ['bitcoin alayım mı', 'vadeli işlem yapsam', 'kaldıraçlı KTV alırım', 'mevduat faizi mi', 'tahvil alsam'].forEach(function (q) { var r = AS.answer(q, c); eq(r.intent, 'haram', q); ok(/helal ve spot/.test(r.md) && /katılım fonları/.test(r.md), q); });
  });
  test('Rakam uydurmaz: kâr-zarar cevabındaki her sayı bağlamdan gelir (−3.425 ₺, −1.200 ₺, −4.625 ₺, en iyi/zayıf, kapananlar)', function () {
    var c = CTX(), md = AS.answer('ne kadar zarar ettim', c).md;
    ['−3.425 ₺', '−1.200 ₺', '−4.625 ₺', '+310 ₺', '−1.510 ₺', '−913 ₺', '+140 ₺'].forEach(function (x) { ok(md.indexOf(x) >= 0, x); });
    var allowed = ['3.425', '1.200', '4.625', '310', '1.510', '913', '140'];
    nums(md.replace(DISC_RX, '')).forEach(function (n) { ok(allowed.indexOf(n.replace(/,$/, '')) >= 0, 'beklenmeyen sayı ' + n); });
  });
  var DISC_RX = /_Yerleşik asistan:[^_]*_/;
  test('Boş/örnek veri: rakam yerine yönlendirme; panel hesaplanmadıysa "henüz hesaplanmadı" der', function () {
    var md = AS.answer('portföyüm nasıl', { isExample: true, pf: { positions: [] } }).md; ok(/örnek veri/.test(md) && !/\d{2,}/.test(md.replace(DISC_RX, '')), md);
    ok(/henüz hesaplanmadı/.test(AS.answer('bugün ne yapmalıyım', { pf: { positions: [] } }).md));
    ok(/Henüz senaryo eklemedin/.test(AS.answer('devalüasyon riski', CTX()).md) && /\(#analiz\/senaryolar\)/.test(AS.answer('devalüasyon riski', CTX()).md));
  });
  test('Her cevapta "Yerleşik asistan — yapay zekâ değildir" etiketi ve yatırım tavsiyesi uyarısı (selam/yardım hariç)', function () {
    var c = CTX();
    ['bugün ne yapmalıyım', 'ktv', 'kâr', 'risk', 'bitcoin'].forEach(function (q) { ok(AS.answer(q, c).md.indexOf(AS.DISC) >= 0, q); });
    ok(/yapay zekâ değildir/.test(AS.DISC) && /Yatırım tavsiyesi değildir/.test(AS.DISC) && /helal ve spot/.test(AS.DISC));
  });
  test('Risk: sınırı aşan varlıklar işaretlenir; Bugün özeti sayıları ve nakit uyarısını verir', function () {
    var c = CTX(), r = AS.answer('risk dağılımım', c).md;
    ok(/KTV[^\n]*%58,0 — tek varlık sınırının \(%30\) üstünde/.test(r) && /SPUS[^\n]*%39,0 — tek/.test(r) && !/KRDMD[^\n]*sınırının/.test(r) && /Sınırı aşan 2 varlık/.test(r), r);
    var t = AS.answer('bugün ne yapmalıyım', c).md; ok(/Azalt\/Sat 2 · Al 1 · Ekle 1 · Bekle 1/.test(t) && /Nakit ekle/.test(t) && /tutar 28.900 ₺/.test(t), t);
  });
  test('Açıkla (Bugün öğesi): seviyeler fiyattan doğru hesaplanır (stop %3,5 aşağıda, H1 +%8,3, R/Ö 2,3), gruba göre adımlar, analiz bağlantısı', function () {
    var c = CTX(), e = AS.explainAction(c.daily.items[1], c);
    ok(/Stop 17,37 ₺: fiyattan %3,5 aşağıda/.test(e) && /Hedef 1 19,50 ₺ \(fiyattan \+%8,3\)/.test(e) && /Risk\/Ödül 2,3/.test(e) && /fiyat bölgenin içinde/.test(e), e);
    ok(/spot \(kaldıraçsız, peşin\)/.test(e) && /22.400 ₺/.test(e) && /portföyünün en çok %1/.test(e) && /\[Analizi aç\]\(#analiz\/varlik\/fund:KPC\)/.test(e));
    var a = AS.explainAction(c.daily.items[0], c); ok(/Satışı aracı kurumunda yap/.test(a) && /Sınıra inmek için 28.900 ₺/.test(a));
    var b = AS.explainAction(c.daily.items[2], c); ok(/Şimdilik işlem yapma/.test(b) && /bölgenin altında/.test(b), b);
    ok(/bulunamadı/.test(AS.explainAction(null, c)));
    ok(/YUKARIDA — stop zaten kırılmış/.test(AS.explainAction({ group: 'azalt', action: 'Sat', name: 'X', price: 10, levels: { stop: 11 } }, c)));
  });
  test('Açıkla (senaryo): en çok kazanan/kaybeden, portföy etkisi, ağırlıkla çarpılmış etki = ağırlık × etki; veri yoksa rakam vermez; nitel türde yalnız yön', function () {
    var s = AS.explainScenario({ label: 'TL devalüasyonu (%20)', prob: 0.2, horizonM: 6, tr: [{ label: 'BIST 100 (TL)', r: 0.12, lo: -0.05, hi: 0.3 }, { label: 'Altın (TL)', r: 0.25 }], us: [{ label: 'S&P 500', r: 0.22 }, { label: 'Kira sert.', r: -0.03 }], impact: { r: 0.08, amountTL: 8000, usd: -0.1, coverage: 0.9 }, hedges: [{ label: 'Altın', deltaTL: 1200, how: '' }], n: 3, small: true });
    ok(/En çok kazanan: Altın \(TL\) \(Türkiye\) \+%25,0/.test(s) && /En çok kaybeden: Kira sert\./.test(s) && /%20 × \+%8,0 = \+%1,60 \(≈ \+1.600 ₺\)/.test(s) && /örnek küçük/.test(s), s);
    var n = AS.explainScenario({ label: 'Fed', prob: 0.3, reason: 'veri alınamadı' }); ok(/rakam veremiyorum/.test(n) && !/%\d/.test(n.replace('%30', '').replace(DISC_RX, '')), n);
    var q = AS.explainScenario({ label: 'Petrol şoku', prob: 0.1, qual: true, tr: [{ label: 'BIST', dir: 'down', text: 'baskı', qual: true }], us: [] }); ok(/yalnızca yön çerçevesi/.test(q) && /▼ baskı/.test(q));
  });
  test('Yapay zekâ bağlam metni: yalnız özet rakamlar, ≤ 12.000 karakter, örnek veri işaretli; parola/anahtar/token alanı yok', function () {
    var t = AS.contextText(CTX()); ok(t.length <= 12000 && /Portföy: değer 101.138 ₺/.test(t) && /Bugün paneli/.test(t) && /Kayıtlı portföyler: Dengeli model skor 82/.test(t), t);
    ok(!/(token|password|parola|secret|apikey|api_key)/i.test(t));
    ok(/ÖRNEK VERİ/.test(AS.contextText({ isExample: true })));
    ok(/UYDURMA/.test(AS.SYSTEM) && /helal ve spot/.test(AS.SYSTEM) && /kripto/.test(AS.SYSTEM));
  });
  test('Edge Function: anahtar yalnız ortam değişkeninden (kodda anahtar yok), oturum doğrulanır, CORS yalnız site, anahtar yoksa 503 no-key, hız sınırı', function () {
    var f = rd('supabase/functions/assistant/index.ts'), md = rd('supabase/functions/assistant/README.md');
    ok(/Deno\.env\.get\("GEMINI_API_KEY"\)/.test(f) && !/AIza[0-9A-Za-z_\-]{20,}/.test(f + md) && !/sb_secret_|service_role/.test(f));
    ok(/auth\.getUser\(/.test(f) && /"https:\/\/zurnativi\.github\.io"/.test(f) && /code: "no-key" \}, 503/.test(f) && /LIMIT_PER_MIN/.test(f) && /x-goog-api-key/.test(f));
    ok(/supabase secrets set GEMINI_API_KEY/.test(md));
  });
  test('Arayüz: assist.js < assist-ui.js < app.js, çevrimdışı kabukta; Bugün ve senaryo kartlarında "Açıkla"; app.js yerleşik asistana düşer; mdLite yalnız # bağlantı üretir', function () {
    var idx = rd('index.html'), sw = rd('sw.js'), app = rd('js/app.js'), tu = rd('js/today-ui.js'), ui = rd('js/assist-ui.js');
    var i = function (n) { return idx.indexOf('js/' + n + '.js?v=8.16.0'); };
    ok(i('account-ui') > 0 && i('assist') > i('account-ui') && i('assist-ui') > i('assist') && i('app') > i('assist-ui'), 'sıra'); ok(/'assist', 'assist-ui', 'app'/.test(sw));
    ok(/data-act="ax-item"/.test(tu) && /data-act="ax-scen"/.test(tu) && /ASU\.onClick\(t\)/.test(app) && /ASU\.ask\(q, chatLog/.test(app) && /ASU\.panelHead\(\)/.test(app));
    ok(/\(#\[A-Za-z0-9/.test(app), 'mdLite bağlantıları yalnız # ile başlar'); ok(/functions\/v1\/assistant/.test(ui) && /until: Date\.now\(\)/.test(ui));
  });
  test('Sürüm 8.16.0 her yerde; migrate.js / arka plan izleme dokunulmadı', function () {
    var idx = rd('index.html'), sw = rd('sw.js');
    eq(IB.APP_VERSION, '8.16.0'); ok(/VERSION = '8\.16\.0'/.test(sw)); ok((idx.match(/\?v=8\.16\.0/g) || []).length >= 62 && idx.indexOf('?v=8.12') < 0);
    var cp = require('child_process'), d = cp.execSync('git diff 9e176d03 -- js/migrate.js js/bgwatch.js js/bgwatch-ui.js .github/workflows/market-portfolio.yml', { cwd: ROOT }).toString(); eq(d, '');
  });
  return Promise.all(tests.map(function (t) { return Promise.resolve().then(t.fn).then(function () { return { name: t.name, ok: true }; }, function (e) { return { name: t.name, ok: false, err: e.message }; }); }));
};
if (require.main === module) module.exports.run().then(function (r) { var p = r.filter(function (x) { return x.ok; }).length; r.forEach(function (x) { console.log((x.ok ? '✓ ' : '✗ ') + x.name + (x.ok ? '' : '  → ' + x.err)); }); console.log(p + '/' + r.length); process.exit(p === r.length ? 0 : 1); });
