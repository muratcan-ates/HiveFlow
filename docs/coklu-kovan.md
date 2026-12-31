# 0.9 · Üç kovanla dağıtım ve arıza deneyi

## K2 kapanınca altı görev nereye gitti?

`index.html` dosyasında **Sürekli operasyon → Arıza deneyi → Kovan arızası** seç. **Başlat** düğmesiyle izle veya **Sonuca git** ile bitir. **Görevler → Kovan arızaları** altında kapanışı, altı yeni atamayı ve yeniden açılışı görebilirsin.

| Simülasyon zamanı | Gözlem |
|---:|---|
| 0 sn | 3 keşifçi görevde. 33 taşıyıcı K1, K2 ve K3 arasında eşit dağılmış durumda. Her kovanda 4 şarj noktası var. |
| 7–11 sn | Radyo kesintisi var. Açık bir kovan da bu sırada kablosuz mesaj alamaz. |
| 15 sn | K2 kapanır. 11 taşıyıcı parkta bekler. Altı yükleme yarıda kalır. Aktif şarj kapasitesi 12’den 8’e iner. |
| 22 sn | C bölgesine 10 ek kapsül gerekir. Başlangıçtaki 90 kapsülle toplam hedef 100 olur. |
| 53,53 sn | İlk grup döndükten sonra K1, 3–6 numaralı görevleri alır. K3, 34 ve 36 numaralı görevleri alır. |
| 105 sn | K2 yeniden açılır. Şarj kapasitesi 12’ye çıkar. |
| 272,00 sn | Son kapsül teslim edilir. Kalkış kovanına göre K1’den 11, K2’den 29 ve K3’ten 60 teslimat tamamlanmıştır. |
| 291,87 sn | Dönüş ve açık kovanlardaki şarjlar biter. 100 ayrı görev teslim edilmiş, 121 tam dolum yapılmıştır. |

Bu deneyde otomatik taşıyıcı arızası kapalıdır. K2 kapanırken robotlar yerde olduğu için altı **yeniden atama** ve sıfır **zorunlu rota değişimi** görülür. Dönüş sırasında yön değiştirmeyi ayrıca denemek için standart planı başlat. **Dönüşte** sayısı arttığında duraklat, haritada dönen bir robotun kovanını bul ve o kovanın **Kapat** düğmesine bas. Tekrar **Başlat** ile hareketi izle. **Aç** düğmesiyle kapasiteyi geri getirebilirsin.

## Kesinti sırasında görevler ve şarj

- **Yükleme sürüyorsa** aynı görev kimliğiyle yeniden atama beklenir. İlk uygun grupta bu işlere yeni taleplerden önce yer verilir. Bölgenin dağıtım payı ikinci kez düşülmez. Başka bir kovana atanan görev sayaçta görünür. Yeni kovanda eşdeğer bir kapsül bulunduğu varsayılır.
- **Taşıyıcı havadaysa** onaylanmış teslimat sürer. Teslimat kalkış kovanına, tam dolum gerçekleştiği kovana yazılır. Arızalı bir robotun bıraktığı kapsülün kurtarma görevi yeniden açılırsa kapsülün son konumu korunur.
- **Dönüş başladıysa** kapanan kovana dönen bir robot olması halinde tüm dönüş grubu bulunduğu konumdan yeniden planlanır. Kapanıştan etkilenen plan içinde kovanı değişen robotlar sayılır. Normal yük dengelemesi ayrı kaydedilir.
- **Şarj sürüyorsa** pil seviyesi sabit kalır. Kovan açıldığında aynı oturum devam eder. Bekleme süresi ilk sıraya girişten ilk şarja kadar geçen süreyi, aradaki kapanış dahil, kapsar. Kapalı bir kovanda arızalanan robot tekrar hizmete girmez.
- **Bağlantı kesilirse** park eden taşıyıcılar ve kapalı kovan radyo ağından çıkar. Yer istasyonları A, B ve C çalışmaya devam eder. Son açık kovan kapatılamaz. Taşıyıcı kalmazsa bekleme süresi sonunda `hubOffline`, tüm gruba pil rezervini koruyan yer bulunamazsa `noHub` ile eksik sonuç oluşabilir.

## İki dönüş kuralı

Her kovanın iniş yerleri, şarj noktaları ve kendi varış sırası vardır. Toplam şarj kapasitesi üçe bölünür. Artan noktalar K1’den başlayarak verilir. Örneğin dört nokta 2/1/1 paylaşılır. Kapalı kovandaki noktalar diğer kovanlara taşınmaz.

1. **En yakın** kuralı, merkezine uzaklığı en az olan erişilebilir açık kovanı tercih eder. Her robotun iniş noktası ayrı tutulur. Düşük pilli robotlar önce seçer. Bir pil puanı 24 harita birimine karşılık gelir. Planlanan inişte en az %8 pil kalmalıdır.
2. **Akıllı dönüş** her kovandaki dolumları, bekleyenleri ve aynı grupta daha önce yer ayrılan robotları hesaba katar. Her aday için tahmini yolculuk ile sıradaki ilk boş şarj noktasının zamanından daha geç olanına dolum süresini ekler. Dolum hızı saniyede 6 yüzde puandır.
3. Her iki kuralda da yol kesişmelerini azaltmak için hedefler takas edilebilir. Takas iki robotun da pil payını korur. İlk dağıtımda bir robot yersiz kalırsa önceki seçimlerin yerini değiştirerek tüm gruba yer bulmak denenir.
4. Akıllı dönüş, sırayı gözeten planı ve en yakın kovan planını **grup olarak** tekrar değerlendirir. En uzun yol tüm grubun varış süresini belirler. Aynı anda inenler kimlik sırasıyla şarja girer. Tahmini tam dolum zamanlarının toplamı küçük olan plan seçilir. Noktaların gerçek kullanımı varış sırasına bağlıdır.

