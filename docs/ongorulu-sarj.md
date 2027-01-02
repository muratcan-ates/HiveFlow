# HiveFlow 2.1 — Öngörülü şarj ve son görev dönüşü

## Büyük resim

2.0 sürümünde 1.000 robot, 1.000 kapsül ve 12 şarj noktasında son teslim 565,43 saniyede, bir sonraki göreve hazır bitiş 624,00 saniyede gerçekleşti. Son teslimden sonraki 58,57 saniyelik dönüş ve şarj kuyruğunu azaltmak için üç tamamlayıcı, isteğe bağlı karar mekanizması eklendi.

### 1. Şarj takvimi ve son rotalar

- Her açık kovan için fiziksel dolumlar, bekleyen sıra ve rezervasyonlu dönüşler üzerinden salt okunur bir tahmini takvim oluşturulur. Gerçek uçuş rotasının kalan süresi ve pil maliyeti kullanılabilir; varış sonrası gereken dolum süresi 30 Hz adımlarla hesaplanır.
- Tüm talep teslim edilmiş veya onaylanıp atanmışsa ve kovanlar erişilebilirse yakın, güvenli park yeri adayları gerçek rota teklifleriyle puanlanır. Alternatifin, mevcut plana göre tahmini dönüş pil maliyetini ve adayların hazır olma zamanlarının toplamını artırmaması, bilinen işlerin en geç hazır olma zamanını en az bir simülasyon adımı kadar azaltması gerekir.
- Aday ve halihazırda rezervasyonu olan dönüşler aynı takvimde beklenen varış sırasıyla simüle edilir. Rota seçimi ayrıca mevcut fiziksel trafik denetiminden geçer. Denetim reddederse eski plan korunur. Öngörü park veya şarj hakkı vermez.
- Tüm teslimlerden sonra sıradaki dolum için bekleyen en uzun işlerden üç aday değerlendirilir. Tam sırayı yeniden düzenlemek yerine yalnızca sonraki fiziksel kabul değiştirilir. Bilinen kuyruk bitişi iyileşmiyorsa mevcut sıra korunur. Devam eden dolum kesilmez. Ön uçuş, keşif ve kurtarma şarjları yeniden sıralanmaz.

### 2. Son görevlerde hazırlık

Uyarlanabilir görev seçiminin son dalgasında mevcut aday robotlar; pil, gerçek hedef/park, gidiş-dönüş ve dolum tahminiyle karşılaştırılır. Aynı görev, hedef noktası, tazelik ve daha önce görev almamış robotlara öncelik sınırları korunur. Tahmini enerji, ön şarj, sağlık ve genel teslim süresini kötüleştiren alternatifler seçilmez. Öngörü, belirsiz yeni görevleri varsaymaz. Ağ bölünmesinde ve radyo kesintisinde planlama yapılmaz.

### 3. Erken dönüş

Son ihtiyaçların tamamı onaylanıp dağıtıldığında, bir kohortun en az yarısı teslim etmişse ve kalanlar hâlâ uçuyorsa, tamamlayan grup tek bir erken dönüş denemesi yapabilir. Grafik, konum ve pil denetimleri canlı durum değiştirilmeden uygulanır. İniş olmadan taşıyıcı koltuğu serbest bırakılmaz. Reddedilen erken dönüş normal grup dönüşüne bırakılır. Bekleyen yeni görev, arıza/kurtarma işi, bağlantı bölünmesi veya kovan kapanması bu kararı engeller.

## Nasıl çalıştırılır?

1. **Arıza deneyi → Öngörülü şarj → Başlat**.
2. **Görevler → Öngörülü şarj planlaması** altında seçilen dönüşleri, son görev seçimlerini, şarj sırası değişikliklerini, erken dönüşleri ve tahmini varış hatasını izle. Olay filtresi ve CSV'de yeni kayıtlar bulunur.
3. Standart planda üç kovan, sürekli operasyon, etkin hava sahası, birden fazla irtifa, göreve göre şarj, eş zamanlı kovanlar ve dinamik kapasiteyi seç; yeni kutucuğu aç. Öngörülü şarj varsayılan olarak kapalıdır.

```sh
npm test
npm run build
npm run predictive
node scripts/predictive-sweep.js 1000 both 42 disrupted
node scripts/predictive-sweep.js 1000 both 17 stress
node scripts/predictive-sweep.js 36 both 42 clear
```

## Yeniden üretilebilir deneyler

2.0'daki [dinamik kapasite deneyi](dinamik-kapasite.md) ile aynı 36 robot/100 kapsül/3 port veya 500–1.000 robot/1.000 kapsül/12 port ayarları kullanıldı. Üç kovan, göreve göre şarj, sağlık önceliği, uyarlanabilir kalkış ve dinamik kapasite her iki modda da etkin. Disrupted: %20 paket kaybı, R1 18–45 s ve ağ bölünmesi 20–60 s; stress: aynı kesintiler, %50 paket kaybı; clear: elle kesinti yok, %20 kayıp. Otomatik olaylar aynı. Referans değerler 2.0 deneyi ve ek tohum 17/1.000 koşusundan alınmıştır.

| Robot | Tohum | Koşul | 2.0 son teslim | 2.1 son teslim | 2.0 hazır | 2.1 hazır | 2.0 tüketim | 2.1 tüketim |
|---:|---:|---|---:|---:|---:|---:|---:|---:|
| 36 | 4 | disrupted | 257,17 | 257,17 | 296,53 | 297,10 | 3807,88 | 3795,34 |
| 36 | 17 | stress | 262,83 | 262,83 | 292,60 | 291,20 | 3765,47 | 3763,89 |
| 36 | 42 | clear | 256,97 | 260,60 | 286,13 | 285,90 | 3547,54 | 3561,38 |
| 500 | 42 | disrupted | 551,10 | 549,27 | 585,13 | 582,57 | 39198,53 | 39227,23 |
| 1000 | 42 | disrupted | 565,43 | 565,43 | 624,00 | 621,07 | 44005,25 | 43984,83 |
| 1000 | 17 | stress | 543,47 | 543,47 | 617,33 | 614,63 | 43326,64 | 43323,45 |

