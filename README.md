# HiveFlow

**Yardım ihtiyacı uçuş sırasında değişirse sürü hangi bölgeye öncelik verir?** HiveFlow, arıların bilgi paylaşımından esinlenen bir afet yardımı simülasyonudur. **HiveWing** robotları bölgeleri tarar, ihtiyaçları bildirir ve **HivePod** kapsüllerini sağlık malzemesi, içme suyu veya gıda bekleyen bölgelere götürür.

![İstanbul üzerinde V düzeninde uçan HiveWing robotları ve kurtarma ekiplerinin yanına inen HivePod kapsülleri. Konsept görseli.](assets/formation.webp)

*Görsel, projenin tasarım fikrini gösteriyor. Çalışan model temsili bir İstanbul haritasında hem tek düzlemde hem üç irtifa katmanında uçuşları gösteriyor. Gerçek uçuş, sensör, aerodinamik veya afet yönlendirme sistemi içermez.*

## 2.6 · Enerji duyarlı fiziksel yer değiştirme

v2.5 hızlı transfer modu korunur. İsteğe bağlı ikinci kural, bütün teslimatlar ve normal dönüşler tamamlandıktan sonra güvenli transferlerin tahmini filo hazırlık kazancı ile muhafazakâr enerji maliyetini karşılaştırır. Yeterli fayda yoksa ek uçuş başlatılmaz; pil maliyeti, tahminler ve ekonomik retler ayrı raporlanır.

| Robot/kapsül · tohum/koşul | 2.5 hazır (sn) | 2.6 hazır (sn) | Transfer 2.5 → 2.6 | Transfer tüketimi 2.5 → 2.6 (pil puanı) |
|---|---:|---:|---:|---:|
| 500/100 · 42/kesinti | 151,53 | 167,90 | 27 → 17 | 173,46 → 103,97 |
| 500/100 · 17/%50 kayıp | 152,50 | 168,07 | 25 → 19 | 164,00 → 114,76 |
| 500/100 · 42/elle kesintisiz | 123,83 | 124,33 | 11 → 9 | 73,51 → 60,60 |
| 1.000/100 · 42/kesinti | 230,93 | 229,87 | 75 → 74 | 539,52 → 516,60 |
| 1.000/100 · 17/elle kesintisiz | 201,33 | 198,50 | 55 → 54 | 408,31 → 408,60 |

Beş transfer etkin koşulda 193 → 173 transfer; transfer enerjisi 1358,80 → 1204,53 pil puanı (%11,35 azalma). Sekiz eşlenmiş koşuda görev kalkışı, teslim ve normal dönüş kayıtları aynı kaldı. 500/100 standart koşulda hazır bitiş 16,37 sn uzarken 1.000/100'de 1,06 sn kısaldı. Ayrılmış tohum 17 koşulunda transfer enerjisi %0,07 arttı: her senaryoda tasarruf garantisi yoktur. Tam talepte standart 1.000/1.000 hazır bitiş 615,20 sn, stres koşulu 613,00 sn; kalan şarj işi için iyimser fiziksel alt sınırlar 611,68 ve 609,99 sn olduğundan terminal sıra/transfer değişikliğiyle 600 sn hedefi karşılanamaz. Yeni seçenek varsayılan kapalıdır.

**Arıza deneyi → Enerji duyarlı yer değiştirme → Başlat.** 500 robot/100 kapsüllük örnek, görev raporu ve dört ek CSV alanı. `npm run efficiency` veya `node scripts/efficiency-sweep.js 1000 100 42 disrupted both`. `npm run terminalbound` ile şarj işi alt sınırı incelenebilir. [Algoritma, deneyler ve sınırlar](docs/enerji-duyarli-yer-degistirme.md)

## 2.5 · Kovanlar arası fiziksel yer değiştirme

Bütün hedef kapsüller teslim edilip normal görev dönüşleri tamamlandıktan sonra şarj kuyruğundaki uygun taşıyıcı, daha az yüklü kovana gerçek simülasyon uçuşuyla geçebilir. Boş fiziksel park, pil rezervi, üç şarj projeksiyonu ve ortak hava sahası denetlenir; kapsülsüz uçuşlar görev veya teslimat sayılmaz. Erken transfer varyantı son teslimi geciktirdiği için reddedildi.

| Robot / kapsül · koşul | 2.4 hazır (sn) | 2.5 hazır (sn) | Transfer | Tüketim değişimi |
|---|---:|---:|---:|---:|
| 500/100 · kesinti | 208,83 | 151,53 | 27 | +%4,26 |
| 1.000/100 · kesinti | 354,57 | 230,93 | 75 | +%13,16 |
| 500/1.000 · kesinti | 565,40 | 565,40 | 0 | %0 |
| 1.000/1.000 · %50 kayıp | 613,00 | 613,00 | 0 | %0 |
| 1.000/1.000 · kesinti | 615,20 | 615,20 | 0 | %0 |

Sekiz nihai koşuda 3.500/3.500 kapsül, 102/102 transfer; son sağlık, teslim ve normal dönüş aynı kaldı. Kısa talepte hazır bitiş %27,44 ve %34,87 iyileşti; uçuşlar ek enerji harcadı. Standart 1.000/1.000 senaryosunda 600 sn hedefi hâlâ açık. 380/380 test geçti. Yeni mod varsayılan kapalıdır.

**Arıza deneyi → Kovanlar arası yer değiştirme → Başlat.** 1.000 robot ve 100 kapsülle gözlemle. `npm run relocation` veya `node scripts/relocation-sweep.js 1000 both 42 disrupted 100` ile tekrar et. [Algoritma, reddedilen prototip ve deneyler](docs/kovanlar-arasi-yer-degistirme.md)

## 2.4 · Dinamik şarj yükü dengeleme

Kovan başına gerçek port meşguliyeti, bekleyen şarj işi ve bilinen dönüşlerle öngörülen hazır olma süresi ayrı izlenir. Son görev ve son dönüşlerde nominal/stres tahminleri güvenli alternatifleri karşılaştırır. Beş alternatif sabit port dağılımı denendi; sağlık teslimleri veya hazır bitiş kötüleştiği için fiziksel dağılım korunur.

| Robot · tohum / koşul | 2.3 hazır (sn) | 2.4 hazır (sn) | Tüketim farkı (pil puanı) |
|---|---:|---:|---:|
| 36 · 4 / kesinti | 297,10 | 297,10 | 0,00 |
| 36 · 17 / %50 kayıp | 291,23 | 291,23 | 0,00 |
| 36 · 42 / elle kesintisiz | 285,63 | 285,63 | 0,00 |
| 500 · 42 / kesinti | 565,87 | 565,40 | -18,70 |
| 1.000 · 17 / %50 kayıp | 614,53 | 613,00 | -1,14 |
| 1.000 · 42 / kesinti | 615,20 | 615,20 | 0,00 |

Altı koşuda 3.300 kapsül teslim edildi ve taşıyıcılar döndü; son sağlık/son teslim değişmedi. 500 robotta 0,47 sn, 1.000 robot/%50 kayıpta 1,53 sn iyileşme; standart 1.000 robottaki 615,20 sn değişmedi. Hedef 600 sn henüz sağlanmadı. 370 test geçti. Yeni mod varsayılan kapalı.

**Arıza deneyi → Dinamik şarj yükü → Başlat.** Görevler paneli, olaylar ve CSV'de ölçümler ve tahminler. `npm run chargebalance` veya `node scripts/charge-balance-sweep.js 1000 both 17 stress`. [Darboğaz analizi, algoritma ve deneyler](docs/sarj-yuku-dengeleme.md)

## 2.3 · Çok hedefli son aşama optimizasyonu

İsteğe bağlı kural son görev grubunu, dönüş ve şarj sırasını nominal ve ek gecikme tahminlerine göre karşılaştırır. İlk geniş kapsamlı deneyde teslimat gecikmeleri görüldüğünden yeni seçimler son aşamaya sınırlandı. Gerçek rota, pil, görev kimliği ve şarj denetimleri değişmez.

