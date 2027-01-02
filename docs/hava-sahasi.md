# HiveFlow 1.1 · Değişken hava sahası

**100 robot ve 1.000 kapsülle, R1’i 38 saniye kapatmak neyi değiştirdi?** Binalar ve rüzgâr aynıyken 22 rota yeniden planlandı. Son kapsül 18,20 saniye daha geç ulaştı. Dönüş ve şarj dahil toplam süre 19,26 saniye uzadı. Filo 522,23 birim daha kısa yol almasına rağmen 80,55 puan daha fazla pil kullandı. Yol uzunluğu tek başına rüzgârın ve zamana bağlı beklemelerin etkisini göstermiyor.

## Haritada izle

1. `index.html` dosyasını aç. **Arıza deneyi → Değişken hava sahası** seç. **Başlat** ile uçuşu izle.
2. 17. saniyede R1 kırmızı taralı alana dönüşür. Yedi rota değişir. Harita katmanlarından **Uçuş rotaları** açıkken bir taşıyıcı seçerek sıradaki dönüş noktalarını izle.
3. 55. saniyede R1 yeniden açılır. Beş rota daha değişir. **Sonuca git** ve **Görevler → Hava sahası** ile rüzgâr değişimlerini ve kalan yol uzunluklarını incele. Başka müdahale yapmazsan 100 teslimat ve 12 rota değişikliği görürsün.
4. Kendi denemen için **Standart plan → Sürekli operasyon → Hava sahası** menüsünde **Açık arazi**, **Binalar** veya **Binalar ve rüzgâr** seç. **R1’i kapat** ve **R1’i aç** düğmeleri çalışma sırasında veya duraklatılmışken kullanılabilir. Bir kovanı kapatabilir, bağlantıyı kesebilir veya taşıyıcıyı devre dışı bırakabilirsin.

**Kapalı** varsayılan seçimdir. Eski deneylerdeki yerel yönlendirme ve CSV düzeni korunur. **Açık arazi** engel ve rüzgâr olmadan yeni zamanlama yöntemini çalıştırır. Çevre etkisini ayırmak için bu seçimi karşılaştırma tabanı olarak kullan.

## Tekrarlanabilir karşılaştırma

Node.js 20 veya üzeriyle depo kökünde çalıştır. Harici paket gerekmez.

```sh
node scripts/airspace-sweep.js
node --test tests/airspace.test.js tests/traffic.test.js
```

İki filo boyutunda da üç kovan, 12 şarj noktası, akıllı dönüş, dengeli dans, karışık başlangıç pili ve 1,5 birim ek uçuş aralığı kullanıldı. İlk üç robot keşif yapar. Radyo 7–11. saniyelerde kesilir. 22. saniyede C bölgesine gelen 10 ek istek toplam hedefe dahildir. Otomatik robot arızası kapalıdır. Son satırda R1, 17. saniyeden 55. saniyeye kadar kapalıdır. Süreler simülasyon saatine aittir. Aynı koşullar aynı sonuçları üretir.


### 36 robot · 100 kapsül · 12 şarj noktası

| Hava sahası | Son teslim (sn) | Bitiş (sn) | Yol (br) | Pil (puan) | Dolaylı rota | Yeni rota | En yakın geçiş (br) |
|---|---:|---:|---:|---:|---:|---:|---:|
| Açık arazi | 193,77 | 216,70 | 70049,11 | 3018,71 | 0 | 0 | 13,76 |
| Binalar | 191,17 | 214,90 | 70517,97 | 3038,25 | 109 | 0 | 13,61 |
| Binalar + rüzgâr | 191,47 | 214,23 | 70419,80 | 3058,22 | 109 | 0 | 13,63 |
| Binalar + rüzgâr + R1 | 191,50 | 214,30 | 70438,47 | 3059,40 | 120 | 12 | 13,69 |

### 100 robot · 1000 kapsül · 12 şarj noktası

| Hava sahası | Son teslim (sn) | Bitiş (sn) | Yol (br) | Pil (puan) | Dolaylı rota | Yeni rota | En yakın geçiş (br) |
|---|---:|---:|---:|---:|---:|---:|---:|
| Açık arazi | 716,50 | 754,67 | 668447,08 | 28851,96 | 0 | 0 | 13,60 |
| Binalar | 772,80 | 806,37 | 670975,68 | 28957,32 | 959 | 0 | 13,60 |
| Binalar + rüzgâr | 761,07 | 791,47 | 671343,26 | 29160,29 | 952 | 0 | 13,61 |
| Binalar + rüzgâr + R1 | 779,27 | 810,73 | 670821,03 | 29240,84 | 987 | 22 | 13,60 |

Sekiz koşudaki 4.400 teslimatın her birinde görev kimliği bir kez işlendi. Temas ve engel ihlali sayısı sıfırdı. Bu sonuçlar tek bir harita, rüzgâr dizisi ve görev düzeni için geçerlidir. Özellikle 36 robotta R1’in etkisi yalnızca 0,07 saniye oldu. Farklı filo büyüklüklerine aynı gecikmeyi uygulamak yanıltıcı olur.

- **Son teslim** son kapsülün bırakıldığı anı, **bitiş** dönüş ve şarj dahil operasyonun tamamlandığı anı gösterir.
- **Yol** keşif, teslimat, kurtarma ve dönüş için kat edilen toplam harita mesafesidir. **Pil** toplam tüketimdir. Şarjda kazanılan enerji bu değerden düşülmez.
- **Dolaylı rota** en az bir ara dönüş noktası içeren her yeni planı sayar. **Yeni rota** R1 değişikliğinde kalan yolu değişen her planı sayar. Bir robot birden fazla kez sayılabilir. Kovan değişiklikleri ayrı izlenir.
- **En yakın geçiş** havadaki iki robotun merkezleri arasındaki en küçük uzaklıktır. Denetim her zaman adımı içindeki hareketin tamamını kapsar. Temas eşiği 12 birimdir.

