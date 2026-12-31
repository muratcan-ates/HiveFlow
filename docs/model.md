# HiveFlow 0.1 modelinin sınırları ve ölçüm yöntemi

## Görev ataması

Operatör bir senaryo seçer. Yazılım bölge kotalarını en büyük kalan yöntemiyle tamsayıya çevirir. Böylece toplam talep, filodaki araç sayısına eşittir. Örneğin A öncelikli, 36 robotlu koşuda kotalar 22, 7 ve 7 olur. Başlangıç noktaları ve teslim yuvaları altıgen komşuluk oluşturacak şekilde dizilir.

Her robot için her bölgenin çekiciliği aşağıdaki gibi hesaplanır.

```text
puan = öncelik × boş teslim yuvası sayısı / (1 + bölgeye uzaklık)
```

En yüksek puanlı bölgeden bir yuva ayrılır. A öncelikli koşuda A için katsayı 2, diğerlerinde 1’dir. Sonra planlayıcı, eşleşmeleri ters düşen iki rotanın hedeflerini, toplam karesel mesafeyi düşürdüğü sürece takas eder. Bu adım hedefleri robotlar arasında değiştirebilir. Kotalar ve yuvaların benzersizliği korunur. **Bu sürümde toplam bölge talebini senaryo belirler.** Çekicilik hangi adayın çağrıldığını etkiler. Uçuş sırasında yeni talep algılanmaz ve yeniden atama yapılmaz.

## Hareket ve komşular

Motor her simülasyon saniyesini 30 eşit adıma böler. Uygulama, her görüntü karesinde geçen süreyi motora iletir. Çıkış ve varış arasındaki kılavuz noktalar zamana göre ilerler. Dar geçit modunda ayrıca açıklığın iki yanına geçiş noktaları konur. Bu açıklık önceden bilinir. Haritadaki yollar, su ve binalar çizimdir.

Bir komşunun görüntüsü hızla büyüdüğünde arıların verdiği tepkiyi [araştırma notlarında](ari-davranisi.md) ele aldık. Burada kamera yoktur. İki aracın konum farkına **r**, hız farkına **v** dersek, boyutu uzaklıkla ters orantılı bir nesnenin görünür büyüme hızının yaklaşık karşılığı şu olur.

```text
göreli büyüme = −(r · v) / (r · r)
```

Pozitif değer aralığın kapandığını gösterir. Motor 55 birim içindeki yaklaşan komşuların, hızları değişmezse önümüzdeki en fazla 3 saniye boyunca ne kadar yakın geçeceğine bakar. Tahmin edilen aralık ve yaklaşma oranı birlikte yavaşlama ve uzaklaşma tepkisini belirler. Kısa süreli hız dalgalanmalarını azaltmak için tepki yumuşatılır. Öndeki tek bir robotun durması yalnızca ani yavaşlama senaryosundaki deney koşuludur.

Arı çalışmalarından gelen fikir yerel tepki ve kaynak çekiciliğidir. Formasyon, katsayılar, merkezi planlama, zamanlama ve son kontrol bu yazılımın tasarım kararlarıdır. Bu değerler biyolojik sabitler veya fiziksel uçuş parametreleri değildir.

## Son kontrol ve teslimat

Araçlar 6 birim yarıçaplı disklerdir. İki merkez arasındaki 12 birim veya altı temas sayılır. Son kontrol her olası çift için bir zaman adımı içindeki doğrusal hareket boyunca en küçük uzaklığı hesaplar. 12,1 birimin altına inecek bir hareket varsa bir veya iki robotu bekletir. Yeni bir bekletme diğer çiftleri etkileyebildiği için denetim duraklamalar sabitlenene kadar tekrarlanır. Bu koruma, yaklaşma tepkisi kapalıyken de çalışır.

Hedef yuvasına bir birimden fazla uzak kalmayan taşıyıcı iniş durumuna geçer. Kapsülün temsili inişi 2–3 saniye sürer. Ardından teslimat tam bir kez sayılır ve taşıyıcı düzlemden çıkar. Dönüş rotası, irtifa veya kapsülün düşüş fiziği modellenmez. Rüzgâr, algılama hatası, haberleşme gecikmesi, dinamik engeller ve donanım kısıtları henüz yoktur.

## Sonuçları okuma

- **En az aralık** uygulanan hareketler boyunca iki robot merkezinin en küçük ayrımıdır. Harita birimlerinin metre karşılığı yoktur.
- **Müdahale** son kontrolün beklettiği robot adımlarının toplamıdır. Bir robotun bir saniye boyunca her adımda durdurulması 30 müdahale sayılabilir.
- **Temas** en az bir çiftin temas ettiği zaman adımlarını sayar. İkonların boyutu ekran okunabilirliği için abartılıdır. Sınırları görmek için katman menüsünden temas sınırlarını aç.
- **Karşılaştır** aynı ayarların iki bağımsız kopyasında yerel tepkiyi açıp kapatır. Her iki koşuda da komşu bilgisi kusursuz kabul edilir. Arayüzdeki simülasyon bu sırada duraklar.
- **CSV** ilk anı, simülasyonun her yeni saniyesinde görüntülenen ilk örneği ve indirme anını içerir. Tablolarda virgül ondalık ayracı, CSV’de noktalı virgül sütun ayracıdır.

Referans taramasında 800 sabit koşuda 40.400 kapsül teslim edildi. En uzun görev 33 simülasyon saniyesi sürdü. En düşük merkez mesafesi yaklaşık 12,100009 birimdi. Bu sonuç son denetimin 12,1 birimlik sınırına çok yakındır. Sıfır temas görülmesini geniş bir güvenlik payı olarak yorumlamamak gerekir.