| Robot · tohum / koşul | 2.2 hazır (sn) | 2.3 hazır (sn) | Enerji değişimi |
|---|---:|---:|---:|
| 36 · 4 / kesinti | 297,10 | 297,10 | 0,00 % |
| 36 · 17 / %50 kayıp | 291,20 | 291,23 | -0,07 % |
| 36 · 42 / elle kesintisiz | 286,27 | 285,63 | -0,13 % |
| 500 · 42 / kesinti | 565,50 | 565,87 | -0,00 % |
| 1.000 · 17 / %50 kayıp | 615,27 | 614,53 | -0,00 % |
| 1.000 · 42 / kesinti | 617,23 | 615,20 | 0,01 % |

Altı final koşuda 3.300 kapsül ve dönüş tamamlandı; son sağlık ve son teslim v2.2 ile aynı kaldı. 1.000 robotta hazır bitiş 2,03 sn ve %50 kayıpta 0,74 sn iyileşti, ancak 600 sn hedefi henüz sağlanmadı. Yeni son görev seçimi yalnızca kontrollü testlerde kabul gördü; gerçek koşulda 10 dönüş ve 49 kuyruk kararı kabul edildi. 356 test geçti. Özellik varsayılan kapalıdır.

**Arıza deneyi → Çok hedefli optimizasyon → Başlat**. Görevler paneli ve CSV'de tahmini kazançlar ile gerçekleşen süreleri ayrı incele. `npm run objective` veya `node scripts/multiobjective-sweep.js 1000 both 17 stress`. [Algoritma ve deneyler](docs/cok-hedefli-optimizasyon.md)

## 2.2 · Kalkış öncesi öngörülü filo planı

İsteğe bağlı yeni seçenek, doğrulanmış ve atanmış gidiş görevlerinin olası dönüş şarjlarını mevcut işlerle birlikte tahmin eder. Kovana ait mevcut görev kimliklerini ve iniş noktalarını koruyarak alternatif ekipleri ve eş zamanlı kullanılabilir kapasite paylarını değerlendirir. Öngörüyü gerçek uçuş/şarj kararlarından ayırır; ağ bölünmesinde ve öncelikli görevlerde temkinli plan korunur.

| Robot · tohum / koşul | 2.1 hazır bitiş (sn) | 2.2 hazır bitiş (sn) | Enerji değişimi |
|---|---:|---:|---:|
| 36 · 4 / kesinti | 297,10 | 297,10 | 0,00 % |
| 36 · 17 / %50 kayıp | 291,20 | 291,20 | 0,00 % |
| 36 · 42 / elle kesintisiz | 285,90 | 286,27 | +0,37 % |
| 500 · 42 / kesinti | 582,57 | 565,50 | +0,21 % |
| 1.000 · 42 / kesinti | 621,07 | 617,23 | -1,62 % |
| 1.000 · 17 / %50 kayıp | 614,63 | 615,27 | -0,23 % |

Altı yeni koşuda 3.300 kapsül ve dönüş tamamlandı; temas veya hava sahası ihlali gözlenmedi. 1.000 robot/tohum 42'de son teslim 16,93 saniye erken ve enerji %1,62 düşük, ancak 600 saniye hazır bitiş hedefi henüz karşılanmadı. %50 kayıpta hazır bitiş 0,64 saniye gecikti ve enerji %0,23 azaldı. Gerçek deneylerde 20 alternatif görev seçimi kabul edildi; yeni kapasite aktarımı yalnızca kontrollü kabul testinde iyileşme gösterdi. Özellik varsayılan kapalıdır.

**Arıza deneyi → Öngörülü filo planı → Başlat**. Görevler paneli ve CSV'de kapasite ve görev kararlarını takip et. `npm run fleetplan` ve `node scripts/fleet-planning-sweep.js 1000 both 42 disrupted` ile ölç. [Tam deneyler ve yöntem](docs/ongorulu-filo.md)

## 2.1 · Öngörülü şarj ve son görev dönüşü

İsteğe bağlı yeni plan; şarj sırası, rezervasyonlu dönüşlerin gerçek rota tahmini ve son görevi tamamlayan robotun güvenli erken dönüşünü birleştirir. Alternatif dönüş ve görev seçimi enerji, hazır olma ve fiziksel güvenlik denetimlerini korur. Tahminler gerçekleşmiş kazanç değildir.

| Robot · tohum / koşul | 2.0 hazır bitiş (sn) | 2.1 hazır bitiş (sn) | Enerji değişimi |
|---|---:|---:|---:|
| 36 · 4 / kesinti | 296,53 | 297,10 | -0,33 % |
| 36 · 17 / %50 kayıp | 292,60 | 291,20 | -0,04 % |
| 36 · 42 / elle kesintisiz | 286,13 | 285,90 | +0,39 % |
| 500 · 42 / kesinti | 585,13 | 582,57 | +0,07 % |
| 1.000 · 42 / kesinti | 624,00 | 621,07 | -0,05 % |
| 1.000 · 17 / %50 kayıp | 617,33 | 614,63 | -0,01 % |

Altı yeni koşuda 3.300 kapsül teslim edildi; taşıyıcılar döndü, temas veya hava sahası ihlali gözlenmedi. 1.000 robot/tohum 42'de son teslim 565,43 saniyede değişmeden kaldı; teslim sonrası süre 58,57'den 55,63 saniyeye indi. 600 saniye hedefi henüz karşılanmadı. Küçük filoda sonuçlar karışık olduğu için özellik varsayılan olarak kapalıdır.

**Arıza deneyi → Öngörülü şarj → Başlat**. Görevler panelindeki öngörülü plan, erken dönüş ve şarj sırası kayıtlarını incele. `npm run predictive` veya `node scripts/predictive-sweep.js 1000 both 17 stress` ile ölçümleri tekrar et. [Algoritma, deneyler ve sınırlar](docs/ongorulu-sarj.md)

## 2.0 · Dinamik kovan kapasitesi

Kovanlar hazır taşıyıcı, bildirilmiş görevler, pil ve tahmini uçuş mesafesine göre gerçekten boşta kalan kapasiteyi paylaşabilir. Yakın zamanda dönüşü tamamlanacak kovanların nominal kapasitesi korunur. Hazır taşıyıcı eksiği olan kovanlar için alternatif dönüş rotaları karşılaştırılır; yalnızca tahmini hazır olma ve pil bütçesini kötüleştirmeyen planlar seçilebilir. Bağımsız kalkış ve yeni dinamik seçenek varsayılan olarak kapalıdır.

| Robot · tohum / koşul | 1.9 hazır bitiş (sn) | 2.0 hazır bitiş (sn) | Uçuş ve radyo tüketimi değişimi |
|---|---:|---:|---:|
| 36 · 4 / kesinti | 305,97 | 296,53 | +%2,85 |
| 36 · 17 / %50 kayıp | 308,53 | 292,60 | +%2,09 |
| 36 · 42 / elle kesintisiz | 321,70 | 286,13 | -%0,26 |
| 500 · 42 / kesinti | 595,30 | 585,13 | +%0,25 |
| 1.000 · 42 / kesinti | 624,00 | 624,00 | %0,00 |

On koşuda toplam 4.600 kapsül teslim edildi, taşıyıcılar döndü ve temas ya da hava sahası ihlali gözlenmedi. 1.000 robotta nominal paylar yeterli olduğundan dinamik kural fazladan kapasite almadı; 96 taşıyıcı sınırı ve v1.9 performansı korundu. 600 saniye altı hedefi henüz elde edilmedi.

**Arıza deneyi → Dinamik kapasite → Başlat** ile gösterimi aç. Görevler panelindeki kapasite ve dönüş paylaşımı raporunu incele. `npm run dynamic` ve `node scripts/dynamic-sweep.js 1000 both 42 disrupted` ile karşılaştır. [Algoritma, ölçümler ve sınırlar](docs/dinamik-kapasite.md)

## 1.9 · Bağımsız kovan operasyonları

İsteğe bağlı **Eş zamanlı kovanlar** modu ile üç kovanın her biri kendi yükleme, ek şarj, kalkış ve dönüş grubunu yönetebilir. Bir kovan önceki grubunu tamamladığında diğerlerini beklemeden yeni görevler alır. Ortak hava sahası denetimi, park ve iniş rezervasyonları ile toplam taşıyıcı sınırı korunur.

