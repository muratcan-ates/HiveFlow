# HiveFlow 2.0 — Dinamik kovan kapasitesi

## Model

Bağımsız dalgalar 1.9 sürümünde her açık kovana yaklaşık eşit kapasite ayırıyordu. Yeni seçenek, ortak sınırı değiştirmeden o anda görev üstlenebilen kovanlara daha fazla taşıyıcı ayırabilir. Görevler bağlantı varken ortak doğrulanmış bekleme havuzundan alınır. Yalnızca henüz atanmadıkları sırada farklı bir kovan tarafından alınabilir. Ağ bölünmesinde mevcut yetki günlüğü korunur; uzak bir replikanın bekleme kuyruğu tahsis için okunmaz.

### Kapasite önerisi

- Başlangıçtaki kohort sayısı açık kovan sayısına ulaşana kadar nominal pay kullanılır. Ağ bölünmesinde de nominal pay korunur. Bu kural ilk raporlar ve uçuş rotaları oluşurken daha temkinli bir başlangıç sağlar.
- Bağlantı varken her kovanın aday ağırlığı, erişilebilir ve görev almaya hazır taşıyıcı sayısı, ilk nominal pay içindeki ortalama pil seviyesi, daha önce göreve çıkmamış taşıyıcılara verilen ek ağırlık ve açık hedef pedlerine sığabilen bildirilmiş işlerin ağırlıklı mesafesiyle hesaplanır.
- Birden fazla aday varsa önce mümkün olduğu kadar nominal pay korunur, ardından gerçek fazlalık deterministik oransal açık hesabıyla dağıtılır. Bir adayın payı nominal payın 1,5 katına yuvarlanmış sınırı aşamaz. Tek aday kaldığında en çok iki nominal payı kullanabilir. Başka bir kovanın yeterli sayıda hiç göreve çıkmamış taşıyıcısı varsa yeniden kullanılacak robotlar için ödünç pay sınırlanır. Son dönüşü devam eden bir kovanın kendi hazır taşıyıcılarıyla yakında doldurabileceği nominal yerleri korunur. Dönüşümlü sıra korunur.
- Toplam yükleme, ön şarj, uçuş ve dönüş rezervasyonları mevcut fiziksel sınırı aşamaz. 36 robotta 17, 1.000 robotta 96 taşıyıcıdır. Uçuş, enerji, iniş alanı ve görev tekilliği kontrolleri korunur.

### Dönüşte iş gücü paylaşımı

Bağlı ve erişilebilir boş taşıyıcı havuzu nominal payın altına inen bir kovan varsa normal dönüş planıyla alternatif bir plan karşılaştırılır. Alternatif, yakın güvenli park yeri, tahmini dönüş enerjisi, şarj takvimi ve hazır taşıyıcı eksiğini puanlar. Tahmini toplam eksikliği azaltması, tahmini toplam dönüş maliyetini ve hazır olma zamanlarının toplamını kötüleştirmemesi, en geç hazır olacak taşıyıcıyı geciktirmemesi ve en az bir tahmini fayda sağlaması gerekir. Aksi halde eski plan kullanılır. Bu değerler plan tahminleridir ve operasyonun gerçekleşen enerji/süre ölçümlerinden ayrıdır.

Dönüş yönlendirmesi görev sahipliğini değiştirmez. Teslim tamamlanınca robot başka bir kovanın şarj alanına yönlendirilebilir. Ağ bölünmesinde, radyo kesintisinde, özel kurtarma rotalarında ve kapanmanın zorunlu kıldığı yönlendirmelerde bu uyarlama yapılmaz. Park alanı ve enerji rezervasyonu fiziksel denetimden geçer.

## Nasıl çalıştırılır?

**Arıza deneyi → Dinamik kapasite → Başlat**. Görevler sekmesindeki Dinamik kovan kapasitesi paneli ayrılan toplam taşıyıcıları, taban pay üzerindeki tahsisleri, aday dönüş planlarını, seçilen uyarlı yönlendirmeleri ve kovan bazında dağılımı gösterir. Olay kaydı ve CSV dışa aktarımında ilgili bilgileri bulabilirsin.

