"""tools/news_relevance.py birim testi (ağ yok). Çalıştırma: python3 -m pytest tests/test_news_relevance.py"""
import os, sys, datetime, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, '..', 'tools'))
import news_relevance as R

class RelevanceTest(unittest.TestCase):
    def ok(self, title, src='Dünya', syms=None, reg='tr'): return R.score(title, src, syms, reg)['pass']
    def test_relevant_pass(self):
        for t, s in [('Borsa güne yükselişle başladı', 'Dünya'), ('TCMB faiz kararı sonrası dolar/TL geriledi', 'TRT Haber Ekonomi'), ('Ons altın rekor kırdı', 'AA Ekonomi'),
                     ('Enflasyon rakamları açıklandı: TÜFE yıllık yüzde 31', 'Habertürk Ekonomi'), ('Fed Chair Powell signals rate cut in December', 'BBC Business'),
                     ('Nasdaq ends higher as tech rallies', 'MarketWatch'), ('Temettü ödemeleri geliyor', 'Ekonomim'), ('Bitcoin tops $100k', 'Coindesk'), ('Oil prices slip as OPEC+ weighs output', 'Oilprice')]:
            self.assertTrue(self.ok(t, s), t)
    def test_junk_dropped(self):
        for t, s in [('Finans müdürü atandı', 'Hürriyet Ekonomi'), ('Finans Uzmanı aranıyor iş ilanı', 'Hürriyet Ekonomi'), ('Banka kampanyası: yüzde 50 indirim fırsatı', 'Habertürk Ekonomi'),
                     ('Galatasaray\'da transfer sürprizi', 'Habertürk Ekonomi'), ('Günlük burç yorumları', 'Hürriyet Ekonomi'), ('Ünlü şarkıcının yeni dizisi', 'NTV Ekonomi'),
                     ('Royal family divorce rumours', 'BBC Business'), ('Finans sektöründe yeni dönem', 'Hürriyet Ekonomi'), ('Kupon kodu ile finansman fırsatları', 'Hürriyet Ekonomi')]:
            self.assertFalse(self.ok(t, s), t)
    def test_finans_alone_is_not_enough(self):
        self.assertEqual(R.score('Finans', 'Hürriyet Ekonomi')['score'], 0); self.assertFalse(self.ok('Finans dünyasından yeni atama haberi', 'Habertürk Ekonomi'))
    def test_turkish_suffix_and_under_not_gold(self):
        self.assertTrue(self.ok('Enflasyonda yükseliş sürüyor', 'Sözcü Ekonomi')); self.assertFalse(self.ok('Yüzde 5 altında kalan not ortalaması', 'Habertürk Ekonomi'))
    def test_categories_and_feed_category(self):
        r = R.score('Bitcoin ve Ethereum yükseldi', 'Coindesk'); self.assertIn('kripto', r['cats'])
        r = R.score('Altın ve petrol yükselişte', 'Dünya'); self.assertIn('emtia', r['cats'])
        self.assertTrue(R.score('Weekly outlook', 'Oilprice')['pass'], 'kategori akışı eşiğe takılmaz'); self.assertFalse(R.score('Celebrity divorce news', 'Oilprice')['pass'], 'ama olumsuz listeden geçemez')
        r = R.score('Şirket yeni yatırım duyurdu', 'Dünya', ['ASELS']); self.assertTrue(r['pass']); self.assertEqual(r['cats'][0], 'bist')
    def test_build_latest(self):
        now = datetime.datetime(2026, 12, 2, 9, 0, tzinfo=datetime.timezone.utc); iso = lambda h: (now - datetime.timedelta(hours=h)).strftime('%Y-%m-%dT%H:%M:%SZ')
        items = [{'title': 'Borsa güne yükselişle başladı', 'url': 'https://x/1', 'src': 'Dünya', 'at': iso(1), 'reg': 'tr'},
                 {'title': 'Borsa güne yükselişle başladı', 'url': 'https://y/1', 'src': 'Ekonomim', 'at': iso(1.5), 'reg': 'tr'},   # aynı başlık → tek
                 {'title': 'TCMB faiz kararı', 'url': 'https://x/2', 'src': 'Dünya', 'at': iso(60), 'reg': 'tr'},                  # 48 saatten eski
                 {'title': 'Günlük burç yorumları', 'url': 'https://x/3', 'src': 'Dünya', 'at': iso(2), 'reg': 'tr'},
                 {'title': 'Fed faiz kararı bekleniyor', 'url': 'https://x/4', 'src': 'Fed — basın', 'at': iso(3), 'reg': 'global', 'off': 'Fed'},
                 {'title': 'Tarihsiz haber borsa', 'url': 'https://x/5', 'src': 'Dünya', 'at': None}]
        L = R.build_latest(items, {'https://x/1': ['THYAO']}, now)
        self.assertEqual([i['u'] for i in L['items']], ['https://x/1', 'https://x/4'])   # en yeni önce
        self.assertEqual(L['items'][0]['sy'], ['THYAO']); self.assertEqual(L['items'][1]['o'], 'Fed'); self.assertEqual(L['dropped'], 1)
        self.assertTrue(all(x['t'] and x['c'] for x in L['items'])); self.assertEqual(L['hours'], 48)
    def test_caps(self):
        now = datetime.datetime(2026, 12, 2, 9, 0, tzinfo=datetime.timezone.utc)
        items = [{'title': 'Borsa haberi %d' % i, 'url': 'https://x/%d' % i, 'src': 'Dünya' if i % 2 else 'Ekonomim', 'at': (now - datetime.timedelta(minutes=i)).strftime('%Y-%m-%dT%H:%M:%SZ'), 'reg': 'tr'} for i in range(400)]
        L = R.build_latest(items, {}, now); self.assertLessEqual(len(L['items']), 300); self.assertLessEqual(max(v['kept'] for v in L['sources'].values()), 45)

if __name__ == '__main__': unittest.main()