| Robot | Ortak dalga hazır bitişi (sn) | Bağımsız hazır bitişi (sn) | Kazanç |
|---:|---:|---:|---:|
| 36 | 323,37 | 305,97 | %5,38 |
| 500 | 660,03 | 595,30 | %9,81 |
| 1.000 | 694,87 | 624,00 | %10,20 |

Rüzgâr, %20 paket kaybı ve geçici hava sahası ile bağlantı kesintilerinin olduğu kontrollü deneylerde 4.200 kapsül teslim edildi ve taşıyıcılar döndü. 1.000 robotlu koşuda sağlık teslimleri 299,13 saniyeden 267,77 saniyeye indi. Uçuş ve radyo tüketimi %2,62 arttı. Kesintisiz 36 robotluk gösterimde bağımsız modun hazır bitişi 9,67 saniye daha geç gerçekleşti. Eski ortak dalga varsayılan olarak korunur.

1. **Arıza deneyi → Eş zamanlı kovanlar → Başlat** ile 36 robotluk örneği aç.
2. **Görevler → Bağımsız kovan operasyonları** bölümünde her kovanın aşamalarını ve ortak taşıyıcı kapasitesini izle.
3. Standart planda üç kovan, etkin hava sahası, çok katmanlı irtifa, **Göreve göre** şarj ve **Eş zamanlı kovanlar** seçeneğini kullan. Aynı kesinti takvimiyle karşılaştırmak için `node scripts/parallel-sweep.js 1000 both` çalıştır.

[Altı karşılaştırmalı koşu, algoritma ve doğrulama sınırları](docs/bagimsiz-kovanlar.md)

## 1.8 · Göreve göre şarj ve acil yardım

İsteğe bağlı yeni şarj kuralıyla robotlar bir sonraki göreve yetecek pil seviyesine ulaştıklarında hazır olur. Yükleme sırasında gerçek teslimat noktasının gidiş ve dönüş bütçesi yeniden hesaplanır. Ek şarj gerekiyorsa görevli robot sıradaki boş noktaya alınır. Dönüşte tahmini şarj aralığı ve noktası ayrılır.

| 1.000 robot, 1.000 kapsül, 12 şarj noktası | Tam | Göreve göre | Göreve göre + acil |
|---|---:|---:|---:|
| Son sağlık teslimi (sn) | 600,60 | 578,23 | 299,13 |
| Son teslim (sn) | 600,90 | 578,23 | 594,57 |
| Operasyon bitişi (sn) | 914,87 | 661,87 | 694,87 |
| Tam dolum (sn*) | 914,87 | 1.169,30 | 1.202,60 |
| Şarjla yüklenen pil puanı | 65.064,76 | 38.024,24 | 40.084,26 |
| %100 altı kalkış | — | 822 | 822 |

*Tam şarj koşulunda tam dolum süresi gözlemlendi. Göreve göre şarj koşullarında aynı kapasiteyle tam dolum sürdürülürse oluşacak süre tahminidir.*

997 taşıyıcı görev aldı, 3 robot keşif yaptı. Acil yardım seçeneği raporlanmış sağlık malzemelerini öne aldı. Su ve gıda ihtiyaçları dört seçimde atlanırsa öncelik kazandı. Bu deneyde son sağlık teslimi %50,2 daha erken gerçekleşti.

1. **Arıza deneyi → Göreve göre şarj → Başlat** ile 36 robotluk örneği aç. 50. saniyede Görevler panelinde 11 açık rezervasyonu incele.
2. **Sonuca git** ile 100 kapsülü tamamla. Kısmi dolum, %100 altı kalkış, kullanılan ve iptal edilen randevuları incele.
3. Standart planda **Sürekli operasyon**, üç kovan, rüzgârlı hava sahası, üç irtifa katmanı ve 1.000 robot seç. Şarj kuralı ve acil yardım önceliği ile farklı koşular dene.

Yeni sınır aynı sahada 1.500 park yeri ve dalga başına en çok 96 taşıyıcıdır. Kovan kapanması enerji veya park kapasitesiyle güvenli dönüş mümkün değilse reddedilir. Arızadan doğan kurtarma ve yedek keşif görevleri gerekirse tam şarj alır. Eski şarj kuralı varsayılan olarak korunur.

[Dokuz koşunun ölçümleri ve model sınırları](docs/goreve-gore-sarj.md)

## 1.7 · Uyarlı kalkış ve mesajla lider seçimi

**500 robot neden 250 robottan geç bitiriyordu?** Sabit kalkışta 500 robot son kapsülü 3,27 saniye erken teslim etti. Son taşıyıcı döndüğünde 12 şarj yuvasının hâlâ 102,20 saniyelik işi vardı. 250 robotta bu süre 25 saniyeydi. **Görevler → Operasyon süresi** artık teslimat, dönüş ve son şarjı ayrı gösteriyor.

| 500 robot, 1.000 kapsül, 12 şarj yuvası | Sabit | Uyarlı | Uyarlı ve mesajla seçim |
|---|---:|---:|---:|
| Son teslim (sn) | 620,57 | 564,77 | 567,97 |
| Son dönüş (sn) | 646,83 | 592,07 | 596,83 |
| Tüm taşıyıcılar hazır (sn) | 749,03 | 672,47 | 669,50 |
| Uçuş ve seçim paketleri | 688.491 | 485.446 | 494.182 |
| Merkezde yenilenen plan | 644 | 576 | 606 |
| Toplam pil puanı | 42.248,046 | 36.729,001 | 36.512,601 |

Üç deneyde de 497 taşıyıcı görev aldı ve 3 robot keşif yaptı. Bu kayıp dizisinde son yardımı en erken ulaştıran seçenek **Uyarlı** oldu. Mesajla lider seçimi de açılınca son kapsül 3,20 saniye daha geç ulaştı, fakat filo bir sonraki göreve 2,97 saniye daha erken hazırdı.

### Lider seçimini izle

1. Tarayıcıda `index.html` dosyasını aç. **Arıza deneyi → Lider seçimi → Başlat** seç. 23. saniyede duraklatıp HF-025’i seç.
2. 1× hızda devam et. 24. saniyede HF-004 arızalanır. HF-025 önce adaydır. Oylar gelince 24,60. saniyede lider olur. HF-034 kurtarma görevini bu oylamadan bağımsız üstlenir.
3. **Görevler → Lider seçimleri** ile kayıtları incele. **Sonuca git** ile 100 teslimatı tamamla. %100 paket kaybında adaylar onay alamaz. Üyeler lider önerisi olmadan uçabilir.

### Büyük filoyu karşılaştır

Standart planda **Sürekli operasyon**, **3 · Akıllı dönüş**, **Binalar ve rüzgâr** ve **3B · Üç katman** seç. 500 robot, 1.000 kapsül ve 12 şarj noktasıyla **Kalkış dalgası → Uyarlı** seç. **Uçuş planı → Komşularla** ve **Plan kanalı → Uyarlı** altında radyo pil maliyeti, alt sürüler ve mesajla lider seçimini aç. **Görevler → Kalkış paylaşımı** yükleme öncesi kovanı değişen işleri gösterir.

Tablodaki R1 ve kovan kesintilerini aynı saniyelerde uygulamak için `node scripts/fleet-sweep.js 500 base wave both` çalıştır. Eski ayarlar varsayılan olarak korunur. Aday belirleme ve grup üyeliği simülatörün konum bilgisine dayanır. Çakışmaları merkez denetler.

[12 koşunun ölçümleri, şarj teşhisi ve seçim kuralları](docs/filo-ve-secim.md)

## 1.6 · Alt sürüler ve lider devri

**Bir grubun lideri arızalanırsa uçuşu kim koordine eder, kapsülü kim kurtarır?** Aynı hedefe giden ve birbirine yakın taşıyıcılar, en fazla sekiz robotluk alt sürüler kurabilir. Liderin planı üyeye ulaşırsa üye, zaman ve çakışma kontrollerinden sonra aynı irtifayı seçebilir.

