# HiveFlow 2.5 — Kovanlar arası fiziksel yer değiştirme

## Amaç

2.4'te port sayısı değiştirilmeden şarj yükü dengelendi. 1.000 robot / 1.000 kapsül / 12 port standart kesintili senaryosunda tüm taşıyıcıların hazır olma süresi 615,20 sn idi. 600 sn hedefine ulaşmak için yeni kural, şarj sırasındaki uygun robotun daha az yüklü kovana görev içermeyen fiziksel uçuşunu değerlendirir.

Başlangıçta 1.000 robot, tohum 42, K1/K2/K3 kuyruğunda 300/99/117 robot ve yaklaşık 1.092/160/200 port·sn bekleyen şarj işi vardır. Ancak yalnızca bu farkı azaltmak tüm görevin hızlanacağını göstermez: trafik, radyo, konum ve sonraki görev seçimi değişebilir.

## Reddedilen ilk yaklaşım: erken uçuş

İlk prototipte sağlık işi beklemiyorken ve ağ bütünken yoğun kuyruktan daha az yüklü kovana görev öncesi gerçek uçuşlar yapıldı. Altı eşlenmiş deneyde uçuşlar tamamlandı, ancak teslimat gecikti. Özellikle 500 robotta hazır bitiş de geriledi. Bu yaklaşım yayımlanan kural değildir.

| Robot · tohum / koşul | 2.4 son teslim (sn) | Erken transfer son teslim (sn) | 2.4 hazır (sn) | Erken transfer hazır (sn) | Transfer |
|---|---:|---:|---:|---:|---:|
| 36 · 4 / kesinti | 257,17 | 263,50 | 297,10 | 289,47 | 1 |
| 36 · 17 / %50 kayıp | 262,83 | 282,70 | 291,23 | 297,67 | 1 |
| 36 · 42 / elle kesintisiz | 257,37 | 262,37 | 285,63 | 280,57 | 1 |
| 500 · 42 / kesinti | 518,80 | 543,53 | 565,40 | 577,73 | 5 |
| 1.000 · 17 / %50 kayıp | 550,30 | 554,53 | 613,00 | 613,53 | 5 |
| 1.000 · 42 / kesinti | 548,50 | 559,47 | 615,20 | 608,73 | 9 |

1.000 standart deneyde fiziksel transferlerin toplam maliyeti 55,76 pil puanı ve 44,80 robot·sn; 6,47 sn hazır kazancı olsa bile son sağlık 3,70 sn, son teslim 10,97 sn kötüleşti. Yerel enerji ve kuyruk kazancı tek başına yeterli hedef değildir. Öncelik gerçek yardım teslimidir; nihai seçenek yalnızca bütün hedef kapsüller teslim edildikten sonra çalışır.

## Yayımlanan güvenli mod

- Varsayılan kapalıdır. Dinamik şarj yükü seçeneğini gerektirir. Bütün hedef görevlerin teslim edilmesi ve normal görev dönüşlerinin kapanması beklenir; bilinen sağlık işi, aktif kurtarma, ağ bölünmesi/karartması, çevrimdışı kovan ya da bekleyen ağ rezervasyonu varsa yeni transfer başlatılmaz.
- En yoğun kovanın kuyruğunda en az port sayısının dört katı robot ve tahmini en geç hazır ufkunda en az 25 sn; hedef kovana göre en az 6 sn fark gerekir. Şarj sırasının başındaki iki port dalgası, aktif şarj ve görevli robotlar korunur. Bir robot en çok bir kez taşınabilir.
- Yakındaki fiziksel olarak boş iniş alanları geometrik olarak kısa listeye alınır. Saniyede en çok 24 kesin aday incelenir. Nominal ve iki stres tahmininde taşınan robotun hazır zamanı en az 5 sn iyileşmeli, global en geç hazır ufku azalmalı ve hedefteki mevcut/öngörülen iş bir simülasyon adımından fazla gecikmemelidir. Nominal ek şarj işi en çok 2,5 port·sn ve temkinli tahminde 4 port·sn; rota tahmini en çok 12 sn, 14 pil puanıdır. Batarya rezervi artı 1 puan korunur.
- Trafik planlayıcı kesin zamanlanmış rotayı mevcut uçuşlarla çakışmadan ve öngörülen 2 sn gecikme payı/temkinli enerji bütçesi içinde onaylarsa kaynak kuyruktan çıkarılır, hedef fiziksel pad ve gerçek şarj rezervasyonu alınır. Kaynak pad, varışa kadar başka robota tahsis edilmez. Ortak hava sahası limitinin içinde en çok dört eşzamanlı transfer; saniyede en çok bir yeni transfer.
- Transfer sırasında gerçek konum ve irtifa değişir, uçuş/radyo harcaması bataryadan düşer. Kapsül, görev, teslimat veya normal dönüş kaydı üretilmez. Kovan kapanırsa güvenli alternatif varsa gerçek rota yönlendirilir; arıza halinde transfer ve rezervasyon sonlandırılır. Ret halinde önceki robot ve kuyruk durumu korunur.
- Gerçek enerji (pil puanı), robot·sn ve varış/kayıp sayısından ayrı olarak öngörülen bireysel hazır zaman farkı ölçülür. Bu tahmini farkların toplamı, operasyon süresinden doğrudan çıkarılamaz.

