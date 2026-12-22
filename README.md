# Reels Stüdyo

Kişisel video ve görsel üretim paneli. Fikrini Türkçe yazarsın; panel promptu hazırlar, denetler,
Higgsfield'da ürettiğin sonucu inceleyip puanlar, zayıfsa promptu düzeltir. Beğendiğini
seçtiğin Instagram hesabında paylaşırsın.

## Akış

1. **Yaz**: Claude fikri İngilizce üretim promptuna, açıklamaya ve 5 hashtag'e çevirir.
2. **Denetle**: Hook (ilk 2 saniye), netlik, aksiyon, tutarlılık ve final puanlanır; zayıf yerler düzeltilir.
   Hook 8'in altındaysa ikinci tur yapılır. İstersen promptu ve ayarları değiştirip onaylarsın.
3. **Üret**: Panel promptu kopyalar ve Higgsfield'ı açar. Generate'e orada sen basarsın, sonucun adresini panele
   yapıştırırsın (ya da dosyayı yüklersin).
4. **Kalite**: ffmpeg siyah ekran, donma, sessizlik, süre ve kadrajı ölçer; Claude videodan alınan
   kareleri sırayla inceleyip puanlar (sesi dinleyemez, ses yalnızca ölçülür). Geçme puanının altındaysa ya da kritik hata varsa Claude promptu düzeltir, 3'e döner.
5. **Paylaş**: Telefonda paylaş menüsünden Instagram uygulamasına, ya da bağlı hesapta doğrudan panelden: Reels,
   gönderi, kaydırmalı gönderi, hikâye.

## Nerede çalışır

Panel GitHub Pages'te duran statik bir sitedir; bütün iş senin tarayıcında yapılır, arkada sunucu yoktur.

- **Anahtarlar** (Claude, Instagram) yalnızca eklediğin tarayıcıda durur. Repoya, siteye ya da derlemeye girmez.
  Site adresini bilen biri paneli açabilir ama senin anahtarlarını ve çalışmalarını göremez.
- **Çalışmalar ve dosyalar** da o tarayıcıdadır. Telefon ve bilgisayar birbirini görmez; tarayıcı verilerini
  silersen kayıtlar da silinir. Higgsfield adresiyle eklenen videolar Higgsfield'da durmaya devam eder.
- Panelin bağlanabileceği adresler `src/app/layout.tsx` içinde sınırlıdır.
- Aynı `github.io` adresindeki diğer siteler bu kayıtlara erişebilir. O adreste güvenmediğin kod yayınlama.

Higgsfield'ın bağlantı sunucusu başka sitelerden gelen istekleri reddeder ("Forbidden origin"). Bu yüzden panel
üretimi kendisi başlatamaz, geçmişten sonuç alamaz ve fiyat soramaz. Unlimited zaten yalnızca Higgsfield'ın kendi
sitesinde geçerlidir ([kaynak](https://higgsfield.ai/creator-hub/help-center/credits/what-are-unlimited-models-and-which-plans-include-them)).
Kredili tam otomatik sürüm bir sunucu ister; kodu git geçmişinde, `bb82b5f` kaydındadır.

## Kurulum

1. GitHub'da **Settings → Pages → Source: GitHub Actions** seç. Varsayılan dala her gönderimde site yenilenir
   (`.github/workflows/pages.yml`).
2. [Claude Console](https://platform.claude.com/settings/keys)'da bu panel için ayrı bir API anahtarı oluştur, harcama sınırı koy.
3. Siteyi aç, **Bağlantılar** sekmesine anahtarı yapıştır.
4. İsteğe bağlı: panelden doğrudan yayın için Instagram erişim anahtarı ekle (`instagram_business_basic`,
   `instagram_business_content_publish`; hesap İşletme ya da İçerik Üreticisi olmalı). Instagram dosyayı internetten
   çektiği için bu yol yalnızca adresi yapıştırılmış MP4 ve JPEG sonuçlarda çalışır.

## Bilgisayarda çalıştırma

```bash
npm install
npm run dev                  # http://localhost:3000
```

## Yapı

- `src/lib/engine.ts`: üretim hattının aşamaları ve kullanıcı kararları
- `src/lib/ai.ts`: prompt yazımı, senaryo denetimi, kalite kontrol, prompt düzeltme talimatları
- `src/lib/panel.ts`: ekranların çağırdığı işlemler
- `src/lib/fields.ts`, `catalog.ts`, `src/data/`: Higgsfield modelleri ve parametreleri (depodaki kopya)
- `src/lib/media.ts`, `public/ffmpeg/`: tarayıcıda çalışan ffmpeg
- `src/lib/instagram.ts`: hesaplar ve doğrudan paylaşım
- `src/lib/storage.ts`: tarayıcı kayıtları (IndexedDB)

Next.js 16 (statik çıktı), Claude API (`claude-opus-5-6`), ffmpeg.wasm, Tailwind CSS 4.