1. Tarayıcıda `index.html` dosyasını aç ve **Arıza deneyi → Lider devri → Başlat** seç. 23. saniyede duraklatıp **HF-007** robotunu seç. Turkuaz kesikli çizgiler grubunu, baklava işareti lideri gösterir.
2. Devam et. Kovanlar ayrı çalışırken 24. saniyede HF-004 arızalanır. HF-007 liderliği alır. **Görevler → Arızada lider devri** filtresinden değişimi incele.
3. **Sonuca git** ile operasyonu tamamla. HF-034, 7 numaralı görevi ayrı bir seçimle üstlenir ve 95,17. saniyede teslim eder. 36 robotluk deneyde 100 kapsül teslim edilir.

**250 veya 500 robotu denemek için** Standart plan içinde Sürekli operasyon, üç kovan, Binalar ve rüzgâr ve 3B · Üç katman seç. **Uçuş planı → Komşularla → Plan kanalı → Uyarlı** yoluyla **Alt sürüler** kutusunu aç. Taşıyıcılar dalga başına en fazla 96 robotla kalkar.

| 1.000 kapsül, alt sürüler açık | 100 robot | 250 robot | 500 robot |
|---|---:|---:|---:|
| Görev alan farklı taşıyıcı | 97 | 247 | 497 |
| Aynı anda en çok alt sürü | 10 | 19 | 19 |
| Merkezde yenilenen plan | 441 | 760 | 644 |
| Operasyon süresi | 939,60 sn | 673,93 sn | 749,03 sn |

500 robotta alt sürüler merkezde yenilenen planları 680’den 644’e indirdi. Operasyon 2,86 saniye uzadı. 250 robotta hem süre hem yeniden planlama sayısı arttı. Bu yüzden alt sürüler isteğe bağlı. Seçim süresi ve seçim mesajlarının pil maliyeti henüz modellenmiyor.

[Dokuz koşunun karşılaştırması, lider seçimi ve model sınırları](docs/alt-suruler.md)

## 1.5 · Akıllı aktarım ve radyo tüketimi

**Her robotun aynı planı yarım saniyede bir duyması gerekiyor mu?** Uyarlı kanal, yeni rotaları ve yeni komşuları önceliklendirir. Yakında karar verecek bir robot varsa mesajın zamanında ulaşıp ulaşamayacağını hesaba katar. Kalabalık gruplarda aktarma görevini son saniyede daha az iş almış robotlara dağıtır.

1. Tarayıcıda `index.html` dosyasını aç ve **Arıza deneyi → Akıllı aktarım → Başlat** seç. 18. saniye civarında duraklatıp **HF-006** robotunu seç.
2. **Görevler → Aracı değişimleri** altında HF-009’dan HF-012’ye geçişi bul. Mavi halka güncel aracı seçimini kısa süre gösterir. **Radyo tüketimi → Robotlara göre radyo tüketimi** bölümünde her robotun gönderim ve alım maliyetini incele.
3. **Sonuca git** ile 100 kapsülün teslimini izle. Örnek senaryoda 25.364 olası doğrudan gönderimin 15.287’si atlandı. 10.077 doğrudan ve 1.074 aktarmalı gönderim yapıldı.

**Kendi karşılaştırman için** üç katmanlı uçuşta **Uçuş planı → Komşularla** seç. **Plan kanalı** menüsünden **Aktarmalı** ve **Uyarlı** seçeneklerini aynı kayıp dizisiyle ayrı ayrı çalıştır. İkisinde de **Radyo pil maliyeti** açık olsun. Bu ayar eski kanallarda varsayılan olarak kapalıdır.

### 100 robot ve 1.000 kapsül

120 birim menzil, bağlantı başına 300 ms gecikme, %20 kayıp olasılığı ve 42 numaralı dizi. Her üç yöntemde de radyo maliyeti açıktır.

| Ölçüm | Doğrudan | Aktarmalı | Uyarlı |
|---|---:|---:|---:|
| Gönderilen paket | 835.208 | 1.450.378 | 379.664 |
| Radyo tüketimi | 259,949 | 452,642 | 119,329 |
| Uçuş ve teslimat tüketimi | 34.285,902 | 34.461,843 | 34.344,493 |
| Toplam pil puanı | 34.545,851 | 34.914,485 | 34.463,822 |
| Merkezde yenilenen plan | 495 | 499 | 469 |
| Operasyon süresi | 933,33 sn | 942,27 sn | 932,50 sn |

Uyarlı yöntem bu koşuda önceki aktarım kuralına göre %73,82 daha az paket gönderdi. Radyo tüketimi %73,64, toplam pil tüketimi %1,29 azaldı. 13 eşleştirilmiş karşılaştırmanın tamamında paket sayısı düştü. Toplam pil tüketimi dokuzunda azaldı, dördünde arttı.

Radyo katsayıları simülasyon varsayımıdır. [27 koşu, pil modeli ve aracı seçim kuralları](docs/akilli-aktarim.md)

## 1.4 · Gecikme, paket kaybı ve aracı robotlar

**Bir robot komşusunun planını duyamazsa başka bir robot iletebilir mi?** Yeni **Aktarmalı** kanalda gönderen, menzilindeki bir robotu aracı seçer. O robot da mesajı bir kez iletebilir. Karar anında geçerli bir doğrudan kopya varsa o kullanılır. Merkez, duyulmayan trafikle çakışan önerileri yeniden planlar.

1. Tarayıcıda `index.html` dosyasını açıp **Arıza deneyi → Bağlantı kurtarma → Başlat** seç. 18–23. saniyelerde duraklat ve **HF-006** robotunu seç.
2. **Görevler → Seçili robotun kullandığı mesajlar** altında HF-009 → HF-027 → HF-006 yolunu incele. Robot, R1 kapanırken 633 milisaniyelik bir mesajla karar aldı. **Plan aktarımları** filtresinde aynı mesajı alan HF-012 de görünür.
3. 25. saniye civarında **HF-009** robotunu seç. Haritadaki pembe oklar hâlâ kullanılabilen aktarmalı mesajlardan örnekler gösterir. 20–60. saniyelerde üç kovan ayrı çalışır. Bu aralıkta mesajlar kendi gruplarında kalır.

| 100 robot, 1.000 kapsül, bağlantı başına 300 ms ve %20 kayıp | Doğrudan | Aktarmalı |
|---|---:|---:|
| Operasyon sonu | 936,20 sn | 932,40 sn |
| Merkezde yenilenen plan | 499 | 484 |
| Gönderilen paket | 824.309 | 1.437.600 |
| Uçuşta tüketilen pil puanı | 34.178,32 | 34.191,48 |

Bu koşuda aktarım 3,80 saniye kazandırdı ve paket trafiğini %74,4 artırdı. Kısa koşularda daha geç bittiği örnekler de var. Gecikmeli kanallar isteğe bağlıdır. Önceki merkezi ve anlık modlar korunur. [26 koşunun sonuçları, sayaçlar ve sınırlar](docs/plan-aktarimi.md)

## 1.3 · Komşularla uçuş koordinasyonu

**Aynı bölgeye giden robotlar hangi irtifada buluşur?** Yakındaki robotlar planlarını doğrudan paylaşabilir. Her robot, duyduğu planlara bakarak kalkış zamanını ve irtifasını seçer. Merkez, duyulmayan trafikle çakışan önerileri yeniden planlar. Varsayılan uçuş planı hâlâ merkezidir.

1. `index.html` dosyasını açıp **Arıza deneyi → Komşu koordinasyonu → Başlat** seç. 23. saniye civarında duraklat ve **HF-023** robotunu seç. Dört komşusundan plan alan robotun ilk tercihi 48 birimken seçtiği irtifa 16 birimdir.
2. **Sessiz kalkış** deneyinde aynı robotu izle. 16–19. saniyelerde komşu kanalı kapalı olduğu için HF-023 bu kez 48 birimi seçer. **Sonuca git → Görevler → Kanal ve merkez** ile kanalın kapandığı anı ve merkezin yenilediği altı planı bul.

| 100 robot ve 1.000 kapsül | Merkezi plan | Komşularla, 120 br | Merkezde yenilenen plan |
|---|---:|---:|---:|
| Üç katman | 919,60 sn | 874,83 sn | 15 / 2.041 |
| Akıllı seçim | 846,97 sn | 866,47 sn | 8 / 2.046 |

Süreler son dönüşü de kapsar. Komşu koordinasyonu üç katmanda 44,77 saniye kazandırdı. Akıllı seçimde merkezi plan 19,50 saniye daha hızlıydı. [16 karşılaştırma, deney ayarları ve modelin sınırları](docs/komsu-koordinasyonu.md)

