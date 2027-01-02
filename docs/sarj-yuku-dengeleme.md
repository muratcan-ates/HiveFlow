# HiveFlow 2.4 — Dinamik şarj yükü dengeleme

## Darboğaz ve hedef

2.3 ile 1.000 robot/1.000 kapsül/12 port senaryosunda hazır bitiş 615,20 sn, %50 paket kaybında 614,53 sn idi. Sağlık ve normal teslim gecikmesini artırmadan 600 sn altını hedefliyoruz. Fiziksel donanımı artırmak veya sanal şarj kredisi vermek yerine her kovanın port süresini, bekleyen işini ve bilinen dönüşlerini ölçüp uygun son görev/dönüşleri yeniden değerlendiriyoruz.

2.3'ün aynı kesintili koşulundaki tanılamada 20. saniyede K1'de 278 bekleyen ve yaklaşık 1.021,3 port·sn kalan şarj işi, K2'de 42/84,7 ve K3'te 62/125,2 vardı. Son teslim sonrası, 600. saniyede K1/K2/K3'te yaklaşık 26/58,7/55 port·sn iş kaldı (normal tohum 42). Kovanların yük profili zamanla değişiyor.

### Beş sabit dağılım ön deneyi

Aynı 12 porta farklı sabit başlangıç dağılımları verildi; bunlar teslim edilen algoritma değil, ayrı 2.3 model deneyleridir. 1.000 robot/tohum 42, aynı kesinti ve paket kaybı.

| K1/K2/K3 port | Son sağlık (sn) | Son teslim (sn) | Hazır bitiş (sn) | Tüketim (pil puanı) |
|---|---:|---:|---:|---:|
| 4/4/4 (2.3 referans) | 267,00 | 548,50 | 615,20 | 43275,96 |
| 5/3/4 | 267,30 | 547,63 | 622,70 | 43762,46 |
| 5/4/3 | 269,63 | 579,90 | 631,83 | 44512,79 |
| 6/3/3 | 270,90 | 548,23 | 630,00 | 43839,88 |
| 3/4/5 | 275,23 | 548,63 | 619,57 | 43188,84 |
| 3/5/4 | 274,13 | 540,07 | 612,17 | 42549,86 |

3/5/4 son teslim ve hazır bitişi kısaltırken son sağlık teslimini 7,13 sn geciktirdi; diğer dağılımlar hazır bitişi kötüleştirdi. Teslim edilen sürüm fiziksel dağılımı korur. Portlar kovanlar arasında ışınlanmaz. Taşınabilir cihaz modellenirse fiziksel yer değiştirme, kurulum, enerji ve işgal kısıtları ayrıca gerekir. İkinci bir ayrı deneyde son dalga daha küçük ve birden çok erken dönüşe bölündü; standart 1.000 robot 614,40 sn, stres 613,00 sn fakat son teslim 551,60 sn (1,30 sn gecikme), 500 robot 567,07 sn (1,67 sn gecikme). Bu varyant da teslim edilmedi.

## Yeni algoritmalar

