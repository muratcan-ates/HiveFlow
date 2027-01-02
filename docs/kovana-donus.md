# Kovana dönüş ve yeniden görev alma · HiveFlow 0.5

Bir robotun ilk teslimata yetecek pili olsa bile ikinci kapsülü almaya gücü yetmeyebilir. **Kovana dönüş** senaryosu, sürünün bu durumu ilk teslimat dalgası bitmeden fark edip bir robotu şarja ayırmasını dener.

## Varsayılan deney

`index.html` dosyasını aç. **Kovana dönüş**, **36 robot**, **Düşük** pil ve **Yoğunluğa göre** seçiliyken otomatik arızayı ve kesintiyi açık bırak. **Başlat** düğmesine bas. **Görevler** ekranı simülasyonu duraklatır ve olayların o ana kadarki dökümünü gösterir.

| Zaman | HF-031 ve kapsüller |
| ---: | --- |
| 0,00 sn | Robotlar %48 pille başlar. HF-031, C·33 gıda paketini taşır. |
| 7,00–11,00 sn | Ağ kesilir. HF-036, 8. saniyede arızalanır. B·24 içme suyu kapsülü yeni taşıyıcı bekler. |
| 11,80 sn | Hiçbir bağlı adayın ek işe pili yetmez. HF-031’in pili %33,16’dır. C·33’ü o anki konumunda bırakır ve dönüş sırasına girer. |
| 25,37 sn | İlk uçuşlar sona erer. HF-031 kovana doğru havalanır. |
| 29,77 sn | Kovanda %22,19 pille şarja başlar. |
| 42,77 sn | Şarj %100’e ulaşır. HF-031 tekrar teklif verebilir. |
| 43,20 sn | B·24’ü devralır ve yeniden uçar. |
| 43,63 sn | Kendi C·33 görevini de geri alır. Enerji hesabı B·24’ü teslim etmesi için gereken yolu içerir. |
| 58,40 sn | HF-031, B·24’ü teslim eder. |
| 74,93 sn | C·33 de teslim edilir. Filonun toplamı 36/36, HF-031’in kalan pili %30,13 olur. |

Aynı deneyi **Ağ ve batarya → Başlangıç pili → Düşük** ile tekrarladığında 35 kapsül teslim edilir. Son teklif süresi 30,37 saniyede dolar ve B·24 açık kalır. İki koşu arasındaki kazanım bir ek teslimattır. Şarj edilmeden biten koşunun süresi, 36 kapsülün teslim süresi olarak kullanılamaz.

## Dönüş kararı

[Şarj denetleyicisi](../src/charging.js) üç durumda dönüşü başlatır.

1. **Sürüye ek kapasite gerekir.** Bir teklif turu enerji yetersizliğiyle biterse [ağ modeli](ag-ve-batarya.md) o anda bağlı tüm uygun adayların kalan yollarını ve pillerini tekrar kontrol eder. Hâlâ uygun teklif yoksa önce boşta bir robot, ardından ilk görevinde olan bir robot aranır. Aynı grupta kovana en yakın aday seçilir. Eşit mesafede küçük robot numarası kazanır. Seçilen robotun henüz bitirmediği kapsül de yeniden paylaşıma açılır. İki görev için aynı gönüllü şarjdayken sırf bu nedenle ek robot çağrılmaz.
2. **Robot ilk teslimatını tamamlayamayacaktır.** Geriye kalan uçuş ve kapsül inişi tahmini son pili %8’in altına indirecekse dönüş maliyeti kontrol edilir. Dönüş de rezervi ihlal edecekse robot kovana gönderilmez. Hareket sırasında rezerv sınırına gelirse mevcut arıza ve görev devri kuralı çalışır.
3. **Operatör talepte bulunur.** Haritadan veya listeden bir robot seçip **Kovana çağır** düğmesine bas. Dönüş için ağ bağlantısı ve yeterli enerji gerekir. İnişteki, yeni kapsül almaya giden, kurtarma uçuşundaki veya sırada onaylanmış işi olan robot çağrılamaz.

Tüm dönüşlerde kovan yoluna yetecek şarj ve varışta en az %8 rezerv aranır. Kapsülün konumu dönüş kararı anında sabitlenir. Yeni taşıyıcı bu noktaya kadar uçmadan yükü teslim edemez. Arıza ve yeniden atama sırasında [görevin kimliği](gorev-devri.md) korunur.

### Yüzde aynıyken karar nasıl değişir?

**12 robot**, **Karışık** pil ve otomatik arıza kapalıyken HF-001’i seç. Simülasyonu belirtilen zamanda duraklatıp **Pili %25’e indir** düğmesini kullan. İkinci deney için başa dön.

| Pil kaybı | Karar | Sonuç |
| --- | --- | --- |
| 4. saniye | HF-001 dönüşe hazırlanır. HF-002, C·12’yi devralır. | 12/12 teslim. HF-001 şarj olur ve yeni görev bekler. |
| 16. saniye | Kalan uçuş ve iniş için yeterli pil vardır. | HF-001 kendi görevini bitirir. Şarja giden robot yoktur. |

