# Akıllı aktarım ve radyo tüketimi

**Aynı planı tekrar göndermek hangi durumda yararlı?** HiveFlow 1.5 yeni planlara, menzile yeni giren komşulara ve kararını henüz vermemiş robotlara öncelik verir. Bu sürümde her gönderimin ve geçerli alımın maliyeti ilgili robotun pilinden düşülebilir.

## İlk deneme

1. Tarayıcıda **Arıza deneyi → Akıllı aktarım → Başlat** seç. 4× hızda 18. saniye civarında duraklat.
2. **HF-006** robotunu seç. **Görevler → Aracı değişimleri** filtresinde bu robotun 17,67. saniyede HF-009’dan HF-012’ye geçtiğini görebilirsin. O anda dört doğrudan komşusu vardı. Yeni aracı, kalkış sırasını bekleyen komşulara ikinci bir iletim yolu sağladı.
3. **Görevler → Radyo tüketimi → Robotlara göre radyo tüketimi** altında gönderim ve alım sayılarıyla pil puanlarını incele. Haritadaki mavi halka kısa süre önce seçilen aracıyı gösterir. Pembe oklar o an hâlâ geçerli olan aktarmalı mesajlardan örnekler verir.
4. **Sonuca git** ile operasyonu bitir. Örnek koşuda 100 kapsül teslim edilir ve son robot 286,73. saniyede döner. **Verileri indir** ile CSV kaydını alabilirsin.

| Aynı 36 robot, dizi 4, radyo maliyeti açık | Eski aktarım kuralı | Uyarlı aktarım |
|---|---:|---:|
| Gönderilen paket | 40.904 | 11.151 |
| Aracının gönderdiği paket | 15.705 | 1.074 |
| Radyo tüketimi | 12,452 | 3,386 |
| Uçuş ve teslimat tüketimi | 3.709,736 | 3.720,725 |
| Toplam pil puanı | 3.722,188 | 3.724,111 |
| Merkezde yenilenen plan | 26 | 21 |
| Operasyon süresi | 294,23 sn | 286,73 sn |

Bu örnekte radyo tüketimi %72,8 azaldı. Uçuş tüketimindeki artış toplamı 1,923 puan yükseltti. Her iki yöntemde de haberleşme maliyeti açık olduğu için eski sürümdeki maliyetsiz deneyden farklı şarj süreleri ve uçuşlar görülebilir.

## Tekrarları azaltma

Her robot 500 ms aralıkla ve yeni bir planı kabul ettiğinde komşularını değerlendirir. Değişmeyen bir planın kime yeniden gönderileceği her alıcı için ayrı izlenir.

- **Yeni plan ve yeni temas** ilk yayın fırsatında öncelik alır. Bir robot daha önce aracı üzerinden duyulmuş olsa da doğrudan menzile yeni girince paylaşım yapılır.
- **Karar bekleyen robot** mesaj bir bağlantı gecikmesi içinde karar anına yetişebiliyorsa yeniden gönderim alabilir. İki bağlantılık yedek yol ancak zaman yetiyorsa ve kayıp olasılığı sıfırdan büyükse kullanılır.
- **Olağan yenileme** için dörtten az doğrudan komşuda 1 saniye, dört veya daha fazla komşuda 1,5 saniye beklenir. Aracıya yeni alıcılar için gönderilmesi gereken paket bu aralığı beklemez.
- **Kopan aktarım** halinde yolun iki bağlantısı da kontrol edilir. Kaynak aracıyı ya da aracı alıcıyı göremez hâle gelirse eski aktarım yeni bir yolu engellemez. Yeniden seçim sonraki yayın değerlendirmesinde yapılır.

Gönderici, bir iletimin kaybolup kaybolmayacağını bilemez. Yenileme süreleri gönderim denemesine dayanır. Alıcı geçerli doğrudan kopyaya öncelik verir. Aynı kaynağın iki kopyası tek oy sayılır ve 1,5 saniyeden eski bilgi kullanılamaz. [Gecikme ve paket kaybı modeli](plan-aktarimi.md)

### Haritadaki yüzdeyi okuma

