# HiveFlow 0.8 · Arıza sırasında yardımı sürdürmek

**Sürekli operasyon** ekranındaki **Arıza deneyi** menüsünden bir koşu seç. **Sonuca git** hesaplamayı hızlandırır. **Görevler → Devir ve roller** ile bir kapsülün kime devredildiğini veya bir taşıyıcının ne zaman keşif yaptığını inceleyebilirsin. **Standart plan** önceki ayarları geri getirir. Planı elle değiştirirsen yeni, standart bir koşu başlar.

İki deney de 12 robot, 100 kapsül, 12 şarj noktası, tam pil, yoğunluğa bağlı hareket ve dans sinyaliyle başlar. Otomatik genel kesinti ve gıda artışı kapalıdır. Zamanlar simülasyon saniyesi cinsindendir. Karşılaştırmada kullanılan eski sürüm [c6d01d5](https://github.com/muratcan-ates/HiveFlow/commit/c6d01d5065a7cf111f1bf6715f603a9a5ccfb791).

## 1. Kapsül devri

HF-006’dan HF-012’ye yedi taşıyıcının radyosu başlangıçta kapalıdır. HF-004, 20. saniyede B·35 su kapsülünü taşırken arızalanır. HF-005’in dönüşü ve şarjı 70,77’de biter. Eski kural robotu aynı adımda 36 numaralı göreve yüklüyordu. Kurtarma teklifinin tamamlanması için gereken 0,40 saniye boyunca robotun uygun kalması gerekiyordu.

| B·35 | 0.7 | 0.8 |
|---|---:|---:|
| Arızadan yeni atamaya kadar | 5.651,47 sn | 51,17 sn |
| Geçersiz teklif | 98 | 0 |
| Atamanın yapıldığı an | 5.671,47 sn | 71,17 sn |
| Teslim anı | 5.685,47 sn | 85,17 sn |
| Teslim sırası | 100 | 2 |
| Tüm kapsüllerin ulaştığı an | 5.685,47 sn | 5.687,07 sn |
| Kovan hazır | 5.717,43 sn | 5.717,43 sn |

Artık [ağ modülü](../src/network.js) her açık teklif turu için şarjı gidişe, bırakmaya ve dönüşe yeten erişilebilir bir taşıyıcı ayırır. Aday seçimi kapsüle uzaklığa, eşitlikte kimliğe göre yapılır. Atama ancak tur kapanınca geçerli olur. Eski mesaj güzergâhı bozulursa aday çıkarılır. Aynı robot iki açık görev için ayrılamaz.

Uçuş düzlemi paylaşıldığından geçerli teklif varken yeni grup kalkışı ve keşif başlangıcı bekler. Uçuşta olan grup ile şarj işlemleri devam eder. Uygun aday yokken normal yükleme devam edebilir. Önceden onaylanan kurtarma görevi ortak düzlem boşalınca başlar. Bu kuralla son teslim 1,60 saniye gecikti, kurtarılan kapsül ise 5.600,30 saniye daha erken ulaştı.

## 2. Son taşıyıcı

HF-005–012 başlangıçta devre dışı. Üç rapor da geldikten sonra 13. saniyede A bölgesinin keşifçisi HF-001 arızalanır. 18. saniyede A’ya iki yeni ihtiyaç eklenir. Önceden son taşıyıcı kalıcı keşifçi olunca sistem hiçbir teslimat yapamıyordu.

- HF-004 bölgeye fiziksel olarak gider ve iki yeni ihtiyacı algılar. Ek rapor 22,73’te ulaşır. Robot 23,23’te taşıyıcı rolüne geçer, kovana döner ve şarj olur.
- Yedek taşıyıcı bulunmadığında açıkta kalan bölge dört normal uçuş grubunda bir yeniden taranır. Bilinen görevler tükenmişse daha erken bir kontrol yapılabilir. Yönlendirme yalnızca bildirilen talebi görür.
- Geçici keşifçi bölgedeki son gözlem noktasına varınca iletim için en fazla beş saniye bekler. Gönderemediği talebi sonraki taramada yeniden görmesi gerekir. Bilinen talep bitmişse aynı dalgada sonsuz tekrar yapılmaz.
- Tek taşıyıcı 26 taramadan sonra toplam **102/102** teslimatı tamamladı. Aynı arızada ek talep olmadan **100/100** teslim edildi. Ek taramalar süre ve pil tüketir. Dönüş sayısı artık geçici keşif dönüşlerini de içerir, taşıyıcı kalkışları yalnızca kapsül uçuşlarını sayar.

## 3. Bölge başına bekleme

**Standart plan → Tek kovan → 100 robot → 1.000 kapsül → 12 şarj noktası** seç. Karışık pil, yoğunluğa göre yaklaşma, kesinti, arıza ve gıda artışı açık kalsın. Yalnızca **Görev dağıtımı** seçimini değiştir. Her yöntemde A ile B’nin 300’er, C’nin 400 kapsüle ihtiyacı var. A sağlık malzemesi, B su, C gıda bekliyor.

| Dağıtım | 300. sn A / B / C | B’de en uzun ara | C’nin 200. teslimi | Son teslim |
|---|---:|---:|---:|---:|
| Dans sinyali | 47 / 1 / 193 | 379,20 sn | 321,67 sn | 1.063,33 sn |
| Dengeli dans | 79 / 52 / 110 | 48,37 sn | 471,73 sn | 1.064,07 sn |
| Sırayla | 81 / 80 / 80 | 48,33 sn | 668,80 sn | 1.063,97 sn |

**Dengeli dans** her seçimde bildirilen, bekleyen bölgeler için sinyalin toplam sinyale oranını biriktirir. En yüksek payı olan bölge bir yer alır ve payından bir düşülür. Art arda en az beş seçimde atlanan bölgeler varsa en uzun bekleyen öne geçer. Eşitlikte bölge sırası kullanılır. Açık talep bitince pay sıfırlanır. Bu kural atamaları düzenler ve saniye cinsinden bir teslimat süresi taahhüdü vermez.

**Görevler → Yardımın bölgelere ulaşma süresi** tablosu fiziksel teslimleri kullanır. İlk beş dakikadaki sayı, simülasyonun 300. saniyesi dahil o ana kadar ulaşan kapsüllerdir. En uzun ara, aynı bölgedeki iki ardışık teslimin zaman farklarının en büyüğüdür. İlk teslimden önceki süre ayrı gösterilir. İkinci teslim yoksa ara henüz hesaplanamaz.

Dans sinyali bu talep dizisinde önceliği artan C’ye en hızlı ulaşıyor. Dengeli dans, B’deki en uzun arayı 330,83 saniye kısaltırken C’nin yarı hedefini 150,06 saniye geciktiriyor. İki sonuç birlikte değerlendirilmelidir.

## 4. Gözlem ve kayıt

Aynı ihtiyaç başka bir keşifçi tarafından tekrar görülürse yeni görev açılmaz. **Tekrar gözlem** sayısı artar. Birleştirilmiş raporda her kapsülün ilk görülme zamanı saklanır. Örneğin 33 kapsül 20,60 saniye, iki kapsül 0,30 saniye beklediyse rapordaki ortalama 19,44 saniyedir. Bir arıza planlandığı anda uçuşta taşıyıcı yoksa **Otomatik arıza atlandı** kaydı oluşur.

CSV’nin ilk 73 sürekli operasyon sütunu aynı sırada kalır. Sonuna arıza deneyi, bekleyen devir, ayrılan taşıyıcı, devir süreleri, rol değişimleri, bölge başına atlama sayıları ve gözlem ölçümleri eklenir. Tek kovanlı koşunun CSV dosyasında 88 sütun vardır. [Üç kovanlı deneyler](coklu-kovan.md) sona 28 sütun daha ekler. Keşif senaryosunun sonuna gözlemle ilgili beş sütun eklenmiştir.

## Tekrar çalıştırma

Node.js 20 veya üzeri, ek paket gerektirmez.

```sh
node --test
node scripts/resilience.js
node scripts/operation-sweep.js
node scripts/build.js
```

[Deney betiği](../scripts/resilience.js) iki arıza koşusunu ve üç farklı 1.000 kapsül planını çalıştırır. Benzersiz teslimleri, enerji rezervini, temasları ve bekleyen görevleri kontrol eder. [Rezervasyon](../tests/reservation.test.js), [rol değişimi](../tests/role.test.js) ve [gözlem ve dağıtım](../tests/service.test.js) testleri ek arıza durumlarını kapsar.

Model tek kovan ve ortak görev kaydı kullanıyor. Bir robotun teslimi tamamlaması ile kovanın bunu öğrenmesi hâlen aynı adımda gerçekleşir. Çoklu kovan, ağ bölünmesi, gerçek uçuş güvenliği ve saha koşulları bu sürümün kapsamı dışındadır.
