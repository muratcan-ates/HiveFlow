# 0.6 · Keşif raporu nasıl teslimata dönüşüyor?

**Keşif ve yardım** senaryosunda kovan başlangıçta boş bir görev listesiyle bekler. Bir keşif robotu talebi gördüğünde kendi kaydını oluşturur. Taşıyıcılar ancak rapor bir istasyona ulaşınca harekete geçebilir. Bu ayrımı görmek için **36 robot**, **Karışık** pil, **Yoğunluğa göre** ve **Dans sinyali** seç. Üç otomatik olayı da açık bırak.

## 36 robotla bir uçuş

| Simülasyon zamanı | Olay | Kovanın bildiği toplam ihtiyaç |
| ---: | --- | ---: |
| 6,63 → 6,83 sn | HF-001, A bölgesinde 8 sağlık malzemesi kapsülüne ihtiyaç olduğunu raporlar. | 8 |
| 7,00 → 11,00 sn | Ağ kesilir. HF-002, 9,73’te B’de 7 kapsüllük su ihtiyacı görür. Raporu saklar. | 8 |
| 11,20 sn | B raporu 1,47 saniyelik bekleyişin ardından ulaşır. | 15 |
| 11,37 sn | HF-003’ün C bölgesinde gördüğü 7 gıda talebi kayda girer. | 22 |
| 14,00 sn | İlk 17 taşıyıcı yola çıkar. A’ya 7, B’ye 6, C’ye 4 taşıyıcı gider. | 22 |
| 20,00 → 20,40 sn | HF-018 arızalanır. Su kapsülünü HF-036 devralır. | 22 |
| 22,00 → 22,20 sn | C’nin talebi 7’den 11’e çıkar. Kovanda yalnızca 4 yeni görev açılır. | 26 |
| 39,37 sn | İkinci grupta A’ya 1, B’ye 1, C’ye 7 taşıyıcı gider. | 26 |
| 78,07 sn | HF-036, arıza yerinden aldığı son kapsülü B’ye ulaştırır. | 26 |

**Görevler** ekranından keşif geçmişiyle kapsül sahiplerini karşılaştır. **Verileri indir** ile simülasyon zamanını, rapor bekleyen kapsülleri, o ana kadar bildirilen ihtiyacı, bölge sinyallerini ve olayları CSV dosyasına kaydedebilirsin. Bir rapor gecikirse teslimat yüzdesinin paydası o rapor geldiğinde büyür. Henüz bildirilmemiş bir talep varsa simülasyon tam başarı ilan etmez.

## Keşif, kesinti ve yeniden deneme

- Üç keşif robotu toplam sayıya dahildir. Her biri ayrı bir şeritte ilerler. HF-001, HF-002 ve HF-003 için tarama hızları sırasıyla 65, 55 ve 35 birim/sn. Algılama yarıçapı 80 birimdir. Robot algıladıktan sonra bir gözlem noktasına iner ve sonraki artışları izler.
- İstasyonlar ortak bir görev listesi tutar. [Radyo modeli](ag-ve-batarya.md) her bağlantı adımında 0,20 sn gecikme ve 270 birim menzil kullanır. Bağlantı yolda koparsa paket iptal olur. Çalışan keşif robotu bağlantı kurulunca güncel toplamı yeniden yollar.
- Kovanın açtığı yeni görev sayısı rapordaki birikimli toplamın daha önce kaydettiği miktarı aşan kısmıdır. Örneğin 7, 7 ve 11 bildirimleri toplam 11 görev oluşturur. Kaybolan paketin yeniden gönderilmesi ikinci bir teslimat başlatmaz.
- Keşif robotu arızalanırsa yarıda kalan paket silinir. Hava sahası boşaldığında kovanda bekleyen, bağlantısı ve pili uygun bir taşıyıcı tarama görevini devralabilir. Yeni robotun bölgeyi tekrar görmesi gerekir. Arızalanan bir taşıyıcının kapsülü ise mevcut [teklif ve devir kurallarıyla](gorev-devri.md) alınır.

## Dans sinyali neyi değiştiriyor?

[Arıların kaynak bilgisini paylaşması](ari-davranisi.md) bu deneye ilham verdi. Rapor, bölgenin kovana göre yönünü (kuzeyden saat yönünde derece), uzaklığını, önceliğini ve ihtiyacı taşır. Kovan her atamadan sonra kalan ihtiyacı yeniden değerlendirir.

```text
sinyal = öncelik × atama bekleyen kapsül sayısı / (1 + kovana uzaklık / 700)
```

