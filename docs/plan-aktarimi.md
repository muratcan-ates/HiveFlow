# Plan aktarımı ve bağlantı kurtarma

**Aracı robot kullanmak merkezin kaç kez devreye girdiğini azaltabilir.** 13 eşleştirilmiş denemenin dokuzunda merkez daha az plan yeniledi, dördünde sayı değişmedi. Aktarmalı kanal dört denemede daha erken bitti, altısında aynı süreyi aldı, üçünde daha uzun sürdü.

## 36 robotla bir mesajı izle

Tarayıcıda **Arıza deneyi → Bağlantı kurtarma → Başlat** seç. Bu örnek 120 birim menzil, her bağlantıda 300 ms gecikme ve %20 kayıp olasılığı kullanır. İlk rota değişiminde aracı robotun etkisini göstermek için 4 numaralı dizi seçildi. Aşağıdaki karşılaştırmalarda farklı diziler kullanılır.

| Simülasyon anı | Ne oluyor? | Nerede görünür? |
|---|---|---|
| 7–11 sn | Genel radyo kesintisinde bekleyen mesajlar temizlenir. | Haritanın altındaki bağlantı çubuğu |
| 18 sn | R1 kapanır. HF-009’un planı HF-027 üzerinden HF-006 ve HF-012’ye ulaşmıştır. | Görevler → Plan aktarımları |
| 18–23 sn | HF-006, 633 ms önce gönderilmiş tek mesajla 16 birimde kalır. Aynı mesajı alan HF-012’nin önerisi HF-006 ile çakıştığı için merkez bu planı yeniler. | Robot seç → HF-006 → Görevler → Seçili robotun kullandığı mesajlar |
| 20–60 sn | Üç kovan kendi grubuyla çalışır. Ayrı gruplar birbirine mesaj iletemez. Dokuz plan kararında grup içi mesaj kullanılır. | Kovanlar ayrı ve Plan kanalı bölümleri |
| 25 sn | HF-009 alıcı durumundadır. HF-015 üzerinden ulaşan mesajlardan biri haritada görülebilir. | Harita katmanları → Komşu bağlantıları |
| 45 ve 60 sn | Önce R1 yeniden açılır, ardından kovanlar kayıtlarını birleştirir. | Görevler ve kovan göstergeleri |

Pembe kesikli oklar hâlâ kullanılabilen aktarım yollarından örneklerdir. Pembe halka aracı robotu, sarı çizgiler doğrudan bağlantıları gösterir. Robotun son kararında kullandığı mesajlar geçmiş kaydıdır. Haritadaki güncel bağlantılar değiştiğinde bu kayıt korunur.

Bu örnekte 100 kapsül 289,30 saniyelik operasyonda teslim edildi. 41.003 gönderimin 31.484’ü alındı, 8.096’sı kayboldu, 1.423’ü geçersiz kaldı. Robotlar kararlarında 370 doğrudan ve 17 aktarılan mesaj kullandı. Üç planda bilgi yalnızca aracıyla geldi. Merkez toplam 21 planı yeniledi.

## Kendi deneyini kur

1. **Standart plan → Sürekli operasyon → Hava sahası → Binalar ve rüzgâr** seç.
2. **İrtifa** menüsünde **3B · Üç katman** veya **3B · Akıllı seçim**, ardından **Uçuş planı → Komşularla** seç.
3. **Plan kanalı** menüsünden bir yöntem belirle. **Anlık** v1.3 davranışını korur. **Doğrudan** ile **Aktarmalı** aynı dinleme aralıklarını ve gecikme modelini kullanır.
4. Gecikmeyi 100, 300 veya 600 ms, kayıp olasılığını %0, %20, %50 veya %100 seç. Aynı kayıp örneklerini tekrarlamak için dizi numarasını sabit tut. **Verileri indir** ile CSV’de paket akışını ve kararları incele.

## Model