Standart planda sürekli operasyon, üç kovan, etkin hava sahası, çok katmanlı irtifa ve göreve göre şarj seç. Eş zamanlı kovanlar ve Dinamik kapasite paylaşımı seçeneklerini aç. Her ikisi de varsayılan olarak kapalıdır.

```sh
npm test
npm run build
npm run dynamic
node scripts/dynamic-sweep.js 1000 both 42 disrupted
node scripts/dynamic-sweep.js 36 both 17 stress
node scripts/dynamic-sweep.js 36 both 42 clear
```

## Karşılaştırmalı deneyler

36 robotta 100 kapsül, 3 şarj noktası; 500 ve 1.000 robotta 1.000 kapsül, 12 şarj noktası. Rüzgâr, üç irtifa katmanı, komşularla uçuş planı, menzil 120, 300 ms paket gecikmesi, uyarlanabilir plan kanalı, radyo pil maliyeti, alt sürüler, lider seçimi, uyarlanabilir kalkış, göreve göre şarj, sağlık önceliği, otomatik ihtiyaç artışı ve radyo kesintisi aynı tutulur. Disrupted koşulunda %20, stress koşulunda %50 paket kaybı ve R1 18–45, ağ bölünmesi 20–60 saniyeleri arasında uygulanır. Clear koşulu %20 kayıp ve aynı otomatik olaylarla çalışır, R1 ve ağ bölünmesi elle uygulanmaz. Aynı tohumla iki mod karşılaştırılır.

| Robot | Tohum | Koşul | Kural | Görev alan | Son sağlık | Son teslim | Hazır bitiş | Tam dolum* | Ek koltuk | Dönüş paylaşımı | Uyarlı dönüş | Tepe | Tüketilen | Yüklenen |
|---:|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 36 | 4 | disrupted | Sabit pay | 33 | 140,13 | 268,40 | 305,97 | 421,80 | — | — | — | 17 | 3702,41 | 3124,74 |
| 36 | 4 | disrupted | Dinamik | 33 | 139,93 | 257,17 | 296,53 | 429,20 | 8 | 53 | 2 | 17 | 3807,88 | 3237,21 |
| 36 | 17 | stress | Sabit pay | 33 | 140,13 | 276,00 | 308,53 | 430,70 | — | — | — | 17 | 3688,41 | 3107,74 |
| 36 | 17 | stress | Dinamik | 33 | 141,73 | 262,83 | 292,60 | 408,10 | 9 | 55 | 2 | 17 | 3765,47 | 3210,80 |
| 36 | 42 | clear | Sabit pay | 33 | 143,80 | 290,03 | 321,70 | 448,87 | — | — | — | 17 | 3556,92 | 3008,25 |
| 36 | 42 | clear | Dinamik | 33 | 143,70 | 256,97 | 286,13 | 388,80 | 13 | 59 | 0 | 17 | 3547,54 | 2995,87 |
| 500 | 42 | disrupted | Sabit pay | 497 | 270,77 | 563,13 | 595,30 | 948,13 | — | — | — | 96 | 39102,30 | 34194,22 |
| 500 | 42 | disrupted | Dinamik | 497 | 270,77 | 551,10 | 585,13 | 930,70 | 26 | 552 | 0 | 96 | 39198,53 | 34489,16 |
| 1000 | 42 | disrupted | Sabit pay | 960 | 267,77 | 565,43 | 624,00 | 1117,20 | — | — | — | 96 | 44005,25 | 41994,96 |
| 1000 | 42 | disrupted | Dinamik | 960 | 267,77 | 565,43 | 624,00 | 1117,20 | 0 | 526 | 0 | 96 | 44005,25 | 41994,96 |

Zamanlar simülasyon saniyesi, enerji değerleri pil puanıdır. Tam dolum, göreve hazır bitişten sonra aynı şarj kapasitesiyle tam dolum devam ettirilirse oluşacak tahmindir. Ek koltuk, nominal payı aşan gerçek tahsislerin kümülatif sayısıdır. Dönüş paylaşımı bağlantı varken farklı bir kovana yönlendirilen robotların dönüş planı sayısıdır (normal planlarda da oluşabilir). Uyarlı dönüş bunun yeni kabul edilen alternatif planlara ait alt kümesidir; gerçekleşmiş iniş değil, seçilmiş rota kaydıdır.

