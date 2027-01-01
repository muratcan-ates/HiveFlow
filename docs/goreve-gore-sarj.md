# 1.8 · Göreve göre şarj ve öncelikli yardım

## Amaç

1.7 ölçümlerinde büyük filoların son kapsülden sonra şarj yuvalarını uzun süre işgal ettiği görüldü. Yeni seçenek taşıyıcının bir sonraki görevine hazırlanmasını hedefler. Tam dolumu isteyen kullanıcı eski kuralı seçebilir.

## Kurallar

- Park konumundan en uzak bölgeye göre hazırlık hedefi belirlenir. Rüzgâr, irtifa değişimi, kapsül bırakma, radyo payı ve sekiz puanlık pil rezervi bütçeye katılır. Her somut görevde gidiş-dönüş hesabı güncellenir.
- Görev için ek şarj gerekiyorsa sıradaki boş noktaya öncelikle kabul edilir. Devam eden dolum kesilmez. Daha uzun keşif ve kapsül kurtarma görevleri gerekirse tam dolum bekler. Kurtarma görevini normal radyo ihalesi verir.
- Dönüş planı boş park yeri, sıra, kullanılan şarj noktası ve tahmini randevuları dikkate alır. Gerçek şarj, fiziksel iniş ve şarj noktasına kabul ile başlar. Geciken robot boş bir noktayı kullanabilir. Arıza ve rota değişikliği önceki randevuyu iptal eder.
- Sağlık malzemesi A bölgesidir. Yalnızca alınmış ihtiyaç raporları kullanılır. Su ve gıda dört seçim boyunca atlanırsa öncelik kazanır. İki bölge aynı anda öncelik kazanırsa bekleme sayısı daha büyük olan önce seçilir. Bölünmüş ağlarda yalnızca kendi kovanına ulaşan raporlar kullanılır.
- Dalga üst sınırı 96 taşıyıcıdır. Üç kovanda toplam 1.500 fiziksel park yeri aynı saha üzerinde bulunur. Kapanış sırasında mevcut ve gelecekteki dönüş için enerji ile park yeri uygunluğu kontrol edilir. Güvensiz kapanış reddedilir.
- Operasyon bitişi son teslim, dönüş ve gereken şarj işlemlerini kapsar. Göreve göre şarj tamamlandıktan sonra tüm sağ taşıyıcıları aynı kapasitede %100'e tamamlamanın süresi ayrıca tahmin edilir. Gerçek pil seviyeleri değişmez. Kapalı kovanda eksik şarj varsa tahmin üretilmez.

## Tekrar üretme

```sh
node --test --test-concurrency=4
node scripts/energy-sweep.js
node scripts/energy-sweep.js 1000 full mission urgent
node scripts/build.js
```

Küçük örnek 36 robot, 100 kapsül, 3 şarj noktası ve tohum 4 içerir. Büyük iki filo 1.000 kapsül, 12 şarj noktası ve tohum 42 ile koşar. Aynı filo içindeki üç koşunun başlangıç ayarları şarj ve acil tercih dışında aynıdır. Rüzgâr, üç irtifa, uyarlı kalkış, yerel plan, %20 plan paketi kaybı, 300 ms gecikme, 120 birim komşu menzili, radyo pil maliyeti, alt sürüler, mesajla lider seçimi ve otomatik C talep artışı açıktır. 18–45. saniyelerde R1 ve 20–60. saniyelerde kovanlar arası bölünme elle uygulanır. Benchmark otomatik arıza kullanmaz. Arıza ve kovan kapanması ayrı test edilir.

## Dokuz karşılaştırma koşusu

Süreler saniye, enerji değerleri pil puanıdır. Son bölgesel teslim ve operasyon bitişi ayrı tutulur. Taşıyıcı sayısı farklı görev alan robot sayısıdır.

