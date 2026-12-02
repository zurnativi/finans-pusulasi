"""news_relevance.py — Haber alaka puanlaması ve news/latest.json üretimi (v8.15.0). Saf Python, ağ yok (birim testli).

Eski kural: "finans" gibi tek kelime geçince haber alınırdı. Yeni kural: başlıktaki güçlü/orta terimler puanlanır, olumsuz listeler (magazin, spor,
reklam/kampanya, iş ilanı, burç, genel anlamda "finans müdürü") puan kırar. Kaynak "kategori akışı"ysa (kripto, emtia, resmî kurum) eşiğe takılmaz.
Çıktı: son 48 saat, URL ve başlık bazında tekilleştirilmiş, kaynak başına ve toplamda sınırlı, en yeni önce; her haberde kategori etiketleri (c) ve puan (sc).
Kişisel eşleştirme (portföy/izleme listesi) tarayıcıda yapılır; sunucu kişisel veri bilmez."""
import re, datetime

CATS = [('bist', 'BIST'), ('abd', 'ABD'), ('makro', 'Makro/TR'), ('fed', 'Fed/Küresel'), ('emtia', 'Altın/Emtia'), ('kripto', 'Kripto')]
FOLD = str.maketrans({'ı': 'I', 'İ': 'I', 'i': 'I', 'ş': 'S', 'Ş': 'S', 'ğ': 'G', 'Ğ': 'G', 'ü': 'U', 'Ü': 'U', 'ö': 'O', 'Ö': 'O', 'ç': 'C', 'Ç': 'C', 'â': 'A', 'Â': 'A', 'î': 'I', 'û': 'U',
                      '’': "'", '‘': "'", '´': "'", '`': "'"})
def fold(t): return re.sub(r'\s+', ' ', (t or '').translate(FOLD).upper())

