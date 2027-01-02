# HiveFlow 0.2 modelinin sınırları ve ölçüm yöntemi

Bu sayfa 0.2 ile gelen dört karşılaştırma senaryosunu anlatır. 0.3’teki [görev devri senaryosu](gorev-devri.md) ilk atamayı tekliflerle yapar. Devralma uçuşları için ayrıca rota ayırır. 0.4’teki [ağ ve batarya senaryosu](ag-ve-batarya.md) devralma kararına iletişim gecikmesini, kopan bağlantıları ve kalan enerjiyi ekler.

0.5’teki [kovana dönüş senaryosunda](kovana-donus.md) robotlar yarım kalan kapsüller için yeniden teklif vermeden önce kovanda şarj olabilir. Bu sayfadaki uçuş kurallarına tek şarj noktası, dönüş uçuşları ve bekleme sırası eklenir.

0.6’daki [keşif ve yardım senaryosunda](kesif-ve-yardim.md) üç robot tarama yapar. Taşıyıcılar yalnızca kovana ulaşan raporlardaki taleplere göre görevlendirilir. Kapsül sayısı uçuş sırasında değişebilir.

0.7’de [sürekli operasyon](surekli-operasyon.md) senaryosu keşif uçuşlarını çoklu şarj noktaları ve yeni kapsül yükleme döngüsüyle birleştirir. Aynı taşıyıcı birden fazla görev tamamlayabilir.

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

Pozitif değer aralığın kapandığını gösterir. Motor yaklaşan iki komşunun hızları değişmezse önümüzdeki en fazla 3 saniye içinde ne kadar yakın geçeceklerini tahmin eder. Ani yavaşlama deneyinde başlangıçta en önde bulunan bir robot 9. saniyede durur. Simülasyon zamanı 11,5 saniyeye ulaştığında yoluna devam edebilir. Bu deneyde gecikmeyi kapatan robotların hızı 75 birim/sn ile sınırlıdır.

## Yoğunluğa göre tepki

**Sabit (0.1)** model, 55 birim içindeki yaklaşan komşuların uzaklaştırma vektörlerini toplar. Her bileşeni sınırlar ve yumuşatır. Öndeki riskli komşular için fren uygular. **Kapalı** modda kılavuz hareketi yerel düzeltme olmadan son denetime gider. **Yoğunluğa göre (0.2)** modu aşağıdaki sırayla karar verir.

1. Her robot, teslimatını henüz tamamlamayan ve kendisine en çok 55 birim uzaktaki diğer robotları sayar. Her komşunun puana katkısı mesafeyle doğrusal azalır. Tam sınırdaki komşu sayılır ve sıfır ağırlık alır. Uçuş ve inişteki robotlar gözlenir. Bir sonraki karar aynı zaman adımına ait konumlar ve hızlarla verilir.
2. Kılavuzun istediği ilerleme yönünde komşunun öne doğru uzaklığı **a** ve yana uzaklığı **b** hesaplanır. Yalnızca öndeki ve takip payının içine doğru ilerlenen komşular ileri hızı sınırlayabilir. Birden çok sınır varsa en düşük hız tavanı seçilir.
3. Ek takip payı, duraklama yokken seyrek ortamda sıfırdan kalabalıkta 2 birime kadar büyür. Takip süresi 0,2 ile 0,5 saniye arasında değişir. Böylece aynı kapanan boşlukta robot daha kalabalık bir ortamda daha erken yavaşlayabilir.
4. Yandan kesişen iki robot birbirini önde görebilir. Kılavuzun istediği hız 1 birim/sn üzerindeyken tavan 1 birim/sn altına düşerse robot her adımda ek payın 1/30’unu geri alır. Diğer adımlarda aynı hızda eski paya döner. Bu ayar sadece ek 0–2 birimlik payı etkiler. Son denetimin 12,1 birimlik sınırı her zaman aynıdır.

```text
ρ = min(1, Σ(1 − uzaklık / 55) / 5)
takip payı R = 14 + 2ρ × (1 − birikmiş duraklama adımı / 30)
takip süresi T = 0,2 + 0,3ρ
kalan boşluk = a − √(R² − b²)                 (a > 0 ve |b| < R)
ileri hız tavanı = max(0, komşunun ileri hızı + kalan boşluk / T)
```

Örneğin 27,5 birim uzaktaki tek bir komşunun yoğunluk puanına katkısı 0,1’dir. On komşu aynı uzaklıkta olursa puan 1’e ulaşır. Puan bir doluluk yüzdesi olarak ölçülmedi. Arayüzdeki %100, seçilen ölçeğin üst sınırıdır.

Yaklaşma riski yumuşatılarak seyrek ortamlarda küçük bir ek fren oluşturur. Öndeki bir araç hız tavanını belirlerken, aracın hareketine ve yanal uzaklığa göre sınırlı bir yan hareket de uygulanabilir. Duran komşuya karşı bu yan hareket sıfırdır. Kalabalık arttıkça izin verilen yan hareket azalır. İleri hız tavanı sadece ileri bileşen içindir.

