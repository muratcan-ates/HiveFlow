# Ağ ve batarya · HiveFlow 0.4

Bir robotun radyosunun susması, taşıdığı kapsülü bıraktığı anlamına gelmez. **Ağ ve batarya** senaryosunda onaylı görevler bağlantı kesilse de sürer. Arızalanan taşıyıcının görevleri ise yeni bir robot seçilene kadar açık kalır. Bu ayrım aynı kapsülün iki robota birden verilmesini önler.

## 36 robotla izle

`index.html` dosyasında **Ağ ve batarya**, **Karışık** ve **Yoğunluğa göre** seçeneklerini kullan. Otomatik arıza ile kesintiyi açık bırak. **Görevler → Ağ ve devir geçmişi → En iyi teklifler** bölümünde karar anındaki değerleri görebilirsin.

| Simülasyon zamanı | B·24 görevine ne oldu? |
| ---: | --- |
| 0,00 sn | Kovandaki ilk paylaşımda HF-036 görevi aldı. |
| 7,00 sn | Ağ kesildi. Robotlar onaylı görevlerini sürdürdü. |
| 8,00 sn | HF-036 arızalandı. Kapsül son konumunda kaldı. |
| 11,00 sn | 10 taşıyıcı doğrudan, 25 taşıyıcı başka robotlar üzerinden istasyonlara ulaştı. Teklif turu başladı. |
| 11,80 sn | HF-031 beş geçerli teklif arasında en kısa yolu bildirdi ve görevi sırasına aldı. |
| 30,80 sn | HF-031 kapsülü arıza noktasından aldı. |
| 41,33 sn | B·24 teslim edildi. Toplam 36 kapsülün her biri bir kez sayıldı. |

### 35 davetten neden beş teklif kaldı?

- **23 iletim yarıda kaldı.** Robotların hareketiyle davetin gittiği bağlantı yolunda en az bir hat koptu. Bu robotlar başka bir yoldan ağa bağlı kalabilir. Önceki yoldaki mesajları geçersiz sayıyoruz.
- **7 robotun pili yetmedi.** Kalan işlerini ve yeni teslimatı tamamladıklarında %8 rezervin altına ineceklerdi.
- **5 robot geçerli teklif verdi.** HF-031 için kapsülü alana kadar gidilecek yol 650,52 birim, ek teslimatın sonundaki tahmini pil %11,40 oldu.

**Kesinti 7–11 sn** işaretini kaldırınca aynı arızada HF-020 görevi uçuşun başlamasından 8,40 saniye sonra aldı. Görev sahibi 3,40 saniye erken belli oldu. Her iki koşuda da kurtarma uçuşu ilk dağıtımın bitmesini bekledi ve kapsülün alınmasına kadar 30,80 saniye geçti. Son teslim süreleri 41,07 ve 41,33 saniyeydi. Aradaki fark 30 Hz simülasyonda sekiz adımdır.

## Model

### İletişim

- Kovan ile A, B ve C istasyonları tek bir görev kaydı paylaşır. [İlk dağıtım](gorev-devri.md) kovanda tamamlanır. Ağ modeli sonraki devirlerde çalışır.
- Her adımda [radyo ağı](../src/radio.js), istasyonlardan başlayarak en az kablosuz geçiş gerektiren yolları bulur. Menzil 270 harita birimidir. Eşit sayıda geçişte daha kısa son bağlantı, ardından daha küçük aktarıcı kimliği seçilir. İnişi tamamlamış robotlar da mesaj aktarabilir.
- [Teklif turu](../src/network.js) açılırken bağlı robotlar ve yolları kaydedilir. Her geçiş tek yönde 0,20 saniye sürer. Turun süresi en uzun yolun gidiş dönüş süresidir. İki geçiş için bu süre 0,80 saniyedir. Davetin başlangıçtaki yolu tur boyunca açık kalmalıdır.
- Yoldaki bir robotun radyosu kapanırsa, robot arızalanırsa veya iki uç menzil dışına çıkarsa ilgili iletim iptal edilir. Yeniden bağlanan robot sonraki tura katılabilir. Geçerli yol kalmazsa yeni bağlantı beklenir. Tüm teklifler enerji nedeniyle elenirse 0,50 saniye sonra yeniden denenir.
- Tur sonunda görev hâlâ açıksa [görev devri](../src/relay.js) kalan işleri ve kapsüle uzaklığı hesaplar. En düşük yol maliyeti kazanır. Aynı adımda birden fazla karar verilirken her karar bir öncekinin oluşturduğu kuyruğu hesaba katar.

### Enerji

Başlangıç pili **Dolu** profilde %100, **Düşük** profilde %48’dir. **Karışık** profilde robot numarasına göre `55 + (17 × numara) mod 46` kullanılır. Aynı filonun tekrarlarında aynı robot aynı şarjla başlar.