# Terim yazımı: "ENFLASYON*" = Türkçe ek alabilen gövde (enflasyonu, enflasyonda); eksiz terim tam kelime/ifade olarak aranır. Hepsi katlanmış (ASCII büyük harf).
# (ağırlık, kategori, [terimler]). Aynı başlıkta her ayrı terim bir kez sayılır; toplam en çok 12.
POS = [
    (3, 'bist', ['BORSA ISTANBUL', 'BIST', 'BIST 100', 'BIST100', 'XU100', 'XU030', 'BORSA*', 'HISSE*', 'HALKA ARZ*', 'TEMETTU*', 'BILANCO*', 'KAP', 'SPK', 'VIOP', 'ENDEKS*', 'PAY GERI ALIM*', 'BEDELSIZ*', 'SERMAYE ARTIRIM*', 'ISLEM SIRASI', 'KATILIM ENDEKS*']),
    (3, 'makro', ['TCMB', 'MERKEZ BANKASI*', 'POLITIKA FAIZ*', 'FAIZ KARAR*', 'FAIZ INDIRIM*', 'FAIZ ARTIR*', 'FAIZ SABIT*', 'ENFLASYON*', 'TUFE', 'UFE', 'DOLAR/TL', 'USD/TRY', 'DOLAR KUR*', 'EURO/TL', 'DOVIZ KUR*', 'DOVIZ*', 'KUR', 'KURU',
                  'CARI ACIK*', 'CARI DENGE*', 'GSYH', 'ODEME DENGESI', 'KREDI NOTU*', 'KREDI DERECELENDIRME*', "MOODY'S", 'FITCH', 'CDS', 'REZERV*', 'RISK PRIMI*', 'TAHVIL*', 'BONO*', 'SWAP', 'ASGARI UCRET*', 'ORTA VADELI PROGRAM', 'HAZINE', 'BUTCE*']),
    (3, 'fed', ['FED', 'FOMC', 'POWELL', 'FEDERAL RESERVE', 'ECB', 'LAGARDE', 'IMF', 'DUNYA BANKASI', 'BANK OF ENGLAND', 'BANK OF JAPAN', 'BOJ', 'MERKEZ BANKALARI', 'CENTRAL BANK*', 'RATE CUT*', 'RATE HIKE*', 'INTEREST RATE*', 'INFLATION', 'CPI', 'PPI', 'PCE', 'GDP',
                'JOBS REPORT', 'NONFARM', 'PAYROLL*', 'UNEMPLOYMENT', 'TARIFF*', 'GUMRUK VERGI*', 'TICARET SAVASI*', 'TRADE WAR', 'RECESSION', 'RESESYON', 'DURGUNLUK', 'YIELDS', 'TREASURY YIELD*', 'TREASURIES', 'BOND YIELD*']),
    (3, 'abd', ['NASDAQ', 'S&P 500', 'S&P500', 'S&P', 'DOW JONES', 'DOW', 'WALL STREET', 'RUSSELL 2000', 'STOCKS', 'STOCK MARKET', 'EQUITIES', 'ABD BORSA*', 'ABD HISSE*', 'EARNINGS', 'IPO', 'SHARES', 'NYSE', 'VIX']),
    (3, 'emtia', ['ALTIN', 'ALTINI', 'ALTININ', 'ALTINA', 'ALTINLA', 'GRAM ALTIN*', 'ONS', 'ONS ALTIN*', 'GUMUS', 'GUMUSUN', 'PLATIN*', 'PALADYUM', 'BAKIR', 'PETROL*', 'HAM PETROL*', 'BRENT', 'WTI', 'DOGALGAZ*', 'OPEC*', 'OPEC+', 'EMTIA*',
                  'GOLD', 'SILVER', 'COPPER', 'OIL', 'CRUDE', 'NATURAL GAS', 'COMMODIT*', 'BULLION']),
    (3, 'kripto', ['BITCOIN*', 'BTC', 'ETHEREUM*', 'ETH', 'KRIPTO*', 'CRYPTO*', 'STABLECOIN*', 'BINANCE', 'COINBASE', 'SOLANA', 'XRP', 'RIPPLE', 'BLOCKCHAIN', 'ALTCOIN*', 'SPOT ETF', 'KRIPTO PARA*']),
    # orta ağırlık: tek başına yetmez (finans odaklı kaynakta eşik 2, genel kaynakta 3)
    (2, None, ['EKONOMI*', 'EKONOMIK', 'PIYASA*', 'YATIRIM*', 'YATIRIMCI*', 'IHRACAT*', 'ITHALAT*', 'BUYUME', 'GROWTH', 'ISSIZLIK', 'ISTIHDAM', 'SANAYI URETIM*', 'FAIZ*', 'DOLAR', 'EURO', 'STERLIN', 'EMTIA', 'MALIYE BAKAN*', 'HAZINE VE MALIYE', 'REPO', 'SERMAYE*', 'FINANSAL', 'BANKA*', 'KREDI*',
               'MARKETS', 'MARKET', 'ECONOMY', 'ECONOMIC', 'ECONOMIST*', 'TRADE', 'EXPORTS', 'IMPORTS', 'DEFICIT', 'SURPLUS', 'INVESTOR*', 'BANK', 'BANKS', 'RATES', 'DOLLAR', 'EUROZONE', 'LENDING', 'HOUSING', 'MERGER*', 'ACQUISITION*', 'ACQUIRE*', 'STAKE', 'REVENUE', 'PROFIT*', 'QUARTERLY', 'FORECAST*']),
    (2, 'abd', ['NVIDIA', 'APPLE', 'MICROSOFT', 'TESLA', 'AMAZON', 'ALPHABET', 'GOOGLE', 'META', 'BERKSHIRE', 'JPMORGAN', 'GOLDMAN SACHS', 'BUFFETT', 'MUSK', 'OPENAI']),
    (1, None, ['SIRKET*', 'HOLDING*', 'SANAYI', 'ENERJI', 'FIRMA*', 'COMPANY', 'COMPANIES', 'CEO']),
]
# "FINANS" kelimesi bilerek ağırlıksızdır: tek başına haberi alakalı yapmaz ("finans müdürü atandı", "finans uzmanı aranıyor", "finansman kampanyası").
NEG_GROUPS = [
    ('magazin', ['MAGAZIN', 'DIZI', 'DIZISI', 'SINEMA', 'FILM*', 'UNLU*', 'SARKICI*', 'OYUNCU*', 'GELIN', 'DUGUN*', 'SEVGILI*', 'ASK ITIRAF*', 'CELEBRITY', 'HOLLYWOOD', 'ROYAL', 'DIVORCE', 'RED CARPET', 'TV SHOW', 'MOVIE*', 'BOX OFFICE', 'TRAILER']),
    ('spor', ['SPOR', 'MAC', 'MACI', 'MACTA', 'FUTBOL*', 'BASKETBOL*', 'VOLEYBOL*', 'TRANSFER*', 'SUPER LIG*', 'SAMPIYONLAR LIGI', 'TEKNIK DIREKTOR*', 'GOL', 'GOLU', 'SAKAT*', 'DERBI', 'FORMA', 'NFL', 'NBA', 'PREMIER LEAGUE', 'WORLD CUP', 'OLYMPIC*', 'TENNIS', 'GOLF', 'SOCCER']),
    ('burc', ['BURC*', 'HOROSKOP*', 'ASTROLOJI*', 'GUNLUK BURC*', 'HOROSCOPE*', 'ASTROLOGY', 'ZODIAC']),
    ('reklam', ['KAMPANYA*', 'INDIRIM*', 'KUPON*', 'FIRSAT*', 'FIRSATLARI', 'SIPARIS VER*', 'BLACK FRIDAY', 'COUPON*', 'DEALS', 'SALE ENDS', 'PROMO CODE*', 'SPONSORLU', 'SPONSORED', 'ADVERTISEMENT', 'BAHIS*', 'CASINO*', 'KUMAR', 'CANLI BAHIS', 'BEST CREDIT CARD*', 'BEST SAVINGS']),
    ('ilan', ['IS ILANI', 'IS ILANLARI', 'PERSONEL ALIM*', 'ELEMAN ARANIYOR', 'KPSS', 'EKPSS', 'ISKUR', 'IS BASVURU*', 'STAJ*', 'FINANS MUDUR*', 'FINANS DIREKTOR*', 'FINANS UZMANI', 'FINANS SORUMLUSU', 'FINANS MUHASEBE*', 'FINANS ELEMANI', 'GENEL MUDUR YARDIMCISI', 'ATAMA KARARI', 'ATANDI', 'ATANDI.', 'JOB OPENING*', 'WE ARE HIRING', 'CAREERS']),
    ('yasam', ['HAVA DURUMU', 'RECETE*', 'TARIF', 'YEMEK', 'DIYET', 'CINAYET*', 'KAZA', 'YANGIN', 'DEPREM', 'SAGLIK BAKANLIGI', 'GRIP', 'TRAFIK', 'OBITUARY', 'HOW TO', 'RECIPE*', 'WEATHER FORECAST', 'LOTTERY', 'LOTO', 'SAYISAL LOTO', 'MILLI PIYANGO', 'PIYANGO']),
]