Son karşılaştırma önemlidir. 100 robot ve 12 şarj noktasıyla, kovanlar açıkken yalnızca bireysel tahmin kullanan ilk denemede son teslim 950,73 sn sürdü. Grup karşılaştırması eklenince 756,40 sn sürdü. Bir sonraki kalkışı veya henüz raporlanmamış ihtiyacı önceden bilmeyen bu yöntem her durumda en erken teslimi garanti etmez.

## Ölçümler

Aşağıdaki çiftlerde 100 robot, 1.000 kapsül, karışık pil, yoğunluğa göre yaklaşma ve dengeli dans kullanıldı. Tüm koşullarda radyo kesintisi, 20. saniyede bir taşıyıcı arızası ve 22. saniyede ek gıda talebi açık. Son dört satırda K2 ayrıca 15–105. saniyeler arasında kapalı. Karşılaştırma satırları arasındaki tek ayar değişikliği dönüş kuralıdır.

| K2 | Toplam nokta | Kural | Ort. şarj bekleme | Son teslim | Operasyon sonu |
|---|---:|---|---:|---:|---:|
| Açık | 3 | En yakın | 178,05 | 2.400,17 | 2.756,30 |
| Açık | 3 | Akıllı | 107,64 | 1.914,60 | 2.068,67 |
| Açık | 12 | En yakın | 12,63 | 745,53 | 772,50 |
| Açık | 12 | Akıllı | 12,06 | 756,40 | 775,97 |
| Açık | 24 | En yakın | 4,94 | 706,87 | 738,60 |
| Açık | 24 | Akıllı | 4,94 | 706,87 | 738,60 |
| Kesintili | 3 | En yakın | 194,23 | 2.592,23 | 2.952,10 |
| Kesintili | 3 | Akıllı | 109,28 | 1.968,57 | 2.107,60 |
| Kesintili | 12 | En yakın | 15,62 | 776,20 | 817,27 |
| Kesintili | 12 | Akıllı | 12,78 | 756,27 | 795,77 |

Tüm süreler simülasyon saniyesidir. Bekleme ortalaması başlayan şarj oturumları üzerinden alınır. Operasyon sonu açık kovanların dönüş ve şarj işlerini bitirdiği andır. Elle kapalı bırakılan kovanlardaki robotlar parkta kalabilir.

Üç şarj noktası ve K2 arızasında akıllı dönüş son teslimi 623,66 sn, operasyonu 844,50 sn öne çekti. Tüm kovanlar açık ve 12 nokta varken ortalama şarj beklemesi azalmasına rağmen son teslim 10,87 sn gecikti. 24 noktada iki kuralın ölçülen süreleri aynıydı.

Tarayıcının 36 robot ve 100 kapsüllük standart planında, 12 nokta ve tüm kovanlar açıkken en yakın kuralıyla son teslim 258,90 sn, bitiş 277,77 sn sürdü. Akıllı dönüşle aynı iki süre 260,03 ve 278,53 sn oldu.

## Yeniden çalıştırma

Node.js 20 veya üzeriyle proje dizininde çalıştır.

```sh
node --test
node scripts/hive-sweep.js
node scripts/build.js
```

[Karşılaştırma betiği](../scripts/hive-sweep.js) yukarıdaki 10 koşuyu, iki standart planı ve ilk arıza deneyini çalıştırır. 13 koşuda 10.300 ayrı teslim, sıfır temas adımı ve en az 15,33 birim geçiş mesafesi ölçüldü. Modelin temas eşiği 12 birimdir. Betik şarj sıralarını olaylardan tekrar kurar, sahipleri ve sayaçları kontrol eder. [Planlayıcı testleri](../tests/hubs.test.js) ile [kesinti testleri](../tests/multi-hive.test.js) ek sınır durumlarını kapsar.

Tarayıcıda **Verileri indir** ile tek kovanda 88, üç kovan bağlı kaldığında 116 sütunlu CSV alınır. Son 28 sütun dönüş kuralını, etkin kapasiteyi, yeniden atamaları, zorunlu rota değişimlerini ve her kovanın sekiz ölçümünü içerir.

## Modelin sınırları

Bu deneyde üç tesis ortak bir görev kaydı kullanır. Bağlantı koptuğunda ayrı kayıtların nasıl çalıştığını [1.0 kesinti deneyinde](kovan-kesintisi.md) inceleyebilirsin. K1’in konumu, kapalı olduğunda da bölge sinyallerinin ortak uzaklık referansıdır. Radyo kesilse bile simülatör teslimatları anında kaydeder. Aynı düzlemi uçuş grupları sırayla kullanır. Üç kovanda en uzun rotaya göre zamanlanan uçuşlar, önceki tek kovan modunun sabit 22 saniyelik uçuşlarıyla doğrudan kıyaslanamaz. Bunlar belirli başlangıç koşullarının 2B simülasyon sonuçlarıdır. Gerçek uçuş donanımıyla doğrulama yapılmadı.