## 1.2 · Üç boyutlu uçuş ve akıllı irtifa seçimi

**Bir binayı dolaşmak mı, üzerinden geçmek mi daha hızlı?** Robotlar 16, 32 veya 48 birimde uçabilir. B1 ve B2’nin üzerinden geçmek mümkün. B3’ün etrafından dolaşmaları gerekiyor. Uçuşa kapalı R1 bölgesi her katta geçerli.

1. Tarayıcıda `index.html` dosyasını aç. **Arıza deneyi → 3B formasyon → Başlat** ile 36 robotlu uçuşu izle.
2. 22–25. saniye civarında bir robot seç. Canlı irtifasını, renkli rotasını ve zemindeki izdüşümünü incele. **Harita katmanları → Eğik görünüm** seçimini kapatıp aynı anı üstten gör.
3. **Sonuca git → Görevler** ile raporu aç. Hazır deneyde 100 kapsül teslim edilir. Robotlar 39 kez binaların üzerinden geçer. R1 kapanıp açılınca toplam 9 rota değişir.

| 100 robot, 1.000 kapsül, R1 18–45 sn arasında kapalı | Son teslim | Operasyon sonu | Toplam pil |
|---|---:|---:|---:|
| Sabit 16 birim | 829,83 sn | 871,23 sn | 33.462,69 puan |
| Üç katman | 870,07 sn | 919,60 sn | 35.711,90 puan |
| Akıllı seçim | 803,27 sn | 846,97 sn | 33.250,47 puan |

**Akıllı seçim** her yükseklikte varış zamanını ve kullanılan pili doldurma süresini birlikte değerlendirir. Bu deneyde üç katmanda ilk müsait kalkışa göre %7,9 daha erken bitti ve %6,9 daha az pil harcadı. 36 robotta ise sabit 16 birim aynı sürede daha az pil harcadı.

Kendi denemeni **Standart plan → Sürekli operasyon → Hava sahası → Binalar ve rüzgâr → İrtifa** ile kurabilirsin. Önceki deneyler varsayılan olarak 2B çalışır.

[İrtifa modeli, arıza sırasında görev devri ve 12 karşılaştırma](docs/irtifa.md)

## 1.1 · Uçuş sırasında bir bölge kapanırsa

**Arıza deneyi → Değişken hava sahası** seç ve **Başlat** düğmesine bas. Robotlar üç temsili binanın çevresinden uçar. Rüzgâr her sekiz saniyede değişir. R1 bölgesi 17. saniyede kapanınca yedi, 55. saniyede açılınca beş rota değişir. **Görevler → Hava sahası** ekranında etkilenen robotları ve tüketilen pili inceleyebilirsin.

| 100 robot, 1.000 kapsül, 12 şarj noktası | Son teslim | Operasyon sonu | Filo tüketimi |
|---|---:|---:|---:|
| Açık arazi | 716,50 sn | 754,67 sn | 28.851,96 puan |
| Binalar | 772,80 sn | 806,37 sn | 28.957,32 puan |
| Binalar ve rüzgâr | 761,07 sn | 791,47 sn | 29.160,29 puan |
| Binalar, rüzgâr ve geçici R1 kısıtlaması | 779,27 sn | 810,73 sn | 29.240,84 puan |

**Standart plan → Sürekli operasyon → Hava sahası** menüsünden koşulları kendin seçebilirsin. Uçuş sırasında **R1’i kapat** düğmesini kullan. Bölge doluysa veya uygun rota bulunamazsa değişiklik reddedilir ve nedeni gösterilir. Varsayılan **Kapalı** seçeneği eski deneyleri korur. Diğer üç seçenek ortak bir zamanlama yöntemi kullanır.

[Hava sahası modeli, deney koşulları ve sekiz karşılaştırma](docs/hava-sahasi.md)

## 1.0 · Kovanlar arasındaki bağlantı kesilirse

**K1 ve K2’nin göremediği 10 yeni gıda talebi ne olacak?** K3 raporu yerel kaydına alır. Her kovan kendi robotlarına görev verir. Bağlantı kurulduğunda üçü de aynı görevleri ve teslimatları görür.

1. Tarayıcıda `index.html` dosyasını aç. **Arıza deneyi → Kovanlar arası kesinti** seç. **Başlat** düğmesine bas.
2. 25. saniye civarında duraklat. **Görevler → Kovan kayıtları** tablosunda K1 ve K2’nin 90, K3’ün 100 görev bildiğini kontrol et. Harita ve genel sayaçlar bütün sürüyü gösterir.
3. **Sonuca git** ile deneyi bitir. **Görevler → Kovan bağlantısı** filtresinde yerel atamaları ve 150. saniyedeki birleşmeyi incele.

36 robotlu deneyde kesinti boyunca **22 teslimat** tamamlandı. Arızalanan taşıyıcının kapsülünü aynı kovandan bir robot devraldı. Bağlantı dönünce **43 farklı görev kaydı** eşitlendi. Sonuçta 100 kapsülün tamamı birer kez teslim edildi.

| 100 robot, 1.000 kapsül, 12 şarj noktası | Kesintide teslim | Son teslim | Operasyon sonu |
|---|---:|---:|---:|
| Kovanlar bağlı | 0 | 756,40 sn | 775,97 sn |
| 12–150 sn arası ayrı | 53 | 827,43 sn | 853,80 sn |
| Üç ayrı kesinti | 134 | 877,60 sn | 898,23 sn |

Yerel çalışma sırasında robotlar kendi kovanlarına döner ve her görevi tek bir kovan yönetir. İlgili kovanda uygun taşıyıcı kalmazsa o görev bekleyebilir. Standart planda **Bağlantıyı kes** ve **Yeniden bağla** düğmeleriyle farklı anları deneyebilirsin. Yerel işler tükenince simülasyon duraklar. Eşitlemeden sonra **Devam** ile koşuyu tamamla.

[Kesinti modeli, deney koşulları ve 12 karşılaştırma](docs/kovan-kesintisi.md)

## 0.9 · Üç kovanla yardım dağıtımı

**Bir kovan yükleme sırasında kapanırsa ne olur?** K2’deki 11 taşıyıcı yerde bekler. İkinci grupta K1 dört, K3 iki görevi devralır. K2 açılmadan önce altı yükleme de yeni sahibine atanır. Bu deneyde 100 kapsülün sonuncusu 272,00 saniyede teslim edildi. Dönüş ve şarjla birlikte operasyon 291,87 saniye sürdü.

1. `index.html` dosyasını aç. **Arıza deneyi → Kovan arızası** seç. **Başlat** ile izle veya **Sonuca git** düğmesine bas.
2. **Görevler → Kovan arızaları** filtresinden hangi kapsülün hangi kovana geçtiğini incele.
3. **Standart plan** ile ayarlarına dön. Dönüşteki bir robotun hedef kovanını haritanın altından kapat. **Rota değişimi** sayacı ve olay geçmişi zorunlu yönlendirmeleri gösterir.

Tarayıcıda başlangıç planı **3 · Akıllı dönüş** ve **Dengeli dans** kullanır. **3 · En yakın** seçeneğiyle aynı koşulları karşılaştırabilirsin. Her iki yöntemde de toplam şarj kapasitesi üç kovana bölünür. Tek kovanlı deneyler **Kovan düzeni → Tek kovan** altında korunur.

| 100 robot, 1.000 kapsül | Toplam şarj noktası | En yakın ile bitiş | Akıllı dönüş ile bitiş |
|---|---:|---:|---:|
| Üç kovan açık | 3 | 2.756,30 sn | 2.068,67 sn |
| K2, 15–105 sn arası kapalı | 3 | 2.952,10 sn | 2.107,60 sn |
| Üç kovan açık | 12 | 772,50 sn | 775,97 sn |
| K2, 15–105 sn arası kapalı | 12 | 817,27 sn | 795,77 sn |

K2 kesintisi ve üç şarj noktasıyla akıllı dönüş operasyon süresini %28,6 kısalttı. Üç kovan açık ve 12 şarj noktası varken en yakın seçeneği 3,47 saniye önce bitirdi. Tabloda son teslimden sonra açık kovanlardaki şarjların tamamlanması da hesaba katılır. Tüm süreler simülasyon saatine aittir.

