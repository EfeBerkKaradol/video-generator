# Reels Stüdyo

Kişisel video üretim paneli. Videonun açıklamasını Türkçe yazarsın, Claude bunu video modeline uygun
detaylı bir İngilizce prompta çevirir, sen istersen düzenler ya da revize ettirirsin, sonra video üretilir.
Çıktı her zaman **Reels formatında: dikey 9:16, Full HD 1080×1920**.

## Nasıl çalışır

1. **Videoyu anlat** – açıklama, model, süre, ses.
2. **Promptu kontrol et** – Claude (Vercel AI Gateway üzerinden `anthropic/claude-sonnet-5.5`) promptu yazar:
   ilk saniyede dikkat çeken açılış, saniye saniye akış, kamera, ışık, ses; Instagram arayüzünün kapattığı
   üst/alt bölgeleri boş bırakan dikey kadraj. İstersen "daha gece olsun" gibi bir notla revize ettirirsin.
3. **Videoyu üret** – seçilen modele `aspectRatio: 9:16`, `resolution: 1080p` ile gönderilir. Üretim arka
   planda sürer (1-5 dk); sayfayı kapatsan da kaldığı yerden devam eder. Bitince video kaydedilir, panelde
   oynar ve çözünürlüğü (1080×1920) yeşil olarak gösterilir.

Modeller (hepsi AI Gateway üzerinden, 1080p dikey destekli):

| Model | Süre | ≈ 1080p fiyat |
|---|---|---|
| Veo 3.1 Fast (varsayılan) | 4/6/8 sn | 0,15 $/sn sesli, 0,10 $/sn sessiz |
| Veo 3.1 | 4/6/8 sn | 0,40 $/sn sesli |
| Veo 3.1 Lite | 4/6/8 sn | 0,08 $/sn sesli |
| Wan 3.0 | 5–30 sn | 0,20 $/sn |
| Seedance 2.5 | 5–30 sn | token bazlı |
| Grok Imagine 1.5 | 6–15 sn | 0,25 $/sn |
| HeyGen Video | 5–15 sn | 0,075 $/sn |

Model listesi `src/lib/models.ts` dosyasında.

## Vercel'e kurulum (önerilen)

1. Vercel'de **Add New → Project** ile bu repoyu içe aktar ve deploy et.
2. **AI Gateway → Credits** bölümünden kredi yükle (video üretimi için en az 10 $ bakiye gerekiyor).
   Vercel'de çalışırken anahtar otomatik gelir (OIDC), ayrıca `AI_GATEWAY_API_KEY` eklemen gerekmez.
3. Projede **Storage → Create → Blob** ile bir Blob deposu oluşturup projeye bağla
   (`BLOB_READ_WRITE_TOKEN` otomatik eklenir). Videolar burada kalıcı saklanır.
4. **Settings → Environment Variables** içine `PANEL_PASSWORD` ekle ve yeniden deploy et.

> Not: Blob deposu **public** erişimli olmalı. Video adresleri tahmin edilemeyen rastgele adlar taşır.

## Bilgisayarda çalıştırma

```bash
cp .env.example .env.local   # AI_GATEWAY_API_KEY ve PANEL_PASSWORD'ü doldur
npm install
npm run dev                  # http://localhost:3000
```

Blob anahtarı yoksa videolar `./data` klasörüne kaydedilir.

## Yapı

- `src/app/page.tsx` – panel arayüzü
- `src/lib/promptWriter.ts` – Claude'un prompt yazma talimatı
- `src/app/api/prompt` – açıklama → prompt
- `src/app/api/video/start` – üretimi başlatır (`experimental_startVideo`)
- `src/app/api/video/status` – durumu sorar, bitince videoyu indirip saklar (`experimental_getVideoStatus`)
- `src/lib/storage.ts` – Vercel Blob veya yerel `./data`
- `src/proxy.ts` – şifre koruması

Next.js 16, AI SDK 7, Vercel AI Gateway, Tailwind CSS 4.
