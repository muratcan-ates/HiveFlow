# HiveFlow 2.6 — Enerji duyarlı fiziksel yer değiştirme

## Hedef

v2.5, bütün yardım teslimatları ve normal görev dönüşleri tamamlandıktan sonra kapsülsüz robotları az yüklü kovana taşıyarak şarj darboğazını azaltıyordu. 500/100 ve 1.000/100 robot/kapsül koşullarında hazır bitiş %27,44 ve %34,87 kısaldı; toplam tüketim sırasıyla %4,26 ve %13,16 arttı. Bir sonraki sürüm, mevcut hızlı modu korur ve ek bir enerji duyarlı planlama seçeneği sunar.

Fiziksel uçuşlar, gerçek batarya harcaması, port kapasitesi ve park alanları korunur. Önceki erken transfer varyantının teslimatları geciktirdiği görüldüğünden yeni yöntem de yalnızca teslimatlar ve normal dönüşler tamamlandıktan sonra çalışır. İlk hareketten önceki tüm görev kimlikleri ve zamanları eşlenmiş deneyde doğrulanır.

## 600 saniye hedefinin fiziksel alt sınırı

1.000 robot / 1.000 kapsül / 12 şarj portu deneyinde son görev dönüşü anındaki zorunlu kalan şarj işi, mevcut her taşıyıcının hedefi ile gerçek bataryası arasındaki farkın hizmet süresine dönüştürülüp 30 Hz model adımına yuvarlanmasıyla hesaplanır. Aktif şarj da dahildir. Pooled alt sınır, kalan işi bütün portlara mükemmel biçimde paylaştırarak bulduğumuz iyimser süredir. Fiziksel uçuş, bekleme, kovanlar arası ayrım ve sıralama kısıtları yokmuş gibi kabul edilir; gerçek sonuç bundan daha geç olabilir.

| Koşul | Son normal dönüş (sn) | Kalan iş (port·sn) | Kusursuz dağılım alt sınırı (sn) | 600 sn için eksiltilmesi gereken iş |
|---|---:|---:|---:|---:|
| Tohum 42 / %20 kayıp | 570,27 | 497,00 | 611,68 | 140,20 |
| Tohum 17 / %50 kayıp | 572,67 | 447,93 | 609,99 | 119,93 |

Her 1 port·sn, modelde 6 pil puanına karşılık gelir. Standart koşulda yaklaşık 841,2, stres koşulunda 719,6 pil puanı eşdeğeri işin daha erken tamamlanması veya hiç oluşmaması gerekir. Sabit kovan/şarj hedefleri altında yerel ideal sınırlar daha da yavaştır (614,72 ve 611,48 sn). Kuyruk sırasını değiştirmek tek başına 600 sn'ye ulaşamaz.

Bu koşullu bir matematiksel sınırdır; daha erken görev/şarj kararları, fiziksel port sayısı veya geçerli şarj hedefleri değişirse sayı yeniden hesaplanmalıdır. Yeni özellik bu sınırı aşmaya çalışarak teslimat öncesine müdahale etmez. Donanım veya gerçek afet performansı ölçümü değildir.

## Algoritma

v2.5 terminal ve fiziksel güvenlik koşulları korunur. En çok 24 adayın nominal ve iki stres tahmini karşılaştırılır. Muhafazakâr enerji E=max(1,allowance,flightCost), hedef port sayısı p ve şarj hızı r ise tahmini en küçük filo kuyruk kazancı E/(r*p) saniyeden az olduğunda aday ekonomik olarak elenir. Kalanlar kazanç/enerji oranı ile sıralanır. Gerçek enerji, planlanan enerji, tahmini filo kazancı ve ekonomik retler ayrı kaydedilir. 1,5 kat eşik ön deneyde 1.000/100 hazır bitişi 317,20 saniyeye çıkardı; bu yüzden fiziksel 1 kat eşik seçildi. Tohuma özgü kural yoktur.

## Son karşılaştırmalar

Aynı talep, filo büyüklüğü, tohum ve koşul ile v2.5 hızlı transfer kuralı ile v2.6 enerji duyarlı seçenek karşılaştırıldı. `clear` elle eklenen kesintilerin olmadığı koşul, `disrupted` standart kesintili koşul, `stress` %50 paket kayıplı stres koşuludur.

