/* assist.js — v8.13.0: "Yerleşik asistan". SAF (testli); tarayıcı ve Node aynı kod. Ağ yok, DOM yok.
 * Sitenin KENDİ hesapladığı verilerden (portföy, nakit, Bugün paneli, senaryolar, profil, kayıtlı portföyler) kurallar ve şablonlarla Türkçe cevap üretir.
 * İLKELER: rakam uydurulmaz — yalnızca bağlamda (ctx) olan sayılar biçimlendirilir; veri yoksa "veri yok" denir ve nereye bakılacağı gösterilir.
 * Yalnızca helal ve spot: kripto, vadeli/kaldıraçlı, faizli ürün önerilmez. Yapay zekâ değildir; cevaplarda böyle etiketlenir. Yatırım tavsiyesi değildir.
 * Bulut yapay zekâsı (Supabase Edge Function → Gemini) kullanılabildiğinde aynı bağlam metni (contextText) modele gönderilir. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Assist = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var LABEL = 'Yerleşik asistan';
  var DISC = '_Yerleşik asistan: yapay zekâ değildir, yalnızca sitedeki verilerinden kurallarla cevap verir. Yatırım tavsiyesi değildir; yalnızca helal ve spot araçlar._';
  function num(x) { return typeof x === 'number' && isFinite(x); }
  function norm(t) {
    return String(t || '').toLocaleLowerCase('tr-TR').replace(/[çğıöşüâîû]/g, function (c) { return { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' }[c]; }).replace(/[^a-z0-9%.,\s]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function grp(x) { return x.toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function fp(x, d) { if (!num(x)) return '—'; d = d == null ? 2 : d; var s = Math.abs(x).toFixed(d).split('.'); return (x < 0 ? '−' : '') + s[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (s[1] ? ',' + s[1] : ''); }
  function tl(x) { return num(x) ? (x < 0 ? '−' : '') + grp(Math.round(Math.abs(x))) + ' ₺' : '—'; }
  function stl(x) { return num(x) ? (x > 0 ? '+' : '') + tl(x) : '—'; }
  function pct(x, d) { if (!num(x)) return '—'; var t = (Math.abs(x) * 100).toFixed(d == null ? 1 : d).replace('.', ','); return (x < 0 ? '−' : '') + '%' + t; }
  function spct(x, d) { if (!num(x)) return '—'; return (x > 0 ? '+' : '') + pct(x, d); }
  function cs(c) { return c === 'USD' ? '$' : c === 'EUR' ? '€' : '₺'; }
  function mny(c, x) { return !num(x) ? '—' : c === 'USD' || c === 'EUR' ? cs(c) + fp(x) : fp(x) + ' ₺'; }
  function dmy(d) { return d ? String(d).slice(0, 10).split('-').reverse().join('.') : '—'; }
  function link(label, href) { return '[' + label + '](' + href + ')'; }

  var GROUP = {
    al: { t: 'Al', what: 'Henüz portföyünde olmayan, helal ve şu an alım koşullarını sağlayan bir aday.' },
    ekle: { t: 'Ekle', what: 'Elindeki bir varlıkta fiyat alım bölgesinde ve ağırlık sınırın altında; pozisyonu büyütmek kurallara uygun.' },
    azalt: { t: 'Azalt / Sat', what: 'Stop kırıldı, hedef geldi, ağırlık sınırı aşıldı, helal etiketi uygun değil ya da senaryo riski yüksek; pozisyonu küçültmeyi gözden geçir.' },
    bekle: { t: 'Bekle', what: 'Bugün işlem yok; belirtilen seviye gelene ya da koşul oluşana kadar izle.' }
  };

  /* ---------- Bugün panelindeki bir öğeyi açıkla ---------- */
  function explainAction(it, ctx) {
    if (!it) return '**Açıklanacak öğe bulunamadı.** Panel yenilenmiş olabilir; sayfayı yenileyip tekrar dene.';
    ctx = ctx || {};
    var g = GROUP[it.group] || GROUP.bekle, lv = it.levels || {}, cur = lv.cur || 'TRY', p = it.price, out = [];
    out.push('**' + (it.action || g.t) + ' — ' + (it.name || it.key || 'varlık') + '**');
    out.push('**Ne demek?** ' + g.what);
    var rs = (it.reasons || []).filter(Boolean);
    if (rs.length) { out.push('**Gerekçeler (panelin kendi hesapladıkları):**'); rs.forEach(function (r) { out.push('- ' + r); }); }
    var lvl = [];
    if (num(p)) lvl.push('Son fiyat ' + mny(cur, p) + (it.priceDate ? ' (' + dmy(it.priceDate) + ')' : '') + '.');
    if (num(lv.lo) && num(lv.hi) && num(p)) lvl.push('Alım bölgesi ' + mny(cur, lv.lo) + '–' + mny(cur, lv.hi) + ': fiyat ' + (p > lv.hi ? 'bölgenin %' + fp((p / lv.hi - 1) * 100, 1) + ' üstünde — beklemek daha iyi giriş verir' : p < lv.lo ? 'bölgenin altında' : 'bölgenin içinde') + '.');
    if (num(lv.stop) && num(p) && p > 0) lvl.push('Stop ' + mny(cur, lv.stop) + (lv.stopSrc ? ' (' + lv.stopSrc + ')' : '') + ': fiyattan ' + (p >= lv.stop ? '%' + fp((1 - lv.stop / p) * 100, 1) + ' aşağıda. Fiyat bunun altında kapanırsa plan bozulmuş sayılır.' : 'YUKARIDA — stop zaten kırılmış.'));
    if (num(lv.t1) && num(p) && p > 0) lvl.push('Hedef 1 ' + mny(cur, lv.t1) + ' (fiyattan ' + spct(lv.t1 / p - 1) + ')' + (num(lv.t2) ? ', Hedef 2 ' + mny(cur, lv.t2) + ' (' + spct(lv.t2 / p - 1) + ')' : '') + '.');
    if (num(lv.rr)) lvl.push('Risk/Ödül ' + fp(lv.rr, 1) + ': stopa kadar göze alınan her 1 birim kayba karşı hedefe kadar yaklaşık ' + fp(lv.rr, 1) + ' birim potansiyel var' + (lv.rr < 1.5 ? ' (1,5\'in altı zayıf sayılır)' : '') + '.');
    if (lvl.length) { out.push('**Seviyeler ne anlatıyor?**'); lvl.forEach(function (l) { out.push('- ' + l); }); }
    if (num(it.amountTL) || it.amountNote) {
      if (it.group === 'azalt') out.push('**Tutar:** ' + (it.amountNote || tl(it.amountTL)) + (num(it.units) ? ' (≈ ' + fp(it.units, it.units % 1 ? 2 : 0) + ' adet)' : '') + '.');
      else if (num(it.amountTL)) out.push('**Tutar:** ' + tl(it.amountTL) + (num(it.units) ? ' (≈ ' + fp(it.units, it.units % 1 ? 2 : 0) + ' adet)' : '') + '. Tutar, fiyat stopa düşerse kaybın portföyünün en çok %1\'i olacağı ve tek varlık sınırı aşılmayacak şekilde, yatırım nakdinden hesaplandı.' + (it.amountNote ? ' (' + it.amountNote + ')' : ''));
      else out.push('**Tutar:** ' + it.amountNote);
    }
    if (it.conf && it.conf.label) out.push('**Güven:** ' + it.conf.label + (it.stale ? ' — veri eski olduğu için düşük.' : '.') + ' Veri tarihi ' + dmy(it.dataDate) + '.');
    var steps = it.group === 'al' || it.group === 'ekle'
      ? ['Önce analiz sayfasını açıp grafiği ve gerekçeyi kendin kontrol et.', 'Alımı aracı kurumunda spot (kaldıraçsız, peşin) olarak yap; uygulama emir vermez.', 'Alımı Portföy → Alım-satım\'a kaydet, nakitten "Çek" kaydı gir.', num(lv.stop) ? 'Stop seviyesini (' + mny(cur, lv.stop) + ') not et; aracı kurumunda stop emri girebilirsin.' : 'Kendi stop seviyeni belirle.']
      : it.group === 'azalt'
        ? ['Satışı aracı kurumunda yap; uygulama emir vermez.', 'Satışı Portföy → Alım-satım\'a kaydet; gerçekleşen kâr/zarar kendiliğinden hesaplanır.', 'Açığa çıkan nakdi Portföy → Nakit\'e "Yatır" olarak girersen panel yeni alım tutarlarını ona göre hesaplar.']
        : ['Şimdilik işlem yapma.', num(lv.lo) ? 'Fiyat ' + mny(cur, lv.lo) + '–' + mny(cur, lv.hi || lv.lo) + ' aralığına gelirse panel bunu "Al/Ekle" olarak gösterir.' : 'Koşul oluşunca panel kendiliğinden günceller.'];
    out.push('**Ne yapabilirsin?**'); steps.forEach(function (s, i) { out.push((i + 1) + '. ' + s); });
    if (it.link) out.push(link('Analizi aç', it.link));
    out.push(DISC);
    return out.join('\n');
  }

  /* ---------- Senaryo sonucunu açıkla ---------- */
  // sum: { label, prob, horizonM, what, qual, tr:[{label,r,lo,hi}|{label,dir,text,qual}], us:[…], impact:{r,amountTL,usd,coverage,missing}|null, hedges:[{label,deltaTL,how}], n, small, period, reason }
  function explainScenario(sum) {
    if (!sum) return '**Senaryo bulunamadı.**';
    var out = ['**' + sum.label + '** — senin verdiğin ağırlık %' + Math.round((sum.prob || 0) * 100) + ', vade ≈ ' + (sum.horizonM || 6) + ' ay'];
    if (sum.what) out.push(sum.what);
    if (sum.reason) { out.push('Bu senaryo için veri alınamadı: ' + sum.reason + '. Bu yüzden rakam veremiyorum.'); out.push(DISC); return out.join('\n'); }
    var rows = (sum.tr || []).map(function (r) { return Object.assign({ side: 'Türkiye' }, r); }).concat((sum.us || []).map(function (r) { return Object.assign({ side: 'ABD/dünya' }, r); }));
    if (sum.qual) {
      out.push('Bu tür için güvenilir bir geçmiş ölçüm yok; yalnızca yön çerçevesi var:');
      rows.forEach(function (r) { out.push('- ' + r.side + ' · ' + r.label + ': ' + (r.dir === 'up' ? '▲ ' : r.dir === 'down' ? '▼ ' : '◆ ') + (r.text || '')); });
    } else {
      var q = rows.filter(function (r) { return num(r.r); }).sort(function (a, b) { return b.r - a.r; });
      if (q.length) {
        out.push('**Geçmiş benzer dönemlerde (medyan):**');
        q.slice(0, 3).forEach(function (r) { out.push('- En çok kazanan: ' + r.label + ' (' + r.side + ') ' + spct(r.r) + (num(r.lo) && num(r.hi) ? ', aralık ' + spct(r.lo, 0) + ' … ' + spct(r.hi, 0) : '')); });
        q.slice(-3).reverse().filter(function (r) { return q.indexOf(r) >= 3; }).forEach(function (r) { out.push('- En çok kaybeden: ' + r.label + ' (' + r.side + ') ' + spct(r.r) + (num(r.lo) && num(r.hi) ? ', aralık ' + spct(r.lo, 0) + ' … ' + spct(r.hi, 0) : '')); });
      }
      var im = sum.impact;
      if (im && num(im.r)) {
        out.push('**Portföyüne etkisi:** senaryo gerçekleşirse tahminen ' + spct(im.r) + ' (≈ ' + stl(im.amountTL) + ')' + (num(im.usd) ? ', dolar bazında ' + spct(im.usd) : '') + '. Bu, portföyünün %' + Math.round((im.coverage || 0) * 100) + '\'i için ölçülebildi' + (im.missing && im.missing.length ? '; hesaba girmeyenler: ' + im.missing.slice(0, 4).join(', ') : '') + '.');
        out.push('**Ağırlıkla çarpılmış (beklenen) etki:** %' + Math.round((sum.prob || 0) * 100) + ' × ' + spct(im.r) + ' = ' + spct((sum.prob || 0) * im.r, 2) + ' (≈ ' + stl((sum.prob || 0) * (im.amountTL || 0)) + '). Bugün paneli senaryoyu bu beklenen etkiyle hesaba katar.');
      } else out.push('Portföyüne etkisi hesaplanamadı (portföy boş ya da varlıklar eşlenemedi).');
      if ((sum.hedges || []).length) { out.push('**Senaryoya karşı neler yapılabilir (öneri değil, hesap):**'); sum.hedges.forEach(function (h) { out.push('- ' + h.label + ': portföyün %10\'u buna kayarsa tahmini etki ' + tl(h.deltaTL) + ' daha iyi. ' + (h.how || '')); }); }
      out.push('**Sınırlar:** ' + (sum.n ? sum.n + ' geçmiş örnekten hesaplandı' + (sum.small ? ' — örnek küçük, sonucu kaba bir fikir olarak al' : '') + '. ' : '') + (sum.period ? 'Dönem: ' + sum.period + '. ' : '') + 'Geçmiş, geleceği garanti etmez; ağırlığı sen belirlersin.');
    }
    out.push(link('Senaryoları yönet', '#analiz/senaryolar'));
    out.push(DISC);
    return out.join('\n');
  }

  /* ---------- Soru-cevap ---------- */
  var RX = {
    haram: /\b(kripto|bitcoin|btc|eth|ethereum|coin|vadeli|viop|kaldirac|kaldiracli|opsiyon|forex|faiz|faizli|mevduat|tahvil|bono|repo|kredi ile|krediyle|kisa satis|aciga satis|marjin)\b/,
    scen: /(senaryo|devaluasyon|deval|kur soku|kur artis|dolar|doviz|kriz|fed|enflasyon|petrol|gelisme)/,
    today: /(bugun|ne yap|ne almal|ne alay|ne sat|alinacak|satilacak|azalt|ekle|bekle|oneri|tavsiye|karar|almali|satmali)/,
    pl: /(kar |kar$|kari|karim|zarar|getiri|kazanc|kazandim|kaybettim|kayip|performans)/,
    cash: /(nakit|nakd|para ekle|yatirim nakdi|param var|elimde .* tl)/,
    risk: /(risk|dagilim|cesitlen|agirlik|yogunlas|sinir)/,
    profile: /(profil|risk puan|muhafazakar|dengeli|agresif|yatirimci tip)/,
    saved: /(kayitli|model|olusturucu|gecmis|gelecek|tahmin|backtest|senaryo analizi|hazir portfoy)/,
    pf: /(portfoy|durum|ozet|toplam|deger|varlik|elimdeki)/,
    help: /(merhaba|selam|ne yapabilirsin|yardim|nasil kullan|kimsin|nesin)/,
    halal: /(helal|katilim|faizsiz|sukuk|kira sertifika)/
  };
  function findAsset(q, ctx) {
    var n = ' ' + norm(q) + ' ', cand = [];
    ((ctx.pf && ctx.pf.positions) || []).forEach(function (p) { cand.push({ name: p.name, key: p.key, pos: p }); });
    ((ctx.daily && ctx.daily.items) || []).forEach(function (it) { if (!cand.some(function (c) { return c.key && c.key === it.key; })) cand.push({ name: it.name, key: it.key }); });
    var hit = null;
    cand.forEach(function (c) {
      if (hit) return;
      var k = norm(String(c.key || '').split(':').pop()), nm = norm(c.name || ''), short = norm(String(c.name || '').split(/[\s—-]/)[0]);
      if (k && k.length >= 2 && n.indexOf(' ' + k + ' ') >= 0) hit = c;
      else if (short && short.length >= 3 && n.indexOf(' ' + short + ' ') >= 0) hit = c;
      else if (nm && nm.length >= 6 && n.indexOf(nm) >= 0) hit = c;
    });
    if (!hit) return null;
    hit.items = ((ctx.daily && ctx.daily.items) || []).filter(function (it) { return (hit.key && it.key === hit.key) || it.name === hit.name; });
    if (!hit.pos) hit.pos = ((ctx.pf && ctx.pf.positions) || []).filter(function (p) { return p.key === hit.key || p.name === hit.name; })[0] || null;
    return hit;
  }
  function noPortfolio(ctx) {
    if (ctx.isExample) return 'Şu an **örnek veri** görüyorsun; bu rakamlar senin değil. Kendi verilerin için Portföy → Alım-satım\'a işlemlerini gir ya da ' + link('Veri ekle', '#veri') + ' bölümünden belge aktar.';
    return 'Portföyünde henüz açık pozisyon yok. ' + link('Alım-satım ekle', '#portfoy/islemler') + ' veya ' + link('Nakit ekle', '#portfoy/nakit') + '.';
  }
  function aPf(ctx) {
    var p = ctx.pf, out = [];
    if (!p || !p.positions || !p.positions.length) return noPortfolio(ctx);
    out.push('**Portföy özeti' + (ctx.isExample ? ' (örnek veri)' : '') + '**');
    out.push('- Açık pozisyon: ' + p.positions.length + ' · piyasa değeri ' + tl(p.mvTL) + (ctx.cash && ctx.cash.totalTL > 0 ? ' · yatırım nakdi ' + tl(ctx.cash.totalTL) : ''));
    out.push('- Gerçekleşmemiş kâr/zarar: ' + stl(p.unrealizedTL) + ' · gerçekleşen: ' + stl(p.realizedTL) + ' · toplam: ' + stl(p.totalPLTL));
    out.push('- Alım-satım kaydı: ' + (p.tradeCount || 0) + (p.closedCount ? ' · kapanan pozisyon: ' + p.closedCount : ''));
    var top = p.positions.slice().sort(function (a, b) { return (b.mvTL || 0) - (a.mvTL || 0); }).slice(0, 5);
    out.push('**En büyük pozisyonlar:**');
    top.forEach(function (x) { out.push('- ' + x.name + ': ' + tl(x.mvTL) + (num(x.weight) ? ' (%' + fp(x.weight * 100, 1) + ')' : '') + (num(x.plTL) ? ', K/Z ' + stl(x.plTL) + (num(x.plPct) ? ' (' + spct(x.plPct) + ')' : '') : '')); });
    if (p.missing && p.missing.length) out.push('Fiyatı güncel olmayan: ' + p.missing.slice(0, 5).join(', ') + ' (maliyetten değerlendi).');
    out.push(link('Portföyü aç', '#portfoy'));
    return out.join('\n');
  }
  function aPl(ctx) {
    var p = ctx.pf; if (!p || (!p.positions.length && !p.closedCount)) return noPortfolio(ctx);
    var out = ['**Kâr / zarar' + (ctx.isExample ? ' (örnek veri)' : '') + '**', '- Gerçekleşen (satılanlardan): ' + stl(p.realizedTL), '- Gerçekleşmemiş (eldekilerde, son fiyatla): ' + stl(p.unrealizedTL), '- Toplam: ' + stl(p.totalPLTL)];
    var ps = p.positions.filter(function (x) { return num(x.plTL); }).sort(function (a, b) { return b.plTL - a.plTL; });
    if (ps.length) { out.push('- Eldekilerde en iyi: ' + ps[0].name + ' ' + stl(ps[0].plTL)); if (ps.length > 1) out.push('- Eldekilerde en zayıf: ' + ps[ps.length - 1].name + ' ' + stl(ps[ps.length - 1].plTL)); }
    var cl = (p.closed || []).filter(function (x) { return num(x.realizedTL); }).sort(function (a, b) { return a.realizedTL - b.realizedTL; });
    if (cl.length) out.push('- Kapananlarda en büyük zarar: ' + cl[0].name + ' ' + stl(cl[0].realizedTL) + (cl.length > 1 ? '; en büyük kâr: ' + cl[cl.length - 1].name + ' ' + stl(cl[cl.length - 1].realizedTL) : ''));
    out.push(link('Alım-satımlar ve kapananlar', '#portfoy/islemler'));
    return out.join('\n');
  }
  function aToday(ctx) {
    var d = ctx.daily;
    if (!d) return '**Bugün paneli henüz hesaplanmadı.** ' + link('Ana sayfa', '#ozet') + '\'yı açınca güncel fiyatlarla hesaplanır (internet gerekir); sonra bana tekrar sor.';
    var c = d.counts || {}, out = ['**Bugün ne yapmalıyım? — panelin özeti**', 'Azalt/Sat ' + (c.azalt || 0) + ' · Al ' + (c.al || 0) + ' · Ekle ' + (c.ekle || 0) + ' · Bekle ' + (c.bekle || 0) + (num(d.cashTL) ? ' · yatırım nakdi ' + tl(d.cashTL) : '') + (d.dataTo ? ' · veri ' + dmy(d.dataTo) : '')];
    var items = (d.items || []).slice(0, 6);
    if (!items.length) out.push('Bugün işlem yok: stop, hedef veya ağırlık eşiği aşılmadı ve alım koşulunu sağlayan yeni aday yok.');
    items.forEach(function (it) { out.push('- **' + (it.action || '') + ' ' + it.name + '**: ' + ((it.reasons || [])[1] || (it.reasons || [])[0] || '') + (num(it.amountTL) ? ' · tutar ' + tl(it.amountTL) : '')); });
    if (num(d.cashTL) && d.cashTL <= 0 && (c.al || c.ekle)) out.push('Yatırım nakdin sıfır görünüyor; alım tutarlarını hesaplamak için ' + link('Nakit ekle', '#portfoy/nakit') + '.');
    out.push('Her öğenin yanındaki **Açıkla** düğmesi gerekçeyi ve seviyeleri ayrıntılı anlatır. Bir varlığı sormak için adını yaz (ör. "' + (items[0] ? String(items[0].key || items[0].name).split(':').pop() : 'KTV') + ' ne yapmalıyım?").');
    return out.join('\n');
  }
  function aAsset(hit, ctx) {
    var out = [], p = hit.pos;
    out.push('**' + hit.name + '**');
    if (p) out.push('- Elinde: ' + (num(p.units) ? fp(p.units, p.units % 1 ? 2 : 0) + ' adet, ' : '') + 'değer ' + tl(p.mvTL) + (num(p.weight) ? ' (portföyün %' + fp(p.weight * 100, 1) + '\'i)' : '') + (num(p.plTL) ? ', K/Z ' + stl(p.plTL) + (num(p.plPct) ? ' (' + spct(p.plPct) + ')' : '') : '') + (p.halal ? ', helal etiketi: ' + p.halal : '') + '.');
    else out.push('- Portföyünde yok.');
    if (hit.items.length) { out.push(''); out.push(explainAction(hit.items[0], ctx).split('\n').filter(function (l) { return l !== DISC; }).join('\n')); }
    else out.push('- Bugün panelinde bu varlık için bir öneri yok' + (ctx.daily ? '' : ' (panel henüz hesaplanmadı)') + '. Ayrıntılı teknik analiz için analiz sayfasına bak.');
    if (hit.key) out.push(link('Analizi aç', (hit.items[0] && hit.items[0].link) || '#analiz/varlik/' + hit.key));
    return out.join('\n');
  }
  function aScen(ctx, q) {
    var s = ctx.scen || {}, list = s.list || [], out = [];
    var dev = /deval|doviz|dolar|kur/.test(norm(q));
    if (!list.length) {
      out.push('**Henüz senaryo eklemedin.**');
      out.push('Senaryolar bölümünde bir gelişmeyi (ör. ' + (dev ? '"TL devalüasyon riski"' : '"TL devalüasyonu", "Fed faiz artışı"') + ') kendi tahmin ettiğin ağırlıkla eklersin; sistem geçmiş benzer dönemlerden Türkiye ve ABD varlıklarının nasıl hareket ettiğini ve portföyüne etkisini hesaplar. Hiçbir ekonomistin görüşü veri gibi yüklenmez; ağırlığı sen verirsin.');
      out.push(link('Senaryo ekle', '#analiz/senaryolar'));
      return out.join('\n');
    }
    out.push('**Senaryoların**');
    list.forEach(function (x) { out.push('- ' + x.label + ' — ağırlık %' + Math.round((x.prob || 0) * 100) + (x.active === false ? ' (kapalı)' : '') + (x.impact && num(x.impact.r) ? ': gerçekleşirse portföye ' + spct(x.impact.r) + ' (≈ ' + stl(x.impact.amountTL) + ')' : x.reason ? ': veri yok (' + x.reason + ')' : '')); });
    if (s.expected && num(s.expected.exp)) out.push('**Olasılık ağırlıklı beklenen etki:** ' + spct(s.expected.exp, 2) + ' (≈ ' + stl(s.expected.expTL) + '). Senaryolar bağımsız toplanır.');
    else if (s.pending) out.push('Senaryo tabloları hesaplanıyor; Senaryolar sayfasını açıp biraz bekle.');
    out.push('Her senaryo kartındaki **Açıkla** düğmesi en çok etkilenen varlıkları ve neler yapılabileceğini anlatır.');
    out.push(link('Senaryoları aç', '#analiz/senaryolar'));
    return out.join('\n');
  }
  function aCash(ctx) {
    var c = ctx.cash || {}, out = ['**Yatırım nakdi**'];
    out.push(num(c.totalTL) && c.totalTL > 0 ? 'Kayıtlı yatırım nakdin: ' + tl(c.totalTL) + '. Bugün panelindeki alım tutarları bu nakitten, tek işlemde portföyün en çok %1\'i risk edilecek şekilde hesaplanır.' : 'Kayıtlı yatırım nakdin yok. Nakit girersen Bugün paneli "Al/Ekle" önerilerine TL tutarı yazar.');
    out.push('Alım yaptığında nakitten "Çek" kaydı gir; alım-satım kayıtları nakdi kendiliğinden değiştirmez (gerçekleşen kâr/zarar bozulmasın diye).');
    out.push(link('Nakit sayfası', '#portfoy/nakit'));
    return out.join('\n');
  }
  function aRisk(ctx) {
    var p = ctx.pf; if (!p || !p.positions.length) return noPortfolio(ctx);
    var lim = ctx.rules && num(ctx.rules.maxAssetPct) ? ctx.rules.maxAssetPct : null, out = ['**Dağılım ve yoğunlaşma**'];
    var ws = p.positions.filter(function (x) { return num(x.weight); }).sort(function (a, b) { return b.weight - a.weight; });
    ws.slice(0, 5).forEach(function (x) { out.push('- ' + x.name + ': %' + fp(x.weight * 100, 1) + (lim != null && x.weight * 100 > lim ? ' — tek varlık sınırının (%' + fp(lim, 0) + ') üstünde' : '')); });
    var over = lim != null ? ws.filter(function (x) { return x.weight * 100 > lim; }) : [];
    out.push(over.length ? 'Sınırı aşan ' + over.length + ' varlık var; Bugün paneli bunları "Azalt" olarak gösterir.' : lim != null ? 'Hiçbir varlık tek varlık sınırını (%' + fp(lim, 0) + ') aşmıyor.' : '');
    if (ws.length < 4) out.push('Yalnızca ' + ws.length + ' pozisyon var; farklı sınıflardan (katılım fonu, altın, katılım endeksi hissesi, helal ETF) varlıklar riski dağıtır.');
    out.push(link('Risk kuralları', '#portfoy/risk'));
    return out.filter(Boolean).join('\n');
  }
  function aProfile(ctx) {
    var p = ctx.profile;
    if (!p || p.skipped || !p.label) return '**Yatırımcı profilin henüz yok.** 8 kısa soruyla Muhafazakâr / Dengeli / Agresif profilini ve risk puanını çıkarabilirsin; hazır portföyler buna göre kurulur. ' + link('Ayarlar → Yatırımcı profilim', '#ayarlar');
    return '**Yatırımcı profilin: ' + p.label + '** (risk puanı ' + (num(p.score) ? p.score : '—') + '/100).' + (p.why ? '\n' + p.why : '') + '\nProfil, Portföy oluşturucudaki hazır modelleri ve risk seviyesini belirler. ' + link('Profili düzenle', '#ayarlar');
  }
  function aSaved(ctx) {
    var s = ctx.saved || [], out = ['**Kayıtlı portföylerin ve geçmiş/gelecek analizi**'];
    if (!s.length) { out.push('Henüz kayıtlı portföy yok. Portföy oluşturucuda bir portföy kurup **Kaydet ve takibe al** dersen burada skoru, geçmiş getirisi ve en büyük düşüşü görünür.'); out.push(link('Portföy oluşturucu', '#analiz/olustur')); return out.join('\n'); }
    s.slice(0, 6).forEach(function (x) { out.push('- ' + x.name + (num(x.score) ? ': skor ' + Math.round(x.score) + (x.grade ? ' ' + x.grade : '') : '') + (num(x.cagr) ? ' · geçmiş yıllık getiri ' + spct(x.cagr) : '') + (num(x.mdd) ? ' · en büyük düşüş ' + pct(x.mdd) : '') + (num(x.amountK) && x.amountK > 0 ? ' · tutar ' + tl(x.amountK / 100) : '')); });
    out.push('Her portföyün sayfasında **Geçmiş ve gelecek analizi** bölümü 1 ay–3 yıl geçmiş getiriyi, 5.000 senaryolu gelecek dağılımını, kriz testini ve hedef hesaplayıcıyı gösterir. Gelecek tahmini garanti değildir; "Temkinli" tahmine bakmanı öneririm.');
    out.push(link('Kayıtlı portföylerim', '#analiz/portfoylerim'));
    return out.join('\n');
  }
  function aHaram() {
    return '**Bu sitede yalnızca helal ve spot (peşin, kaldıraçsız) araçlar var.** Kripto para, vadeli/opsiyon, kaldıraçlı işlem, açığa satış ve faizli ürünler (mevduat faizi, tahvil/bono, repo) için öneri veya analiz üretmiyorum.\n' +
      'Bunların yerine bakabileceklerin: katılım fonları, kira sertifikaları (sukuk), altın, katılım endeksi hisseleri ve helal ETF\'ler (ör. SPUS, HLAL). Helal uygunluğunu ürünün danışma kurulu onayıyla ayrıca kontrol et.';
  }
  function aHalal() {
    return '**Helal filtre nasıl çalışır?** Portföy oluşturucu ve Bugün paneli varsayılan olarak yalnızca helal etiketli varlıkları önerir. Etiketler: "Uygun" (katılım endeksi, katılım fonları, SP Funds ETF içerikleri), "Uygun değil" (sektör dışlamaları) ve "Belirsiz". Belirsiz olanları önerilere katmam. Yalnız spot işlem; kaldıraç yok.\n' + link('Portföy oluşturucu', '#analiz/olustur');
  }
  function aHelp(ctx) {
    return '**Merhaba! Ben yerleşik asistanım.** Sitedeki kendi verilerinden kurallarla cevap veririm; rakam uydurmam, veri yoksa söylerim.\nŞunları sorabilirsin:\n- "Bugün ne yapmalıyım?"\n- "Portföyüm nasıl?" / "Ne kadar kâr ettim?"\n- "' + (ctx.pf && ctx.pf.positions && ctx.pf.positions[0] ? String(ctx.pf.positions[0].key || ctx.pf.positions[0].name).split(':').pop() : 'KTV') + ' için ne yapmalıyım?"\n- "Devalüasyon olursa portföyüm ne olur?"\n- "Risk dağılımım nasıl?" / "Nakdim ne kadar?"\n- "Profilim ne?" / "Kayıtlı portföylerim nasıl?"';
  }
  function answer(q, ctx) {
    ctx = ctx || {}; var n = norm(q), md, intent;
    if (!n) return { intent: 'empty', md: 'Bir soru yaz.' };
    var hit = findAsset(q, ctx);
    if (RX.haram.test(n)) { intent = 'haram'; md = aHaram(); }
    else if (hit) { intent = 'asset'; md = aAsset(hit, ctx); }
    else if (RX.scen.test(n)) { intent = 'scen'; md = aScen(ctx, q); }
    else if (RX.today.test(n)) { intent = 'today'; md = aToday(ctx); }
    else if (RX.pl.test(n + ' ')) { intent = 'pl'; md = aPl(ctx); }
    else if (RX.cash.test(n)) { intent = 'cash'; md = aCash(ctx); }
    else if (RX.profile.test(n)) { intent = 'profile'; md = aProfile(ctx); }
    else if (RX.risk.test(n)) { intent = 'risk'; md = aRisk(ctx); }
    else if (RX.saved.test(n)) { intent = 'saved'; md = aSaved(ctx); }
    else if (RX.halal.test(n)) { intent = 'halal'; md = aHalal(); }
    else if (RX.pf.test(n)) { intent = 'pf'; md = aPf(ctx); }
    else if (RX.help.test(n)) { intent = 'help'; md = aHelp(ctx); }
    else { intent = 'unknown'; md = 'Bu soruyu yerleşik asistan olarak anlayamadım; yalnızca sitedeki verilerle ilgili sorulara cevap verebiliyorum.\n\n' + aHelp(ctx).split('\n').slice(1).join('\n'); }
    return { intent: intent, md: md + (intent === 'help' || intent === 'unknown' ? '' : '\n' + DISC) };
  }

  /* ---------- Yapay zekâ için bağlam metni (yalnız hesaplanmış rakamlar) ---------- */
  function contextText(ctx) {
    ctx = ctx || {}; var l = [], p = ctx.pf;
    l.push('Tarih: ' + (ctx.today || '') + (ctx.isExample ? ' (KULLANICI ÖRNEK VERİ GÖRÜYOR, rakamlar gerçek değil)' : ''));
    if (p && p.positions && p.positions.length) {
      l.push('Portföy: değer ' + tl(p.mvTL) + ', gerçekleşmemiş K/Z ' + stl(p.unrealizedTL) + ', gerçekleşen K/Z ' + stl(p.realizedTL) + ', alım-satım ' + (p.tradeCount || 0) + ', kapanan ' + (p.closedCount || 0) + '.');
      l.push('Pozisyonlar: ' + p.positions.slice(0, 15).map(function (x) { return x.name + ' ' + tl(x.mvTL) + (num(x.weight) ? ' %' + fp(x.weight * 100, 1) : '') + (num(x.plTL) ? ' K/Z ' + stl(x.plTL) : '') + (x.halal ? ' helal:' + x.halal : ''); }).join('; ') + '.');
    } else l.push('Portföy: açık pozisyon yok.');
    if (ctx.cash) l.push('Yatırım nakdi: ' + tl(ctx.cash.totalTL || 0) + '.');
    if (ctx.rules && num(ctx.rules.maxAssetPct)) l.push('Tek varlık sınırı: %' + ctx.rules.maxAssetPct + '.');
    var d = ctx.daily;
    if (d) l.push('Bugün paneli (veri ' + dmy(d.dataTo) + '): ' + (d.items || []).slice(0, 8).map(function (it) { var lv = it.levels || {}, c = lv.cur || 'TRY'; return it.action + ' ' + it.name + ' [' + (it.reasons || []).slice(0, 2).join(' / ') + (num(lv.stop) ? '; stop ' + mny(c, lv.stop) : '') + (num(lv.t1) ? '; H1 ' + mny(c, lv.t1) : '') + (num(it.amountTL) ? '; tutar ' + tl(it.amountTL) : '') + ']'; }).join(' | '));
    else l.push('Bugün paneli henüz hesaplanmadı.');
    var s = ctx.scen;
    if (s && s.list && s.list.length) l.push('Senaryolar: ' + s.list.map(function (x) { return x.label + ' ağırlık %' + Math.round((x.prob || 0) * 100) + (x.impact && num(x.impact.r) ? ' etki ' + spct(x.impact.r) : ''); }).join('; ') + (s.expected && num(s.expected.exp) ? '. Beklenen etki ' + spct(s.expected.exp, 2) : '') + '.');
    if (ctx.profile && ctx.profile.label) l.push('Yatırımcı profili: ' + ctx.profile.label + ' (risk puanı ' + ctx.profile.score + ').');
    if (ctx.saved && ctx.saved.length) l.push('Kayıtlı portföyler: ' + ctx.saved.slice(0, 6).map(function (x) { return x.name + (num(x.score) ? ' skor ' + Math.round(x.score) : '') + (num(x.cagr) ? ' yıllık ' + spct(x.cagr) : ''); }).join('; ') + '.');
    return l.join('\n').slice(0, 12000);
  }
  var SYSTEM = 'Sen "Finans Pusulası" uygulamasının Türkçe yatırım asistanısın. Her zaman Türkçe, sade ve kısa yaz. ' +
    'YALNIZCA verilen bağlamdaki rakamları kullan; bağlamda olmayan fiyat, getiri veya rakam UYDURMA — yoksa "bu veri sitede yok" de. ' +
    'Yalnızca helal ve spot araçlar: kripto, vadeli/opsiyon, kaldıraç, açığa satış, faizli ürün (mevduat faizi, tahvil, bono, repo) önerme. ' +
    'Önerilebilecekler: katılım fonları, kira sertifikası (sukuk), altın, katılım endeksi hisseleri, helal ETF\'ler. Kararı kullanıcı verir; yatırım tavsiyesi olmadığını kısaca belirt.';
  return { LABEL: LABEL, DISC: DISC, norm: norm, answer: answer, explainAction: explainAction, explainScenario: explainScenario, findAsset: findAsset, contextText: contextText, SYSTEM: SYSTEM, fmt: { tl: tl, stl: stl, pct: pct, spct: spct, mny: mny } };
});