Beş karşılaştırmalı senaryonun toplam on koşusunda 4.600 kapsül teslim edildi ve 4.600 taşıyıcı dönüşü gerçekleşti. Temas, robot kaybı ve hava sahası ihlali gözlenmedi. Deney betiği enerji muhasebesini, görev kimliği tekilliğini, boşalan rezervasyonları ve kapasiteyi doğrular. 36 robotluk üç koşulda hazır bitiş %3,09, %5,16 ve %11,06 kısaldı. Enerji değişimleri sırasıyla +%2,85, +%2,09 ve -%0,26 oldu. 500 robotta hazır bitiş %1,71 kısaldı, enerji %0,25 arttı.

1.000 robotta 624,00 saniyelik hazır bitiş ve 44.005,25 pil puanı tüketimi aynı kaldı. Filoda kullanılabilir ve hazır taşıyıcıların nominal payları yeterli olduğu için bu koşuda ödünç koltuk gerekmedi. Normal dönüş planlarında 526 farklı kovana yönlendirme gerçekleşti; yeni alternatif dönüş planlarından hiçbiri kabul edilmedi. Hedeflenen 600 saniye altı ve daha düşük enerji birlikte elde edilemedi.

### Reddedilen adaylar

Daha saldırgan bir kota deneyi 1.000 robotta ilk R1 kapatma isteğinin trafik denetiminden geçmemesine yol açtı. Nominal başlangıç eklendiğinde komut güvenle kabul edildi. Ancak yalnızca ağırlığa göre fazladan kapasite dağıtan ve diğer kovanların yakındaki dönüşlerini korumayan sonraki adayda 500 robotta hazır bitiş 605,80 saniyeye ve tüketim 39.613,80 puana çıkıyordu. Aynı saldırgan aday 1.000 robotta tohum 42 ile 612,37 saniye ve 40.289,84 puanla daha iyi sonuç verdi, ancak tohum 17 ve %50 kayıpta 617,33 saniye ve 43.326,64 puanlık sabit referansı 636,63 saniye ve 45.237,50 puana kötüleştirdi. Bu nedenle tek bir başarılı tohuma odaklanmak yerine son sürüm nominal yerleri ve yakın dönüşleri koruyarak yalnızca gerçekten kullanılmayan kapasiteyi paylaştırır. Denetim reddi atlatılmadı.

## Doğrulama

Son kaynakla 307 otomatik testin tamamı geçti. Dinamik kota testleri kapasite ve görev kimliklerini, ağ bölünmesini, yeni sağlık isteği ve robot kaybını, kovan kapanışı/açılışını, pilot saatinden bağımsız deterministik yürütmeyi ve 1.000 robotta ilk tur güvenliğini kapsar. Dönüş paylaşımı testleri alternatifin canlı planı değiştirmediğini, hazır havuz yeterliyse ek öneri yapılmadığını, fiziksel dönüş olaylarının kayıtla tutarlılığını ve kesinti sırasında devre dışı kalmayı doğrular. HTML gösteriminde iki ek istekle 102 kapsül 292,00 saniyede teslim edilip filo hazır oldu. Gerçek Chromium süreci mevcut ortamda çalışmadığı için CSS yerleşimi görsel olarak tekrar doğrulanmadı.

## Model sınırları

Kapasite ve alternatif rota önerileri simülatörün ortak durumuna dayanan hesaplamalardır. Uçuş denetimi merkezidir, model tamamen dağıtık donanım kontrolü değildir. Tahmini pil kazancı gerçek pil ölçümü değildir. Hava sahası denetimlerinin kabul ettiği koşullarda deneyler geçerlidir. Sonuçlar seçilen tohumlar ve varsayımlarla sınırlıdır. 600 saniye hedefine yönelik sonraki çalışma, son teslim ve tekrar hazır olma arasındaki 58,57 saniyelik dönüş/şarj kuyruğunu azaltmaya odaklanabilir.