- **Son görev eşleştirmesi:** Önceki kabul edilmiş 2.1–2.3 kararlarına dokunmaz. Kalan son doğrulanmış işler için iki sınırlı aynı kovan ekibi/görev eşleştirmesi; nominal ve gecikmeli yük projeksiyonlarında aynı kapsül kimliği, iniş noktası, geçmiş görev adaleti, sağlık teslimi, rezerv ve şarj hedefi korunur. Modelde port başına yeni şarj işi azalmalı; enerji ve hazır olma kötüleşmemeli. `balanceDispatch` olayı ve aday sayısı ayrı tutulur.
- **Son dönüşleri dengeleme:** Bütün işler atanmış/teslim edilmiş ve ağ bütünken gerçek boş parklar arasında en çok 48 tam aday tahmin edilir; iki genişlikli, en fazla üç hareketlik arama. Bir kovanı rahatlatan seçili robotlar, diğer robotlar için yerel enerji tasarrufu ile eşleştirilebilir. Adaylar mevcut kuyruk/rezervasyon ve bilinen gidiş tahminlerinin dahil edildiği/edilmediği nominal ile iki stres takvimi üzerinden karşılaştırılır. Tahmini enerji, toplam hazır süreleri ve en geç iniş kötüleşmemeli; en geç hazır ufku ve kovanlar arası fark her takvimde azalmalı. Trafik önizlemesinde reddedilirse eski plan korunur. Yalnızca nihai kabul `balanceReturn` olayı olarak yazılır.
- **Şarj gözlemlenebilirliği:** Gerçek çevrimiçi port meşgul ve boş süreleri 30 Hz model adımlarında birikir. Her simülasyon saniyesinde bekleme ve aktif şarj işinin kalan süresi ve port başına yükü örneklenir, bilinen dönüşlerle tahmini dolum ufku hesaplanır. Bölünme/karartmada global tahmin askıya alınır; örnekleme rezervasyon, pil, kuyruk ve trafik kararlarını değiştirmez. Son örnek bitişte alınır. Fiziksel port·sn ile tahmini saniye ayrıdır. İlk örnek saniye 1'de alındığından tepeler örneklenmiş değerlerdir; bir saniye içindeki anlık tepe farklı olabilir.

Önceki güvenli kurallar korunur. Yeni seçimler deneysel ve varsayılan kapalıdır; sadece son işlere uygulanır. Tahminler gerçek kazanım garantisi değildir.

## Kullanım ve tekrar

**Arıza deneyi → Dinamik şarj yükü → Başlat.** Standart planda Çok hedefli optimizasyon seçeneğinden sonra yeni seçeneği aç. Görevler panelinde her kovanın gerçek bekleme yükü, tepe kuyruk, meşgul/boş port süresi ve tahmini şarj ufkunu; karar olaylarını ve CSV'de 48 yeni koşullu alanı incele.

```sh
npm test
npm run build
npm run chargebalance
node scripts/charge-balance-sweep.js 1000 both 42 disrupted
node scripts/charge-balance-sweep.js 1000 both 17 stress
node scripts/charge-balance-sweep.js 36 both 42 clear
```

## Altı karşılaştırmalı deney

Aynı [2.3 deney parametreleri](cok-hedefli-optimizasyon.md): 36 robotta 100 kapsül/3 port, 500 ve 1.000 robotta 1.000 kapsül/12 port; aynı fizik, rüzgâr, radyo, ihtiyaç ve güvenlik kuralları. Disrupted: %20 kayıp, 18–45 sn R1 kısıtı ve 20–60 sn ağ bölünmesi; stress: aynı kesintiler ve %50 kayıp; clear: %20 kayıp, elle tetiklenen kesinti yok. 2.3 satırları önceki aynı parametreli ölçümlerdir.

| Robot | Tohum | Koşul | Son sağlık (iki sürüm) | Son teslim (iki sürüm) | 2.3 hazır | 2.4 hazır | 2.3 tüketim | 2.4 tüketim |
|---:|---:|---|---:|---:|---:|---:|---:|---:|
| 36 | 4 | disrupted | 139,93 | 257,17 | 297,10 | 297,10 | 3795,34 | 3795,34 |
| 36 | 17 | stress | 141,73 | 262,83 | 291,23 | 291,23 | 3761,15 | 3761,15 |
| 36 | 42 | clear | 143,30 | 257,37 | 285,63 | 285,63 | 3569,74 | 3569,74 |
| 500 | 42 | disrupted | 265,20 | 518,80 | 565,87 | 565,40 | 39309,64 | 39290,94 |
| 1000 | 17 | stress | 271,67 | 550,30 | 614,53 | 613,00 | 43224,32 | 43223,18 |
| 1000 | 42 | disrupted | 267,00 | 548,50 | 615,20 | 615,20 | 43275,96 | 43275,96 |

