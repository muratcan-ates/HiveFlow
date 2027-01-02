# HiveFlow 2.2 — Kalkış öncesi öngörülü filo planlaması

## Hedef

2.1 sürümünde 1.000 robot / 1.000 kapsül / 12 şarj noktası koşulunda son teslim 565,43 sn, göreve hazır bitiş 621,07 sn idi. Yalnızca son teslim sonrası kuyruğu yönetmek yerine, sonraki şarj talebini kalkış öncesinde değerlendirmek amaçlandı. Fiziksel şarj noktası sayısı, 96 taşıyıcılık ortak kapasite, rüzgâr, ağ ve enerji modeli değiştirilmedi.

## Çalışma modeli

Yeni seçenek yalnızca uyarlanabilir kalkış, göreve göre şarj, eş zamanlı kovanlar, dinamik kapasite ve öngörülü şarj ile çalışır. Varsayılan kapalıdır. Eski seçeneğin sonucu ve olay sırası korunur.

### Gelecekteki dolumlar

Kovanın mevcut şarjda olan ve sırada bekleyen robotlarının yanı sıra gerçek dönüş rezervasyonları ve zaten atanmış, henüz geri dönmemiş sıradan taşıyıcılar için tahmini varış ve şarj süresi çıkarılır. Uçuş sırasında kalan gerçek güzergâh, yükleme ve varsa kalkış öncesi ek şarj ve teslimat süresi kullanılır. Aynı kohortun grup dönüş kuralı tahmine dahil edilir. Şu anda ayrılmış park yerine (ve varsa kapanma nedeniyle ayrılmış dönüş yerine) geri döneceği varsayılır; fiziksel dönüş farklı kovana seçilebilir. Tahmin yalnızca mevcut doğrulanmış işlerden üretilir. Yeni iş, gerçek rota değişimi ve radyo gecikmesi önceden kesin olarak bilinemez.

### Kalkış öncesi görev seçimi

İlk nominal dalgalar korunur. Sonraki bağlı dalgalarda aynı görev kimlikleri ve iniş noktaları için iki sınırlı aday ekip önerisi oluşturulur. Biri tüm hedeflerin gidiş-dönüş ve pil maliyetini birlikte puanlar, diğeri daha uzak hedeflere öncelik vererek her hedef için uygun taşıyıcıyı aday gösterir. Gerçek tahsis mevcut açık artırma ile yapılır. Adayların kovan bazında görev geçmişi adaleti korunur. İlgili kovanın mevcut ve tahmini gelecekteki şarj işleri ile ön şarj ve dönüş hesaplanır. Tahmini son hazır olma süresi en az 0,25 sn iyileşmeli; toplam hazır olma, enerji, ön şarj, sağlık ve diğer teslim süreleri kötüleşmemelidir. Mevcut v2.1 son dalga kararı kabul edildiyse korunur.

### Kovanlar arasında şarj yüküne göre kapasite seçimi

Aynı radyo anında gerçekten boş olan en az iki kovan varsa, v2.1'in ardışık kapasite kararı geçici durum üzerinde tekrar yürütülür. İlk kovanın ayrılan koltukları ve teslimat alanlarını kullanması sonrakinin kapasitesini etkiler. Bu işlem görevlerin gerçek durumunu, kuyrukları veya pilini değiştirmez.

Bilinen dolum ufku en uzun ve en kısa iki uygun kovan arasında sınırlı miktarda taşıyıcı koltuğu aktarımı karşılaştırılır. Nominalin en az %75'i kaynak kovanda kalır; aktarım en fazla nominal payın sekizde biri (yukarı yuvarlatılmış) ve alıcı kovanın gerçek boş taşıyıcı/kapasite alanı ile sınırlıdır. Aynı teslimat kimlikleri, iniş noktaları ve toplam taşıyıcı sayısı korunmalıdır. Önerinin tahmini uçuş enerjisini, son teslim ve toplam hazır sürelerini artırmaması ve tüm bilinen şarj işlerinin en geç bitişini iyileştirmesi gerekir. Ön şarj ve dönüş ayrı işler olarak tahmin edilir. Çalışan diğer dalgalar, boş olmayan kovanlar ve fiziksel rezervasyonlar değiştirilmez. Sağlık işi bekliyorsa, geri alınmış/kurtarma işi varsa, ağ bölünmüşse, kovan çevrim dışıysa veya belirsiz bir önceki seçim nominal hazır taşıyıcı eşiğini değiştirebilecekse aday değerlendirilmez.

Bu kapasite tahmini bir ön değerlendirmedir: aynı görev kümesine sahip fiziksel ekip nihai görev planlama adımında belirlenir ve gerçek rotası bağımsız denetimden geçer. Adayda tahmin edilen iyileşme gerçekleşen enerji veya süre garantisi değildir.

## Kullanım