| Robot | Tohum | Koşul | Son sağlık | Son dönüş | Teslim sonrası | Dönüş sonrası | Yüklenen | Tam dolum* | Yeni rota | Kuyruk | Erken dönüş |
|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 36 | 4 | disrupted | 139,93 | 269,10 | 39,93 | 28,00 | 3201,67 | 429,27 | 1 | 0 | 7 |
| 36 | 17 | stress | 141,73 | 277,60 | 28,37 | 13,60 | 3210,22 | 413,03 | 0 | 0 | 2 |
| 36 | 42 | clear | 143,70 | 278,37 | 25,30 | 7,53 | 3036,71 | 388,57 | 0 | 0 | 5 |
| 500 | 42 | disrupted | 270,77 | 570,73 | 33,30 | 11,83 | 34576,87 | 923,57 | 1 | 5 | 46 |
| 1000 | 42 | disrupted | 267,77 | 588,10 | 55,63 | 32,97 | 41956,54 | 1115,77 | 1 | 9 | 36 |
| 1000 | 17 | stress | 271,57 | 566,00 | 71,17 | 48,63 | 41302,88 | 1109,27 | 0 | 12 | 36 |

Altı yeni koşuda 3.300 kapsül ve 3.300 fiziksel dönüş tamamlandı. Tüm koşul sonu rezervasyonları kapandı; temas, robot kaybı, hava sahası ihlali ve mahsur kalma gözlenmedi. Sağlık teslimleri referansla aynı. Kapasite tepesi 36 robotlu koşulda 17, büyük filolarda 96 taşıyıcıydı. Üç alternatif dönüş planı, 26 fiziksel şarj sırası değişikliği ve 132 erken dönüş planı kaydedildi. Yeni görev seçimi kontrollü testte kabul edildi, bu altı deneyde kabul edilmedi; buradaki ölçülmüş kazanç ona atfedilmez.

1.000 robot/tohum 42 koşulunda son teslim aynı, hazır bitiş 2,93 s erken, teslim sonrası süre 58,57 s'den 55,63 s'ye indi (yaklaşık %5). Enerji 20,42 pil puanı azaldı. Tohum 17/%50 kayıpta hazır bitiş 2,70 s erken tamamlandı ve enerji 3,19 puan azaldı. 500 robotta hazır bitiş 2,56 s erken ancak enerji 28,70 puan arttı. 36 robotta kesinti/tohum 4 hazır bitişi 0,57 s gecikti; elle kesintisiz/tohum 42 hazır bitiş 0,23 s öne geldi ancak son teslim 3,63 s gecikti. 600 saniye altı hedefi henüz elde edilmedi.

### Doğrulama

Son kaynakta 322/322 otomatik test geçti. Yeni 15 test; salt okunur şarj takvimi, gerçek sıra seçiminin etkisi, öncelikli hizmet koruması, dönüş rota önerisi, görev adaleti ve enerji önkoşulları; erken dönüş ile kapasite/park tekilliği, ağ bölünmesi, yeni ihtiyaç, robot arızası ve deterministik tekrarı kapsar. Bağımsız HTML derlendi. Yerel DOM/canvas JavaScript doğrulamasında ek isteklerle 102 kapsül teslimi, 290,97 saniyelik hazır bitiş, 28,90 saniyelik ölçülen teslim sonrası süre, üç erken grup/yedi robot ve 27 yeni CSV alanı doğrulandı. 1.000 robotlu kurulum 96 taşıyıcı sınırını ve eski varsayılanların geri yüklenmesini doğruladı. Gerçek Chromium çalıştırılabilir dosyası bulunmadığı için görsel yerleşim tarayıcıda ayrıca doğrulanmadı.

## Ölçümleri yorumlama

Hazır bitiş, tüm teslimler, fiziksel dönüşler ve görev için gereken şarj tamamlandığı andır. Tam dolum bundan sonra aynı şarj kapasitesiyle %100'e dolmanın tahminidir. Pil puanları uçuş ve radyo tüketimini ayrı birimlerle değil aynı enerji modeli içinde toplar. Öngörülen "kazanç" her kabul edilen kararın o anda bilinen işe göre farkıdır; henüz geri dönüş rezervasyonu oluşmamış uçuşlar tahminin kapsamında değildir. Karar bazlı farklar çakışabilir; toplanıp operasyonun gerçekleşmiş zaman kazancı olarak yorumlanamaz. ETA hatası randevu tahmini ile robotun gerçekleşen kuyruğa giriş zamanı arasındaki mutlak farktır.

## Model sınırları

Bu yazılım, simülasyonun ortak durumunu okuyan bir planlayıcıdır; tamamen dağıtık fiziksel robot kontrolü, gerçek pil modeli veya sahada test edilmiş yardım teslim sistemi değildir. Gerçek performans yalnızca burada listelenen tohumlar için gözlemdir; güvenlik denetimi ve şarj rezervi kuralları korunur, ancak gerçek uçuş güvenliği garantisi çıkmaz. Küçük filolarda veya yeni işlerin ortaya çıkmasıyla birlikte bir yerel öngörü başka bir zaman ölçümünü kötüleştirebilir. Bu nedenle yeni seçenek zorunlulaştırılmadı.