| Robot | Tohum | Koşul | Son dönüş | Görev aday/kabul | Dönüş aday/kabul/ret | Örnek | Tepe port yükü | K1/K2/K3 tepe kuyruk |
|---:|---:|---|---:|---:|---:|---:|---:|---:|
| 36 | 4 | disrupted | 269,10 | 1/0 | 16/0/0 | 298 | 51,10 | 9/5/5 |
| 36 | 17 | stress | 276,50 | 0/0 | 0/0/0 | 292 | 51,10 | 9/5/5 |
| 36 | 42 | clear | 270,63 | 0/0 | 10/0/0 | 286 | 37,83 | 9/4/7 |
| 500 | 42 | disrupted | 539,10 | 0/0 | 113/1/0 | 566 | 136,29 | 145/39/48 |
| 1000 | 17 | stress | 572,67 | 1/0 | 110/1/0 | 613 | 279,87 | 299/97/115 |
| 1000 | 42 | disrupted | 570,27 | 2/0 | 32/0/0 | 616 | 279,93 | 299/97/115 |

Altı koşuda 3.300 kapsül ve 3.300 dönüş tamamlandı; son sağlık ve son teslim süreleri 2.3 ile eşit. Tüm görev kimlikleri, gerçek uçuş ve radyo pil muhasebesi, rezervasyonların kapanması, fiziksel portlar ve 96 taşıyıcı sınırı doğrulandı. Çarpışma, hava sahası ihlali veya mahsur kalma gözlenmedi. 500 robot 0,47 sn öne geçti ve tüketim 18,70 pil puanı düştü; 1.000 robot/%50 paket kaybı 1,53 sn öne geçti ve tüketim 1,14 pil puanı düştü. Standart 1.000 robot ve üç küçük koşu aynıdır. 600 sn hedefi hâlâ karşılanmadı.

1.000 robot/tohum 42 için gerçek çevrimiçi port kullanım süreleri:

| Kovan | Meşgul port·sn | Boş port·sn | Tepe bekleyen | Örneklenmiş tepe iş (port·sn) |
|---|---:|---:|---:|---:|
| K1 | 2426,03 | 34,77 | 299 | 1119,70 |
| K2 | 2212,40 | 248,40 | 97 | 247,50 |
| K3 | 2280,30 | 180,50 | 115 | 277,70 |

Toplam yeni görev adayı 4, kabul 0. Yeni dönüş 281 adaydan 2 kabul; trafik önizleme reddi 0. Görev eşleştirme kazancı yalnızca hedefli testte doğrulandı; gerçek altı koşuda kabul olmadı. Büyük filoda portların meşgul olduğu zaman toplamının 12'ye bölümü yaklaşık 576 sn; dengeli çalışma teorik alt sınırı henüz sağlanmıyor. Model ölçümü fiziksel saha doğrulaması değildir. Altı koşu istatistiksel genelleme sağlamaz.

## Doğrulama

- 370/370 otomatik test (14 yeni), deterministik zaman adımları, fiziksel enerji, görev kimliği, ağ bölünmesi ve kayıp taşıyıcıdan kurtarma.
- Chromium 158: 36 robot, 50. saniyedeki iki ek sağlık kapsülü dahil 102/102 teslimat, 289,40 sn hazır bitiş, 262,67 sn son teslim, sıfır çarpışma; 1.000 robot başlangıç ve 96 taşıyıcı sınırı; 390 px mobil görünüm, olay filtresi ve 48 yeni koşullu CSV sütunu doğrulandı. 1.000 robot tam operasyonları Node.js üzerinden ölçüldü.
- Gerçek robot, şarj cihazı ve saha iletişimi doğrulanmadı. Sonraki öncelik şarj bekleyen robotların daha erken dengelenmesi için fiziksel, zaman/enerji maliyetli kovanlar arası yeniden yerleşim modelinin veya erken şarj stratejisinin ayrı test edilmesi.