Bu düğme, pili %25’in üzerindeki bağlı bir robotta anlık enerji kaybını canlandırır. İlk dağıtım uçuşunda ve ek görev kuyruğu boşken kullanılabilir. Üzerine enerji eklemez.

## Tek şarj noktası

- Robot dönüş hazırlığı sırasında yerde bekler. Uçuş düzlemi boşaldığında sıradaki robot kovana doğru saniyede 60 harita birimi hızla hareket eder. Dönüşler tek tek gerçekleşir. Her 24 harita birimi bir yüzde puan pil harcar.
- Şarj noktası doluysa robot kovanda yere iner ve geliş sırasına göre bekler. Şarjdaki robot saniyede 6 yüzde puan kazanır. Pil %100’de durur. Şarjdaki robot arızalanırsa sıradaki robot yerini alır.
- Servisteki robotlar açık radyolarıyla mesaj iletebilir. Teklif vermek için dolumun tamamlanmasını ve yeni bir teklif turunu beklerler. Kesilen bir mesaj sonradan yeniden geçerli olmaz.
- Dönüş uçuşu sırasında diğer kalkışlar bekler. Robot kovana inince şarj sürerken diğerleri uçabilir. Teslimatlar bittiyse başlatılmış şarjlar tamamlanır. Şarjdan sonra açık görev kalmadıysa robot hazır bekler.

### Sayaçlar ve CSV

**Atama**, ilk dağıtım sonrasında karara bağlanan teklif turlarını sayar. **Kurtarılan**, yeniden atanıp teslim edilen tekil kapsül sayısıdır. İlk taşıyıcının kendi kapsülünü geri alması da bu sayıya dahildir. Varsayılan deneyde iki kapsül yeniden atanır. Birinde taşıyıcı değişir, diğerinde ilk taşıyıcı geri gelir.

**Verileri indir** bu senaryoda 41 sütunlu CSV üretir. Son yedi sütun toplam dönüş talebi, dönüşe hazırlanan veya dönen robot sayısı, sıra uzunluğu, şarjdaki robot, anlık şarj yüzdesi, tam dolum sayısı ve dolumdan sonraki ilk kalkış sayısıdır. Bir dolumdan sonra birden fazla kapsül teslim edilebilir.

## Tekrarlanabilir kontroller

Proje dizininde Node.js 20 veya üzeriyle çalıştır.

```sh
node --test
node scripts/network-sweep.js
node scripts/charging-sweep.js
node scripts/charging-sweep.js --range
```

[Karşılaştırma betiği](../scripts/charging-sweep.js) 12, 36, 64 ve 100 robotla üç pil profilini, kesintili ve kesintisiz ağı, sıfır, bir ve iki arızayı sınar. Birinci arıza 8. saniyede en öndeki robottadır. İkinci arıza 9. saniyede HF-001’de oluşur. Böylece 72 normal koşu elde edilir. İki sınır deneyinde tek robot arızalanır veya 12 robotun radyoları kapatılıp bir robot devre dışı kalır.

| Aynı 74 koşu | Ağ ve batarya | Kovana dönüş |
| --- | ---: | ---: |
| Tam teslimle biten koşu | 56 | 72 |
| Eksik teslimle biten koşu | 18 | 2 |
| Teslim edilen kapsül | 3.803 | 3.827 |
| Açık görev | 26 | 2 |
| Tam şarj | 0 | 24 |
| Şarjdan sonra yeniden uçuş | 0 | 24 |
| Temas kaydedilen adım | 0 | 0 |

Kovana dönüşle 24 ek kapsül teslim edildi. 96 kapsül yeniden atama sonrasında teslim edildi. Bunların 80’ini başka bir robot, 16’sını ilk taşıyıcısı tamamladı. İki sınır deneyinde birer açık görev kalması bekleniyordu. Arızalı tek robotun yerine geçecek araç yoktu. Tüm radyoların kapatıldığı deneyde teklifler istasyonlara ulaşamadı.

Ek `--range` taraması düşük pille 1’den 100’e kadar her filo boyutunu otomatik kesinti açık ve kapalı olarak dener. Her koşuda 8. saniyede tek arıza vardır. İki taramada da 2–100 robotlu filolar tüm kapsülleri teslim etti. Tek robotla iki koşu da 0/1 bitti. Bu ek tarama yukarıdaki 74 deneyden bazılarını aynı ayarlarla tekrarlar.

## Modelin sınırları

Bu sürüm sabit bir kapsül grubunu izler. Şarj kararı, tüketim ve süreler simülasyona özeldir. Şarj bağlantısı kurma, rüzgâr, yük ağırlığı, yerde beklerken tüketim ve batarya yaşlanması modellenmez. Uçuş düzlemi geri dönüşler için sırayla ayrılır. Arızaların anında bilindiği ve istasyonların ortak bir görev kaydı kullandığı varsayılır. Deney süreleri gerçek bir batarya veya hava aracı için uçuş verisi sağlamaz.