`create({ count: 100, scenario: 'braking', mode: 'density' })` varsayılan uyarlı modeli kullanır. Diğer seçenekler `fixed` ve `off` değerleridir. Eski kodlardaki açık `adaptive: true` ve `adaptive: false` seçimleri sırasıyla `fixed` ve `off` ile eşleşir. `mode` ve `adaptive` birlikte verilemez. Deneylerde `densityOverride` ile 0–1 arasında sabit bir girdi seçilebilir. Komşu puanlarının ölçümü bu durumda da sürer.

## Araştırmayla bağlantı

- [Arı davranışı araştırmaları](ari-davranisi.md) geçici lider takibi, yaklaşma tepkisi ve kaynak çekiciliği için başlangıç noktası oldu.
- [Soma ve arkadaşları (2023)](https://arxiv.org/abs/2307.08568) yoğunluğu değişen ortamlarda robotların hareket ve haberleşme sıkışıklığını ayrı ayrı ele aldı. HiveFlow yalnızca hareketteki gecikmeyi inceler.
- [Tordeux, Chraibi ve Seyfried (2015)](https://arxiv.org/abs/1512.05597) yaya trafiğinde çap ve zaman aralığına bağlı bir hız modeli inceledi. HiveFlow’un takip süresi ile boşluğu birlikte kullanması bu yaklaşımdan esinlendi. Buradaki göreli hız, yoğunluk ağırlıkları, yan hareket ve duraklama kuralı simülasyona özgüdür.

Katsayılar, merkezi planlama, zamanlama ve son kontrol mühendislik tercihleridir. Gerçek robotlardan veya arılardan ölçülmediler. Komşular tüm çiftler taranarak bulunur. Tek bir taramada incelenen çift sayısı n(n−1)/2 olur. Son kontrol gerektiğinde tekrar yapılır. Bu sürümde performans ölçüsü görev süresi ve beklemelerdir. Tarayıcının kare hızı ayrı bir ölçümdür.

## Son kontrol ve teslimat

Araçlar 6 birim yarıçaplı disklerdir. İki merkez arasındaki 12 birim veya altı temas sayılır. Son kontrol her olası çift için bir zaman adımı içindeki doğrusal hareket boyunca en küçük uzaklığı hesaplar. 12,1 birimin altına inecek bir hareket varsa bir veya iki robotu bekletir. Yeni bir bekletme diğer çiftleri etkileyebildiği için denetim duraklamalar sabitlenene kadar tekrarlanır. Bu koruma, yaklaşma tepkisi kapalıyken de çalışır.

Hedef yuvasına bir birimden fazla uzak kalmayan taşıyıcı iniş durumuna geçer. Kapsülün temsili inişi 2–3 saniye sürer. Ardından teslimat tam bir kez sayılır ve taşıyıcı düzlemden çıkar. Dönüş rotası, irtifa veya kapsülün düşüş fiziği modellenmez. Rüzgâr, algılama hatası, haberleşme gecikmesi, dinamik engeller ve donanım kısıtları henüz yoktur.

## Sonuçları okuma

- **En az aralık** uygulanan hareketler boyunca iki robot merkezinin en küçük ayrımıdır. Harita birimlerinin metre karşılığı yoktur.
- **Müdahale** son kontrolün beklettiği robot adımlarının toplamıdır. Bir robotun bir saniye boyunca her adımda durdurulması 30 müdahale sayılabilir.
- **Temas** en az bir çiftin temas ettiği zaman adımlarını sayar. İkonların boyutu ekran okunabilirliği için abartılıdır. Sınırları görmek için katman menüsünden temas sınırlarını aç.
- **Bekleyen** son kontrolün o an durdurduğu robot sayısıdır. En yüksek değer, aynı adımda durdurulan en çok robotu gösterir. Görev boyunca en az bir kez durdurulan farklı robotlar ayrıca sayılır.
- **Yavaş uçuş** tüm robotların frenin başlangıcından son teslime kadar 1 birim/sn altında uçtuğu adımların toplamının 30’a bölünmesiyle hesaplanır. Zorunlu duruş ve kapsül inişleri hariçtir. Yalnızca ani yavaşlama deneyinde raporlanır. Bir robot son kontrolün müdahalesi olmadan da yavaşlayabilir.
- **Karşılaştır** üç modeli aynı başlangıçtan çalıştırır. Arayüzdeki uçuş bu sırada duraklar. Saniyelik grafikte üç çizim aynı ölçeği kullanır.
- **CSV** ilk anı, simülasyonun her yeni saniyesinde görüntülenen ilk örneği ve indirme anını içerir. Ondalık ayracı virgül, sütun ayracı noktalı virgüldür. Tepki sütunu `density`, `fixed` veya `off` değerini alır. Tüm robotlar teslimatı bitirdiğinde etkin robot olmadığı için ortalama yoğunluk alanı boş kalır.

[1–100 arası taramada](../scripts/sweep.js) 1.200 koşuda 60.600 kapsül teslim edildi. En uzun görev 33 simülasyon saniyesi sürdü. En küçük merkez mesafesi yaklaşık 12,100009 birimdi. Bu sonuç son denetimin 12,1 birimlik sınırına çok yakındır. Sıfır temas görülmesi geniş bir güvenlik payı anlamına gelmez.
