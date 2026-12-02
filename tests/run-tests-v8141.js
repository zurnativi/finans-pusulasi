/* v8.14.1 testleri: ana sayfada grafikler en üstte (Bugün paneli ve alan kartlarından önce); tanıtım şeridi misafirde üstte kalır; sürüm. */
'use strict';
var fs = require('fs'), path = require('path');
module.exports.run = function () {
  var IB = require('../js/inbox.js');
  var ROOT = path.join(__dirname, '..'), tests = [];
  function test(name, fn) { tests.push({ name: name, fn: fn }); }
  function ok(c, msg) { if (!c) throw new Error(msg || 'koşul sağlanmadı'); }
  function eq(a, b, msg) { var X = JSON.stringify(a), Y = JSON.stringify(b); if (X !== Y) throw new Error((msg || '') + ' beklenen ' + Y + ', gelen ' + X); }
  function rd(f) { return fs.readFileSync(path.join(ROOT, f), 'utf8'); }
  test('Ana sayfa: grafikler (net varlık, dağılım, akış, hedefler) Bugün panelinden ve alan kartlarından önce; misafir tanıtımı en üstte kalır', function () {
    var app = rd('js/app.js'), dash = app.slice(app.indexOf('function renderDashboard()'), app.indexOf('function actLi('));
    var hero = dash.indexOf('return homeHero(an)'), flow = dash.indexOf('return homeFlow(an)'), today = dash.indexOf('TUI.homeCard()'), cards = dash.indexOf('return PUI.homeCards()'), h1 = dash.indexOf('<h1>Ana sayfa');
    ok(h1 >= 0 && hero > h1 && flow > hero && today > flow && cards > today, 'sıra: başlık → grafikler → Bugün → alan kartları');
    ok(dash.indexOf('accTop') < h1 && dash.indexOf("ACC.homeTop()") >= 0, 'misafir tanıtımı (accTop) başlıktan önce');
    var idx = rd('index.html');
    ok(idx.indexOf('id="banner"') < idx.indexOf('id="view"'), 'TANITIM MODU şeridi içerikten önce');
    ok(/TANITIM MODU/.test(app) && /!ACC\.signedIn\(\)/.test(app), 'tanıtım şeridi oturumsuzda duruyor');
    ok(/CH\.flush\(\)/.test(app), 'grafikler yerleştirildikten sonra flush ile doğru boyutta çizilir');
  });
  test('Sürüm 8.15.1 her yerde; migrate.js / arka plan izleme dokunulmadı', function () {
    var idx = rd('index.html'), sw = rd('sw.js');
    eq(IB.APP_VERSION, '8.15.1'); ok(/VERSION = '8\.15\.1'/.test(sw)); ok((idx.match(/\?v=8\.15\.1/g) || []).length >= 62 && idx.indexOf('?v=8.14.0') < 0);
    var cp = require('child_process'), d = cp.execSync('git diff 9e176d03 -- js/migrate.js js/bgwatch.js js/bgwatch-ui.js .github/workflows/market-portfolio.yml', { cwd: ROOT }).toString(); eq(d, '');
  });
  return Promise.all(tests.map(function (t) { return Promise.resolve().then(t.fn).then(function () { return { name: t.name, ok: true }; }, function (e) { return { name: t.name, ok: false, err: e.message }; }); }));
};
if (require.main === module) module.exports.run().then(function (r) { var p = r.filter(function (x) { return x.ok; }).length; r.forEach(function (x) { console.log((x.ok ? '✓ ' : '✗ ') + x.name + (x.ok ? '' : '  → ' + x.err)); }); console.log(p + '/' + r.length); process.exit(p === r.length ? 0 : 1); });