| Filo | Kural | Taşıyıcı | Sağlık | Su | Gıda | Son teslim | Dönüş | Bitiş | Tam dolum* | Kısmi çıkış | Rezervasyon | En uzun sıra | Yüklenen | Tüketilen |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 36 | Tam | 33 | 262,47 | 257,17 | 258,17 | 262,47 | 283,80 | 321,47 | 321,47 | — | — | 18 | 4270,49 | 3635,16 |
| 36 | Görev | 33 | 255,33 | 257,90 | 250,93 | 257,90 | 274,83 | 318,20 | 423,70 | 95 | 97 | 14 | 2735,44 | 3357,11 |
| 36 | Görev + acil | 33 | 140,63 | 270,50 | 272,60 | 272,60 | 289,07 | 323,37 | 432,87 | 95 | 98 | 14 | 2987,29 | 3542,96 |
| 500 | Tam | 497 | 562,07 | 567,97 | 556,77 | 567,97 | 596,83 | 669,50 | 669,50 | — | — | 311 | 47589,93 | 36512,60 |
| 500 | Görev | 497 | 566,37 | 570,47 | 563,33 | 570,47 | 591,90 | 641,63 | 950,47 | 922 | 986 | 237 | 31408,25 | 34532,92 |
| 500 | Görev + acil | 497 | 321,73 | 584,23 | 576,00 | 584,23 | 611,30 | 660,03 | 962,37 | 922 | 985 | 237 | 33605,16 | 35962,91 |
| 1000 | Tam | 997 | 600,60 | 600,90 | 597,97 | 600,90 | 625,70 | 914,87 | 914,87 | — | — | 638 | 65064,76 | 42727,43 |
| 1000 | Görev | 997 | 578,23 | 576,63 | 574,67 | 578,23 | 605,87 | 661,87 | 1169,30 | 822 | 959 | 516 | 38024,24 | 40915,62 |
| 1000 | Görev + acil | 997 | 299,13 | 594,57 | 591,40 | 594,57 | 622,23 | 694,87 | 1202,60 | 822 | 966 | 516 | 40084,26 | 42881,14 |

*Tam dolum sütununda görev şarjı açıkken süre, operasyon bitişi sonrasında aynı fiziksel şarj kapasitesiyle devam edildiği varsayımına dayanır. Tam şarj kuralında gerçek süredir.*

Dokuz koşuda 6.300 kapsül ve dönüş kaydı doğrulandı. Her koşuda benzersiz görev kimlikleri, şarj noktasının kullanımı, rezervasyon sayacı, gerçek şarj süresi, enerji dengesi ve pil rezervi kontrol edildi. Temas veya saha ihlali kaydedilmedi.

- 1.000 robotta görev şarjıyla son teslim 22,67 sn ve görev hazırlığı 253,00 sn öne geldi. Acil öncelikle sağlık teslimatı 301,47 sn daha erken tamamlandı. Operasyon bitişi 220,00 sn öne geldi. Tam dolum tahmini 287,73 sn gecikti. Acil modda pil tüketimi yaklaşık %0,36 arttı.
- 500 robotta acil sağlık gönderisinin son teslimi 240,34 sn öne geldi. Tüm kapsüllerin son teslimi 16,26 sn gecikti. Görev şarjı tek başına operasyon bitişini 27,87 sn öne aldı.
- 36 robotta acil sağlık teslimi 121,84 sn erken gerçekleşti. Toplam bitiş 1,90 sn gecikti.

### Hazır örnek

Tarayıcıdaki Göreve göre şarj deneyi aynı 36 robotu kullanır. Elle uygulanan R1 ve bölünme takvimi içermez. Bu nedenle yukarıdaki 36 robot deneyinden süreleri farklıdır. 100 kapsülün 30 sağlık kapsülü 120,10 saniyede, son kapsülü 257,97 saniyede teslim edildi. Gerçek operasyon bitişi 314,93 saniye, tam dolumun varsayımsal bitişi 406,60 saniye. 110 kısmi şarj işlemi, 96 kısmi pille kalkış ve 94 kullanılmış rezervasyon kaydedildi. 25 dönüşte farklı kovan seçildi, üç ek şarj işlemi gerçekleşti.

## Sınırlar

Şarj doğrusal ve sabit hızlı modellenir. Isı, akım, pil kimyası, ağırlığa bağlı tüketim ve gerçek şarj donanımı modellenmemiştir. Pil puanları gerçek batarya kapasitesi değildir. Randevular merkezi simülatör kayıtlarıyla hesaplanır. Kapasite ve uçuş çakışmaları merkezde denetlenir. Sonraki operasyon için gerçek bir ikinci görev dalgası başlatılmaz. Uzun süreli bağlantı veya kovan kesintisinde erişilebilir taşıyıcı kalmazsa bekleme eşiğinden sonra eksik teslim sonucu oluşabilir. Farklı kayıp dizileri ve saha düzenleri ayrı sınanmalıdır.