[Deneylerin tamamı, dönüş kararı ve modelin sınırları](docs/coklu-kovan.md)

## 0.8 · Görev devri ve geçici keşif

`index.html` dosyasını aç. **Sürekli operasyon → Arıza deneyi** menüsünden bir koşu seç ve **Sonuca git** düğmesine bas. **Görevler → Devir ve roller** filtresinde robotların hangi kararı ne zaman aldığını görebilirsin.

| Deney | Ne oluyor? | Sonuç |
| --- | --- | --- |
| Kapsül devri | Yedi taşıyıcının radyosu kapalıyken HF-004 arızalanıyor. | B·35’in devir beklemesi 5.651,47 saniyeden 51,17 saniyeye indi. Kapsül ikinci sırada teslim edildi. |
| Son taşıyıcı | Tek taşıyıcı HF-004, kaybolan keşifçinin görevini geçici olarak üstleniyor. | İki ek ihtiyaç keşfedildi. HF-004 taşıyıcı rolüne dönerek 102 kapsülü de teslim etti. |

**Dengeli dans** seçeneği, atama bekleyen bölgelerin sinyal gücüyle ne kadar süredir atlandığını birlikte değerlendirir. 100 robot ve 1.000 kapsüllük standart deneyde B bölgesinde iki su teslimi arasındaki en uzun süre 379,20 saniyeden 48,37 saniyeye düştü. Öncelikli C bölgesinin 200. kapsülü 150,06 saniye daha geç ulaştı. Bu karşılaştırma tek kovanla yapıldı.

[Arıza koşulları, bölgelere göre karşılaştırma ve testler](docs/dayaniklilik.md)

## 0.7 · Sürekli operasyon

**100 robot 1.000 kapsülü nasıl teslim eder?** Üç robot bölgeleri tarar. Diğer 97 robot yeni kapsülleri yükler, teslim eder, kovandaki kendi yerlerine döner ve şarj sırasına girer. Dolumu biten taşıyıcı yeniden görev alabilir.

1. `index.html` dosyasını tarayıcıda aç. Kurulum veya internet gerekmez. **Sürekli operasyon** senaryosunda **Tek kovan**, **Dans sinyali**, **100** robot, **1.000** kapsül ve **12** şarj noktası seç. Diğer ayarları değiştirme.
2. **Başlat** ile keşif, yükleme ve ilk teslimatları izle. **Sonuca git** ile uzun koşuyu hızlandırabilirsin. **Duraklat** ile istediğin anda durdurup bir taşıyıcının pilini ve görevini incele.
3. **Görevler** ekranında son teslim zamanını, şarj bekleme sürelerini ve görev sahiplerini incele. **Kovan işlemleri** filtresi yükleme, dönüş ve şarj kayıtlarını gösterir.
4. **Verileri indir** ile ölçümleri ve tüm olayları CSV olarak kaydet. Yeni bir deney için planı değiştir. Uçuş sırasında bir bölgeye **+2** ile talep eklemek koşuyu sıfırlamaz.

| Robot | Hedef | Teslim | Normal uçuş grubu | Yeniden yükleme | Son teslim | Kovan hazır |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 12 | 100 | 100 | 25 | 92 | 1.259,93 sn | 1.291,97 sn |
| 36 | 100 | 100 | 7 | 68 | 371,57 sn | 403,60 sn |
| 64 | 100 | 100 | 4 | 40 | 224,33 sn | 256,17 sn |
| 100 | 100 | 100 | 3 | 4 | 175,13 sn | 206,83 sn |
| 36 | 1.000 | 1.000 | 63 | 968 | 3.134,70 sn | 3.166,73 sn |
| 100 | 1.000 | 1.000 | 21 | 904 | 1.063,33 sn | 1.122,80 sn |

Tüm satırlarda karışık pil, 12 şarj noktası, dans sinyali, ağ kesintisi, bir arıza ve sonradan bildirilen gıda ihtiyacı kullanıldı. Her koşuda bir kurtarma uçuşu yapıldı. Bu uçuşlar normal gruplardan ayrı sayılır. Süreler simülasyon saatine aittir.

**Şarj noktası sayısının etkisi** 36 robot ve 100 kapsülle belirgin. Bir noktadan dörde çıkınca ortalama bekleme 163,19 saniyeden 13,38 saniyeye düştü. 12 noktada ortalama 2,18 saniye, 24 noktada sıfırdı. Son iki denemede son teslim aynı anda gerçekleşti.

[Şarj deneyleri, görev devri ve modelin sınırları](docs/surekli-operasyon.md)

## 0.6 · Keşif ve yardım

**Keşif ve yardım** senaryosunu ve **36** robotu seç. Bu deneyde 3 keşif robotu ve 33 taşıyıcı var. **4×** hızını seçip **Başlat** düğmesine bas.

1. HF-002, ağ kesikken B bölgesinde 7 kapsüllük su ihtiyacı tespit eder. **Görevler** ekranında keşif anını ve 1,47 saniye sonra kovana ulaşan raporu incele.
2. İlk 17 taşıyıcı 14. saniyede kalkar. 20. saniyede HF-018 arızalanır. HF-036 onun kapsülünü devralır.
3. 22. saniyede C bölgesine 4 kapsüllük ek gıda talebi gelir. Yeni raporla toplam görev sayısı 22’den 26’ya çıkar. İkinci gruptaki 9 taşıyıcıdan 7’si C’ye gider.
4. Aynı deneyi **Görev dağıtımı → Sırayla** ile tekrarla. Alternatif olarak, uçuş sırasında bir bölgenin **+2** düğmesine basarak iki kapsüllük ihtiyaç ekle.

| Robot | İlk grup A/B/C · Dans sinyali | İlk grup A/B/C · Sırayla | İki yöntemde de teslim | Son teslim · Dans / Sırayla |
| ---: | ---: | ---: | ---: | ---: |
| 12 | 2/2/1 | 2/2/1 | 7/7 | 78,27 / 78,27 sn |
| 36 | 7/6/4 | 6/6/5 | 26/26 | 78,07 / 78,03 sn |
| 64 | 13/10/8 | 11/10/10 | 47/47 | 77,73 / 77,73 sn |
| 100 | 19/17/13 | 17/16/16 | 76/76 | 77,87 / 77,83 sn |

Karışık pil, otomatik kesinti, arıza ve ek gıda talebi açık. A sağlık, B su, C gıda bölgesidir. Dans sinyali 100 robotta ilk gruptan A’ya iki ek taşıyıcı ayırdı. Bu dört deneyde son teslim süresi kısalmadı. Teslim sayacı, kovana ulaşan raporlardaki kapsül sayısını temel alır.

[Keşif modeli, dağıtım hesabı ve kapasitenin yetmediği deney](docs/kesif-ve-yardim.md)

## 0.5 · Robot ne zaman kovana dönmeli?

**Kovana dönüş** senaryosunu, **36** robotu ve **Düşük** başlangıç pilini (%48) seç. **4×** hızında **Başlat** düğmesine bas.

1. Haberleşme 7–11. saniyeler arasında kesilir. 8. saniyede HF-036 arızalanır. Diğer robotların hiçbiri %8 pil rezervini koruyarak ek teslimat üstlenemez.
2. HF-031, C·33 kapsülünü bulunduğu noktada bırakır. İlk uçuşlar bitince kovana döner. Haritada sarı kesikli yolu, ardından kovanın çevresindeki dolum halkasını izle.
3. HF-031 şarjdan sonra yeni teklif verir. Önce arızalı robotun B·24 kapsülünü, sonra kendi C·33 kapsülünü teslim eder. **Görevler** ekranında iki atamayı ayrı ayrı görebilirsin.

| Robot | Şarj olmadan teslim | Kovana dönüşle teslim | Tüm kapsüllerin teslim süresi |
| ---: | ---: | ---: | ---: |
| 12 | 11/12 | 12/12 | 73,60 sn |
| 36 | 35/36 | 36/36 | 74,93 sn |
| 64 | 63/64 | 64/64 | 69,47 sn |
| 100 | 99/100 | 100/100 | 69,47 sn |