**Arıza deneyi → Öngörülü filo planı → Başlat**. Standart planda önce Öngörülü şarj ve uyarlanabilir kalkış ayarlarını etkinleştir; sonra yeni seçeneği aç. Görevler panelindeki yeni rapor, değerlendirilen ve kabul edilen kapasite/görev önerileri, kovan bazında seçimler ve öngörülen maliyet/süre farklarını gerçek simülasyon zamanından ayrı gösterir. Olay filtresi ve CSV yeni kayıtları içerir.

```sh
npm test
npm run build
npm run fleetplan
node scripts/fleet-planning-sweep.js 1000 both 42 disrupted
node scripts/fleet-planning-sweep.js 1000 both 17 stress
node scripts/fleet-planning-sweep.js 36 both 42 clear
```

## Deneyler

2.1 [karşılaştırma koşulları](ongorulu-sarj.md) korundu: 36 robotta 100 kapsül ve 3 şarj noktası, 500 ve 1.000 robotta 1.000 kapsül ve 12 şarj noktası; üç kovan, aynı rüzgâr, ihtiyaç artışı, radyo ayarları. Disrupted senaryoda %20, stress senaryoda %50 paket kaybı ile 18–45 saniye R1 kapalı, 20–60 saniye ağ ayrı; clear senaryoda operatör kesintisi uygulanmaz. 2.1 referansı aynı koşullardaki önceki ölçümlerdir.

| Robot | Tohum | Koşul | 2.1 son sağlık | 2.2 son sağlık | 2.1 son teslim | 2.2 son teslim | 2.1 hazır | 2.2 hazır | 2.1 tüketim | 2.2 tüketim |
|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 36 | 4 | disrupted | 139,93 | 139,93 | 257,17 | 257,17 | 297,10 | 297,10 | 3795,34 | 3795,34 |
| 36 | 17 | stress | 141,73 | 141,73 | 262,83 | 262,83 | 291,20 | 291,20 | 3763,89 | 3763,89 |
| 36 | 42 | clear | 143,70 | 143,30 | 260,60 | 257,37 | 285,90 | 286,27 | 3561,38 | 3574,43 |
| 500 | 42 | disrupted | 270,77 | 265,20 | 549,27 | 518,80 | 582,57 | 565,50 | 39227,23 | 39310,67 |
| 1000 | 42 | disrupted | 267,77 | 267,00 | 565,43 | 548,50 | 621,07 | 617,23 | 43984,83 | 43271,27 |
| 1000 | 17 | stress | 271,57 | 271,67 | 543,47 | 550,30 | 614,63 | 615,27 | 43323,45 | 43224,89 |

| Robot | Tohum | Koşul | Görev alan | Son dönüş | Teslim sonrası | Yüklenen | Tam dolum* | Kapasite aday/kabul | Görev aday/kabul | Tepe |
|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 36 | 4 | disrupted | 33 | 269,10 | 39,93 | 3201,67 | 429,27 | 0/0 | 7/0 | 17 |
| 36 | 17 | stress | 33 | 277,60 | 28,37 | 3210,22 | 413,03 | 0/0 | 7/0 | 17 |
| 36 | 42 | clear | 33 | 272,30 | 28,90 | 3053,76 | 381,77 | 0/0 | 9/1 | 17 |
| 500 | 42 | disrupted | 497 | 542,10 | 46,70 | 34448,95 | 915,77 | 0/0 | 46/7 | 96 |
| 1000 | 42 | disrupted | 952 | 570,30 | 68,73 | 41415,17 | 1108,53 | 0/0 | 56/7 | 96 |
| 1000 | 17 | stress | 960 | 572,67 | 64,97 | 41189,95 | 1113,73 | 0/0 | 50/5 | 96 |

Zamanlar simülasyon saniyesi, enerji uçuş ve radyo pil puanı, tam dolum* gerçek hazır bitişten sonra aynı kapasiteyle %100'ü hedefleyen tahmindir. Görev alan benzersiz taşıyıcı sayısıdır, kapsül sayısı değildir. Yeni altı koşuda 3.300 kapsül ve 3.300 fiziksel dönüş tamamlandı; temas, robot kaybı, hava sahası ihlali veya mahsur kalma gözlenmedi. Rezervasyonlar kapandı, pil muhasebesi ve görev kimliği tekilliği doğrulandı. 1.000 robotta tepe 96 olarak korundu. Karşılaştırmalı referans dahil 6.600 kapsül.

Kalkış öncesi ekip seçimi 175 aday değerlendirdi ve 20'sini kabul etti. Yeni kota aktarımı altı birleşik koşuda uygun aday bulamadı (0/0); yalnızca kontrollü testte öngörü kazancı doğrulandı. Gerçek sonuçlar, ekip değişiminin dolaylı etkilerini ve mevcut diğer kuralları da içerir. Yerel adalet korunsa da 1.000 robot/tohum 42 koşulunda benzersiz taşıyıcı sayısı 960'tan 952'ye düştü; bu fark da raporlanmaktadır.

