# HiveFlow 2.3 — Çok hedefli son aşama optimizasyonu

## Amaç ve kapsam

1.000 robot / 1.000 kapsül / 12 şarj noktası koşulunda hazır bitişi 600 saniyenin altına düşürmek; sağlık teslimini ve diğer görevleri geciktirmeden enerji maliyetini azaltmak. 2.2'deki hava sahası, haberleşme, rezervasyon, 30 Hz simülasyon ve 96 taşıyıcı ortak kapasitesi değiştirilmedi. Yeni kural deneysel ve varsayılan kapalıdır; 2.2'nin tüm seçeneklerini gerektirir.

İlk deneysel varyantta görevler sürerken de yerel olarak avantajlı görünen öneriler kabul edildi. 500 robot/tohum 42 koşulunda hazır bitiş 565,50'den 589,37 saniyeye uzadı; 1.000 robot/tohum 42'de son teslim 548,50'den 566,60'a uzadı. Yerel modelin gerçek birden çok dalgalı davranışı garanti etmediğini gösterdiği için bu varyant teslim edilmedi. Son kod yeni kararları kalan son görev grubuna ve son dönüş/şarja sınırlar. Bu sınır deneyden öğrenilen genel bir kuraldır, tohum veya robot sayısına özel değildir.

## Karar mekanizması

- **Son görev grubu:** Tüm ihtiyaç biliniyorsa ve mevcut teklif dışındaki tüm görevler atanmış veya teslim edilmişse, 2.1/2.2 tekliflerinin kabul edilmediği dalgadaki aynı kovanın iki taşıyıcısının görevlerini takas etmek ve uygun, eşit ya da daha az geçmiş uçuşlu bir yedekle değiştirmek karşılaştırılır. En çok iki aday tam hesaplamadan geçirilir. Aynı görev kimlikleri ve iniş alanları korunur. Nominal ve stres takviminde teslim, sağlık kapsülü bazında teslim, hazır olma, ön şarj, toplam şarj ve enerji kötüleşmemelidir. Stres öngörüsü başlangıç/varış gecikmesi, şarj işi artışı ve gelen rezervasyonların hassasiyetini içerir; fiziksel simülasyona yeni olay eklemez.
- **Son dönüşler:** Tüm ihtiyaçlar atanmış ya da teslim edilmişse mevcut v2.2 planına karşı en fazla iki farklı aday tam hesaplanır. İlk aday aynı kovan içinde yakın, boş ve güvenli park noktalarını; ikinci aday uygun kovanlar arası terminal paylaşımını dikkate alır. Mevcut kuyruk, rezervasyonlar ve atanmış gidişlerin muhtemel dönüşlerini içeren/içermeyen iki tahmin kullanılır. Enerji, toplam hazır süreleri, son iniş ve son hazır ufku her iki tahminde de kötüleşmemelidir. Kapanışta ayrılmış park yerleri ve enerji rezervleri korunur. Önizlemede gerçek hava trafiği denetimi başarısızsa özgün v2.2 planına dönülür; yalnızca son seçilmiş teklif telemetriye kabul olarak yazılır.
- **Son şarj:** Tüm görevler teslim edildiğinde gerçek sıradaki tek robot için en fazla 12 örnek aday eski v2.1 uzun iş önceliğiyle karşılaştırılır. Nominal son hazır süresi, bütün sıranın toplam hazır süreleri ve iki deterministik stres senaryosunun ufukları kötüleşmemelidir. En az bir anlamlı model kazancı gerekir. Diğer bekleyenlerin sırası korunur; meşgul şarj noktaları kesilmez, boş şarj noktası bekletilmez, gerçek pil enerjisi değişmez. Hedefli ön şarj, keşif ve kurtarma işleri varsa kural çalışmaz.

Ağ bölünmesi, iletişim kesintisi, belirsiz yeni ihtiyaç ve kurtarma çalışmaları olduğunda normal yetki ve fiziksel denetimler korunur; yeni terminal kurallarının ilgili kapıları tekrar kontrol edilir. Tahmin edilen robot·saniye kazançları, son hazır olma süresi ve pil puanları farklı ölçülerdir; birbirine eklenmemelidir. Tahminler sonuç garantisi değildir.

## Kullanım ve tekrar

**Arıza deneyi → Çok hedefli optimizasyon → Başlat.** Standart planda önce Öngörülü filo planı seçeneğini aç. Görevler panelinde değerlendirilen/kabul edilen görev, dönüş, kuyruk teklifleri; trafik reddi, en son karar, tahminler ve gerçek süreler ayrı gösterilir. Olay geçmişi ve CSV'de ilgili kayıtlar yer alır.

```sh
npm test
npm run build
npm run objective
node scripts/multiobjective-sweep.js 1000 both 42 disrupted
node scripts/multiobjective-sweep.js 1000 both 17 stress
node scripts/multiobjective-sweep.js 36 both 42 clear
```

## Simülasyon deneyleri