**Atlanan**, o koşunun olası doğrudan gönderimleri içinde kuralın elediği paydır. Örnek koşuda 25.364 fırsatın 15.287’si atlandı. Kalan 10.077 doğrudan gönderim ile aracıların 1.074 gönderimi toplam 11.151 paket eder. Ekrandaki %60,3 bu tek koşunun doğrudan gönderimlerine aittir. İki ayrı operasyonun tüm paketlerini karşılaştırınca azalma %72,7’dir. Kayıp ve pil yetersizliği nedeniyle engellenen paketler atlanan sayısına dahil edilmez.

## Yoğunluğa göre aracı seçimi

Bir robot yalnızca radyo menzilindeki komşuları arasından aracı seçebilir. Her aday, kendi komşularından mesajı alabilecek hedefler üzerinden değerlendirilir. Gereken ikinci bir alıcı yoksa aracı seçilmez. Seçilen aracı her alıcıya en fazla bir kez iletebilir.

| Terim | Hesap |
|---|---|
| Ek erişim | Gönderenin doğrudan menzili dışındaki, yenilemesi gereken veya karar bekleyen uygun alıcı sayısı |
| Bekleyen | Ek erişim içinde mesajın iki adımda yetişebildiği, karar bekleyen alıcılar |
| Yedek | Doğrudan menzilde olup ikinci kopya kararına yetişebilen alıcılar |
| Fayda | Ek erişim + 2 × bekleyen + yedek × kayıp olasılığı |
| Yoğunluk | Doğrudan komşu sayısı / (doğrudan komşu sayısı + 6) |
| Son yük | Adaya son bir saniyede verilen aktarma görevlerindeki hedef sayılarının toplamı |
| Pil çarpanı | Harcanabilir pil / 10, en çok 1. Radyo maliyeti kapalıysa 1 |
| Puan | Fayda × pil çarpanı / (1 + yoğunluk × son yük) |

Bir adayın pili kendi alımına ve hedeflerin tamamına azami menzilde gönderime yetmiyorsa elenir. Kalanlar arasından en yüksek puan seçilir. Eşitlikte önce aynı planın önceki aracısı, sonra küçük robot kimliği tercih edilir. Yoğunluk arttıkça yakın zamanda çok iş almış bir aracıya yeniden görev vermenin puanı düşer. Katsayılar bu simülasyonda kullanılan sezgisel tercihlerdir.

**Aracı seçimi** kaynak tarafından aracıya gönderilen paketleri, **aracı değişimi** aynı plan içinde farklı bir aracıya geçişleri sayar. İlk bağlantıda paket kaybolabilir. **Yeniden yayın** ise aracının en az bir alıcıya gönderim yaptığı plan mesajlarını sayar. Bir yeniden yayın birden fazla alıcıya gidebilir.

## Radyo ve pil

**Radyo pil maliyeti** uyarlı kanalda başlangıçta açıktır. Eski doğrudan ve aktarmalı kanallarda isteğe bağlıdır. Anlık ve merkezi planlama bu yeni maliyeti kullanmaz.

- Her gönderim alıcı başına `0,00020 + 0,00010 × (d / 120)²` puan tüketir. `d` iki robot arasındaki üç boyutlu uzaklıktır. Kayıp paketin göndericisi de bu maliyeti öder.
- Geçerlilik kontrolünü geçen her alım 0,00010 puandır. Bir aracı paketi alırken alım, başkasına iletirken yeniden gönderim maliyeti öder. Geçersiz veya kaybolmuş paket için alıcıdan puan düşülmez.
- Tam pil 100, korunan rezerv 8 puandır. Kalan uçuş parçaları, henüz planlanmamış bacaklar, bırakma işleminin kalanı ve mevcut dönüş noktası için gereken enerji önce ayrılır. Planlanmamış bacaklarda o anki engeller ve en yüksek karşı rüzgârla izin verilen rotaların en pahalı seçeneği esas alınır. Gelecekteki bir kovan kapanması önceden bilinmez.
- Kalan pay yetmezse gönderim denenmeden durur veya alım reddedilir. Engellenen gönderimler paket sayısına girmez. Reddedilen alımlar geçersiz paket sayısına girer. Görev raporunda iki enerji engeli ayrı izlenebilir.

