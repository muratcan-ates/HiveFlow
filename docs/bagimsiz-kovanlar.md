# HiveFlow 1.9 — Bağımsız kovan operasyonları

## Model

Ortak dalga kuralında bütün kovanların önceki grubunun dönmesi beklenir. Yeni isteğe bağlı modda her açık kovan bir bağımsız taşıyıcı grubu ayırabilir. Grup yükleme, göreve göre ön şarj, kalkış, teslim ve dönüş aşamalarını kendi kovanının zamanlamasıyla tamamlar. Bir grup görevini bitirince diğer gruplar tamamlanmadan yenisi hazırlanabilir.

- Aynı anda en fazla üç grup vardır. Toplam ayrılmış taşıyıcı sayısı keşif sisteminin ortak dalga sınırını geçemez. Sınır `min(96, ceil((robot sayısı - 3) / 2))` ile hesaplanır. Örneğin 36 robotta 17, 1.000 robotta 96 taşıyıcıdır.
- Her kovan önce açık kovan sayısına göre hesaplanan payı kullanır. Kalan kapasite dönüşümlü biçimde tahsis edilir. Yüklenen, ön şarjdaki, bekleyen, uçan ve dönen taşıyıcılar bu sınır kapsamındadır.
- Hedef pedleri ve dönüş park yerleri ortak olarak rezerve edilir. Dönüş başka kovana yönlendirilirken geçiş tamamlanana dek iki park hakkı korunur. Keşif onayı ve katmanlara göre uçuş denetimi devam eder.
- Ağ bölünmesinde görev yetkisi mevcut yerel görev günlüğüne dayanır. Uzak kovanın doğrulanmamış işleri sahiplenilmez.
- Arıza sonrası kurtarma ve yedek keşif uçuşları aktif bağımsız grupların boşalmasını bekler. Bu aşamada ortak, özel kurtarma planı uygulanır. Güvenli enerji veya park çözümü olmayan kovan kapanışları reddedilir.
- Önceki tam şarj ve ortak dalga varsayılanları değiştirilmedi. Bağımsız seçenek etkin hava sahası, çok katmanlı uçuş, üç kovan, sürekli operasyon ve göreve göre şarj ile kullanılır.

## Tekrarlanabilir deneyler

36 robotlu koşuda 100 kapsül, 3 şarj noktası ve tohum 4 kullanıldı. 500 ve 1.000 robotlu koşulda 1.000 kapsül, 12 şarj noktası ve tohum 42 kullanıldı. Diğer ayarlar iki kalkış kuralında aynı tutuldu. Rüzgârlı saha, üç irtifa katmanı, komşularla plan paylaşımı, 120 birim iletişim menzili, uyarlanabilir radyo, radyo pil maliyeti, %20 paket kaybı, 300 ms gecikme, uyarlanabilir kalkış, mesajla lider seçimi, göreve göre şarj, otomatik yoğunluk ve radyo kesintisi ile acil sağlık önceliği etkinleştirildi. R1 kısıtlaması 18–45. saniyeler, ağ bölünmesi 20–60. saniyeler arasında uygulandı.

| Robot | Kalkış kuralı | Görev alan | Son sağlık | Son teslim | Hazır bitiş | Tam dolum* | Eşzamanlı grup | Örtüşme sn | Taşıyıcı tepe | Tüketilen | Yüklenen |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 36 | Ortak | 33 | 140,63 | 272,60 | 323,37 | 432,87 | — | — | — | 3542,96 | 2987,29 |
| 36 | Bağımsız | 33 | 140,13 | 268,40 | 305,97 | 421,80 | 3 | 254,73 | 17 | 3702,41 | 3124,74 |
| 500 | Ortak | 497 | 321,73 | 584,23 | 660,03 | 962,37 | — | — | — | 35962,91 | 33605,16 |
| 500 | Bağımsız | 497 | 270,77 | 563,13 | 595,30 | 948,13 | 3 | 544,47 | 95 | 39102,30 | 34194,22 |
| 1000 | Ortak | 997 | 299,13 | 594,57 | 694,87 | 1202,60 | — | — | — | 42881,14 | 40084,26 |
| 1000 | Bağımsız | 960 | 267,77 | 565,43 | 624,00 | 1117,20 | 3 | 547,63 | 96 | 44005,25 | 41994,96 |

