# 1.0 · Kovanlar arası kesinti

Üç kovanın birbirine ulaşamadığı bir aralıkta yardım dağıtımı sürüyor mu? Hangi kovan hangi yeni ihtiyacı öğreniyor? Bağlantı dönünce aynı kapsül iki kez gönderiliyor mu? Deney bu üç soruyu ayrı sayaçlarla izler.

## Deneyi aç

Tarayıcıda `index.html` dosyasını aç. **Sürekli operasyon → Arıza deneyi → Kovanlar arası kesinti** seç. Deney 36 robot, 100 kapsül, 12 şarj noktası, karışık pil, dengeli dans ve akıllı dönüş kullanır. **Başlat** ile izleyebilir, **Görevler** panelinden kovanların kendi kayıtlarını karşılaştırabilirsin.

| Zaman | Olanlar |
|---:|---|
| 7–11 sn | Robotların radyo bağlantısı kesilir ve geri gelir. |
| 12 sn | Kovanlar birbirinden ayrılır. Her kovan aynı 90 görevle başlar. Yerel radyolar çalışır. |
| 14 sn | K1 kendi taşıyıcılarına 11 görev verir. |
| 20 sn | Bir K1 taşıyıcısı arızalanır. 40 numaralı görevin fiziksel alım noktası korunur. |
| 22,20 sn | K3’e C bölgesinden 10 yeni gıda talebi ulaşır. K1 ve K2 bu talepleri henüz görmez. |
| 64,67 sn | K2 kendi 11 taşıyıcısına görev verir. |
| 74,50 sn | K1’de HF-004 kurtarma görevini üstlenir. 112,03 sn’de kapsülü teslim eder. |
| 135,63 sn | K3 yerel 11 görevi dağıtır. |
| 150 sn | Kovanlar yeniden bağlanır. 43 görev kaydı eşitlenir. O sırada havadaki robotlar sahip oldukları görevleri korur. |
| 325,87 sn | 100. kapsül teslim edilir. |
| 345,17 sn | Dönüş ve şarj işleri tamamlanır. |

### Birleşmeden hemen önce

| Kovan | Bildiği görev | Bildiği teslim | Eşitleme bekleyen görev | Kesintideki atama |
|---|---:|---:|---:|---:|
| K1 | 90 | 11 | 11 | 12 |
| K2 | 90 | 11 | 11 | 11 |
| K3 | 100 | 0 | 21 | 11 |

K1 aynı kapsülü arızadan sonra bir kez daha atadı. K3’teki 21 değişikliğin 10’u yeni talepler, 11’i önceden bilinen görevlerin yüklenmesidir. Aynı görevin yükleme, uçuş ve teslim aşamaları bir eşitlemede tek değişiklik olarak sayılır. Bağlantı döndüğünde her satırda 100 bilinen görev, 22 bilinen teslim ve sıfır kayıt farkı görünür. Kopyalardaki toplamlar birbirine eklenmez.

## Elle dene

**Standart plan** seç. İstediğin anda **Bağlantıyı kes** düğmesine bas. **Görevler → Kovan bağlantısı** olaylarında kovanların kendi teslimatlarını izle. Kovanlardan birinin **Kapat** düğmesine basmak ayrı bir fiziksel arızayı simüle eder.

| Müdahale | Etki |
|---|---|
| Kovanlar arası bağlantı kesilir | Yerel radyo ve şarj çalışır. Diğer kovanların teklifleri kullanılamaz. |
| Robotun radyosu kapatılır | Robot yeni teklif veremez. Daha önce onaylanmış uçuşunu sürdürebilir. |
| Kovan kapatılır | Yerdeki robotlar park eder. Yarım kalan şarj korunur. Havadaki robotların gerekirse acil dönüş rotası değişir. |
| Bağlantı geri gelir | Görev kayıtları eşitlenir. Açık işler yeniden ortak atamaya katılır. Fiziksel olarak kapalı bir kovan kapalı kalır. |

**Yerel çalışma durdu** uyarısında bekleyen görevleri incele. Kendi tarafında uygun taşıyıcı bulamayan bir kovan görevi tutar. Bir kovanı tekrar açabilir veya **Yeniden bağla → Devam** ile eşitleyebilirsin. Tüm fiziksel teslimatlar kesinti içinde biterse son kayıtlar birleşene kadar simülasyon duraklar. Otomatik deney kendi planlı birleşme anını bekler.

## Karar ve kayıt modeli

- **Kimlik.** A, B ve C istasyonları kendi bölgelerindeki artan gözlem sayısını kullanır. İlk üç bölgesel görevin kimlikleri sırasıyla 1, 2 ve 3, ikinci görevlerin kimlikleri 4, 5 ve 6’dır. Bu kimlik (`ticket`) aynı koşu içinde raporların geliş sırasından bağımsızdır. Ekrandaki `taskId` simülatörün raporu alış sırasını izler.
- **Yazma yetkisi.** Her kesintide yeni bir dönem başlar. Bekleyen eski görevler ortak listedeki sıra numarasıyla K1, K2, K3’e dönüşümlü dağıtılır. Mevcut taşıma ve kurtarma işlerinde son sorumlu kovan yetkiyi korur. Yeni A, B ve C talepleri sırasıyla yalnızca K1, K2 ve K3’e gelir. Bu düzende her görev için tek yetkili yazar vardır.
- **Yerel seçim.** Her kovan kendi bildiği görevlerden yetkisi altındakileri seçer. Bölge sinyalleri, dağıtım payları ve radyo yolları yerel olarak değerlendirilir. İletişim düzeni değişince tamamlanmamış teklif turları yenilenir. Kesintiden önce onaylanmış görevler korunur. Uygun kovanlar aynı uçuş düzlemini sırayla kullanır. Bir sonraki kalkış sırası kısa kesintiler arasında korunur.
- **Dönüş.** Normalde her taşıyıcı ayrıldığı yerdeki iniş alanına döner. Şarj süresi bilinmeyen uzak bir kovan için sıra tahmini yapılmaz. Kendi iniş yeri kapanırsa veya pil payı yetmezse simülatör fiziksel acil yönlendirme için erişilebilir yerleri arar. Bu müdahale görev kayıtlarını eşitlemez.
- **Birleşme.** Her değişiklik dönem ve sürüm taşır. Önce paketin tamamı yetkili yazarın geçmişiyle karşılaştırılır. Geçersiz bir kayıt bütün paketi durdurur. Kabul edilen pakette her görev için en yeni sürüm uygulanır. Tekrarlanan veya sırası değişmiş eski kayıtlar yeni bir teslim sayılmaz. Tamamlanan görev tekrar açılamaz. Üç kopya ve fiziksel görev sahipliği eşleşmeden ortak dağıtım başlamaz.