- **Hazırlık** — Aynı anda hazır olan taşıyıcılar kalkış ve dönüşten önce kimlik sırasına göre 0–1,5 saniyelik bir aralığa dağıtılır. Karar aralıkları 100 ms’dir. Sırasını bekleyen robot zeminde kalır ve mesaj dinleyebilir. Bu süre sonuca dahildir. Havadaki zorunlu rota değişiklikleri bekletilmez.
- **Yayın** — Robot, kabul edilen planını hemen ve ardından 500 ms arayla doğrudan komşularına yollar. Fiziksel menzil üç boyutlu uzaklıkla ölçülür. Yükleme, şarj ve park sırasında yayın yapılmaz.
- **Aracı seçimi** — Her yayında gönderen, menzilinin %70’ine en yakın uzaklıktaki komşuyu seçer. Eşitlikte küçük kimlik önceliklidir. Bu sezgisel kural, kapsama alanını genişletirken hareket için bir miktar pay bırakmayı amaçlar. Seçilen robot paketi alırsa kaynağa geri göndermeden komşularına bir kez iletir. İkinci bir aracı yoktur. Aracı kaybolursa sonraki yayında kalan komşular arasından yeniden seçim yapılır.
- **Gecikme ve kayıp** — Bir paket her bağlantıda ayrı bir kayıp örneğine ve gecikmeye tabidir. Kayıp örneği dizi numarası, gönderim adımı, kaynak, aracı ve alıcı kimliğinden üretilir. Aracı eklemek aynı anda gerçekleşen aynı doğrudan gönderimin örneğini değiştirmez. Uçuşlar ayrıştığında sonraki gönderimler de farklılaşabilir.
- **Geçerlilik** — Kaynak plan değiştiyse, yol kopmuşsa veya ilk yayından beri 1,5 saniyeden fazla geçtiyse mesaj kullanılamaz. Aktarım bu süreyi sıfırlamaz. Aynı kaynaktan en fazla bir kopya karara girer. Geçerli doğrudan kopya varsa ona öncelik verilir. Radyo kapatma, robot arızası ve ağ ayrılması sırasında ilgili bekleyen paketler ve kayıtlar temizlenir.
- **Karar** — Robot, duyduğu rezervasyonları ve aynı hedefe gidenlerin irtifa önerilerini [v1.3 kurallarıyla](komsu-koordinasyonu.md) değerlendirir. Merkez duyulmayan trafiğe karşı bağımsız denetimi sürdürür. Öneri çakışıyorsa etkilenen planı yeniler. Kabul edilmeyen denemeler mesaj ya da karar sayaçlarını artırmaz.

## Sayaçları yorumlama

**Gönderim** her alıcı için ayrı sayılır. Bir yayın sekiz komşuya gidiyorsa sekiz gönderim kaydedilir. Başarılı aktarımlarda ikinci bağlantı da bu toplama girer. Her anda gönderilen toplam, alınan, rastgele kaybolan, geçersiz kılınan ve yoldaki paketlerin toplamına eşittir.

**Kullanılan aktarım** bir plan önerisi hazırlanırken okunan aktarmalı mesaj sayısıdır. **Sadece aktarma**, robotun hiçbir geçerli doğrudan mesaj almadan en az bir aktarmalı mesajla öneri oluşturduğu karar sayısıdır. Sonradan merkezde yenilenen öneriler de bu iki sayıya girer. Alınmış bir paket birden çok kararda kullanılabilir veya hiçbir kararda kullanılmadan süresi dolabilir.

## Tekrarlanabilir karşılaştırma

Node.js 20 veya üzeriyle depo kökünde çalıştır.

```sh
node --test tests/channel.test.js
node scripts/channel-sweep.js
```

Her çifte aynı takvim uygulanır. Genel radyo kesintisi 7–11. saniyelerde, R1 kapanışı 18–45. saniyelerde ve kovan ayrılığı 20–60. saniyelerdedir. Üç kovan, akıllı dönüş, 12 şarj noktası, karışık başlangıç pili, dengeli dans, üç irtifa katmanı, 120 birim menzil, rüzgâr ve ek talep kullanılır. Otomatik robot arızası kapalıdır.

Süreler son dönüş dahil simülasyon saniyesidir. Pil sütunu uçuşta harcanan puanı gösterir. Dizi numarası tekrarlanabilir kayıp örneğini, ms sütunu tek bağlantının gecikmesini belirtir.

### 36 robot · 100 kapsül

| ms | Kayıp | Dizi | Kanal | Bitiş (sn) | Pil | Gönderim | Kayıp paket | Kullanılan aktarım | Sadece aktarma | Merkezde yenilenen |
|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|
| 300 | %20 | 42 | Doğrudan | 285,23 | 3705,83 | 25618 | 5259 | 0 | 0 | 23 |
| 300 | %20 | 42 | Aktarmalı | 285,23 | 3705,83 | 41600 | 8466 | 12 | 1 | 22 |
| 300 | %20 | 7 | Doğrudan | 288,23 | 3713,44 | 25403 | 5184 | 0 | 0 | 21 |
| 300 | %20 | 7 | Aktarmalı | 285,10 | 3714,44 | 41559 | 8347 | 14 | 1 | 20 |
| 300 | %20 | 91 | Doğrudan | 284,80 | 3716,09 | 25654 | 5087 | 0 | 0 | 25 |
| 300 | %20 | 91 | Aktarmalı | 284,80 | 3716,09 | 41360 | 8197 | 11 | 1 | 24 |
| 300 | %50 | 42 | Doğrudan | 285,77 | 3748,00 | 25838 | 12902 | 0 | 0 | 38 |
| 300 | %50 | 42 | Aktarmalı | 285,77 | 3746,00 | 36267 | 18083 | 18 | 0 | 34 |
| 300 | %50 | 7 | Doğrudan | 289,23 | 3736,36 | 25315 | 12599 | 0 | 0 | 31 |
| 300 | %50 | 7 | Aktarmalı | 284,93 | 3733,44 | 35725 | 17887 | 22 | 3 | 31 |
| 300 | %50 | 91 | Doğrudan | 288,33 | 3730,19 | 25153 | 12503 | 0 | 0 | 34 |
| 300 | %50 | 91 | Aktarmalı | 287,23 | 3725,66 | 35183 | 17478 | 16 | 0 | 33 |