Uçulan her 24 birim bir yüzde puan, kapsülün inişi de ilerlemesiyle orantılı olarak toplam bir yüzde puan tüketir. Duruşlarda gerçekleşmeyen hareket için pil düşülmez.

```text
kalan yol = mevcut ve sıradaki işlerin yolu + kapsüle yol + kapsülden hedefe yol
tahmini son pil = mevcut pil − kalan yol / 24 − kalan inişlerin maliyeti
```

Devralma için tahmini son pil en az %8 olmalıdır. Geri alma uçuşu başlamadan önce hesap güncellenir. Yol değişmiş ve enerji yetersiz kalmışsa görev yeniden açılır. Uçuş sırasında bir adım rezervi aşacaksa taşıyıcı önceki konumunda durur ve görevleri yeniden paylaşılır.

### Ne zaman eksik teslim görünür?

Sağlıklı robot kalmadıysa koşu hemen biter. Uçuşlar ve kuyruklar boşaldığında açık görev varsa radyoları açmak için beş simülasyon saniyesi vardır. Süre bitmeden uygun bir robot ağa dönerse teklifin ulaşması beklenir. Hiçbir açık işe enerji yetmiyorsa sonuç `energy` olur. En az bir açık iş için yeterli enerjisi olan robotlar yalnızca çevrimdışıysa sonuç `offline` olur. Birden fazla açık görev olduğunda ekranda filonun bu ortak sonucu gösterilir.

**Verileri indir** düğmesi bu senaryoda 34 sütunlu CSV üretir. Ortalama pil ve bağlantı oranının paydası arızasız robotları kapsar. Pil nedeniyle elenen robotlar aynı görev her açıldığında bir kez sayılır. Tekrarlanan turlar bu sayıyı artırmaz. Bir devir olayındaki davet, yarıda kalan iletim, pil elemesi ve geçerli teklif sayıları ise yalnızca kazananın belirlendiği tura aittir.

## Deneyleri tekrarla

Node.js 20 veya üstüyle proje klasöründe çalıştır.

```sh
node --test
node scripts/network-sweep.js
```

[Tarama](../scripts/network-sweep.js) 12, 36, 64 ve 100 robotu üç pil profili ve iki kesinti ayarıyla dener. Her birleşimde arızasız uçuş, 8. saniyede tek arıza ve buna ek olarak 9. saniyede HF-001 arızası sınanır. Böylece 72 koşu oluşur. Tek robotun arızalanması ve tüm radyoların kapatılması iki ayrı sınır deneyidir.

| Başlangıç durumu | Tam koşu / toplam | Teslim | Açık | Kurtarılan | Ortalama devir bekleme süresi |
| --- | ---: | ---: | ---: | ---: | ---: |
| Dolu, otomatik kesinti kapalı | 12/12 | 636 | 0 | 12 | 0,68 sn |
| Dolu, kesinti var | 12/12 | 636 | 0 | 12 | 3,64 sn |
| Karışık, otomatik kesinti kapalı | 12/12 | 636 | 0 | 12 | 0,68 sn |
| Karışık, kesinti var | 12/12 | 636 | 0 | 12 | 3,64 sn |
| Düşük, otomatik kesinti kapalı | 4/12 | 624 | 12 | 0 | — |
| Düşük, kesinti var | 4/12 | 624 | 12 | 0 | — |
| Tek robot arızalı | 0/1 | 0 | 1 | 0 | — |
| 12 robot, tüm radyolar kapalı, tek arıza | 0/1 | 11 | 1 | 0 | — |
| **Toplam** | **56/74** | **3.803** | **26** | **48** | — |

Bekleme süresi görevin açılmasıyla devrin onaylanması arasındadır. Ortalamaya yalnızca gerçekleşen devirler girdi. 18 koşuda eksik teslim bekleniyordu ve açık kalan görev sayıları doğrulandı. Bu 74 koşuda simülasyon temas kaydetmedi.

## Sınırlar

Bu bir 2B deneydir. Arızanın kesinti sırasında bile anında bilindiğini, kapsülün sağlam kaldığını ve istasyonların kayıtlarının her zaman tutarlı olduğunu varsayar. Uçuş yolları ve son mesafe denetimi ortak yürütülür. Bina gölgelemesi, parazit, bağımsız istasyonların kayıt uyuşmazlıkları, beklemedeki enerji tüketimi, şarj ve üsse dönüş modellenmez. Menzil, gecikme ve pil değerleri bu deney için seçildi. Gerçek robotlarda uçuş güvenliği veya donanım performansı bu sonuçlardan çıkarılamaz.