def _rx(term):
    star = term.endswith('*'); t = re.escape(term[:-1] if star else term).replace(r'\ ', ' ')
    return re.compile(r'(?<![A-Z0-9])' + t + (r'[A-Z0-9]*' if star else r'(?![A-Z0-9])'))
_POS = [(w, cat, [(t, _rx(t)) for t in terms]) for w, cat, terms in POS]
_NEG = [(g, [(t, _rx(t)) for t in terms]) for g, terms in NEG_GROUPS]

# Kaynak sınıfları: kategori akışı (eşiğe takılmaz, olumsuz listeden geçmesi yeter) / finans odaklı (eşik 2) / genel (eşik 3)
FEEDCAT = {'Coindesk': 'kripto', 'Cointelegraph': 'kripto', 'Investing.com · Kripto': 'kripto', 'Investing.com · Emtia': 'emtia', 'Investing.com TR · Emtia': 'emtia', 'Oilprice': 'emtia',
           'Fed — para politikası': 'fed', 'Fed — basın': 'fed', 'ECB — basın': 'fed', "Midas'ın Kulakları": 'bist'}
FINANCE_NATIVE = {'Dünya', 'Ekonomim', 'Bloomberg HT', 'ForInvest', 'Borsa Gündem', 'Investing.com', 'Investing.com · Hisse', 'Investing.com TR', 'Investing.com TR · Hisse', 'MarketWatch', 'CNBC Ekonomi', 'CNBC Finans', 'Yahoo Finance',
                  'AA Ekonomi'}
THR_NATIVE, THR_GENERAL = 2, 3