### 100 robot · 100 kapsül

| ms | Kayıp | Dizi | Kanal | Bitiş (sn) | Pil | Gönderim | Kayıp paket | Kullanılan aktarım | Sadece aktarma | Merkezde yenilenen |
|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|
| 100 | %20 | 42 | Doğrudan | 178,60 | 4215,69 | 72912 | 14553 | 0 | 0 | 36 |
| 100 | %20 | 42 | Aktarmalı | 179,53 | 4203,98 | 128905 | 25565 | 95 | 0 | 25 |
| 300 | %20 | 42 | Doğrudan | 177,70 | 4284,42 | 73901 | 14737 | 0 | 0 | 62 |
| 300 | %20 | 42 | Aktarmalı | 178,77 | 4289,05 | 127015 | 25370 | 37 | 0 | 60 |
| 600 | %20 | 42 | Doğrudan | 177,43 | 4332,48 | 75078 | 15029 | 0 | 0 | 75 |
| 600 | %20 | 42 | Aktarmalı | 177,43 | 4332,48 | 126281 | 25180 | 2 | 0 | 75 |
| 300 | %0 | 42 | Doğrudan | 178,33 | 4285,27 | 74000 | 0 | 0 | 0 | 54 |
| 300 | %0 | 42 | Aktarmalı | 178,33 | 4285,27 | 140823 | 0 | 3 | 0 | 54 |
| 300 | %50 | 42 | Doğrudan | 180,10 | 4317,58 | 74041 | 37206 | 0 | 0 | 71 |
| 300 | %50 | 42 | Aktarmalı | 182,90 | 4299,83 | 107571 | 53943 | 69 | 1 | 67 |
| 300 | %100 | 42 | Doğrudan | 173,37 | 4292,95 | 74694 | 74694 | 0 | 0 | 94 |
| 300 | %100 | 42 | Aktarmalı | 173,37 | 4292,95 | 74694 | 74694 | 0 | 0 | 94 |

### 100 robot · 1.000 kapsül

| ms | Kayıp | Dizi | Kanal | Bitiş (sn) | Pil | Gönderim | Kayıp paket | Kullanılan aktarım | Sadece aktarma | Merkezde yenilenen |
|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|
| 300 | %20 | 42 | Doğrudan | 936,20 | 34178,32 | 824309 | 164814 | 0 | 0 | 499 |
| 300 | %20 | 42 | Aktarmalı | 932,40 | 34191,48 | 1437600 | 286901 | 595 | 0 | 484 |

## Bulgular ve sınırlar

- **Uzun operasyon** — Aktarma, 100 robot ve 1.000 kapsülle merkezde yenilenen planları 499’dan 484’e düşürdü. Bitiş 3,80 saniye erkene geldi. Ek 613.291 paket gönderildi ve uçuşta 13,16 puan daha fazla pil tüketildi.
- **Gecikme** — 100 robot ve 100 kapsülle %20 kayıpta, bağlantı başına 100 ms gecikmede 95 aktarmalı mesaj kullanıldı. 600 ms’de bu sayı ikiye düştü. İki bağlantı zaten 1.200 ms sürdüğü için mesajın geçerlilik süresinden en fazla 300 ms kalır.
- **Tam kayıp** — %100 kayıp yalnızca uçuş planı kanalına uygulanır. Görev dağıtımı ve merkezi doğrulama çalışır. İki modda da 94 plan merkezde yenilendi. Kovan bağlantısı dahil bütün haberleşmenin kesildiği bir deneyi temsil etmez.

26 koşuda 4.400 teslimat doğrulandı. Betik her koşuda görev kimliklerini, sahipleri, dönüşleri, pil rezervini, en küçük uçuş aralığını ve paket toplamlarını denetler. Temas veya saha ihlali kaydedilmedi. Sonuçlar sabit bir simülasyon ve sınırlı sayıda kayıp dizisine aittir. Radyo enerji tüketimi, kanal kapasitesi, gerçek antenler ve yayılım koşulları modellenmez. Gerçek uçuş için uygunluk değerlendirmesi yapılmaz.