Her satırda iki koşunun başlangıç konumları, görevleri, pil seviyeleri, arızası ve ağ kesintisi aynı. Son sütun şarjlı koşuya ait. Şarjsız koşulda son kapsül sahipsiz kaldı. Karşılaştırmayı tekrarlamak için **Ağ ve batarya** senaryosunda **Başlangıç pili → Düşük** seç.

**Pil kaybını dene.** Kovana dönüş senaryosunda **12 robot** ve **Karışık** pil seç. Otomatik arızayı kapat. 4. saniyede duraklat, HF-001’i seçip **Pili %25’e indir** düğmesine bas. HF-002, C·12 görevini üstlenir. Aynı işlemi yeni bir koşuda 16. saniyede dene. Bu kez kalan yol kısa olduğu için HF-001 teslimatı kendisi tamamlar.

[Dönüş kararı, şarj sırası, deney sonuçları ve sınırlar](docs/kovana-donus.md)

## 0.4 · Bağlantı kesilince görevi kim devralır?

1. **Ağ ve batarya** senaryosunda **Karışık** pil ve **36 robot** seç. Otomatik arıza ve kesintiyi açıp **Başlat** düğmesine bas.
2. 7. saniyede haberleşme kesilir. 8. saniyede HF-036 arızalanır. Diğer robotlar kendi görevlerine devam ederken B·24 yeni teklif bekler.
3. Ağ 11. saniyede geri gelir. **Görevler** ekranında HF-031’in neden seçildiğini incele. Davet gönderilen 35 robottan 23’ünün ilk bağlantı yolu koptu, 7’sinin pil rezervi yetmedi ve 5 geçerli teklif kaldı.
4. **Kesinti 7–11 sn** seçeneğini kapatıp deneyi tekrarla. Ardından **Başlangıç pili → Düşük** ile sonucu karşılaştır. Plan ayarları değişince simülasyon başa döner.

| Robot | Başlangıç pili | Ağ kesintisi | İlk devir | Devralan | Teslim | Koşu sonu |
| ---: | --- | --- | ---: | --- | ---: | ---: |
| 36 | Karışık | Yok | 8,40 sn | HF-020 | 36/36 | 41,07 sn |
| 36 | Karışık | 7–11 sn | 11,80 sn | HF-031 | 36/36 | 41,33 sn |
| 36 | Düşük | 7–11 sn | — | — | 35/36 | 30,37 sn |
| 100 | Karışık | 7–11 sn | 11,80 sn | HF-085 | 100/100 | 40,43 sn |

Tüm satırlarda 8. saniyede tek arıza var. **Düşük** profilde kalan robotların hiçbiri %8 pil payını koruyarak ek teslimat yapamadı. Bu yüzden simülasyon bir görevi açık bırakarak sona erdi.

Haritada bir robot seç. **Radyoyu kapat** ile yeni teklif alışverişini durdurabilirsin. Robot onaylı görevlerine devam eder. **Devre dışı bırak** ise robotu uçuş dışına alır ve görevlerini yeniden paylaşıma açar. **Verileri indir** ile bağlantı, pil ve görev geçmişini CSV olarak kaydedebilirsin.

[Haberleşme modeli, pil hesabı ve 74 deney](docs/ag-ve-batarya.md)

## 0.3 · Anında görev devrini dene

1. **Görev devri** senaryosunu ve **36** robotu seç. Otomatik arızayı aç.
2. **Başlat** düğmesine bas. 8. saniyede HF-036 devre dışı kalır. B·24 görevi için 35 robot teklif verir ve HF-020 kazanır.
3. **Görevler** ekranında ilk sahipleri, teklifleri ve devir geçmişini incele. Pencereyi kapatıp **Devam** düğmesine bas. HF-020 ilk teslimini bitirir, kapsülü arıza noktasından alır ve B bölgesine götürür.
4. İkinci bir denemede 8. saniyeden hemen sonra **HF-020**’yi haritadan veya listeden seçip **Devre dışı bırak** düğmesine bas. Kendi göreviyle devraldığı görev tekrar paylaştırılır. Aynı kapsül birden çok kez el değiştirebilir. Teslimat yalnızca bir kez sayılır.
5. Farklı bir deneme için otomatik arızayı kapat. Görevi başlatmadan ya da uçuş sırasında robotları kendin seç. **Verileri indir** uçuş ölçümlerini ve olayları CSV olarak kaydeder.

Turuncu elmas alınmayı bekleyen kapsülü, kırmızı çarpı devre dışı kalan robotu ve turkuaz halka görevi devralan robotu gösterir. Ayar değişiklikleri görevi sıfırlar. Oynatma hızı yalnızca izleme süresini değiştirir.

### Robotlar nasıl karar veriyor?

İlk dağıtımda robotlar en yakın teslim yuvalarına teklif verir. Kaybeden robot başka bir yuva dener. Bir görev boşalınca sağlıklı robotlar kalan iş yükü ve kapsüle gidene kadar katetmeleri gereken yol üzerinden teklif verir. Görevi en düşük teklifi veren robot hemen üstlenir. Geri alma uçuşları ilk dağıtım tamamlandığında başlar. Kesişmeyen rotalarda birden fazla robot aynı anda kapsül toplayabilir.

| Deney | Arıza | Devir | Kurtarılan | Teslim | Süre |
| --- | ---: | ---: | ---: | ---: | ---: |
| 36 robot, 8. saniyede otomatik arıza | 1 | 1 | 1 | 36/36 | 41,07 sn |
| 36 robot, devralan robot da 9. saniyede arızalanır | 2 | 3 | 2 | 36/36 | 42,53 sn |
| 100 robot, 8. saniyede otomatik arıza | 1 | 1 | 1 | 100/100 | 40,43 sn |
| Tek robot, 8. saniyede otomatik arıza | 1 | 0 | 0 | 0/1 | 8,00 sn |

Bu deneylerde **Yoğunluğa göre** modu seçildi. Son satırda açık görev görünür kalır ve simülasyon eksik teslimle biter. Tüm robotların teklifleri eksiksiz ve aynı anda aldığı varsayılır. Ortak rota denetimi ile son mesafe kontrolü simülatörde çalışır.

[Görev devri, deney kodu ve sınırlar](docs/gorev-devri.md)

## 0.2 · 100 robotta ani yavaşlama

Ön sıradaki 90 numaralı robot 9. saniyede duruyor, 11,5 saniye dolduğunda yeniden hareket ediyor. Önceki sürümün **1.103 müdahalesinden 748’i** bu andan sonra gerçekleşti. Özellikle 6 numara 3’ün, 18 numara 12’nin gerisinde kaldı. İki takipçinin de teslim noktası önündeki robotla aynı hizada ve 20 birim daha ilerideydi. Tek başına bu iki çift 512 müdahale yaşadı. [Adım adım bekleme dökümü](docs/teshis.md)

0.2 sürümünde her robot, yakınındaki araçların sayısını ve uzaklığını ölçüyor. Yolunu en çok kısıtlayan komşuya göre hızını ayarlıyor. Kalabalıkta daha erken yavaşlıyor, daha az yana açılıyor. Sıkışıp kaldığında ise ek takip payını kademeli azaltıyor. Görev ataması ve son mesafe denetimi üç modda da aynı.

| 100 robot, ani yavaşlama | Son teslim | En az aralık | Son kontrol müdahalesi | Yavaş uçuş |
| --- | ---: | ---: | ---: | ---: |
| Sabit (0.1) | 30,53 sn | 12,10 br | 1.103 | 38,93 robot·sn |
| Yoğunluğa göre (0.2) | 25,37 sn | 14,65 br | 0 | 1,23 robot·sn |
| Yerel tepki kapalı | 25,33 sn | 12,10 br | 495 | 16,50 robot·sn |

Üç koşuda da 100 kapsül teslim edildi ve temas kaydedilmedi. **Uyarlı modelin son teslim süresi eski modele göre %16,9 kısaldı.** Yerel tepkiyi kapatmak bir adım daha hızlı sonuç verdi. Bu durumda son kontrolün robotları 495 kez bekletmesi gerekti.

