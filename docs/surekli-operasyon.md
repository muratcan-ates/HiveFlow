# 0.7 · Sürekli operasyon

**Bir taşıyıcı ne zaman ikinci kez yola çıkabilir?** İlk görevinin teslim kaydı kapandıktan sonra grubuyla birlikte kovana döner. Kendi yerine iner, şarj sırasına girer ve pili tamamen dolunca yeni bir görev alabilir. Kovan, raporlanan talebi karşılamak için hazır taşıyıcılarla bu döngüyü tekrarlar.

[0.8’deki arıza deneyleri ve dengeli dağıtım](dayaniklilik.md) bu temel model üzerinde çalışır.

## Bir robotu iki uçuş boyunca izle

**Sürekli operasyon** senaryosunda **Tek kovan** seç. 36 robot, 100 kapsül, 12 şarj noktası, karışık pil, dans sinyali ve yoğunluğa göre yaklaşma seç. Otomatik arıza, kesinti ve ek gıda ihtiyacını açık bırak. Haritadan veya robot listesinden **HF-004**’ü seç. **Görevler** ekranında robotun durumunu ve kapsül kayıtlarını karşılaştır.

| Zaman | HF-004’ün yaptığı işlem | Pil |
| ---: | --- | ---: |
| 0,00 sn | İlk dolum için bir şarj noktasına bağlanır. | %77,00 |
| 3,83 sn | Dolum tamamlanır. | %100 |
| 16,00 sn | İki saniyelik yüklemeden sonra A·3 kapsülüyle kalkar. | %100 |
| 41,30 sn | A·3 teslim edilir. | %72,42 |
| 63,37 sn | Kendi başlangıç noktasına döner ve doluma başlar. | %45,84 |
| 72,40 sn | Yeniden görev alabilir. | %100 |
| 99,57 sn | İkinci grupta C·62 kapsülüyle kalkar. | %100 |
| 124,83 sn | C·62 teslim edilir. İlk görevin kaydı korunur. | %75,20 |

Aynı koşuda **HF-028** 20. saniyede arızalanır. HF-036, A·5 kapsülünü 20,40’ta devralır. Önce ilk grubun dönüşünü bekler. Kapsülü 63,83’te arıza noktasından alır ve 75,57’de A’ya ulaştırır. Böylece görev devriyle fiziksel teslimatın ayrı zamanlarda gerçekleştiğini görebilirsin.

## Hedef nasıl belirleniyor?

- Toplam sayının üçü keşif robotudur. [Keşif ve yardım](kesif-ve-yardim.md) senaryosundaki tarama, bağlantı, tekrar iletim ve sinyal kuralları kullanılır. Kovan yalnızca ulaşan raporlar için görev açar.
- Paneldeki hedef planlanan toplam kapsül sayısıdır. Otomatik artış açıksa bunun aşağı yuvarlanmış onda biri 22. saniyeye ayrılır. Örneğin 100 kapsülde ilk üç rapor 30’ar görev açar. C’nin ikinci raporu 10 yeni görev ekler. Otomatik artışı kapatırsan 100 talebin tümü başlangıçta sahadadır.
- **+2** hem bölgenin ihtiyacını hem genel hedefi iki artırır. Rapor beklerken bölgesel sayılar ile genel hedef farklı olabilir. Elle eklemeler dahil sınır 1.200 kapsüldür.
- Hedefin tamamı teslim edildiğinde taşıyıcıların son dönüş ve dolumları beklenir. **Son teslim** son kapsülün bırakıldığı andır. **Kovan hazır** son dönüş ve dolum tamamlandığında simülasyonun bittiği andır. Gözlemciler bölgelerinde kalır.

## Yükleme, uçuş ve şarj

1. Başlangıç pili %85’in altında olan taşıyıcılar kalkıştan önce sıraya girer. Diğerleri hazır bekler. Şarj noktaları ilk geleni alır. Aynı adımda varanlar robot numarasına göre sıralanır.
2. İlk yükleme en erken 14. saniyede başlar. Her grupta başlangıçtaki taşıyıcı sayısının yukarı yuvarlanmış yarısına kadar taşıyıcı yer alır. Radyo bağlantısı bulunan hazır araçlardan önce daha az kalkış yapmış olanlar, eşitlikte daha yüksek pili olanlar, sonra küçük robot numarası seçilir.
3. Bölge dağılımı **Dans sinyali**, **Dengeli dans** veya **Sırayla** kuralıyla belirlenir. Robotlar teslim noktaları için teklif verir. İki saniyelik yüklemeden sonra her robot bir kapsülle kalkar. Grup aynı teslim noktasını iki kez kullanamaz. Sonraki gruplar boşalan noktaları yeniden kullanabilir.
4. Son teslimini bitiren grup birlikte döner. Dönüş, gerçek iniş konumundan her robotun ayrı kovan noktasına doğru 22 saniyeye planlanır. Her adımda iki araç arasındaki en yakın geçiş denetlenir. Dönüşlerde de mesafe pil tüketir. Her 24 birim uçuş bir yüzde puan, her tam bırakma bir yüzde puan harcar. %8 rezervin altına düşürecek hareket durdurulur ve robot arızalı sayılır.
5. Her nokta saniyede 6 yüzde puan doldurur. Dolum %100’e ulaşınca nokta boşalır. Diğer robotlar dolumdayken hazır bir grup yola çıkabilir. **Yeni yük** daha önce uçmuş bir taşıyıcının yeni bir kapsülle kalkışını sayar. Kurtarma uçuşunda kapsül sahadan alınır.