def score(title, src='', syms=None, reg='tr'):
    """→ {'pass': bool, 'score': int, 'cats': [id], 'hits': [terim], 'neg': [grup]} (saf fonksiyon)."""
    f = fold(title); sc = 0; cats = []; hits = []; strong = False
    for w, cat, terms in _POS:
        for t, rx in terms:
            if rx.search(f):
                sc += w; hits.append(t); strong = strong or w >= 3
                if cat and cat not in cats: cats.append(cat)
    if syms: sc += 3; strong = True; hits.append('hisse:' + ','.join(syms[:2])); cats = ['bist'] + [c for c in cats if c != 'bist']
    sc = min(sc, 12)
    neg = [g for g, terms in _NEG if any(rx.search(f) for _, rx in terms)]
    fcat = FEEDCAT.get(src)
    if fcat and fcat not in cats: cats.append(fcat)
    thr = THR_NATIVE if (src in FINANCE_NATIVE or src in FEEDCAT) else THR_GENERAL
    if neg:   # olumsuz terim varsa yalnızca açıkça piyasa haberiyse (güçlü terim + yüksek puan) geçer
        sc_eff = sc - 4 * len(neg); ok = strong and sc_eff >= thr + 2
    else:
        sc_eff = sc; ok = bool(fcat) or sc >= thr
    if ok and not cats: cats = ['makro' if reg == 'tr' else 'fed']
    return {'pass': ok, 'score': sc_eff, 'cats': cats, 'hits': hits[:6], 'neg': neg}

def build_latest(items, syms_by_url, now, hours=48, cap=300, per_src=45):
    """items: havuz öğeleri [{title,url,src,at,reg,off}]; syms_by_url: {url: [hisse kodları]}; now: datetime (UTC). → news/latest.json içeriği."""
    iso = '%Y-%m-%dT%H:%M:%SZ'; cut = (now - datetime.timedelta(hours=hours)).strftime(iso); lim = (now + datetime.timedelta(hours=1)).strftime(iso)
    pool = [x for x in items if x.get('at') and cut <= x['at'] <= lim and x.get('title') and x.get('url')]
    pool.sort(key=lambda x: x['at'], reverse=True)
    seen_u, seen_t, kept, dropped, dropped_by = set(), set(), [], [], {}
    stats = {}
    for x in pool:
        src = x.get('src') or '?'; st = stats.setdefault(src, {'in': 0, 'kept': 0})
        if src.startswith('GDELT'): continue
        st['in'] += 1
        nt = re.sub(r'[^A-Z0-9]+', ' ', fold(x['title'])).strip()
        if x['url'] in seen_u or nt in seen_t: continue
        seen_u.add(x['url']); seen_t.add(nt)
        r = score(x['title'], src, syms_by_url.get(x['url']), x.get('reg') or 'tr')
        if not r['pass']:
            dropped_by[src] = dropped_by.get(src, 0) + 1
            if len(dropped) < 40: dropped.append({'t': x['title'][:140], 's': src, 'sc': r['score'], 'neg': r['neg']})
            continue
        it = {'t': x['title'], 'u': x['url'], 's': src, 'a': x['at'], 'r': x.get('reg') or 'tr', 'c': r['cats'], 'sc': r['score']}
        if x.get('off'): it['o'] = x['off']
        if syms_by_url.get(x['url']): it['sy'] = syms_by_url[x['url']][:3]
        kept.append(it)
    out, per = [], {}
    for it in kept:   # kaynak başına sınır: tek kaynak akışı doldurmasın (en yeniler önce kalır)
        if per.get(it['s'], 0) >= per_src: continue
        per[it['s']] = per.get(it['s'], 0) + 1; out.append(it)
        if len(out) >= cap: break
    for it in out: stats[it['s']]['kept'] += 1
    stats = {k: dict(v, dropped=dropped_by.get(k, 0)) for k, v in stats.items() if v['in']}
    return {'generatedAt': now.strftime(iso), 'hours': hours, 'cats': [[i, l] for i, l in CATS], 'count': len(out), 'poolIn': len(pool), 'dropped': sum(dropped_by.values()), 'sources': stats, 'items': out,
            'droppedSample': dropped[:20],
            'method': 'Son %d saat; başlık + bağlantı + saat. Güçlü terim (BIST, TCMB, enflasyon, Fed, altın, bitcoin, petrol…) puanı eşiği geçmeli; magazin/spor/reklam/iş ilanı/burç olumsuz listesi puan kırar. Kategori akışları (kripto, emtia, resmî kurum) eşiğe takılmaz. "Finans" kelimesi tek başına sayılmaz.' % hours}
