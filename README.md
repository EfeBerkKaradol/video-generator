# Reels Stüdyo

Kişisel video ve görsel üretim paneli. Fikrini Türkçe yazarsın; panel promptu hazırlar, denetler,
Higgsfield'da ürettirir, sonucu izleyip puanlar, zayıfsa promptu düzeltip yeniden üretir. Beğendiğini
seçtiğin Instagram hesabında paylaşırsın.

## Akış

1. **Yaz**: Claude fikri İngilizce üretim promptuna, açıklamaya ve 5 hashtag'e çevirir.
2. **Denetle**: Hook (ilk 2 saniye), netlik, aksiyon, tutarlılık ve final puanlanır; zayıf yerler düzeltilir.
   Hook 8'in altındaysa ikinci tur yapılır. İstersen promptu ve ayarları değiştirip onaylarsın.
3. **Üret**: Higgsfield modeliyle, panelde seçtiğin ayarlarla.
4. **Kalite**: ffmpeg siyah ekran, donma, sessizlik, süre ve kadrajı ölçer; video okuyabilen bir model videoyu
   sesli izleyip puanlar. Geçme puanının altındaysa ya da kritik hata varsa Claude promptu düzeltir, 3'e döner.
5. **Paylaş**: Reels + profil akışı, yalnızca Reels, tek görsel gönderi, kaydırmalı gönderi ya da hikâye.

Panel açıkken aşamalar kendiliğinden ilerler; kapatırsan bir sonraki açılışta kaldığı yerden devam eder.

## Unlimited ve kredi

| | Unlimited | Kredi |
|---|---|---|
| Harcama | Yok | Her üretim kredi harcar |
| Generate'e kim basar | Sen, Higgsfield sitesinde | Panel |
| Sonuç | Panel, promptundan tanıyıp kendisi alır | Panel kendisi alır |

Higgsfield, unlimited üretimi yalnızca kendi sitesinde açıyor; MCP, CLI ve diğer otomatik araçlar her zaman
kredi düşüyor ([kaynak](https://higgsfield.ai/creator-hub/help-center/credits/what-are-unlimited-models-and-which-plans-include-them)).
Higgsfield bağlantıya unlimited hakkı verirse (`unlim.available`) panel bunu görür ve üretimi kendisi başlatır.

Kredi modunda her çalışmanın bir üst sınırı vardır ve her üretimden önce fiyat sorulur; sınır aşılacaksa panel
durur. Higgsfield'ın yanıtı kaybolursa üretim kendiliğinden tekrar gönderilmez.

## Kurulum (Vercel)

1. Vercel'de **Add New → Project** ile bu repoyu içe aktar.
2. **Storage → Create → Blob**: **public** bir depo oluştur, projeye bağla ve bağlantıda **read-write token**
   seçeneğini aç.
3. **Settings → Environment Variables**: `PANEL_PASSWORD` ekle.
4. **AI Gateway → Credits**: prompt yazımı ve kalite kontrol için bakiye yükle.
5. Yeniden deploy et, panele gir, **Bağlantılar** sekmesinden Higgsfield ve Instagram'ı bağla.

Instagram için hesabın İşletme ya da İçerik Üreticisi olması ve Meta uygulamasından alınan bir erişim anahtarı
(`instagram_business_basic`, `instagram_business_content_publish`) gerekir. Anahtar 60 gün geçerlidir; panel
açıldıkça yenilenir.

Medya ve çalışma kayıtları public Blob deposunda tahmin edilemeyen adreslerde durur. Hesap anahtarları şifrelidir.

## Bilgisayarda çalıştırma

```bash
cp .env.example .env.local
npm install
npm run dev                  # http://localhost:3000
```

Kayıtlar `./data` klasörüne yazılır. Instagram dosyayı internetten çektiği için paylaşım yalnızca Vercel'de çalışır.

## Yapı

- `src/lib/engine.ts`: üretim hattının aşamaları ve kullanıcı kararları
- `src/lib/ai.ts`: prompt yazımı, senaryo denetimi, kalite kontrol, prompt düzeltme talimatları
- `src/lib/higgsfield/`: OAuth bağlantısı, model kataloğu, fiyat, üretim, geçmiş
- `src/lib/fields.ts`: model tanımından panel alanları ve doğrulama
- `src/lib/media.ts`: ffmpeg kontrolleri ve Instagram dönüşümü
- `src/lib/instagram.ts`: hesaplar ve paylaşım
- `src/lib/storage.ts`: sürümlü kayıtlar ve medya (Vercel Blob ya da `./data`)
- `src/data/`: Higgsfield bağlı değilken kullanılan model kataloğu kopyası

Next.js 16, AI SDK 7, Vercel AI Gateway, MCP SDK, Tailwind CSS 4.
