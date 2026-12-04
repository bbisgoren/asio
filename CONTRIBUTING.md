# Katkı

## Hata bildirimi

Issue açarken ASIO'yu nasıl çalıştırdığını, Windows sürümünü, kaynağı (Spotify, YouTube Music, Apple Music, yerel) ve adımları yaz. Ekran görüntüsü eklerken hesap adını kapat. Oturum anahtarı, çerez ya da PIN paylaşma.

## Değişiklik gönderme

1. Depoyu çatalla ve `main` üzerinden bir dal aç.
2. Değişikliği tek konuda tut.
3. Göndermeden önce çalıştır:

```powershell
npm run typecheck
npm test
npm run build
```

Arayüz değiştiyse `npx playwright test` de çalıştır ve pull request'e ekran görüntüsü ekle.

## Üslup

TypeScript, mevcut dosyanın biçimine uy. Arayüz metinleri Türkçedir. Yeni bağımlılık eklemeden önce issue'da gerekçesini yaz.
