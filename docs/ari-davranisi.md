# Arılar kovan girişinde nasıl yol alıyor?

HiveFlow için iki karar ayrı ayrı incelenebilir. **Hangi bölgeye kaç kapsül gerekiyor?** sorusu görev paylaşımıyla, **öndeki araç yavaşlarsa ne olur?** sorusu yakın çevredeki hareketle ilgilidir. Arıların bu iki soruna yaklaşımları farklı deneylerde araştırıldı.

## Kovan girişindeki trafik

[Islam, Ahmed ve Faruque (2026)](https://doi.org/10.1088/1748-3190/ae5d24), deney düzeneğindeki hareketli kovan girişine dönen bal arılarının 1.000 uçuş yörüngesini inceledi. Kalabalığın içinde en sık **geçici lider ve takipçi çiftleri** görüldü. Takipçi önce öndeki arının görüntüsünün büyüme hızını yaklaşık sabit tuttu. Bir gözlem evresinden sonra takipçilerin %79’u aynı arıyı yeniden izledi, %21’i takibi bıraktı. Yeniden takibe geçenler iki arının hız farkını düzenledi.

Bu oranlar deneydeki takipçileri tanımlar. Simülasyonda rastgele %21 kopma olasılığı kullanmak için yeterli gerekçe sunmaz. Benzer şekilde petek biçiminde bir başlangıç dizilimi veya V formasyonunun aerodinamik üstünlüğü bu deneyden çıkarılamaz.

## Yaklaşmayı fark etmek

| Gözlem | Simülasyonda sınanabilecek fikir |
| --- | --- |
| [Srinivasan ve arkadaşları (1991)](https://doi.org/10.1017/S095252380000136X) dar bir tünelde duvar desenlerini hareket ettirdiğinde arıların izlediği hat kaydı. Yan yüzeylerin gözdeki görünür hareketi, yani **optik akış**, tünelin ortasından uçmalarına yardımcı oldu. Araştırmacılar bunu klasik optomotor tepkiden ayırdı. | Bir koridorda iki yandaki akış farkını azaltma kuralının, tünelin orta çizgisinden ortalama sapmaya etkisini ölç. |
| [Singh ve arkadaşları (2024)](https://doi.org/10.1098/rsif.2023.0601) tek bir sabit silindire yaklaşırken yavaşlamayı ve yana yönelmeyi, cismin görüntüsünün kendi boyutuna göre büyüme hızıyla açıkladı. | Aynı uzaklıktaki iki komşudan hızla yaklaşana daha erken tepki vermeyi dene. Hareketli komşuya geçiş ayrıca sınanmalı. |
| [Mahadeeswara ve Srinivasan (2018)](https://doi.org/10.1038/s41598-018-35307-5) geçici olarak kapatılan kovan girişinin önünde arıların daha keskin dönüşleri daha düşük hızda yaptığını gözledi. | Dönüşte yavaşlama seçeneğinin en yakın geçiş mesafesine ve görevin süresine etkisini karşılaştır. |

**Örnek.** Yan yana aynı hızda ilerleyen iki aracın aralığı küçük olabilir. Öndeki araç yavaşlarsa aynı aralık hızla kapanmaya başlar. Bu iki durumu ayırmak için yaklaşma hızını aralığa bölmek, görüntüdeki göreli büyümeyi yaklaşık temsil edebilir. Bu benzetim, sabit boyut ve küçük görüş açısı varsayar. Simülasyondaki konumlardan hesaplanan değer, kamera ölçümü sayılmaz.

## Kaynağa göre görev paylaşımı

[Riley ve arkadaşları (2005)](https://doi.org/10.1038/nature03526) kovan içindeki dansı izleyen arıların uçuşlarını radarla takip etti. Dans, besin kaynağının yönü ve uzaklığı hakkında bilgi taşır. [Seeley, Camazine ve Sneyd (1991)](https://doi.org/10.1007/BF00175101) kaynak verimi arttıkça toplayıcıların daha yoğun dans ettiğini ve kaynağı bırakma olasılığının azaldığını gösterdi.

HiveFlow 0.6’daki [keşif ve yardım deneyinde](kesif-ve-yardim.md) bir bölgenin sinyali, senaryodaki önceliğine, atama bekleyen kapsül sayısına ve kovana uzaklığına bağlıdır. Örneğin 10 kapsül isteyen bir bölgeye 4 kapsül ulaştıysa ve 3 kapsül yoldaysa yeni görevler için **3 açık yer** kalır. Her yeni atamada sinyal zayıflar. Bir taşıyıcı arızalanırsa kendi kapsülü aynı görev kaydı üzerinden başka bir robota devredilebilir.

Öncelik katsayıları, bir bölgeye ilk taşıyıcıyı ayırma kuralı ve ortak görev kaydı simülatörün tasarım kararlarıdır. Aynı koşullarda **Dans sinyali** ile **Sırayla** seçeneklerinin ilk gruptaki dağılımını ve kapasite yetersiz kaldığında hangi bölgelerde açık oluştuğunu karşılaştırabilirsin.

## Fikirleri nasıl karşılaştırabiliriz?

1. Aynı başlangıç konumlarında yalnızca uzaklığa bakan kuralı, yaklaşma hızını da kullanan kuralla karşılaştır. İki koşulda da son koruma denetimini aynı tut. Temas sayısının yanında denetimin kaç kez devreye girdiğini kaydet.
2. Dengeli taleple başlayıp tek bölgede talebi artır. Bölge başına ilk ve son teslim zamanını, fazla atamaları ve karşılanmayan talebi kaydet. Bir bölgenin hızlanması diğerini tamamen bekletiyor mu?
3. Farklı filo büyüklüklerinde en küçük ayrımı, tamamlanma oranını ve süreyi birlikte raporla. Hareketsiz kalan bir filo da hiç temas kaydetmeyebilir.

Bu deney önerileri iki boyutlu bir model içindir. Simülasyon sonuçları gerçek uçuş güvenliğini, hava akımı verimini veya kapsül inişinin fiziksel uygunluğunu kanıtlamaz.