Başlangıçta A, B ve C’nin öncelik katsayıları sırasıyla 3, 2 ve 1’dir. Otomatik gıda artışının raporu geldiğinde C’nin katsayısı 4 olur. **+2** ile elle yapılan artış yalnızca miktarı değiştirir.

1. **Dans sinyali** önce hiç teslimat almamış ve yolda taşıyıcısı bulunmayan her bildirilen bölgeye kapasite ölçüsünde birer taşıyıcı ayırır. Sıralamayı sinyal gücü belirler.
2. Kalan her yer için o anda en güçlü bölge seçilir. Ayrılan kapsül o bölgenin bekleyen sayısından düşer. **Sırayla** seçeneği ise bekleyen işi olan bölgeleri A, B, C döngüsünde gezer.
3. Her iki yöntemde de aynı gruptaki taşıyıcılar seçilen teslim noktalarına teklif verir. İlk kalkış en erken 14. saniyededir. Bir grup başlangıçtaki taşıyıcı sayısının yukarı yuvarlanmış yarısını aşamaz. Sonraki grup, önceki uçuşlar bittiğinde kalkar. Yeni bir talep yoldaki kapsülün hedefini değiştirmez.

## Talep kapasiteyi aşarsa

**12 robot** ve **Karışık** pil seç. Otomatik arızayı kapat. Kesinti ve ek gıda ihtiyacı açık kalsın. 10. saniyede duraklat, C’nin **+2** düğmesine üç kez bas ve devam et. Dağıtım yöntemini değiştirip aynı deneyi tekrarla.

| Dağıtım | İlk grup A/B/C | Sağlık | Su | Gıda | Toplam |
| --- | ---: | ---: | ---: | ---: | ---: |
| Dans sinyali | 1/1/3 | 1/2 | 1/2 | 7/9 | 9/13 |
| Sırayla | 2/2/1 | 2/2 | 2/2 | 5/9 | 9/13 |

Dokuz taşıyıcı 13 talebi karşılamaya yetmez. Dans sinyali C’ye iki ek gıda kapsülü ulaştırır. Bunun bedeli A’da bir sağlık malzemesi ve B’de bir su kapsülünün eksik kalmasıdır. Her iki koşu da dört açık taleple biter. Bu tercih, deneydeki öncelik katsayılarının sonucudur.

## Tekrar üretme ve sınırlar

```sh
node --test tests/discovery.test.js
node scripts/discovery-sweep.js
```

Tarama, dört filo büyüklüğünü (12, 36, 64, 100), üç pil profilini, iki dağıtım yöntemini, otomatik arızanın ve ağ kesintisinin açık ve kapalı durumlarını birleştirir. 96 koşunun hepsinde otomatik gıda artışı açık kalır. Testler görev kimliklerini, bölge toplamlarını, pil rezervini, devirleri, minimum uçuş mesafesini ve rapor zamanlarını kontrol eder. [Sonuç tablosu](../README.md) iki yöntemi aynı başlangıç koşullarıyla karşılaştırır.

- Başlangıç talebi taşıyıcı sayısının üçte ikisinin aşağı yuvarlanmış hali, en az 3 kapsüldür. Eşit paylaşım sonrası kalanlar önce A’ya, sonra B’ye gider. Otomatik artış taşıyıcı sayısının sekizde birinin aşağı yuvarlanmış hali, en az 1 kapsüldür. Elle eklemelerle birlikte üst sınır 100 kapsüldür.
- Her taşıyıcı bu senaryoda kovandan bir kez yeni kapsülle çıkar. Arıza yerinden kapsül alma uçuşları ayrıca yapılabilir. Teslimden sonra şarj olup yeniden yük almak için [Sürekli operasyon](surekli-operasyon.md), uçuş sırasında pil kaybını incelemek için [Kovana dönüş](kovana-donus.md) senaryosunu seç.
- Kovanın görmediği toplam ihtiyaç, erken bitişi önlemek için simülatörün koşu sonu kontrolünde kullanılır. Uçuş, iletim ve planlı artış kalmadığında 5 saniyelik bekleme uygulanır. Kalıcı rapor kaybı veya yetersiz kapasite eksik teslimle sonuçlanabilir. Üst süre 300 simülasyon saniyesidir.
- Üç bölge ve tarama şeritleri sabittir. Görüş alanı içinde algılama kusursuz kabul edilir. Ortak kayıt, hatasız konum, öncelik katsayıları ve sinyal hesabı model varsayımlarıdır. Bu simülasyon gerçek saha algılaması, afet önceliklendirmesi veya uçuş güvenliği için doğrulanmamıştır.
