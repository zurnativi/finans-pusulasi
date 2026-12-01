/* reportexport.js — v8.10: "Veri raporu"nu PDF ve Excel (.xlsx) olarak üretir (tamamen cihazda; veri hiçbir yere gönderilmez).
 * Veri: ReportData.build (saf, salt okunur). Excel: ExcelJS (vendor/exceljs.min.js, stil + koşullu biçim + dondurulmuş bölme + otomatik süzgeç + gerçek sayılar + grafik görselleri).
 * PDF: jsPDF + AutoTable (vendor), gömülü Noto Sans (Türkçe karakterler). Grafikler: vendor/echarts ekran dışı tuvalde PNG'ye çizilir.
 * Kütüphaneler yalnızca rapor istenince yüklenir (açılışı yavaşlatmaz). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ReportExport = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var BRAND = '1A5FD0', NAVY = '14213D', ZEBRA = 'F3F6FB', GREEN = '16794C', RED = 'B42318', LINE = 'D5DCE8', MUTED = '5B6475', AMBER = '9A5B00', TEAL = '16A085';
  var NF = {};
  function nf(min, max) { var k = min + ':' + max; return NF[k] || (NF[k] = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: min, maximumFractionDigits: max })); }
  function num(x) { return typeof x === 'number' && isFinite(x); }
  function neg(s) { return s.replace(/^-/, '−'); }

  /* ---------- biçimleyiciler (PDF/ekran metni) ---------- */
  function fmt(v, type) {
    if (v == null || v === '') return '';
    switch (type) {
      case 'tl': return num(v) ? neg(nf(2, 2).format(v)) : '';
      case 'num': return num(v) ? neg(nf(2, 2).format(v)) : '';
      case 'qty': return num(v) ? nf(0, 8).format(v) : '';
      case 'price': return num(v) ? nf(2, 6).format(v) : '';
      case 'pct': return num(v) ? (v >= 0 ? '+' : '−') + '%' + nf(2, 2).format(Math.abs(v * 100)) : '';
      case 'pct0': return num(v) ? '%' + nf(0, 1).format(v * 100) : '';
      case 'int': return num(v) ? nf(0, 0).format(v) : '';
      case 'date': return typeof v === 'string' && v.length >= 10 ? v.slice(8, 10) + '.' + v.slice(5, 7) + '.' + v.slice(0, 4) : String(v);
      case 'ym': return typeof v === 'string' && v.length >= 7 ? v.slice(5, 7) + '.' + v.slice(0, 4) : String(v);
      default: return String(v);
    }
  }
  function money(v) { return fmt(v, 'tl') + ' ₺'; }
  function isNumType(t) { return t === 'tl' || t === 'num' || t === 'qty' || t === 'price' || t === 'pct' || t === 'pct0' || t === 'int'; }
  function hex(h) { return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
  function plColor(v) { return !num(v) || v === 0 ? null : v > 0 ? GREEN : RED; }
  function fileName(data, ext) { return 'finans-pusulasi-veri-raporu-' + data.meta.today + '.' + ext; }
  function periodText(m) { return m.ranged ? fmt(m.from || '', 'date') + (m.from ? '' : '…') + ' → ' + (m.to ? fmt(m.to, 'date') : '…') : 'Tümü'; }

  /* ---------- grafikler (ECharts → PNG) ---------- */
  var PAL = ['#1a5fd0', '#16a085', '#e0a100', '#7b61ff', '#d9534f', '#0ea5e9', '#f97316', '#64748b', '#a855f7', '#2f9e6e', '#94a3b8'];
  var FONT = 'Noto Sans, Segoe UI, Roboto, Arial, sans-serif';
  function topN(list, n, otherLabel) { if (list.length <= n) return list; var head = list.slice(0, n), rest = list.slice(n).reduce(function (s, x) { return s + x.value; }, 0); head.push({ name: otherLabel || 'Diğer', value: Math.round(rest * 100) / 100 }); return head; }
  function short(s, n) { s = String(s || ''); s = s.replace(/\s*\(.*?\)\s*$/, '').replace(/\s+[—–]\s.*$/, ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function chartSpecs(data) {
    var C = data.charts, out = [];
    var tlf = function (v) { return neg(nf(0, 0).format(v)); };
    if (C.alloc.length) out.push({ id: 'alloc', title: 'Varlık dağılımı (piyasa değeri)', opt: { color: PAL, tooltip: {}, legend: { type: 'scroll', orient: 'vertical', right: 6, top: 28, textStyle: { fontFamily: FONT, fontSize: 11 }, formatter: function (n) { return short(n, 22); } },
      series: [{ type: 'pie', radius: ['42%', '72%'], center: ['34%', '56%'], avoidLabelOverlap: true, itemStyle: { borderColor: '#fff', borderWidth: 2 }, label: { show: true, position: 'inside', formatter: function (p) { return p.percent >= 6 ? Math.round(p.percent) + '%' : ''; }, color: '#fff', fontFamily: FONT, fontWeight: 'bold', fontSize: 11 }, data: topN(C.alloc.slice().sort(function (a, b) { return b.value - a.value; }), 8).map(function (x) { return { name: x.name, value: x.value }; }) }] } });
    function bars(id, title, list, horizontal) {
      var L = list.slice(0, 40);
      if (horizontal) { L = L.slice().reverse(); return { id: id, title: title, opt: { grid: { left: 150, right: 56, top: 38, bottom: 22 }, xAxis: { type: 'value', axisLabel: { fontFamily: FONT, fontSize: 10, formatter: tlf }, splitLine: { lineStyle: { color: '#e5eaf3' } } }, yAxis: { type: 'category', data: L.map(function (x) { return short(x.name, 24); }), axisLabel: { fontFamily: FONT, fontSize: 10 }, axisLine: { show: false }, axisTick: { show: false } },
        series: [{ type: 'bar', barMaxWidth: 16, data: L.map(function (x) { return { value: x.value, itemStyle: { color: x.value >= 0 ? '#16794c' : '#b42318', borderRadius: x.value >= 0 ? [0, 3, 3, 0] : [3, 0, 0, 3] } }; }), label: { show: true, position: 'right', fontFamily: FONT, fontSize: 9, formatter: function (p) { return tlf(p.value); }, color: '#334155' } }] } }; }
    }
    function pick(list, n) { if (list.length <= n) return list; var h = Math.ceil(n / 2); return list.slice(0, h).concat(list.slice(list.length - (n - h))); }
    if (C.assetPL.length) out.push(bars('assetPL', 'Varlık bazında toplam kâr/zarar (TL)', pick(C.assetPL, 14), true));
    if (C.monthly.length) out.push({ id: 'monthly', title: 'Aylık gerçekleşen kâr/zarar ve kümülatif (TL)', opt: { grid: { left: 62, right: 16, top: 42, bottom: 30 }, legend: { top: 24, textStyle: { fontFamily: FONT, fontSize: 10 } }, tooltip: { trigger: 'axis' },
      xAxis: { type: 'category', data: C.monthly.map(function (m) { return fmt(m.ym, 'ym'); }), axisLabel: { fontFamily: FONT, fontSize: 10 } }, yAxis: { type: 'value', axisLabel: { fontFamily: FONT, fontSize: 10, formatter: tlf }, splitLine: { lineStyle: { color: '#e5eaf3' } } },
      series: [{ name: 'Aylık', type: 'bar', barMaxWidth: 26, data: C.monthly.map(function (m) { return { value: m.value, itemStyle: { color: m.value >= 0 ? '#16794c' : '#b42318', borderRadius: 3 } }; }) }, { name: 'Kümülatif', type: 'line', symbol: 'circle', symbolSize: 6, lineStyle: { width: 2.5, color: '#1a5fd0' }, itemStyle: { color: '#1a5fd0' }, data: C.monthly.map(function (m) { return m.cum; }) }] } });
    if (C.closedPL.length) out.push(bars('closedPL', 'Kapanan pozisyonlar: kâr/zarar (TL)', pick(C.closedPL, 14), true));
    if (C.budget.length) out.push({ id: 'budget', title: 'Aylık gelir ve gider (TL)', opt: { grid: { left: 62, right: 16, top: 42, bottom: 30 }, legend: { top: 24, textStyle: { fontFamily: FONT, fontSize: 10 } }, color: ['#16794c', '#d9534f'], xAxis: { type: 'category', data: C.budget.map(function (m) { return fmt(m.ym, 'ym'); }), axisLabel: { fontFamily: FONT, fontSize: 10 } }, yAxis: { type: 'value', axisLabel: { fontFamily: FONT, fontSize: 10, formatter: tlf }, splitLine: { lineStyle: { color: '#e5eaf3' } } },
      series: [{ name: 'Gelir', type: 'bar', barMaxWidth: 22, data: C.budget.map(function (m) { return m.income; }) }, { name: 'Gider', type: 'bar', barMaxWidth: 22, data: C.budget.map(function (m) { return m.expense; }) }] } });
    if (C.cats.length) out.push(bars('cats', 'Kategorilere göre harcama (TL)', C.cats.map(function (c) { return { name: c.name, value: c.value }; }), true));
    return out;
  }
  function renderCharts(data, w, h) {
    w = w || 640; h = h || 360;
    if (typeof window === 'undefined' || !window.echarts) return Promise.resolve([]);
    var host = document.createElement('div'); host.style.cssText = 'position:fixed;left:-10000px;top:0;width:' + w + 'px;height:' + h + 'px;background:#fff'; document.body.appendChild(host);
    var res = [];
    chartSpecs(data).forEach(function (sp) {
      try {
        var ch = echarts.init(host, null, { renderer: 'canvas', width: w, height: h, devicePixelRatio: 2 });
        var o = sp.opt; o.animation = false; o.backgroundColor = '#ffffff'; o.textStyle = { fontFamily: FONT }; o.title = { text: sp.title, left: 8, top: 4, textStyle: { fontFamily: FONT, fontSize: 14, fontWeight: 'bold', color: '#14213d' } };
        ch.setOption(o); res.push({ id: sp.id, title: sp.title, url: ch.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#ffffff' }), w: w, h: h }); ch.dispose();
      } catch (e) { /* tek grafik çizilemezse rapor yine üretilir */ }
    });
    host.remove(); return Promise.resolve(res);
  }

  /* ================= EXCEL ================= */
  var SHEETS = [ // [sayfa adı, bölüm, tablo kimlikleri, tek tablo mu (filtre + başlık dondur)]
    ['Özet', 'ozet', []], ['Grafikler', 'grafik', []], ['Defter', 'defter', ['defter', 'manuel']], ['İşlemler', 'islemler', ['trades'], true], ['Açık Pozisyonlar', 'acik', ['acik'], true], ['Kapanan Pozisyonlar', 'kapanan', ['kapanan'], true],
    ['Varlık K-Z', 'varlik', ['varlik'], true], ['Aylık K-Z', 'aylik', ['aylik'], true], ['Bütçe', 'butce', ['budAy', 'kategori', 'gelir', 'gider', 'duzenli', 'taksit', 'kumbara']], ['Gelir-Gider İşlemleri', 'butce', ['islemGG'], true],
    ['Hesaplar ve Borçlar', 'hesap', ['hesap', 'borc', 'transfer']], ['Sanal Portföyler', 'sanal', ['sanal', 'sanalPoz']], ['Hedefler ve Uyarılar', 'hedef', ['hedef', 'uyari', 'stop']]
  ];
  var XF = { tl: '#,##0.00', num: '#,##0.00', qty: '#,##0.00######', price: '#,##0.00####', pct: '+0.00%;-0.00%;0.00%', pct0: '0%', int: '0', date: 'dd.mm.yyyy', ym: 'mm.yyyy' };
  function colL(n) { var s = ''; while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
  function toDate(s) { var m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(s || ''); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, m[3] ? +m[3] : 1)) : null; }
  function fill(c) { return { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + c } }; }
  var thin = function (c) { return { style: 'thin', color: { argb: 'FF' + (c || LINE) } }; };

  function buildXlsx(ExcelJS, data, charts) {
    var wb = new ExcelJS.Workbook(); wb.creator = 'Finans Pusulası'; wb.created = new Date(); wb.title = data.meta.title; wb.subject = 'Veri raporu — ' + data.meta.today;
    var secOn = {}; data.sections.forEach(function (s) { secOn[s.id] = true; });
    var T = data.tables, sheetNames = {};
    var ws0 = sheetFor0();
    function sheetFor0() { return sheetFor('Özet', NAVY); }
    function sheetFor(name, color) { var ws = wb.addWorksheet(name, { properties: { tabColor: { argb: 'FF' + (color || BRAND) } }, views: [{ showGridLines: false }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } }); ws.properties.defaultRowHeight = 18; return ws; }
    function banner(ws, title, lastCol, color, sub) {
      lastCol = Math.max(lastCol, 8); ws.mergeCells(1, 1, 1, lastCol); var c = ws.getCell(1, 1); c.value = 'Finans Pusulası  ·  ' + title; c.font = { name: 'Calibri', size: 17, bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = fill(color || NAVY); c.alignment = { vertical: 'middle', indent: 1 }; ws.getRow(1).height = 34;
      for (var i = 2; i <= lastCol; i++) ws.getCell(1, i).fill = fill(color || NAVY);
      ws.mergeCells(2, 1, 2, lastCol); var d = ws.getCell(2, 1); d.value = sub || ('Rapor tarihi ' + fmt(data.meta.today, 'date') + '  ·  Sürüm ' + data.meta.version + '  ·  Dönem: ' + periodText(data.meta) + '  ·  ' + (data.meta.example ? 'ÖRNEK veri' : 'Gerçek veri')); d.font = { size: 10, color: { argb: 'FF' + MUTED } }; d.alignment = { indent: 1 }; ws.getRow(2).height = 18;
    }
    function writeTable(ws, r0, t, o) {
      o = o || {}; var cols = t.cols, n = cols.length, r = r0;
      ws.getCell(r, 1).value = t.title; ws.getCell(r, 1).font = { size: 13, bold: true, color: { argb: 'FF' + (o.titleColor || NAVY) } }; ws.getRow(r).height = 22;
      for (var i = 1; i <= n; i++) ws.getCell(r, i).border = { bottom: { style: 'medium', color: { argb: 'FF' + BRAND } } };
      r++;
      if (t.note) { ws.mergeCells(r, 1, r, Math.max(n, 6)); var nc = ws.getCell(r, 1); nc.value = t.note; nc.font = { italic: true, size: 9, color: { argb: 'FF' + MUTED } }; nc.alignment = { wrapText: true, vertical: 'top' }; ws.getRow(r).height = t.note.length > 130 ? 26 : 15; r++; }
      var hr = r;
      cols.forEach(function (c, i) { var h = ws.getCell(r, i + 1); h.value = c.label; h.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 }; h.fill = fill(BRAND); h.alignment = { vertical: 'middle', horizontal: isNumType(c.type) ? 'right' : 'left', wrapText: true }; h.border = { top: thin(BRAND), bottom: thin(BRAND), left: thin('FFFFFF'), right: thin('FFFFFF') }; });
      ws.getRow(r).height = 32; r++;
      if (!t.rows.length) { ws.mergeCells(r, 1, r, Math.max(n, 3)); var e = ws.getCell(r, 1); e.value = t.empty; e.font = { italic: true, color: { argb: 'FF' + MUTED } }; e.alignment = { indent: 1 }; return { next: r + 2, hr: hr, first: null, last: null }; }
      var first = r;
      t.rows.forEach(function (row, k) {
        cols.forEach(function (c, i) {
          var cell = ws.getCell(r, i + 1), v = row[c.key];
          if (v != null && v !== '') { if (c.type === 'date' || c.type === 'ym') { var d = toDate(v); cell.value = d || String(v); if (d) cell.numFmt = XF[c.type]; } else if (isNumType(c.type) && num(v)) { cell.value = v; cell.numFmt = XF[c.type]; } else cell.value = v; }
          cell.font = { size: 10 }; cell.alignment = { vertical: 'top', horizontal: isNumType(c.type) ? 'right' : (c.type === 'date' || c.type === 'ym' ? 'center' : 'left'), wrapText: false };
          cell.border = { bottom: thin('E8EDF5') }; if (k % 2) cell.fill = fill(ZEBRA);
          if (c.type === 'side') { cell.font = { size: 10, bold: true, color: { argb: 'FF' + (v === 'Alış' ? BRAND : v === 'Satış' ? AMBER : GREEN) } }; cell.alignment = { horizontal: 'center', vertical: 'top' }; }
        });
        r++;
      });
      var last = r - 1;
      if (t.totals) {
        ws.getCell(r, 1).value = t.totalsLabel || 'Toplam';
        cols.forEach(function (c, i) {
          var cell = ws.getCell(r, i + 1); cell.font = { bold: true, size: 10 }; cell.fill = fill('E4EBF7'); cell.border = { top: { style: 'medium', color: { argb: 'FF' + BRAND } }, bottom: thin(BRAND) };
          if (t.totals[c.key] != null) { cell.value = { formula: 'SUBTOTAL(109,' + colL(i + 1) + first + ':' + colL(i + 1) + last + ')', result: t.totals[c.key] }; cell.numFmt = XF[c.type]; cell.alignment = { horizontal: 'right' }; }
        });
        r++;
      }
      cols.forEach(function (c, i) { if (c.pl) { var rng = colL(i + 1) + first + ':' + colL(i + 1) + (t.totals ? last + 1 : last); ws.addConditionalFormatting({ ref: rng, rules: [
        { type: 'cellIs', operator: 'greaterThan', formulae: [0], style: { font: { color: { argb: 'FF' + GREEN }, bold: true }, fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFE6F6EE' } } } },
        { type: 'cellIs', operator: 'lessThan', formulae: [0], style: { font: { color: { argb: 'FF' + RED }, bold: true }, fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFDECEA' } } } }] }); } });
      return { next: r + 2, hr: hr, first: first, last: last };
    }
    function widths(ws, tables) { var w = []; tables.forEach(function (t) { t.cols.forEach(function (c, i) { w[i] = Math.max(w[i] || 0, Math.min(c.w || 14, 44)); }); }); w.forEach(function (x, i) { ws.getColumn(i + 1).width = x + 2; }); return w.length; }

    SHEETS.forEach(function (d) {
      var name = d[0], sec = d[1], ids = d[2], single = d[3]; if (!secOn[sec]) return;
      if (name === 'Özet') return;
      var ws = sheetFor(name, sec === 'sanal' ? 'E0A100' : (name === 'Grafikler' ? TEAL : BRAND));
      if (name === 'Grafikler') {
        banner(ws, 'Grafikler', 16, NAVY); for (var c = 1; c <= 16; c++) ws.getColumn(c).width = 11;
        if (!charts || !charts.length) { ws.getCell(4, 1).value = 'Kayıt yok'; ws.getCell(4, 1).font = { italic: true, color: { argb: 'FF' + MUTED } }; return; }
        var row = 4; charts.forEach(function (ch, i) { var id = wb.addImage({ base64: ch.url.split(',')[1], extension: 'png' }); var colI = (i % 2) * 8; if (i % 2 === 0 && i > 0) row += 19; ws.addImage(id, { tl: { col: colI + 0.1, row: row - 1 + 0.1 }, ext: { width: 520, height: 292 } }); });
        ws.views = [{ showGridLines: false, state: 'frozen', ySplit: 2 }]; return;
      }
      var tabs = ids.map(function (id) { return T[id]; }), nc = widths(ws, tabs);
      banner(ws, name === 'Sanal Portföyler' ? 'Sanal portföyler — GERÇEK DEĞİL' : name, nc, sec === 'sanal' ? 'B45309' : NAVY, sec === 'sanal' ? 'Bu portföyler sanaldır: gerçek varlıklarına, işlemlerine ve bütçene dahil değildir; hiçbir toplama girmez.' : null);
      var r = 4, firstInfo = null;
      tabs.forEach(function (t, k) { var info = writeTable(ws, r, t, { titleColor: sec === 'sanal' ? 'B45309' : NAVY }); if (k === 0) firstInfo = info; r = info.next; });
      if (single && firstInfo && firstInfo.first) { ws.views = [{ showGridLines: false, state: 'frozen', ySplit: firstInfo.hr, xSplit: 0 }]; ws.autoFilter = { from: { row: firstInfo.hr, column: 1 }, to: { row: firstInfo.last, column: tabs[0].cols.length } }; }
      else ws.views = [{ showGridLines: false, state: 'frozen', ySplit: 2 }];
    });

    /* Özet sayfası (ilk sırada) */
    for (var c = 1; c <= 12; c++) ws0.getColumn(c).width = 19;
    banner(ws0, 'Veri Raporu', 12, NAVY);
    ws0.mergeCells(4, 1, 4, 12); var intro = ws0.getCell(4, 1); intro.value = 'Portföy, alım-satım, kâr/zarar, bütçe ve kayıtlı verilerin salt okunur özeti. Hücreler gerçek sayıdır; süz, sırala ve formüllerde kullanabilirsin.'; intro.font = { size: 10, italic: true, color: { argb: 'FF' + MUTED } }; intro.alignment = { wrapText: true, vertical: 'top' }; ws0.getRow(4).height = 28;
    var kr = 6, per = 4; data.kpis.forEach(function (k, i) {
      var cc = 1 + (i % per) * 3, rr = kr + Math.floor(i / per) * 3, color = k.pl ? (k.value > 0 ? GREEN : k.value < 0 ? RED : NAVY) : NAVY;
      ws0.mergeCells(rr, cc, rr, cc + 1); ws0.mergeCells(rr + 1, cc, rr + 1, cc + 1);
      var a = ws0.getCell(rr, cc), b = ws0.getCell(rr + 1, cc); a.value = k.label; a.font = { size: 9, color: { argb: 'FF' + MUTED }, bold: true }; b.value = k.value; b.numFmt = '#,##0.00" ₺";-#,##0.00" ₺"'; b.font = { size: 17, bold: true, color: { argb: 'FF' + color } }; b.alignment = { horizontal: 'left', vertical: 'middle' };
      for (var x = cc; x <= cc + 1; x++) { ws0.getCell(rr, x).fill = fill(k.pl ? (k.value > 0 ? 'E6F6EE' : k.value < 0 ? 'FDECEA' : 'F3F6FB') : 'F3F6FB'); ws0.getCell(rr + 1, x).fill = fill(k.pl ? (k.value > 0 ? 'E6F6EE' : k.value < 0 ? 'FDECEA' : 'F3F6FB') : 'F3F6FB'); }
      ws0.getCell(rr, cc).border = { top: { style: 'medium', color: { argb: 'FF' + color } } }; ws0.getCell(rr, cc + 1).border = { top: { style: 'medium', color: { argb: 'FF' + color } } };
      ws0.getRow(rr).height = 18; ws0.getRow(rr + 1).height = 30;
    });
    var r = kr + Math.ceil(data.kpis.length / per) * 3 + 1;
    var m = data.meta.recon; if ((data.tables.trades.rows.length || data.tables.kapanan.rows.length)) { ws0.mergeCells(r, 1, r, 12); var rc = ws0.getCell(r, 1); rc.value = 'Mutabakat: kapanan pozisyonlar ' + money(m.closedRealizedTL) + ' + açık pozisyonlarda gerçekleşen ' + money(m.openRealizedTL) + ' = toplam gerçekleşen ' + money(m.realizedTL) + '.'; rc.font = { size: 10, bold: true, color: { argb: 'FF' + NAVY } }; rc.fill = fill('EAF1FF'); rc.alignment = { indent: 1, vertical: 'middle' }; ws0.getRow(r).height = 22; r += 2; }
    ws0.getCell(r, 1).value = 'Rapor bilgileri'; ws0.getCell(r, 1).font = { size: 13, bold: true, color: { argb: 'FF' + NAVY } }; ws0.getCell(r, 4).value = 'Sayfalar (bağlantı)'; ws0.getCell(r, 4).font = { size: 13, bold: true, color: { argb: 'FF' + NAVY } };
    for (var q = 1; q <= 12; q++) ws0.getCell(r, q).border = { bottom: { style: 'medium', color: { argb: 'FF' + BRAND } } };
    var infoR = r + 1; data.meta.summaryRows.forEach(function (p, i) { var k = ws0.getCell(infoR + i, 1), v = ws0.getCell(infoR + i, 2); k.value = p[0]; k.font = { size: 10, color: { argb: 'FF' + MUTED } }; v.value = p[1]; v.font = { size: 10, bold: true }; v.alignment = { horizontal: 'left' }; if (i % 2 === 0) { k.fill = fill(ZEBRA); v.fill = fill(ZEBRA); ws0.getCell(infoR + i, 3).fill = fill(ZEBRA); } });
    var li = infoR; wb.worksheets.forEach(function (w) { if (w.name === 'Özet') return; var cell = ws0.getCell(li, 4); cell.value = { text: '▸ ' + w.name, hyperlink: "#'" + w.name + "'!A1" }; cell.font = { size: 10, underline: true, color: { argb: 'FF' + BRAND } }; li++; });
    ws0.views = [{ showGridLines: false, state: 'frozen', ySplit: 2 }];
    ws0.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
    return wb;
  }

  /* ================= PDF ================= */
  function buildPdf(jsPDF, fonts, data, charts) {
    var doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4', compress: true });
    if (fonts) { doc.addFileToVFS('NotoSans-Regular.ttf', fonts.regular); doc.addFont('NotoSans-Regular.ttf', 'NotoSans', 'normal'); doc.addFileToVFS('NotoSans-Bold.ttf', fonts.bold); doc.addFont('NotoSans-Bold.ttf', 'NotoSans', 'bold'); }
    var F = fonts ? 'NotoSans' : 'helvetica';
    var PW = doc.internal.pageSize.getWidth(), PH = doc.internal.pageSize.getHeight(), MG = 36, TOP = 52, BOT = 44;
    function col(h) { return hex(h); } function fc(h) { var c = hex(h); doc.setFillColor(c[0], c[1], c[2]); } function tc(h) { var c = hex(h); doc.setTextColor(c[0], c[1], c[2]); } function dc(h) { var c = hex(h); doc.setDrawColor(c[0], c[1], c[2]); }
    function font(style, size) { doc.setFont(F, style); doc.setFontSize(size); }
    var secPage = {}, secs = data.sections, M = data.meta;

    /* --- 1. sayfa: kapak + göstergeler --- */
    fc(NAVY); doc.rect(0, 0, PW, 190, 'F'); fc(TEAL); doc.rect(0, 190, PW, 4, 'F');
    fc(BRAND); doc.roundedRect(MG, 44, 58, 58, 12, 12, 'F'); tc('FFFFFF'); font('bold', 26); doc.text('FP', MG + 29, 82, { align: 'center' });
    font('bold', 34); doc.text('Finans Pusulası', MG + 78, 76); font('normal', 14); tc('C9D6F2'); doc.text('Veri raporu — varlıklar, alım-satımlar, kâr/zarar ve bütçe', MG + 78, 100);
    font('normal', 10); tc('FFFFFF'); doc.text('Rapor tarihi: ' + fmt(M.today, 'date') + '   ·   Sürüm ' + M.version + '   ·   Dönem: ' + periodText(M) + '   ·   ' + (M.example ? 'ÖRNEK veri' : 'Gerçek veri'), MG, 150);
    font('normal', 9); tc('9FB3DC'); doc.text('Salt okunur rapor · cihazında üretildi · hiçbir veri dışarı gönderilmedi', MG, 168);
    var cw = (PW - 2 * MG - 36) / 4, ch = 66, y0 = 216;
    data.kpis.forEach(function (k, i) {
      var x = MG + (i % 4) * (cw + 12), y = y0 + Math.floor(i / 4) * (ch + 12), color = k.pl ? (k.value > 0 ? GREEN : k.value < 0 ? RED : NAVY) : NAVY;
      fc(k.pl ? (k.value > 0 ? 'EAF7F0' : k.value < 0 ? 'FDF0EE' : 'F3F6FB') : 'F3F6FB'); doc.roundedRect(x, y, cw, ch, 6, 6, 'F'); fc(color); doc.roundedRect(x, y, 5, ch, 2, 2, 'F');
      font('normal', 8.5); tc(MUTED); doc.text(k.label, x + 16, y + 20); font('bold', 16); tc(color); doc.text(money(k.value), x + 16, y + 46);
    });
    var cy = y0 + Math.ceil(data.kpis.length / 4) * (ch + 12) + 4;
    if (M.recon && (data.tables.trades.rows.length || data.tables.kapanan.rows.length)) { fc('EAF1FF'); doc.roundedRect(MG, cy, PW - 2 * MG, 30, 6, 6, 'F'); font('bold', 9); tc(NAVY); doc.text('Mutabakat: kapanan pozisyonlar ' + money(M.recon.closedRealizedTL) + '  +  açık pozisyonlarda gerçekleşen ' + money(M.recon.openRealizedTL) + '  =  toplam gerçekleşen ' + money(M.recon.realizedTL), MG + 12, cy + 19); }
    doc.addPage(); /* 2. sayfa: içindekiler (en sonda doldurulur) */

    function newPage() { doc.addPage(); return TOP + 6; }
    function heading(title, color, sub, yy) { var y = yy == null ? TOP + 8 : yy; fc(color || BRAND); doc.rect(MG, y - 4, 5, 26, 'F'); font('bold', 17); tc(NAVY); doc.text(title, MG + 14, y + 16); if (sub) { font('normal', 9); tc(color && color !== BRAND ? color : MUTED); doc.text(sub, PW - MG, y + 15, { align: 'right' }); } return y + 36; }
    function drawTable(t, y, opt) {
      opt = opt || {}; if (y > PH - BOT - 90) y = newPage();
      if (!opt.hideTitle) { font('bold', 11.5); tc(opt.color || NAVY); doc.text(t.title, MG, y + 10); y += 16; }
      if (t.note) { font('normal', 8); tc(MUTED); var lines = doc.splitTextToSize(t.note, PW - 2 * MG); doc.text(lines, MG, y + 6); y += lines.length * 10 + 4; }
      if (!t.rows.length) { font('normal', 9.5); tc(MUTED); doc.text('Kayıt yok', MG + 4, y + 12); return y + 30; }
      var totalW = t.cols.reduce(function (s, c) { return s + (c.w || 14); }, 0), avail = PW - 2 * MG, colStyles = {}, MINW = { date: 56, ym: 46, side: 46, int: 30 }, widths = t.cols.map(function (c) { return (c.w || 14) / totalW * avail; }), fixed = 0, flex = 0;
      t.cols.forEach(function (c, i) { var mn = c.key === 'time' ? 48 : (MINW[c.type] || 30); if (widths[i] < mn) { widths[i] = mn; c._fx = true; } else c._fx = false; });
      t.cols.forEach(function (c, i) { if (c._fx) fixed += widths[i]; else flex += widths[i]; });
      var k = flex ? (avail - fixed) / flex : 1; t.cols.forEach(function (c, i) { if (!c._fx) widths[i] *= k; });
      t.cols.forEach(function (c, i) { colStyles[i] = { cellWidth: widths[i], halign: isNumType(c.type) ? 'right' : (c.type === 'date' || c.type === 'ym' || c.type === 'side' ? 'center' : 'left') }; });
      var body = t.rows.map(function (r) { return t.cols.map(function (c) { var tx = fmt(r[c.key], c.type); if (c.max && tx.length > c.max) tx = tx.slice(0, c.max - 1) + '…'; return { content: tx, _v: r[c.key], _c: c }; }); });
      var foot = t.totals ? [t.cols.map(function (c, i) { return { content: i === 0 ? (t.totalsLabel || 'Toplam') : (t.totals[c.key] != null ? fmt(t.totals[c.key], c.type) : ''), _v: t.totals[c.key], _c: c, _foot: true }; })] : undefined;
      doc.autoTable({ startY: y, head: [t.cols.map(function (c) { return c.label; })], body: body, foot: foot, showFoot: 'lastPage', theme: 'plain', margin: { top: TOP, bottom: BOT, left: MG, right: MG }, tableWidth: avail,
        styles: { font: F, fontSize: 7.6, cellPadding: { top: 3.2, bottom: 3.2, left: 4, right: 4 }, lineColor: hex('E3E8F0'), lineWidth: { bottom: 0.4 }, textColor: hex('1F2937'), overflow: 'linebreak', valign: 'middle' },
        headStyles: { fillColor: hex(opt.head || BRAND), textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.6, lineWidth: 0, valign: 'middle' }, footStyles: { fillColor: hex('E4EBF7'), textColor: hex(NAVY), fontStyle: 'bold', lineWidth: { top: 0.8 }, lineColor: hex(BRAND) },
        alternateRowStyles: { fillColor: hex(ZEBRA) }, columnStyles: colStyles,
        didParseCell: function (d) {
          if (d.section === 'head' || d.section === 'foot') d.cell.styles.halign = colStyles[d.column.index].halign; if (d.section === 'head') return;
          var raw = d.cell.raw; if (!raw || typeof raw !== 'object') return; var c = raw._c;
          if (c.pl && num(raw._v)) { var p = plColor(raw._v); if (p) { d.cell.styles.textColor = hex(p); d.cell.styles.fontStyle = 'bold'; if (d.section === 'body') d.cell.styles.fillColor = hex(raw._v > 0 ? 'EAF7F0' : 'FDF0EE'); } }
          if (c.type === 'side') { d.cell.styles.textColor = hex(raw._v === 'Alış' ? BRAND : raw._v === 'Satış' ? AMBER : GREEN); d.cell.styles.fontStyle = 'bold'; }
        } });
      return doc.lastAutoTable.finalY + 20;
    }

    var curY = 0;
    secs.forEach(function (s) {
      if (s.id === 'ozet') return;
      var allEmpty = s.id !== 'grafik' && s.tables.every(function (t) { return !t.rows.length; }), virt = s.id === 'sanal', y;
      if (allEmpty && curY && curY < PH - BOT - 110) { y = curY; } else { y = newPage(); y = TOP + 8; }
      secPage[s.id] = doc.getNumberOfPages();
      if (s.id === 'grafik') {
        y = heading('Grafikler', null, null, y); if (!charts || !charts.length) { font('normal', 10); tc(MUTED); doc.text('Kayıt yok', MG + 4, y + 10); curY = y + 30; return; }
        var gw = (PW - 2 * MG - 16) / 2, gh = gw * 0.5625, y1 = y;
        charts.forEach(function (c, i) { var col = i % 2, row = Math.floor((i % 4) / 2); if (i > 0 && i % 4 === 0) { y1 = newPage() + 6; } var x = MG + col * (gw + 16), yy = y1 + row * (gh + 10); dc(LINE); doc.setLineWidth(0.6); doc.roundedRect(x - 2, yy - 2, gw + 4, gh + 4, 5, 5, 'S'); doc.addImage(c.url, 'PNG', x, yy, gw, gh, undefined, 'FAST'); });
        curY = 0; return;
      }
      y = heading(s.title, virt ? 'B45309' : BRAND, virt ? 'SANAL — gerçek varlıklarına dahil değildir' : null, y);
      if (allEmpty) { font('normal', 9.5); tc(MUTED); var names = s.tables.length > 1 ? s.tables.map(function (t) { return t.title; }).join(', ') + ': ' : ''; var ln = doc.splitTextToSize(names + 'Kayıt yok', PW - 2 * MG - 8); doc.text(ln, MG + 4, y + 8); curY = y + ln.length * 12 + 22; return; }
      s.tables.forEach(function (t) { y = drawTable(t, y, { color: virt ? 'B45309' : null, head: virt ? 'B45309' : null, hideTitle: s.tables.length === 1 }); });
      curY = y;
    });

    /* --- 2. sayfa: içindekiler + rapor bilgileri --- */
    doc.setPage(2); var y = heading('İçindekiler ve rapor bilgileri');
    var toc = [{ title: 'Özet ve göstergeler', p: 1 }].concat(secs.filter(function (s) { return s.id !== 'ozet'; }).map(function (s) { return { title: s.title, p: secPage[s.id] }; }));
    var half = (PW - 2 * MG - 24) / 2;
    doc.autoTable({ startY: y, head: [['Bölüm', 'Sayfa']], body: toc.map(function (x) { return [x.title, String(x.p)]; }), theme: 'plain', margin: { left: MG, right: MG + half + 24, top: TOP, bottom: BOT }, tableWidth: half,
      styles: { font: F, fontSize: 9, cellPadding: 5, lineColor: hex('E3E8F0'), lineWidth: { bottom: 0.4 } }, headStyles: { fillColor: hex(BRAND), textColor: [255, 255, 255], fontStyle: 'bold' }, alternateRowStyles: { fillColor: hex(ZEBRA) }, columnStyles: { 0: { cellWidth: half - 50 }, 1: { cellWidth: 50, halign: 'right' } }, didParseCell: function (d) { if (d.section === 'head' && d.column.index === 1) d.cell.styles.halign = 'right'; },
      didDrawCell: function (d) { if (d.section === 'body' && d.column.index === 0) doc.link(d.cell.x, d.cell.y, half, d.cell.height, { pageNumber: toc[d.row.index].p }); } });
    doc.autoTable({ startY: y, head: [['Rapor bilgisi', 'Değer']], body: M.summaryRows.map(function (p) { return [p[0], String(p[1])]; }), theme: 'plain', margin: { left: MG + half + 24, right: MG, top: TOP, bottom: BOT }, tableWidth: half,
      styles: { font: F, fontSize: 9, cellPadding: 5, lineColor: hex('E3E8F0'), lineWidth: { bottom: 0.4 } }, headStyles: { fillColor: hex(NAVY), textColor: [255, 255, 255], fontStyle: 'bold' }, alternateRowStyles: { fillColor: hex(ZEBRA) }, columnStyles: { 0: { cellWidth: half * 0.55 }, 1: { cellWidth: half * 0.45, halign: 'right', fontStyle: 'bold' } }, didParseCell: function (d) { if (d.section === 'head' && d.column.index === 1) d.cell.styles.halign = 'right'; } });

    /* --- üst/alt bilgi + sayfa numaraları --- */
    var N = doc.getNumberOfPages();
    for (var i = 1; i <= N; i++) {
      doc.setPage(i);
      if (i > 1) { dc(LINE); doc.setLineWidth(0.6); doc.line(MG, 34, PW - MG, 34); font('bold', 8.5); tc(NAVY); doc.text('Finans Pusulası  ·  Veri raporu', MG, 27); font('normal', 8.5); tc(MUTED); doc.text('Rapor tarihi ' + fmt(M.today, 'date') + '  ·  v' + M.version, PW - MG, 27, { align: 'right' }); }
      dc(LINE); doc.setLineWidth(0.6); doc.line(MG, PH - 30, PW - MG, PH - 30); font('normal', 8); tc(MUTED); doc.text('Salt okunur rapor — veriler cihazında üretildi, dışarı gönderilmedi.', MG, PH - 17); doc.text('Sayfa ' + i + ' / ' + N, PW - MG, PH - 17, { align: 'right' });
    }
    doc.setProperties({ title: M.title, subject: 'Veri raporu ' + M.today, author: 'Finans Pusulası', creator: 'Finans Pusulası ' + M.version });
    return doc;
  }

  /* ================= tarayıcı: kütüphane yükleme + indirme ================= */
  var loaded = {};
  function loadScript(src) {
    if (loaded[src]) return loaded[src];
    loaded[src] = new Promise(function (res, rej) { var s = document.createElement('script'); s.src = src; s.async = true; s.onload = function () { res(); }; s.onerror = function () { delete loaded[src]; rej(new Error('Kütüphane yüklenemedi: ' + src)); }; document.head.appendChild(s); });
    return loaded[src];
  }
  function fetchB64(url) { return fetch(url).then(function (r) { if (!r.ok) throw new Error('Yazı tipi yüklenemedi'); return r.arrayBuffer(); }).then(function (buf) { var b = new Uint8Array(buf), s = '', k = 0x8000; for (var i = 0; i < b.length; i += k) s += String.fromCharCode.apply(null, b.subarray(i, i + k)); return btoa(s); }); }
  function download(blob, name) { var url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; a.rel = 'noopener'; document.body.appendChild(a); a.click(); setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 4000); }
  function generate(kind, data) {
    if (kind === 'xlsx') {
      return Promise.all([loadScript('vendor/exceljs.min.js'), renderCharts(data)]).then(function (r) { var wb = buildXlsx(window.ExcelJS, data, r[1]); return wb.xlsx.writeBuffer(); }).then(function (buf) { var blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }); return { blob: blob, name: fileName(data, 'xlsx') }; });
    }
    return Promise.all([loadScript('vendor/jspdf.umd.min.js').then(function () { return loadScript('vendor/jspdf.plugin.autotable.min.js'); }), fetchB64('vendor/fonts/NotoSans-400.ttf'), fetchB64('vendor/fonts/NotoSans-700.ttf'), renderCharts(data)]).then(function (r) {
      var doc = buildPdf(window.jspdf.jsPDF, { regular: r[1], bold: r[2] }, data, r[3]); return { blob: doc.output('blob'), name: fileName(data, 'pdf') };
    });
  }
  return { fmt: fmt, money: money, buildXlsx: buildXlsx, buildPdf: buildPdf, chartSpecs: chartSpecs, renderCharts: renderCharts, generate: generate, download: download, fileName: fileName, SHEETS: SHEETS };
});