## Rota, zaman ve enerji

[Geometri](../src/airspace.js) modelinde harita 1.000 × 600 birimdir. Üç bina ve isteğe bağlı R1 dikdörtgenlerden oluşur. Robot yarıçapı 6 birimdir. Harita kenarları ve engeller için 2 birim ek payla merkezden 8 birim mesafe bırakılır. Düz hat geçilemiyorsa görünür köşeler birbirine bağlanır. Dijkstra algoritması bu ağdaki en kısa yolu seçer. Tampon sınırına teğet geçişe izin verilir.

[Uçuş zamanlaması](../src/traffic.js) 30 Hz ortak simülasyon saatini kullanır. Yol, dönüş noktalarında ve rüzgâr değişimlerinde parçalara ayrılır. Planlayıcı her parça çiftinde bağıl hareketin en yakın noktasını kontrol eder. Önce havadaki robotlar, sonra kalkış bekleyenler kimlik sırasıyla değerlendirilir. Uygun boşluk yoksa kalkış 0,2 saniyelik adımlarla ertelenir. Havadaki bir robot beklerse o süre boyunca konumu da ayrılır. Teslimat noktasındaki bırakma süresi hesaba katılır. Modelde yerde bekleyenler, şarj olanlar ve gözlem noktasına yerleşen keşif robotları uçuş trafiğine dahil edilmez.

Çevre açıkken yaklaşma ayarı, 12,1 birim temel aralığın üzerine 0, 0,75 veya 1,5 birim ekler. Yerel yoğunluk yönlendirmesi bu modda uygulanmaz. Bağımsız temas denetimi ve engel kontrolü her adımda çalışır. Planlanan hareket bir engeli keserse ihlal sayacı artar ve simülatör hareketi uygulamadan durur.

Rüzgâr her 8 saniyede değişir. Sağa doğru x, aşağıya doğru y artar. Saniyedeki harita birimi cinsinden altı vektör 48 saniyede bir tekrarlanır.

```text
(-4, 1)  (2, -3)  (-3, -4)  (4, 2)  (0, 4)  (-2, 3)
```

Taşıyıcıların havaya göre hızı 36 birim/sn’dir. Keşif hızları görevden gelir. Robot, yan rüzgârı dengeleyerek rotayı izler. `v` havaya göre hız, `u` rüzgârın rota boyunca bileşeni, `w` enine bileşeni olduğunda yer hızı `g = sqrt(v² − w²) + u` olur. Bir hareketin pil maliyeti `mesafe × v / (24 × g)` puandır. Tam bir kapsül bırakma işlemi 1 puandır. Şarj dışı bekleme ve kalkış için ek tüketim modellenmez. Her robotun rezervi 8 puandır.

Kovan sıralamasında önceki grup süresi ve şarj kuyruğu tahmini korunur. İniş yeri uygunluğu ve kapsül kurtarma teklifleri mevcut engeller ile rüzgâr tahminini hesaba katar. Gerçek hareket zamanı belirlenirken enerji bir kez daha kontrol edilir. Gelecekteki operatör müdahaleleri tahmin edilmez.

## Bir değişiklik uygulanamazsa

- R1’de veya tamponunda bir robot ya da kurtarılmayı bekleyen kapsül varsa alan açık kalır. Kalan yollar için uygun zaman veya enerji bulunamazsa mevcut uçuşlar korunur. Olay kaydındaki neden ortadan kalkınca tekrar deneyebilirsin.
- R1 açıldığında daha kısa rotalar çakışırsa geçerli eski yollar kullanılabilir. Zaten havada olan taşıyıcıların görev sahibi değişmez.
- Bir kovan kapanmadan önce dönüşteki etkilenen robotlara alternatif iniş yerleri ve zamanları denenir. Deneme başarısız olursa kuyruklar, görevler ve uçuşlar değişmez. Kapatma kabul edilirse henüz kalkmamış taşıyıcıların ilk teslimat görevleri bekleme listesine döner. Kalkış sayacı ilk hareketle artar.
- Daha sonra yeni bir uçuş için geçerli rota bulunamazsa operasyon `noRoute` ile durabilir. Planlayıcı sınırlı sırayla deneme yapar. Her robot için tüm alternatif yolları ve kalkış sıralarını birlikte taramaz.

## Kayıtlar ve kapsam

**Verileri indir** düğmesi hava sahası açıkken 12 ek CSV sütunu üretir. Bunlar çevre seçimini, bina sayısını, R1 durumunu, rüzgârı, toplam yolu, pil tüketimini, iki rota sayacını, ihlali ve son ret nedenini içerir. Tek kovanda 100, üç kovanda 128, kovanlar arası bağlantı deneyiyle birlikte 151 sütun bulunur. Eski sütun düzenleri hava sahası kapalıyken korunur.

Bu çalışma temsili bir 2B simülasyondur. Binalar ile rüzgâr sentetiktir. Kovanların görev kayıtları ayrılabilse de trafik planlaması ortak harita, saat ve tüm uçuş rezervasyonlarını kullanır. Gerçek konum verisi, irtifa, ivme, türbülans, sensör hatası ve uçuş donanımı modellenmez. Sonuçlar gerçek saha uçuşuna ilişkin güvence vermez.
