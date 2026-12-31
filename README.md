# HiveFlow

**Bir yardım robotu aniden durursa arkasındaki filo ne yapar?** HiveFlow, arıların kovan çevresindeki hareketlerinden esinlenen bir 2B afet yardımı simülasyonudur. Her **HiveWing** taşıyıcı, bir **HivePod** kapsülünü sağlık malzemesi, içme suyu veya gıda bekleyen üç bölgeden birine götürür.

![İstanbul üzerinde V düzeninde uçan HiveWing robotları ve kurtarma ekiplerinin yanına inen HivePod kapsülleri. Konsept görseli.](assets/formation.webp)

*Görsel, projenin tasarım fikrini gösteriyor. Çalışan model temsili bir İstanbul haritasında, tek düzlemde hareket eden robotları kullanıyor. Gerçek uçuş, sensör, aerodinamik veya afet yönlendirme sistemi içermez.*

## 100 robotta ne değişti?

Ön sıradaki 90 numaralı robot 9. saniyede duruyor, 11,5 saniye dolduğunda yeniden hareket ediyor. Önceki sürümün **1.103 müdahalesinden 748’i** bu andan sonra gerçekleşti. Özellikle 6 numara 3’ün, 18 numara 12’nin gerisinde kaldı. İki takipçinin de teslim noktası önündeki robotla aynı hizada ve 20 birim daha ilerideydi. Tek başına bu iki çift 512 müdahale yaşadı. [Adım adım bekleme dökümü](docs/teshis.md)

0.2 sürümünde her robot, yakınındaki araçların sayısını ve uzaklığını ölçüyor. Yolunu en çok kısıtlayan komşuya göre hızını ayarlıyor. Kalabalıkta daha erken yavaşlıyor, daha az yana açılıyor. Sıkışıp kaldığında ise ek takip payını kademeli azaltıyor. Görev ataması ve son mesafe denetimi üç modda da aynı.

| 100 robot, ani yavaşlama | Son teslim | En az aralık | Son kontrol müdahalesi | Yavaş uçuş |
| --- | ---: | ---: | ---: | ---: |
| Sabit (0.1) | 30,53 sn | 12,10 br | 1.103 | 38,93 robot·sn |
| Yoğunluğa göre (0.2) | 25,37 sn | 14,65 br | 0 | 1,23 robot·sn |
| Yerel tepki kapalı | 25,33 sn | 12,10 br | 495 | 16,50 robot·sn |

Üç koşuda da 100 kapsül teslim edildi ve temas kaydedilmedi. **Uyarlı modelin son teslim süresi eski modele göre %16,9 kısaldı.** Yerel tepkiyi kapatmak bir adım daha hızlı sonuç verdi. Bu durumda son kontrolün robotları 495 kez bekletmesi gerekti.

Bir müdahale, bir robotun bir zaman adımındaki hareketinin son kontrol tarafından durdurulmasıdır. Aynı robot defalarca sayılabilir. Yavaş uçuş, fren başladığı andan görev sonuna kadar 1 birim/sn altında geçen toplam uçuş süresidir. Öncünün zorunlu duruşu ve inişler bu ölçüme girmez.

## Kendin dene

1. Proje klasöründeki `index.html` dosyasını tarayıcıda aç. Ağ bağlantısı veya kurulum gerekmez. Başlangıçta **Ani yavaşlama**, **100 robot** ve **Yoğunluğa göre** seçilidir.
2. **Başlat** düğmesine bas. Bir robota dokun veya üzerine gel. Kesikli çember algı alanını, renkler yerel yoğunluğu, kırmızı halka son kontrolün beklettiği robotları gösterir.
3. **Karşılaştır** ile üç modu aynı koşullarda çalıştır. Saniyelik müdahale grafiğinde eski modelin fren sonrasında oluşturduğu kuyruğu incele. **36 robot** ile tekrarla.
4. **Katmanlar** menüsünde **Temas sınırları** seçeneği modelde kullanılan diskleri gösterir. **Verileri indir** düğmesi ekrandaki görevin ölçümlerini CSV olarak kaydeder.

**Kovan modeli** düğmesi araştırma özetini açar. Senaryo, robot sayısı veya tepki değişirse görev başa döner. Oynatma hızı yalnızca izleme süresini değiştirir. Diğer senaryolar dengeli dağıtım, A bölgesine öncelik ve dar geçittir.

## Kazanımın kaynağı

100 robotla standart frende, yeni takip kuralının yoğunluk girdisini sıfıra veya 0,5’e sabitleyince de son teslim 25,37 saniye sürdü. Canlı yoğunluk hesabının ek yararı bu deneyde yavaş uçuşu azaltması ve en küçük aralığı büyütmesi oldu.

- **1–100 robot** boyunca her boyutta aynı ani yavaşlamayı sınadık. Uyarlı model önceki sürümden 57 boyutta daha hızlı, 30’unda eşit, 13’ünde daha yavaştı.
- **100 robotla 36 farklı fren koşulunda** uyarlı model eskisinden 32 kez hızlı, 4 kez yavaş kaldı. Ortalama son teslim 27,41’den 25,94 saniyeye indi. Burada ölçülen süre simülasyondaki görev süresidir.
- **Yoğunluk girdisi 0,5’e sabitlenen yeni takip kuralı** aynı 36 koşuda ortalama 25,72 saniyede bitirdi. Uyarlı model ortalama 0,22 saniye daha geç teslim ederken yavaş uçuşu 11,50’den 8,39 robot·saniyeye düşürdü.

[48 referans koşusu](docs/deneyler.md) · [Fren zamanları ve yoğunluk deneyleri](docs/stres.md) · [Model, varsayımlar ve kaynaklar](docs/model.md) · [Arı davranışı](docs/ari-davranisi.md)

## Geliştirme

HTML, CSS ve JavaScript ile çalışır. Test ve derleme için Node.js 20 veya üzeri yeterli. Harici paket gerekmez.

```sh
node --test
node scripts/diagnose.js > docs/teshis.md
node scripts/compare.js > docs/deneyler.md
node scripts/compare.js --stress > docs/stres.md
node scripts/sweep.js
node scripts/build.js
```

- Testler görev paylaşımını, yoğunluk ölçümünü, fren sonrası toparlanmayı ve teslimatları kontrol eder. 48 referans koşusunda iki adım arasındaki en küçük mesafe bağımsız olarak da hesaplanır.
- Tam tarama 1–100 robot, 4 senaryo ve 3 tepki modu içerir. 1.200 koşuda 60.600 teslimat ve sıfır temas adımı kaydedildi. Eksik teslimat, yanlış kota, harita veya geçit ihlali ve temas durumunda komut hata verir.
- Derleme işlemi kaynakları ve görselleri `dist/HiveFlow.html` içine gömer.

## Açık problem

71 numaralı robotun 9–11,5 saniye arasında durduğu ek deneyde uyarlı model 3,87 saniye geç bitirdi. İnişteki robotlar teslimat tamamlanana kadar koridorda yer tutuyor. Bir sonraki deneyde bu gecikmeyi azaltmak için iniş sırasının etkisi aynı başlangıçlarla ölçülebilir.

[MIT lisansı](LICENSE)