Zamanlar simülasyon saniyesi, enerji değerleri pil puanıdır. Tam dolum, göreve göre hazır bitişten sonra aynı kapasiteyle tam doluma devam edilirse oluşacak tahmindir. Görev alan, teslim görevine çıkan farklı taşıyıcı sayısıdır. Hazır bitiş, tüm teslimatlar ve dönüşlerden sonra bir sonraki görev için gerekli pil düzeyine ulaşma anıdır. Örtüşme süresi, en az iki grubun ilk kalkışı gerçekleşmişken henüz tamamlanmadığı süredir. Taşıyıcı tepe, bağımsız modda aynı anda havaya ayrılmış en yüksek taşıyıcı sayısıdır.

Tüm koşular 4.200 kapsül ve 4.200 taşıyıcı dönüşüyle tamamlandı. Temas, robot kaybı ve saha ihlali gözlenmedi. Pil muhasebesi, görev kimliği tekilliği, kapatılan rezervasyonlar ve kapasite kuralları deney betiğinde doğrulanır. Bağımsız modda 36, 500 ve 1.000 robotla hazır bitiş süreleri sırasıyla %5,38, %9,81 ve %10,20 kısaldı. 1.000 robotla son sağlık teslimi %10,48 ve son teslim %4,90 daha erken gerçekleşti. Toplam uçuş ve radyo tüketimi sırasıyla %4,50, %8,73 ve %2,62 arttı. En büyük koşuda 997 kullanılabilir taşıyıcıdan 960'ı teslimat görevi aldı. Diğer 37 taşıyıcı teslimata çıkmadı.

## Canlı gösterim

**Arıza deneyi → Eş zamanlı kovanlar → Başlat** ile R1 kısıtlaması ve ağ bölünmesi elle uygulanmadan 36 robot ve 100 kapsüllük gösterim çalışır. Otomatik yoğunluk değişimi ve radyo kesintisi yine etkindir. Bağımsız modda 22 grup tamamlandı, 20 grup diğer bir grup tamamlanmadan ilk fiziksel kalkışını yaptı. Örtüşme 257,93 saniye, en yüksek eşzamanlı grup sayısı 3, ayrılan ve havadaki taşıyıcı tepe değeri 17 oldu. Üçüncü kovanın grubunun dönmesi 50,17. saniyede tamamlanır. Yeni grup 52,83. saniyede kalkmaya başlar. Birinci kovanın önceki dönüşleri 56,10. saniyede tamamlanır. Bu koşuda bağımsız mod 324,60 saniyede hazırken ortak mod 314,93 saniyede hazırdır. Yeni mod küçük ve daha az kesintili senaryolar için zorunlu değildir.

## Yeniden çalıştırma

Node.js 20 veya üzeri kullanılır.

```sh
npm test
npm run build
npm run parallel
node scripts/parallel-sweep.js 1000 both
node scripts/parallel-sweep.js 36 both clear
```

296 otomatik testin tamamı geçmiştir. Bağımsız gruplar, örtüşme, kapasite, acil görevler, yerel yetki, kovan kesintileri, robot kaybı, enerji ve eski ayar uyumluluğu kontrol edilir. Oluşturulan HTML ile DOM ve tuval üzerinden seçenekler, sayaçlar, görevler ve CSV sütunları doğrulanmıştır. Chromium kullanılamadığından son CSS yerleşimi gerçek tarayıcıda tekrar doğrulanmamıştır.

## Sınırlar ve sonraki çalışma

Bu sonuçlar belirtilen tohum ve model parametrelerine aittir. Gerçek uçuş süresi, gerçek elektrik tüketimi veya sahada güvenlik garantisi değildir. Kovan planlama ayrışır, ancak ortak hava sahası ve bazı rezervasyon denetimleri simülatörün merkezi durumuna dayanır. Gerçek dağıtık protokol, kurtarmanın paralel gruplarla birlikte yürütülmesi, dinamik kapasite payı, daha çok tohum ve üçten fazla kovan ileri çalışmalardır.