## Şarj sırası ne kadar geciktiriyor?

Aşağıdaki dört koşuda yalnızca şarj noktası sayısı değişti. Filo 36 robot, hedef 100 kapsül. Her koşuda 21 başlangıç dolumu ve 100 dönüş sonrası dolum gerçekleşti.

| Nokta | En uzun sıra | Ortalama bekleme | En uzun bekleme | Son teslim | Kovan hazır |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 26 | 163,19 sn | 236,73 sn | 768,70 sn | 1.026,47 sn |
| 4 | 17 | 13,38 sn | 37,33 sn | 372,07 sn | 403,67 sn |
| 12 | 9 | 2,18 sn | 9,50 sn | 371,57 sn | 403,60 sn |
| 24 | 0 | 0,00 sn | 0,00 sn | 371,57 sn | 403,60 sn |

Ortalama, şarjı başlayan her oturumun sırada geçirdiği süre üzerinden hesaplanır. Beklemeden başlayanlar ve başlangıç dolumları dahildir. En uzun sıra, boş noktalar doldurulduktan sonra bekleyen en yüksek robot sayısıdır.

Dört noktadan 12’ye çıkmak ortalama beklemeyi 11,20 saniye kısalttı. Son teslim yalnızca 0,50 saniye öne geldi. Bunun nedeni uçuş sırasıdır. Sonraki grup ancak önceki grup döndüğünde kalkabilir. Kuyrukta daha az zaman geçirmek her zaman daha erken uçuş sağlamaz.

## Arızayı farklı anlarda dene

| Devre dışı bırakılan robot | Beklenen sonuç |
| --- | --- |
| Kapsül yükleyen | Kapsül hâlâ kovandadır. Aynı görev numarasıyla yeniden atanır. |
| Kapsülle uçan veya teslimatı henüz onaylanmamış olan | Kapsül son konumunda kalır. Bağlı ve uygun bir taşıyıcı alma, teslim ve dönüş enerjisini hesaba katarak teklif verir. |
| Başka robotun kapsülünü devralan | Kapsülü henüz almamışsa ilk konum korunur. Almışsa son taşıyıcının konumu kullanılır. |
| Teslimden sonra dönen | Daha önce tamamlanmış teslimat tekrar açılmaz. |
| Sırada veya şarjda olan | Sıradan çıkarılır. Boşalan noktaya ilk bekleyen geçer. |

**Radyoyu kapat** çalışır durumdaki robotu yeni atamalardan çıkarır. Onaylı uçuşlar sürer. Ulaşılamayan raporlar, yeterli taşıyıcı kalmaması veya kalıcı bağlantı kaybı eksik teslimle sonuçlanabilir.

## Doğrulama ve sınırlar

```sh
node --test tests/operation.test.js
node scripts/operation-sweep.js
node --test
node scripts/build.js
```

[Deney betiği](../scripts/operation-sweep.js) şarj sırasını olay kayıtlarından yeniden kurar. Her görev için tek teslimat, son sahip, kalan pil, bitiş konumu ve sayacın kayıtlarla uyumu kontrol edilir. [Birim testleri](../tests/operation.test.js) ardışık iki adım arasında en yakın geçişi ve pil tüketimini ayrıca hesaplar. Tek kovanda **Verileri indir** tüm olayları 88 sütunlu CSV dosyasına yazar. Hızlandırma görüntülenen kareleri azaltabilir. Fizik adımı her zaman saniyenin 1/30’udur.

Bu modelde uçuş grupları aynı hava sahasını sırayla kullanır. Kurtarma uçuşları ayrı yapılır. Dolum noktaları aynı hızda çalışır, yükleme için sınırsız paralel kapasite ve yeterli stok varsayılır. Yerdeki robotlar uçuş düzleminin dışındadır. Pil modeli rüzgâr, yük kütlesi, bekleme tüketimi veya sıcaklığı içermez. Deneyler temsili haritadaki sabit koşullara aittir. Gerçek donanım kapasitesi ve saha güvenliği için ölçüm yapılmamıştır.
