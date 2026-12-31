# HiveFlow

**Bir yardım robotu aniden durursa arkasındaki filo ne yapar?** HiveFlow, arıların kovan çevresindeki hareketlerinden esinlenen bir 2B afet yardımı simülasyonudur. Her **HiveWing** taşıyıcı, bir **HivePod** kapsülünü sağlık malzemesi, içme suyu veya gıda bekleyen üç bölgeden birine götürür.

![İstanbul üzerinde V düzeninde uçan HiveWing robotları ve kurtarma ekiplerinin yanına inen HivePod kapsülleri. Konsept görseli.](assets/formation.webp)

*Görsel, projenin tasarım fikrini gösteriyor. Çalışan model temsili bir İstanbul haritasında, tek düzlemde hareket eden robotları kullanıyor. Gerçek uçuş, sensör, aerodinamik veya afet yönlendirme sistemi içermez.*

## İlk deneme

1. Projeyi indirip klasörü aç. `index.html` dosyasını güncel bir tarayıcıda aç. Uygulama kurulum, ağ bağlantısı veya harita anahtarı gerektirmez.
2. **Ani yavaşlama** senaryosunu seç, robot sayısını **36** olarak bırak. **Başlat** düğmesine bas. Dokuzuncu saniyede ön sıradaki bir robot durur.
3. **Katmanlar** menüsünden **Temas sınırları** seçeneğini aç. Normal görünümde araç simgeleri okunabilirlik için büyüktür. Sınır görünümünde gerçek model disklerini görebilirsin.
4. **Karşılaştır** aynı başlangıcı iki defa çalıştırır. Yaklaşma tepkisi açık ve kapalıyken süreyi, müdahale sayısını ve en küçük aralığı yan yana incele. **100** robotla tekrarla.
5. **Verileri indir** ekrandaki koşunun o ana kadarki ölçümlerini CSV olarak kaydeder. Dosyada zaman, uçuş ve iniş sayıları, bölge teslimatları, en küçük aralık, müdahaleler ve temas adımları yer alır.

**Kovan modeli** düğmesi araştırmanın kısa özetini açar. Senaryo, araç sayısı veya yaklaşma tepkisi değiştiğinde görev başa döner. Oynatma hızı yalnızca izleme süresini değiştirir.

## Deneyler

| Senaryo | Sınanan durum |
| --- | --- |
| Dengeli dağıtım | Talep üç bölgeye olabildiğince eşit bölünür. |
| A bölgesi öncelikli | Kapsüllerin yaklaşık %60’ı sağlık, %20’si su, %20’si gıda için ayrılır. |
| Dar geçit | Robotlar önceden tanımlı bir açıklıktan geçmek için sıralanır. |
| Ani yavaşlama | Ön sıradaki bir robot 2,5 simülasyon saniyesi bekler ve hareketine devam eder. |

**İlk bulgu.** Ani yavaşlamada yaklaşma tepkisi 36 robotun teslimat süresini 29,33 saniyeden 25,37 saniyeye düşürdü. Aynı kural 100 robotta süreyi 25,33 saniyeden 30,53 saniyeye çıkardı. Filo yoğunluğu arttıkça yerel tepkinin diğer robotlara bekleme yükü getirip getirmediğini ayrıca sınamak gerekiyor.

| Ani yavaşlama | Tepki | Süre | Koruma müdahalesi | Temas adımı |
| --- | --- | ---: | ---: | ---: |
| 36 robot | Kapalı | 29,33 sn | 373 | 0 |
| 36 robot | Açık | 25,37 sn | 105 | 0 |
| 100 robot | Kapalı | 25,33 sn | 495 | 0 |
| 100 robot | Açık | 30,53 sn | 1.103 | 0 |

Bir müdahale, son denetimin **bir robotun bir adımını** durdurmasıdır. Aynı robot art arda sayılabilir. Her iki ayarda da merkezi ön planlama ve son mesafe denetimi çalışır. Bu sabit başlangıçlarda temas görülmemesi, yaklaşma tepkisinin tek başına yeterli olduğunu veya gerçek araçların güvenle uçacağını göstermez.

[Altı bilimsel kaynaktan araştırma notları](docs/ari-davranisi.md) · [32 koşunun sonuçları](docs/deneyler.md) · [Model ve ölçüm yöntemi](docs/model.md)

## Geliştirme

Tarayıcı sürümü HTML, CSS ve JavaScript kullanır. Testler ve tek dosya oluşturma işlemi için Node.js 20 veya üzeri yeterlidir. Harici paket kurulumu gerekmez.

```sh
node --test
node scripts/compare.js
node scripts/sweep.js
node scripts/build.js
```

- `node --test` atamaları, hız ayarından bağımsız ilerlemeyi, inişi ve iki örnek arasındaki en kısa mesafeyi bağımsız hesapla kontrol eder.
- `compare.js` arayüzde seçilebilen 4 filo boyutunu 4 senaryo ve 2 ayarda çalıştırır. Raporu yenilemek için `node scripts/compare.js > docs/deneyler.md` komutunu kullan.
- `sweep.js` 1–100 arasındaki tüm tam sayı filo büyüklüklerinde toplam 800 koşuyu doğrular. Eksik teslimat, sınır ihlali, yanlış hedef kotası veya temas durumunda hata verir.
- `build.js` taşınabilir sürümü `dist/HiveFlow.html` konumunda oluşturur. Görsel ve tüm kaynaklar bu dosyaya gömülür.

## Sonraki deney

Önce 100 araçlı ani yavaşlama koşusunda beklemenin hangi komşulardan yayıldığını kaydet. Ardından yerel tepkiyi çevredeki robot sayısına göre değiştiren bir kuralı, bu sürümdeki sabit kuralla aynı başlangıçlarda karşılaştır. Daha az beklemeyi ancak tüm teslimatlar tamamlanıyor ve en küçük aralık korunuyorsa iyileşme say.

[MIT lisansı](LICENSE)