## Karşılaştırma

Tüm satırlarda aynı pil profili, otomatik taşıyıcı arızası, 7–11 sn radyo kesintisi, sonradan artan gıda talebi, yoğunluğa göre yaklaşma, dengeli dans ve akıllı dönüş kullanıldı. **Bağlı** koşusunda kovanlar arası bağ korunur. **Tek** kesinti 12–150 sn, **üç** kesinti 12–70, 90–150 ve 170–220 sn, **yerel başlangıç** 0–250 sn aralıklarını kapsar. Tablodaki zamanlar simülasyon saniyesidir.

| Robot / kapsül | Şarj noktası | Düzen | Yerel teslim | Eşitlenen kayıt | Son teslim | Bitiş |
|---|---:|---|---:|---:|---:|---:|
| 36 / 100 | 12 | Bağlı | 0 | 0 | 260,03 | 278,53 |
| 36 / 100 | 12 | Tek | 22 | 43 | 325,87 | 345,17 |
| 36 / 100 | 12 | Üç | 42 | 65 | 334,73 | 360,60 |
| 36 / 100 | 12 | Yerel başlangıç | 65 | 100 | 354,03 | 372,17 |
| 100 / 1.000 | 12 | Bağlı | 0 | 0 | 756,40 | 775,97 |
| 100 / 1.000 | 12 | Tek | 53 | 185 | 827,43 | 853,80 |
| 100 / 1.000 | 12 | Üç | 134 | 238 | 877,60 | 898,23 |
| 100 / 1.000 | 12 | Yerel başlangıç | 181 | 1.000 | 844,27 | 876,20 |
| 100 / 1.000 | 3 | Bağlı | 0 | 0 | 1.914,60 | 2.068,67 |
| 100 / 1.000 | 3 | Tek | 45 | 177 | 1.921,70 | 2.112,00 |
| 100 / 1.000 | 3 | Üç | 106 | 212 | 1.947,93 | 2.102,07 |
| 100 / 1.000 | 3 | Yerel başlangıç | 125 | 1.000 | 1.954,10 | 2.087,07 |

**Yerel teslim** fiziksel teslimin kesinti sırasında gerçekleştiğini gösterir. Atama daha önce yapılmış olabilir. **Eşitlenen kayıt** her birleşmede değişen farklı görev sayılarının toplamıdır. Aynı görev iki ayrı kesintide değişirse iki kez sayılır. **Bitiş** açık kovanlardaki dönüş ve şarjı da kapsar.

100 robot ve 12 noktada tek kesinti boyunca 53 teslimat yapıldı. Operasyon, bağlantının korunduğu koşudan 77,83 saniye daha uzun sürdü. Bu örnekte yerel çalışma dağıtımı sürdürdü ancak görev devri ve şarj seçimi kısıtlandı. 12 deneyin 8.400 teslimatında çift teslim veya temas adımı görülmedi. Bu belirli koşular tüm arıza dizileri için güvence vermez.

## Doğrulama ve kapsam

Node.js 20 veya üzeriyle proje dizininde çalıştır.

```sh
node --test
node scripts/partition-sweep.js
node scripts/hive-sweep.js
node scripts/build.js
```

[Karşılaştırma](../scripts/partition-sweep.js) olaylardan teslimleri, sahipleri, yerel atamaları ve değişen görevleri kontrol eder. [Kayıt testleri](../tests/journal.test.js) tekrarlanan ve çelişen paketleri sınar. [Kesinti testleri](../tests/partition.test.js) rapor sırasını, kovan arızasını, radyo alanını, devri, duraklatmayı ve aynı olayların tekrar üretilebilmesini kapsar.

**Verileri indir** ile tek kovanda 88, sürekli bağlı üç kovanda 116, kovanlar arası kesinti deneyinde 139 sütunlu CSV kaydedilir. Son 23 alanın sekizi operasyon, kalan 15’i kovan başına beşer sayaçtır.

Bu model tek süreçte çalışan bir 2B simülasyondur. Genel görünüm tüm robotların fiziksel hareketlerini izler. Saat, uçuş düzlemi, temas denetimi ve acil iniş alanlarının uygunluğu simülatör tarafından yönetilir. Günlükler bellekte tutulur. Model tam ayrılma ve anlık yeniden bağlanmayı kapsar. Kademeli ağ iyileşmesi, kalıcı veri saklama, geçici olarak iki farklı yazara yetki verilmesi ve gerçek uçuş donanımı sınanmadı.