1.000 robot/tohum 42: hazır bitiş 621,07 → 617,23 sn (3,84 sn erken), son teslim 565,43 → 548,50 sn (16,93 sn erken), enerji 43.984,83 → 43.271,27 pil puanı (%1,62 azalma). 500 robotta hazır bitiş 582,57 → 565,50 sn (17,07 sn erken), son sağlık 270,77 → 265,20 sn ve son teslim 549,27 → 518,80 sn; enerji %0,21 arttı. %50 kayıplı 1.000 robot koşulunda hazır bitiş 614,63 → 615,27 sn, son teslim 543,47 → 550,30 sn; enerji %0,23 azaldı. 36 robotun elle kesintisiz koşulunda son teslim 3,23 sn önce, hazır bitiş 0,37 sn sonra; enerji %0,37 arttı. Öteki iki 36 robot koşulunda değişim yok.

600 saniye altı hedefi henüz elde edilmedi. Yeni ana koşulda son teslim daha erken olmasına rağmen ardından dönüş ve dolum 68,73 sn sürdü (2.1: 55,63 sn). Bu nedenle sonraki öncelik daha erken yapılan teslimleri daha doğru dönüş/şarj tahminiyle birleştirmek, tüm filonun hazır bitişi ve gerçek tüketimini çoklu tohumlarda birlikte optimize etmektir.

## Doğrulama

333 otomatik test ile ayrı koşturulan 4 kapasite testi başarılı (337/337); 322 önceki teste 15 yeni test eklendi. Bunlar doğrulanmış yüklerin tahminini, değişmez görev/pad kimliklerini, önerilerin salt okunur olmasını, adil ekip dağıtımını, şarj önceliğini, ağ bölünmesini, yeni talebi, robot arızasını ve deterministik tekrarı kapsar. Kapasite kontrollü kabul örneğinde 8 görev iki kovan arasında 4/4 yerine 3/5 dağıtıldı; tahmini bilinen iş bitişi 53,53'ten 48,93 saniyeye indi. Bu sonuç kontrollü öneridir, gerçekleşen süre değildir.

Son standalone HTML gerçek Chromium 158 ile çalıştırıldı. 36 robot gösteriminde 50. saniyede ek sağlık isteğiyle 102/102 kapsül, 289,40 sn hazır bitiş ve 0 temas gözlendi (2.1 aynı gösterim: 290,97 sn). Açılan 26 yeni CSV alanı, gerçek süreler, iki kabul edilen görev önerisi, 1.000 robot konfigürasyonu ve 96 taşıyıcı sınırı doğrulandı. 1440×1000 masaüstü ve 390×844 mobil yerleşimi görsel olarak kontrol edildi. Büyük filo tam operasyonu ayrı headless motor deneyinde ölçülür.

## Elenen kararlar

Orta dalgalarda tamamlanmış taşıyıcıları öngörüyle erken döndürme adayı 500 robotta hazır bitişi 582,57'den 571,30 saniyeye düşürmüştü ancak tüketim 39.227,23'ten 39.424,87 pil puanına çıktı. Aynı aday küçük filoda tohum 4 ve 17 ile hazır bitişi sırasıyla 297,10'dan 298,77'ye ve 291,20'den 297,97 saniyeye geciktirdi. 1.000 robotlu iki koşuda yeni erken dönüş kabul edilmedi ve 2.1 sonucu değişmedi. Bu nedenle v2.1'deki terminal erken dönüş sınırı korundu.

Dönüş rotası optimizasyonunu tüm talep bitmeden, her kovanda en az nominal hazır taşıyıcı bulunması şartıyla genişletme adayı da değerlendirildi. 500 robotta 576,97 saniye / 39.014,02 pil puanı ile iyileşti; ancak 1.000 robotta tohum 42 sonucu 621,23 saniyeye ve 43.989,19 puana, tohum 17 sonucu 616,17 saniyeye ve 43.421,36 puana kötüleşti. Bu aday da seçilmedi; yalnızca başarılı ölçeği raporlayarak tüm filo için genelleme yapılmadı.

## Sınırlar

Tahminler ortak simülasyon durumunu okur; fiziksel bir randevu, uçuş izni veya pil kazanımı oluşturmaz. Gerçek uçuş ve dolum, bağımsız fiziksel ve ağ yetki denetimleriyle yürütülür. Tahmini süreler yerel karar karşılaştırmalarıdır ve toplanıp gerçek operasyon kazancı olarak yorumlanamaz. Akıllı kovan yönlendirmesi, radyo, rüzgâr ve yeni işler nedeniyle öngörü ile gerçekleşen operasyon değişebilir. Simülasyon sonuçları seçilen tohumlarla sınırlıdır; gerçek afette fiziksel güvenlik, uçuş, pil ve radyo doğrulaması değildir.
