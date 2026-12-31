# HiveFlow

**Bir yardım robotu yolda arızalanırsa kapsülü kim teslim eder?** HiveFlow, arıların kovan çevresindeki hareketlerinden esinlenen bir 2B afet yardımı simülasyonudur. **HiveWing** taşıyıcıları **HivePod** kapsüllerini sağlık malzemesi, içme suyu veya gıda bekleyen üç bölgeden birine götürür.

![İstanbul üzerinde V düzeninde uçan HiveWing robotları ve kurtarma ekiplerinin yanına inen HivePod kapsülleri. Konsept görseli.](assets/formation.webp)

*Görsel, projenin tasarım fikrini gösteriyor. Çalışan model temsili bir İstanbul haritasında, tek düzlemde hareket eden robotları kullanıyor. Gerçek uçuş, sensör, aerodinamik veya afet yönlendirme sistemi içermez.*

## 0.3 · Görev devrini dene

1. Proje klasöründeki `index.html` dosyasını aç. Kurulum veya internet bağlantısı gerekmez. **Görev devri** senaryosu 36 robotla açılır.
2. **Başlat** düğmesine bas. 8. saniyede HF-036 devre dışı kalır. B·24 görevi için 35 robot teklif verir ve HF-020 kazanır.
3. **Görevler** ekranında ilk sahipleri, teklifleri ve devir geçmişini incele. Pencereyi kapatıp **Devam** düğmesine bas. HF-020 ilk teslimini bitirir, kapsülü arıza noktasından alır ve B bölgesine götürür.
4. İkinci bir denemede 8. saniyeden hemen sonra **HF-020**’yi haritadan veya listeden seçip **Devre dışı bırak** düğmesine bas. Kendi göreviyle devraldığı görev tekrar paylaştırılır. Aynı kapsül birden çok kez el değiştirebilir. Teslimat yalnızca bir kez sayılır.
5. Farklı bir deneme için otomatik arızayı kapat. Görevi başlatmadan ya da uçuş sırasında robotları kendin seç. **Verileri indir** uçuş ölçümlerini ve olayları CSV olarak kaydeder.

Turuncu elmas alınmayı bekleyen kapsülü, kırmızı çarpı devre dışı kalan robotu ve turkuaz halka görevi devralan robotu gösterir. Ayar değişiklikleri görevi sıfırlar. Oynatma hızı yalnızca izleme süresini değiştirir.

### Robotlar nasıl karar veriyor?

İlk dağıtımda robotlar en yakın teslim yuvalarına teklif verir. Kaybeden robot başka bir yuva dener. Bir görev boşalınca sağlıklı robotlar kalan iş yükü ve kapsüle gidene kadar katetmeleri gereken yol üzerinden teklif verir. Görevi en düşük teklifi veren robot hemen üstlenir. Geri alma uçuşları ilk dağıtım tamamlandığında başlar. Kesişmeyen rotalarda birden fazla robot aynı anda kapsül toplayabilir.

| Deney | Arıza | Devir | Kurtarılan | Teslim | Süre |
| --- | ---: | ---: | ---: | ---: | ---: |
| 36 robot, 8. saniyede otomatik arıza | 1 | 1 | 1 | 36/36 | 41,07 sn |
| 36 robot, devralan robot da 9. saniyede arızalanır | 2 | 3 | 2 | 36/36 | 42,53 sn |
| 100 robot, 8. saniyede otomatik arıza | 1 | 1 | 1 | 100/100 | 40,43 sn |
| Tek robot, 8. saniyede otomatik arıza | 1 | 0 | 0 | 0/1 | 8,00 sn |

Bu deneylerde **Yoğunluğa göre** modu seçildi. Son satırda açık görev görünür kalır ve simülasyon eksik teslimle biter. Tüm robotların teklifleri eksiksiz ve aynı anda aldığı varsayılır. Ortak rota denetimi ile son mesafe kontrolü simülatörde çalışır.

[Görev devri, deney kodu ve sınırlar](docs/gorev-devri.md)

## 0.2 · 100 robotta ani yavaşlama