| Robot/kapsül · tohum/koşul | Sağlık / son teslim / normal dönüş (sn, her iki sürüm) | Hazır bitiş 2.5 → 2.6 (sn) | Transfer 2.5 → 2.6 | Transfer tüketimi 2.5 → 2.6 (pil puanı) | Toplam tüketim 2.5 → 2.6 (pil puanı) |
|---|---|---:|---:|---:|---:|
| 36/100 · 4/disrupted | 139,93 / 257,17 / 269,10 | 297,10 → 297,10 | 0 → 0 | 0,00 → 0,00 | 3795,34 → 3795,34 |
| 36/100 · 17/stress | 141,73 / 262,83 / 276,50 | 291,23 → 291,23 | 0 → 0 | 0,00 → 0,00 | 3761,15 → 3761,15 |
| 36/100 · 42/clear | 143,30 / 257,37 / 270,63 | 285,63 → 285,63 | 0 → 0 | 0,00 → 0,00 | 3569,74 → 3569,74 |
| 500/100 · 42/disrupted | 49,10 / 76,33 / 84,90 | 151,53 → 167,90 | 27 → 17 | 173,46 → 103,97 | 4243,53 → 4174,01 |
| 500/100 · 17/stress | 48,40 / 77,50 / 86,87 | 152,50 → 168,07 | 25 → 19 | 164,00 → 114,76 | 4257,43 → 4208,16 |
| 500/100 · 42/clear | 46,33 / 76,80 / 86,10 | 123,83 → 124,33 | 11 → 9 | 73,51 → 60,60 | 3505,01 → 3492,08 |
| 1.000/100 · 42/disrupted | 46,43 / 75,73 / 86,40 | 230,93 → 229,87 | 75 → 74 | 539,52 → 516,60 | 4642,67 → 4619,74 |
| 1.000/100 · 17/clear (ayrılmış doğrulama) | 46,43 / 73,60 / 84,03 | 201,33 → 198,50 | 55 → 54 | 408,31 → 408,60 | 3782,63 → 3782,87 |

Sekiz eşlenmiş deneyde görev kalkışı, teslim ve normal dönüş olayları birebir aynı kaldı. Beş transfer etkin koşulda toplam transfer 193'ten 173'e; fiziksel transfer enerjisi 1358,80'den 1204,53 pil puanına (%11,35 azalma) indi. Bu, yalnızca tabloda yer alan deneylerin toplamıdır; yeni algoritma her koşulda enerji azaltmayı garanti etmez. Ayrılmış 1.000/100 tohum 17 koşulunda hazır bitiş 2,83 sn iyileşirken transfer enerjisi yaklaşık %0,07 arttı; toplam tüketim 0,24 puan arttı. Standart 500/100'de hazır bitiş 16,37 sn uzadı; 1.000/100 standart koşulda 1,06 sn kısaldı. Bu ödünleşim nedeniyle v2.5 hızlı seçenek korunur, enerji duyarlı seçenek varsayılan kapalıdır.

### Tam talep kontrolü

v2.6 tam talep koşularında güvenli ya da ekonomik transfer yoktu; sonuçlar önceki v2.5 ölçümleriyle aynı kaldı.

| Robot/kapsül · tohum/koşul | Son sağlık (sn) | Son teslim (sn) | Normal dönüş (sn) | Hazır bitiş (sn) | Toplam tüketim (pil puanı) | Transfer |
|---|---:|---:|---:|---:|---:|---:|
| 500/1.000 · 42/disrupted | 265,20 | 518,80 | 539,10 | 565,40 | 39290,94 | 0 |
| 1.000/1.000 · 42/disrupted | 267,00 | 548,50 | 570,27 | 615,20 | 43275,96 | 0 |
| 1.000/1.000 · 17/stress | 271,67 | 550,30 | 572,67 | 613,00 | 43223,18 | 0 |

## Kullanım ve doğrulama

```bash
npm run efficiency
node scripts/efficiency-sweep.js 500 100 42 disrupted both
node scripts/efficiency-sweep.js 1000 100 17 clear both
node scripts/efficiency-sweep.js 1000 1000 42 disrupted efficiency
npm run terminalbound
npm test
npm run build
```

Arayüzde **Arıza deneyi → Enerji duyarlı yer değiştirme → Başlat** 500 robot, 100 kapsül, 12 port, tohum 42 olan elle kesintisiz örneği açar. Gerçek motor bu örnekte 124,33 sn'de hazır oldu; 100/100 kapsül teslim edildi, 100 normal dönüş ve 9/9 fiziksel transfer tamamlandı, çarpışma ve hava sahası ihlali olmadı. Görevler paneli tahmini filo ufku farkını, planlanan maliyeti, ölçülen fiziksel uçuş tüketimini ve ekonomik eşikte elenen adayları ayrı gösterir. Dört enerji duyarlı CSV alanı yalnızca ilgili özellik açıkken eklenir.

Nihai tek HTML dosyanın gömülü kodları, 124 DOM VM kontrolü, gerçek motorlu örnek, seçenek hiyerarşisi ve CSV satır bütünlüğü doğrulandı. Chromium yürütülebilir dosyası bulunmadığından görsel masaüstü/mobil tarayıcı testi yapılamadı; mobil CSS yapısı ve HTML erişilebilirlik/kimlik bağlantıları statik olarak denetlendi. Bu, gerçek robot donanım testi değildir.
