# assistant — bulut yapay zekâ köprüsü (isteğe bağlı)

Site bu işlev olmadan da tam çalışır: Asistan ve "Açıkla" düğmeleri **Yerleşik asistan** ile cevap verir.
İşlev kurulup içine bir Gemini anahtarı eklendiğinde, giriş yapmış kullanıcıların sohbeti ve "Açıkla" yorumları kendiliğinden Gemini'ye geçer.

## Kurulum (bir kez)
1. Ücretsiz Gemini anahtarı: https://aistudio.google.com/apikey
2. Supabase CLI ile (proje: `plsvveyupjfqmofippsz`):
   ```
   supabase login
   supabase link --project-ref plsvveyupjfqmofippsz
   supabase secrets set GEMINI_API_KEY=<anahtar>
   supabase functions deploy assistant
   ```
   (Panelden de olur: Edge Functions → Deploy a new function → adı `assistant`, bu dosyanın içeriği; Secrets → `GEMINI_API_KEY`.)
3. "Verify JWT" açık kalsın; işlev ayrıca `auth.getUser` ile oturumu doğrular.

## Davranış
- Anahtar yoksa `503 {code:"no-key"}` → site 30 dakika boyunca bulutu denemez, yerleşik asistan cevaplar.
- Kullanıcı başına dakikada 6 istek; soru ≤ 1.500, bağlam ≤ 12.000 karakter.
- Bağlam yalnızca sitenin hesapladığı özet rakamlardır (parola/anahtar içermez). Soru ve bağlam günlüğe yazılmaz.
- Model: `gemini-2.5-flash` (`GEMINI_MODEL` gizli değişkeniyle değiştirilebilir).