Ön sıradaki 90 numaralı robot 9. saniyede duruyor, 11,5 saniye dolduğunda yeniden hareket ediyor. Önceki sürümün **1.103 müdahalesinden 748’i** bu andan sonra gerçekleşti. Özellikle 6 numara 3’ün, 18 numara 12’nin gerisinde kaldı. İki takipçinin de teslim noktası önündeki robotla aynı hizada ve 20 birim daha ilerideydi. Tek başına bu iki çift 512 müdahale yaşadı. [Adım adım bekleme dökümü](docs/teshis.md)

0.2 sürümünde her robot, yakınındaki araçların sayısını ve uzaklığını ölçüyor. Yolunu en çok kısıtlayan komşuya göre hızını ayarlıyor. Kalabalıkta daha erken yavaşlıyor, daha az yana açılıyor. Sıkışıp kaldığında ise ek takip payını kademeli azaltıyor. Görev ataması ve son mesafe denetimi üç modda da aynı.

| 100 robot, ani yavaşlama | Son teslim | En az aralık | Son kontrol müdahalesi | Yavaş uçuş |
| --- | ---: | ---: | ---: | ---: |
| Sabit (0.1) | 30,53 sn | 12,10 br | 1.103 | 38,93 robot·sn |
| Yoğunluğa göre (0.2) | 25,37 sn | 14,65 br | 0 | 1,23 robot·sn |
| Yerel tepki kapalı | 25,33 sn | 12,10 br | 495 | 16,50 robot·sn |

Üç koşuda da 100 kapsül teslim edildi ve temas kaydedilmedi. **Uyarlı modelin son teslim süresi eski modele göre %16,9 kısaldı.** Yerel tepkiyi kapatmak bir adım daha hızlı sonuç verdi. Bu durumda son kontrolün robotları 495 kez bekletmesi gerekti.

Bir müdahale, bir robotun bir zaman adımındaki hareketinin son kontrol tarafından durdurulmasıdır. Aynı robot defalarca sayılabilir. Yavaş uçuş, fren başladığı andan görev sonuna kadar 1 birim/sn altında geçen toplam uçuş süresidir. Öncünün zorunlu duruşu ve inişler bu ölçüme girmez.

**Ani yavaşlama** senaryosunda **100** robot seçip **Karşılaştır** düğmesine bas. Aynı deneyi 36 robotla tekrarla. Dengeli dağıtım, A bölgesine öncelik ve dar geçit senaryolarında da bu karşılaştırma kullanılabilir. Bu dört senaryoda önceki görev planlayıcısı korunur.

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
node scripts/relay-sweep.js
node scripts/diagnose.js > docs/teshis.md
node scripts/compare.js > docs/deneyler.md
node scripts/compare.js --stress > docs/stres.md
node scripts/sweep.js
node scripts/build.js
```

- Testler görev paylaşımını, yoğunluk ölçümünü, fren sonrası toparlanmayı ve teslimatları kontrol eder. 48 referans koşusunda iki adım arasındaki en küçük mesafe bağımsız olarak da hesaplanır.
- Görev devri taraması 130 koşuda 6.345 teslimat, 153 devir, 144 kurtarılan görev ve sıfır temas adımı kaydetti. Tek robotun arızalandığı koşuda açık görev kalması testin beklenen sonucudur.
- Önceki senaryoların taraması 1–100 robot, 4 senaryo ve 3 tepki modu içerir. 1.200 koşuda 60.600 teslimat ve sıfır temas adımı kaydedildi. Eksik teslimat, yanlış kota, harita veya geçit ihlali ve temas durumunda komut hata verir.
- Derleme işlemi kaynakları ve görselleri `dist/HiveFlow.html` içine gömer.

## Açık problem

71 numaralı robotun 9–11,5 saniye arasında durduğu ek deneyde uyarlı model 3,87 saniye geç bitirdi. İnişteki robotlar teslimat tamamlanana kadar koridorda yer tutuyor. Bir sonraki deneyde bu gecikmeyi azaltmak için iniş sırasının etkisi aynı başlangıçlarla ölçülebilir.

[MIT lisansı](LICENSE)