## Nihai karşılaştırmalar

Aynı hedef, başlangıç, tohum, ortam ve kesinti takvimi ile eşlenmiş deneyler. Kesinti: 18 sn hava sahası kısıtı, 20 sn ağ bölünmesi, 45/60 sn geri açma; stress %50 paket kaybı, normal %20. Elle kesintisiz koşul, sadece bu elle tetiklenen kesintileri kaldırır.

| Robot / kapsül · tohum/koşul | Son sağlık (sn) | Son teslim (sn) | Normal son dönüş (sn) | 2.4 hazır (sn) | 2.5 hazır (sn) | Transfer |
|---|---:|---:|---:|---:|---:|---:|
| 36/100 · 4 / kesinti | 139,93 | 257,17 | 269,10 | 297,10 | 297,10 | 0 |
| 36/100 · 17 / %50 kayıp | 141,73 | 262,83 | 276,50 | 291,23 | 291,23 | 0 |
| 36/100 · 42 / elle kesintisiz | 143,30 | 257,37 | 270,63 | 285,63 | 285,63 | 0 |
| 500/1.000 · 42 / kesinti | 265,20 | 518,80 | 539,10 | 565,40 | 565,40 | 0 |
| 1.000/1.000 · 17 / %50 kayıp | 271,67 | 550,30 | 572,67 | 613,00 | 613,00 | 0 |
| 1.000/1.000 · 42 / kesinti | 267,00 | 548,50 | 570,27 | 615,20 | 615,20 | 0 |
| 500/100 · 42 / kesinti | 49,10 | 76,33 | 84,90 | 208,83 | 151,53 | 27 |
| 1.000/100 · 42 / kesinti | 46,43 | 75,73 | 86,40 | 354,57 | 230,93 | 75 |

Her koşulda son sağlık, teslim, normal dönüş zamanları eşlendi. Altı standart koşulda enerji de birebir aynı kaldı; yeterli güvenli aday olmadığından transfer yapılmadı. Yoğun başlangıç şarj kuyruğu devam ederken teslimatların erken tamamlandığı iki kısa-talep koşulunda davranışın devreye girdiği gözlendi.

| Robot / kapsül | Hazır kazanım (sn / %) | Toplam tüketim 2.4 → 2.5 (pil puanı) | Gerçek transfer enerjisi | Transferlerin toplam robot·sn | Tepe eşzamanlı |
|---|---:|---:|---:|---:|---:|
| 500/100 | 57,30 / %27,44 | 4069,95 → 4243,53 (+%4,26) | 173,46 | 138,33 | 4 |
| 1.000/100 | 123,64 / %34,87 | 4102,91 → 4642,67 (+%13,16) | 539,52 | 422,70 | 4 |

Sekiz nihai koşuda 3.500 kapsül ve normal dönüş tamamlandı; 102 fiziksel transferin tamamı ulaştı. Çarpışma, hava sahası ihlali ve robot kaybı yok. Kimlikler, rezervasyonlar ve batarya muhasebesi doğrulandı. Bu sonuçlar gerçek saha performansı değil, simülasyon sonuçlarıdır. 1.000 kapsüllü standart senaryoda 600 sn hedefi hâlâ karşılanmadı; kısa talepteki kazanç, yüksek talebe genellenemez. Ek enerji bedeli dolayısıyla mod isteğe bağlıdır.

## Tekrar ve arayüz

```sh
npm test
npm run build
npm run relocation
node scripts/relocation-sweep.js 1000 both 42 disrupted
node scripts/relocation-sweep.js 500 both 42 disrupted 100
node scripts/relocation-sweep.js 1000 both 42 disrupted 100
node scripts/relocation-sweep.js 1000 both 17 stress
```

380/380 otomatik test geçti (5 planlama, 5 fiziksel entegrasyon eklendi). Kontrollü terminal kuyruğu testinde gerçek uçuş, farklı pad, rezervasyon, arıza, bağlantı kesintisi ve atomik ret doğrulandı. Bu test yükü sıfır görevli kontrollü başlangıçtır; gerçek teslimat deneylerinden ayrı tutulur. Chromium'da 102/102 teslimat, mobil görünüm, CSV alanları ve erken transfer yapılmaması kontrol edildi; transfer olayı gösterimi ayrı sentetik arayüz verisiyle de doğrulandı.

**Arıza deneyi → Kovanlar arası yer değiştirme → Başlat**. Transferi görmek için 500 veya 1.000 taşıyıcı içeren ve 100 kapsüllü kısa-talep koşulunu tercih et; normal koşulda kabul garantisi yoktur. Görevler panelinde hareketleri, gerçek maliyetleri ve tahminleri; olay filtresinde başlangıç/varış/kayıp; CSV'de 17 ek alanı incele.