Bu puanlar donanım ölçümü değildir. Model yalnızca uçuş planı kanalının adresli paketlerini ücretlendirir. Komşu listeleri ile dinleme sıralarının bilindiği varsayılır. Bu bilgilerin edinilmesi, boşta dinleme, görev dağıtımı, antenler ve kanal kapasitesi modellenmez. Merkezi çakışma denetimi çalışmaya devam eder.

## Karşılaştırmayı tekrarla

Node.js 20 veya üzeriyle depo kökünde çalıştır.

```sh
node --test tests/adaptive.test.js tests/radio-energy.test.js
node scripts/adaptive-sweep.js
```

İki aktarım kuralında da radyo maliyeti açıktır. **Sabit** satırı v1.4’teki 500 ms yayın aralığı ve menzilin %70’ine en yakın uzaklıktaki aracı kuralıdır. **Uyarlı** yeni yöntemdir. **Doğrudan** satırında ikinci adım yoktur. Bu seçenekler, arayüzde sırasıyla **Aktarmalı**, **Uyarlı**, **Doğrudan** adlarıyla görünür.

Tüm koşular üç kovanla akıllı dönüş, toplam 12 şarj noktası, karışık başlangıç pili, dengeli dans, üç irtifa katmanı, binalar, rüzgâr ve ek talep kullanır. Radyo 7–11. saniyelerde kesilir, R1 18–45. saniyelerde kapalıdır, kovanlar 20–60. saniyelerde ayrı çalışır. Otomatik robot arızası kapalıdır. Kayıp dizisi, bağlantı başına gecikme ve menzil her karşılaştırma içinde aynıdır.

**İkinci adım** aracıdan alıcıya yapılan gönderimlerin sayısıdır ve paket toplamına dahildir. **Merkez** bağımsız denetimden sonra yeniden planlanan önerileri sayar. Süre son dönüş dahil simülasyon saniyesidir. Yuvarlama öncesi toplanan pil puanları, tablodaki iki bileşenin toplamından 0,001 farklı görünebilir.

### 36 robot · 100 kapsül

| Menzil | ms | Kayıp | Dizi | Kanal | Paket | İkinci adım | Radyo | Uçuş | Toplam pil | Merkez | Bitiş (sn) |
|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|
| 120 | 300 | %20 | 4 | Sabit | 40904 | 15705 | 12,452 | 3709,736 | 3722,188 | 26 | 294,23 |
| 120 | 300 | %20 | 4 | Uyarlı | 11151 | 1074 | 3,386 | 3720,725 | 3724,111 | 21 | 286,73 |
| 120 | 300 | %20 | 42 | Sabit | 40472 | 15491 | 12,289 | 3696,359 | 3708,649 | 25 | 288,93 |
| 120 | 300 | %20 | 42 | Uyarlı | 11329 | 1130 | 3,430 | 3705,826 | 3709,256 | 22 | 285,23 |
| 120 | 300 | %20 | 7 | Sabit | 41282 | 15865 | 12,511 | 3726,354 | 3738,865 | 20 | 288,33 |
| 120 | 300 | %20 | 7 | Uyarlı | 11385 | 1166 | 3,443 | 3712,613 | 3716,056 | 20 | 285,17 |
| 120 | 300 | %20 | 91 | Sabit | 41153 | 15935 | 12,503 | 3724,033 | 3736,536 | 21 | 287,83 |
| 120 | 300 | %20 | 91 | Uyarlı | 11378 | 1157 | 3,447 | 3716,094 | 3719,540 | 24 | 284,83 |

### 100 robot · 100 kapsül