Karşılaştırma [2.2 deneyleri](ongorulu-filo.md) ile aynı parametreleri kullanır. 36 robotta 100 kapsül ve üç şarj noktası, 500 ve 1.000 robotta 1.000 kapsül ve 12 nokta; üç kovan, aynı rüzgâr, radyo, ihtiyaç ve hava sahası ayarları. Disrupted: %20 paket kaybı, 18–45 sn hava sahası kısıtı, 20–60 sn ağ bölünmesi. Stress: aynı kesintiler, %50 paket kaybı. Clear: %20 paket kaybı, elle tetiklenen kesinti yok. 2.2 değerleri aynı parametrelerle önceki sürümde ölçüldü; v2.3'te 30 saniyelik toplu adımlarla fiziksel zaman ilerletildi. Testlerde farklı adım gruplarıyla deterministik tekrar da karşılaştırıldı.

| Robot | Tohum | Koşul | Son sağlık (iki sürüm) | Son teslim (iki sürüm) | 2.2 hazır | 2.3 hazır | 2.2 tüketim | 2.3 tüketim |
|---:|---:|---|---:|---:|---:|---:|---:|---:|
| 36 | 4 | disrupted | 139,93 | 257,17 | 297,10 | 297,10 | 3795,34 | 3795,34 |
| 36 | 17 | stress | 141,73 | 262,83 | 291,20 | 291,23 | 3763,89 | 3761,15 |
| 36 | 42 | clear | 143,30 | 257,37 | 286,27 | 285,63 | 3574,43 | 3569,74 |
| 500 | 42 | disrupted | 265,20 | 518,80 | 565,50 | 565,87 | 39310,67 | 39309,64 |
| 1000 | 17 | stress | 271,67 | 550,30 | 615,27 | 614,53 | 43224,89 | 43224,32 |
| 1000 | 42 | disrupted | 267,00 | 548,50 | 617,23 | 615,20 | 43271,27 | 43275,96 |

| Robot | Tohum | Koşul | Görev alan | Son dönüş | Teslim sonrası | Yüklenen | Tam dolum* | Görev aday/kabul | Dönüş aday/kabul/ret | Kuyruk aday/kabul |
|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 36 | 4 | disrupted | 33 | 269,10 | 39,93 | 3201,67 | 429,27 | 0/0 | 3/0/0 | 19/3 |
| 36 | 17 | stress | 33 | 276,50 | 28,40 | 3209,49 | 413,07 | 1/0 | 3/2/0 | 4/0 |
| 36 | 42 | clear | 33 | 270,63 | 28,27 | 3050,07 | 381,13 | 0/0 | 5/1/0 | 4/2 |
| 500 | 42 | disrupted | 497 | 542,10 | 47,07 | 34453,92 | 916,13 | 0/0 | 9/4/0 | 508/3 |
| 1000 | 17 | stress | 960 | 572,67 | 64,23 | 41189,37 | 1113,00 | 2/0 | 9/2/0 | 831/18 |
| 1000 | 42 | disrupted | 952 | 570,27 | 66,70 | 41417,86 | 1106,50 | 2/0 | 6/1/0 | 825/23 |

Zamanlar simülasyon saniyesi, tüketim uçuş ve radyo pil puanı, tam dolum* gerçek hazır bitişten sonra aynı kapasiteyle %100 dolum tahminidir. Görev alan benzersiz taşıyıcı sayısıdır. Son sağlık ve son teslim tüm altı koşuda önceki sürümle aynı kaldı. 500 robot hazır bitişi 0,37 sn, küçük stres koşulu 0,03 sn uzadı. 1.000 robot/tohum 42 hazır bitiş 2,03 sn erken ancak tüketim 4,69 pil puanı arttı (%0,011). Tohum 17/%50 kayıpta hazır bitiş 0,74 sn erken ve tüketim 0,57 pil puanı azaldı. 600 sn hedefi henüz sağlanmadı.

Altı final koşuda 3.300 kapsül ve 3.300 dönüş tamamlandı; çarpışma, arıza, hava sahası ihlali veya mahsur kalma gözlenmedi. Görev kimlikleri, fiziksel şarj, pil muhasebesi ve rezervasyonların kapanması doğrulandı; 96 taşıyıcı üst sınırı korundu. Yeni görev seçimi 5 adaydan 0, dönüş 35 adaydan 10, şarj 2.191 adaydan 49 kabul aldı; trafik reddi 0. Görev seçimi kazancı yalnızca kontrollü kabul testlerinde gösterildi. Bu altı koşu istatistiksel genellenebilirlik kanıtı değildir.

## Doğrulama ve sınırlar

- 356 otomatik test başarılı (2.2'ye göre 19 yeni test).
- Chromium 158 üzerinde 36 robotluk gösterim, 50. saniyede iki yeni sağlık kapsülü dahil 102/102 teslimat, 289,40 sn hazır bitiş, sıfır çarpışma; 1.000 robot açılışı, 96 kapasite sınırı, mobil 390 px arayüz, olay filtresi ve CSV (42 yeni koşullu sütun) doğrulandı. Tarayıcıda tam 1.000 robot operasyonu çalıştırılmadı; bu ölçümler Node.js üzerinden alındı.
- Gerçek robot donanımı, hava aracı uçuşu, şarj cihazları ve saha iletişimi doğrulanmış değildir. Bir sonraki hedef teslimatlar sürerken kapasiteyi artırmadan darboğaza neden olan kovan şarj iş yükünü daha doğru modellemek; ayrı tohum setlerinde doğrulamak.
