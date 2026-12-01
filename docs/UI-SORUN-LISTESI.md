# ASIO — Arayüz sorun listesi

Tarih: 2026-11-29. Ölçümler tarayıcıdaki demo modunda, Playwright + Chrome ile yapıldı.
Paketli uygulama (`release/win-unpacked`) yeniden derlenene kadar bu düzeltmeleri içermez.

## Düzeltilenler

| # | Sorun | Neden | Çözüm |
|---|---|---|---|
| 1 | Sağ tık menüsü sağdan kesiliyor, panelde yatay kaydırma çubuğu çıkıyor (1440px'te 228px taşma) | `.asio-page-enter` animasyonu bittikten sonra `transform` bırakıyor; `position: fixed` menü ekran yerine sayfa kutusuna göre konumlanıyor | Menü `document.body`'ye taşındı (portal) |
| 2 | "Listeye ekle" listesini kaydırınca menü kapanıyor | Penceredeki her kaydırma olayı menüyü kapatıyordu | Yalnız parça listesini taşıyan alan kayınca kapanıyor |
| 3 | Sözler paneli kendi kendine kayarken menünün kapanma riski (aynı nedenden; koddan tespit edildi) | Aynı | Aynı çözüm; panel açıkken 14 sn boyunca menü açık kaldı |
| 4 | "Listeye ekle" açılınca menü alttan taşıyor (390×640'ta 62px) | Menü yüksekliği sabit 310px varsayılıyordu | Gerçek boyut ölçülüyor; menü pencere boyuyla sınırlı |
| 5 | "Yeni liste oluştur" tüm listelerin en altında kalıyor | Kaydırılan alanın içindeydi | Üstte sabit |
| 6 | Yeni liste kutusunda `Esc` tüm menüyü kapatıyor (koddan tespit edildi) | Olay dışarı taşıyordu | İlk `Esc` yalnız kutuyu, ikincisi menüyü kapatıyor |
| 7 | Mobilde ses kaynağı menüsü soldan taşıyor (390px'te 232px) | Düğmeye sağdan hizalıydı, sınır kontrolü yoktu | Yatayda pencere içine kaydırılıyor, yükseklik sınırlı (`useFitPopover`) |
| 8 | 360px'te "Müzik ekle" menüsü sağdan ve alttan taşıyor | Sınır kontrolü yoktu | Yatayda kaydırılıyor ve görünür alana getiriliyor |
| 9 | Kısa pencerede pencereler (şarkı bilgisi, kaynak seçimi, kısayollar, birleştirme, Spotify yedeği) sığmayabilir | Yükseklik sınırı yoktu (önleyici; yalnız şarkı bilgisi 560px'te ölçüldü) | Pencere boyuyla sınırlı, kendi içinde kayıyor |
| 10 | Dar ekranda beğeni düğmesi yüzünden şarkı adı erken kesiliyor | 84px düğme sütunu | 640px altında yalnız `⋯` görünüyor (artık dokunmatik ekranda da görünür); beğenme menüden |
| 11 | Demo: YouTube Music bağlı değilken Keşfet'te YouTube Music önerisi | Demo durumu tutarsızdı | Demo bağlı başlıyor; öneriler bağlantı durumuna göre süzülüyor |
| 12 | Keşfet'te kaynak filtreleri başlığın üstünde | Yerleşim | Başlık üstte, filtreler altında |

## Açık kalanlar (henüz değiştirilmedi)

| Sorun | Öneri |
|---|---|
| Kompakt (720–1099px) kenar çubuğunda "Listeleri birleştir" düğmesi yok; ölçümde "Yeni liste oluştur" da bulunamadı | İkon şeridine `+` menüsü ekle |
| Odaklanmış bir düğmede `Space` düğmeyi çalıştırmak yerine oynat/duraklat yapıyor (koddan: `App.tsx`) | Odak bir düğme veya menü öğesindeyken genel kısayolu atla |
| Menülerde ok tuşlarıyla gezinme yok (koddan) | Menü açılınca ilk öğeye odaklan, ok tuşlarını destekle |
| "Listeye ekle" tüm listeleri gösteriyor; yazma izni olmayan uzak listeler de olabilir (doğrulanmadı) | Gerçek hesapla dene, yazılamayanları gizle |
| Çok sayıda liste varken menüde arama yok | Listeye ekle bölümüne filtre kutusu |
| Mobil Ayarlar'da 4. sekme (Kitaplık) ekran dışında kalıyor, yalnız simgesinin bir kısmı görünüyor | Sekmeleri iki satıra böl veya kaydırılabildiğini belli et |