| Menzil | ms | Kayıp | Dizi | Kanal | Paket | İkinci adım | Radyo | Uçuş | Toplam pil | Merkez | Bitiş (sn) |
|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|
| 60 | 300 | %20 | 42 | Sabit | 57062 | 23269 | 16,245 | 4301,185 | 4317,430 | 62 | 183,53 |
| 60 | 300 | %20 | 42 | Uyarlı | 20894 | 6432 | 5,977 | 4291,465 | 4297,442 | 64 | 180,10 |
| 120 | 300 | %20 | 42 | Sabit | 126633 | 53187 | 39,383 | 4284,489 | 4323,872 | 60 | 178,77 |
| 120 | 300 | %20 | 42 | Uyarlı | 32401 | 4996 | 10,125 | 4289,054 | 4299,179 | 60 | 178,77 |
| 240 | 300 | %20 | 42 | Sabit | 194909 | 85689 | 76,200 | 4289,621 | 4365,822 | 61 | 181,57 |
| 240 | 300 | %20 | 42 | Uyarlı | 50382 | 10698 | 19,885 | 4280,133 | 4300,019 | 58 | 180,13 |
| 120 | 100 | %20 | 42 | Sabit | 128905 | 55191 | 40,329 | 4203,984 | 4244,314 | 25 | 179,53 |
| 120 | 100 | %20 | 42 | Uyarlı | 33651 | 5942 | 10,549 | 4240,557 | 4251,106 | 29 | 181,00 |
| 120 | 600 | %20 | 42 | Sabit | 124319 | 50477 | 38,156 | 4345,915 | 4384,070 | 77 | 184,80 |
| 120 | 600 | %20 | 42 | Uyarlı | 31613 | 3966 | 9,760 | 4332,476 | 4342,236 | 75 | 177,43 |
| 120 | 300 | %0 | 42 | Sabit | 142038 | 67383 | 46,897 | 4291,252 | 4338,149 | 55 | 176,53 |
| 120 | 300 | %0 | 42 | Uyarlı | 32681 | 5251 | 10,849 | 4284,315 | 4295,164 | 52 | 179,63 |
| 120 | 300 | %50 | 42 | Sabit | 106682 | 33189 | 30,116 | 4293,889 | 4324,005 | 64 | 179,77 |
| 120 | 300 | %50 | 42 | Uyarlı | 31082 | 3480 | 8,818 | 4317,582 | 4326,400 | 69 | 180,10 |
| 120 | 300 | %100 | 42 | Sabit | 73688 | 0 | 17,221 | 4278,453 | 4295,674 | 90 | 175,87 |
| 120 | 300 | %100 | 42 | Uyarlı | 27470 | 0 | 6,432 | 4278,453 | 4284,885 | 90 | 175,87 |

### 100 robot · 1.000 kapsül

| Menzil | ms | Kayıp | Dizi | Kanal | Paket | İkinci adım | Radyo | Uçuş | Toplam pil | Merkez | Bitiş (sn) |
|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|
| 120 | 300 | %20 | 42 | Doğrudan | 835208 | 0 | 259,949 | 34285,902 | 34545,851 | 495 | 933,33 |
| 120 | 300 | %20 | 42 | Sabit | 1450378 | 615666 | 452,642 | 34461,843 | 34914,485 | 499 | 942,27 |
| 120 | 300 | %20 | 42 | Uyarlı | 379664 | 71709 | 119,329 | 34344,493 | 34463,822 | 469 | 932,50 |

## Sonuçları yorumlama

13 eşleştirilmiş karşılaştırmanın tamamında uyarlı yöntem daha az paket gönderdi. Azalma %62,72 ile %76,99 arasında değişti. Radyo maliyeti 13 karşılaştırmada da düştü. Toplam pil tüketimi dokuz koşuda azaldı ve dört koşuda arttı. Uyarlı kanal sekiz kez daha erken, iki kez aynı anda ve üç kez daha geç bitirdi.

En uzun koşuda önceki aktarım kuralına göre 1.070.714 daha az paket gönderildi. Radyodan 333,313 puan ve uçuşlardan 117,350 puan tasarruf edildi. Toplam azalma 450,663 pil puanıydı. Merkez 30 daha az plan yeniledi. Son dönüş 9,77 saniye erkene geldi. Yalnızca doğrudan iletimle karşılaştırıldığında ise bitiş farkı 0,83 saniyeydi.

27 koşuda 5.400 teslimat doğrulandı. Her görev kimliği kendi koşusunda bir kez teslim edildi. Testler dönüşleri, minimum uçuş aralığını, rezervi, paket dengesini ve robotların radyo tüketimlerinin filo toplamıyla eşleşmesini kontrol eder. Temas veya saha ihlali kaydedilmedi. Bu sonuçlar seçilen harita, katsayılar ve kayıp dizileriyle sınırlıdır.