Bir müdahale, bir robotun bir zaman adımındaki hareketinin son kontrol tarafından durdurulmasıdır. Aynı robot defalarca sayılabilir. Yavaş uçuş, fren başladığı andan görev sonuna kadar 1 birim/sn altında geçen toplam uçuş süresidir. Öncünün zorunlu duruşu ve inişler bu ölçüme girmez.

**Ani yavaşlama** senaryosunda **100** robot seçip **Karşılaştır** düğmesine bas. Aynı deneyi 36 robotla tekrarla. Dengeli dağıtım, A bölgesine öncelik ve dar geçit senaryolarında da bu karşılaştırma kullanılabilir. Bu dört senaryoda önceki görev planlayıcısı korunur.

## Kazanımın kaynağı

100 robotla standart frende, yeni takip kuralının yoğunluk girdisini sıfıra veya 0,5’e sabitleyince de son teslim 25,37 saniye sürdü. Canlı yoğunluk hesabının ek yararı bu deneyde yavaş uçuşu azaltması ve en küçük aralığı büyütmesi oldu.

- **1–100 robot** boyunca her boyutta aynı ani yavaşlamayı sınadık. Uyarlı model önceki sürümden 57 boyutta daha hızlı, 30’unda eşit, 13’ünde daha yavaştı.
- **100 robotla 36 farklı fren koşulunda** uyarlı model eskisinden 32 kez hızlı, 4 kez yavaş kaldı. Ortalama son teslim 27,41’den 25,94 saniyeye indi. Burada ölçülen süre simülasyondaki görev süresidir.
- **Yoğunluk girdisi 0,5’e sabitlenen yeni takip kuralı** aynı 36 koşuda ortalama 25,72 saniyede bitirdi. Uyarlı model ortalama 0,22 saniye daha geç teslim ederken yavaş uçuşu 11,50’den 8,39 robot·saniyeye düşürdü.

[48 referans koşusu](docs/deneyler.md) · [Fren zamanları ve yoğunluk deneyleri](docs/stres.md) · [Model, varsayımlar ve kaynaklar](docs/model.md) · [Arı davranışı](docs/ari-davranisi.md)

## Geliştirme

HTML, CSS ve JavaScript ile çalışır. Test ve derleme için Node.js 20 veya üzeri yeterli. Harici paket gerekmez.

```sh
node --test
node scripts/energy-sweep.js
node scripts/fleet-sweep.js
node scripts/group-sweep.js
node scripts/adaptive-sweep.js
node scripts/channel-sweep.js
node scripts/peer-sweep.js
node scripts/altitude-sweep.js
node scripts/airspace-sweep.js
node scripts/partition-sweep.js
node scripts/hive-sweep.js
node scripts/resilience.js
node scripts/operation-sweep.js
node scripts/discovery-sweep.js
node scripts/charging-sweep.js
node scripts/charging-sweep.js --range
node scripts/network-sweep.js
node scripts/relay-sweep.js
node scripts/diagnose.js > docs/teshis.md
node scripts/compare.js > docs/deneyler.md
node scripts/compare.js --stress > docs/stres.md
node scripts/sweep.js
node scripts/build.js
```

- Testler görev paylaşımını, yoğunluk ölçümünü, fren sonrası toparlanmayı ve teslimatları kontrol eder. 48 referans koşusunda iki adım arasındaki en küçük mesafe bağımsız olarak da hesaplanır.
- Enerji taraması 36, 500 ve 1.000 robotta üç şarj ve öncelik kuralını karşılaştırır. Fiziksel teslim ve dönüş kayıtlarını, şarj noktasını, enerji dengesini ve rezervasyonları doğrular.
- Filo taraması 250 ve 500 robotta ilk pil, şarj yuvası, kalkış ve oylama ayarlarını karşılaştırır. Görev sahiplerini, farklı taşıyıcı sayısını, son dolumu, oy çoğunluğunu ve radyo tüketimini doğrular.
- Alt sürü taraması 100, 250 ve 500 robotta aynı görevleri gruplar açık ve kapalı olarak çalıştırır. Her filo için ayrıca bir lider arızası sınanır. Tek bir filoyu çalıştırmak için `node scripts/group-sweep.js 500` yeterli.
- Akıllı aktarım taraması eski aktarım kuralını uyarlı kanalla eşleştirir ve uzun görevde doğrudan iletimi de sınar. Her robotun radyo harcaması filo toplamıyla karşılaştırılır.
- Plan aktarımı taraması iki filo boyutunda doğrudan ve aktarmalı kanalları karşılaştırır. Gönderimlerin toplamını, karar mesajlarını, teslimatları, dönüşleri ve uçuş aralığını denetler.
- Komşu koordinasyonu taraması, iki filo ve iki irtifa kuralında merkezi planı üç radyo menziliyle karşılaştırır. 16 koşuda 8.800 teslimat doğrulandı. Her koşuda mesajlar, irtifa değişimleri ve merkezde yenilenen planlar olay kayıtlarıyla karşılaştırılır.
- İrtifa taraması sabit 16 birimi, üç katmanı ve akıllı seçimi iki filo ve iki R1 takvimiyle karşılaştırır. 12 koşuda 6.600 teslimat tamamlandı. Temas veya saha ihlali kaydedilmedi.
- Hava sahası taramasında iki filo ve dört koşul karşılaştırılır. Sekiz koşuda 4.400 farklı teslimat kaydı doğrulandı. Simülatör temas veya engel ihlali kaydetmedi.
- Kovanlar arası iletişim taraması, bağlı çalışma ile üç kesinti düzenini karşılaştırır. 12 koşuda 8.400 teslimat tamamlandı. Çift teslim veya temas adımı görülmedi.
- Çoklu kovan taraması aynı toplam kapasiteyle iki dönüş kuralını ve K2 kesintisini sınar. 13 koşuda 10.300 teslimat ve sıfır temas adımı kaydedildi. Her görev kimliği kendi koşusunda yalnızca bir kez teslim edildi.
- Sürekli operasyon taraması dört filo boyutunu, dört şarj düzenini ve 1.000 kapsüllük iki koşuyu kapsar. Görev kimlikleri, teslimatlar, dönüşler, şarj sırası ve bekleme süreleri olay kayıtlarıyla karşılaştırılır.
- Keşif taramasında 96 koşunun tamamında talep karşılandı. 384 rapor, 3.744 teslimat, 48 kurtarılan görev ve sıfır temas adımı kaydedildi. En uzun rapor bekleme süresi 1,47 saniyeydi. Radyo kaybı ve kapasite sınırı ayrıca birim testlerinde sınanır.
- Kovana dönüş taramasında aynı 74 koşunun 72’si tam teslimle bitti. 3.827 kapsül teslim edildi ve 24 şarj tamamlandı. Tek robot arızasında ve bütün radyoların kapatıldığı arızalı koşuda birer görev açık kaldı. Ek `--range` taraması 1–100 robotun her birini düşük pille, kesintili ve kesintisiz olarak sınar.
- Ağ ve batarya taraması 74 koşuda 3.803 teslimat, 48 kurtarılan görev ve sıfır temas adımı kaydetti. 56 koşu tam teslimle, 18 koşu beklendiği gibi eksik teslimle sonuçlandı. Program açık görevleri ve nedenlerini de denetler.
- Görev devri taraması 130 koşuda 6.345 teslimat, 153 devir, 144 kurtarılan görev ve sıfır temas adımı kaydetti. Tek robotun arızalandığı koşuda açık görev kalması testin beklenen sonucudur.
- Önceki senaryoların taraması 1–100 robot, 4 senaryo ve 3 tepki modu içerir. 1.200 koşuda 60.600 teslimat ve sıfır temas adımı kaydedildi. Eksik teslimat, yanlış kota, harita veya geçit ihlali ve temas durumunda komut hata verir.
- Derleme işlemi kaynakları ve görselleri `dist/HiveFlow.html` içine gömer.

## Açık problem

71 numaralı robotun 9–11,5 saniye arasında durduğu ek deneyde uyarlı model 3,87 saniye geç bitirdi. İnişteki robotlar teslimat tamamlanana kadar koridorda yer tutuyor. Bir sonraki deneyde bu gecikmeyi azaltmak için iniş sırasının etkisi aynı başlangıçlarla ölçülebilir.

[MIT lisansı](LICENSE)
