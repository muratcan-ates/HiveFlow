# HiveFlow 1.2 · Hangi irtifada uçmalı?

Bir üst katman yolu kısaltabilir. Robotun o yüksekliğe çıkması, tekrar inmesi ve kullandığı enerjiyi doldurması da zaman alır. HiveFlow bu üç maliyeti aynı simülasyonda karşılaştırır.

**100 robotlu kısıtlı uçuş deneyinde** akıllı seçim son kapsülü 803,27 saniyede teslim etti. Tüm dönüşler ve şarjlar 846,97 saniyede bitti. İlk müsait katmana göre süre 72,63 saniye, enerji tüketimi yaklaşık 2.461 puan azaldı. Sabit 16 birimle karşılaştırıldığında fark daha küçük kaldı. Bitiş süresi yaklaşık 24 saniye kısaldı, tüketim %0,63 düştü.

**36 robotlu deneyde** düşük irtifa ve akıllı seçim aynı anda bitti. Sabit 16 birim biraz daha az pil harcadı. Her iki filoda da tercih, görevlerin ve kovanlara dönen grupların zamanlamasına bağlı.

## İlk uçuş

1. Tarayıcıda `index.html` dosyasını aç. **Arıza deneyi → 3B formasyon → Başlat** seç. Bu hazır plan üç katmanın birlikte görülebilmesi için ilk uygun kalkışı kullanır.
2. R1, 18. saniyede kapanır. Dört uçuşun kalan yolu değişir. Yaklaşık 22–25. saniyede duraklat. Haritada bir robot seç, altındaki izdüşümle arasındaki mesafeye ve anlık irtifa göstergesine bak. Uçuş renkleri planlanan seyir katmanını gösterir. Bir robot tırmanırken henüz o yükseklikte olmayabilir.
3. **Harita katmanları → Eğik görünüm** seçimini kapatıp aynı anı üstten incele. Üst üste görünen iki robot farklı yüksekliklerde olabilir. Görüş açısını değiştirmek uçuşa etki etmez.
4. 45. saniyede R1 açılınca beş rota daha değişir. **Sonuca git → Görevler** ile irtifa ve enerji özetini, **Hava sahası** filtresiyle bina geçişlerini incele. Başka müdahale olmadan 100 ayrı kapsül, 39 bina üstü geçiş ve 9 rota değişikliği kaydedilir. Bırakma, dönüş ve şarj dahil toplam süre 277,37 saniyedir.
5. Kendi koşunu kurmak için **Standart plan → Sürekli operasyon → Hava sahası** menüsünden açık araziyi, binaları veya binalarla rüzgârı seç. Ardından **İrtifa** seçimini değiştir. Eski planlar, irtifa kapalıyken tek düzlemde çalışır.

## Üç karar kuralı

| Arayüz | Motor seçeneği | Karar |
|---|---|---|
| 3B · 16 br | `low` | Bütün robotlar 16 birime çıkar. Tüm binaları dolaşır. |
| 3B · Üç katman | `layers` | İlk müsait kalkış zamanını kullanır. Aynı zamanda uygun olan rotalar arasında en kısa yatay yolu, eşitlikte en alçak katmanı seçer. |
| 3B · Akıllı seçim | `adaptive` | Her irtifadaki ilk uygun kalkışın varış zamanına harcanan enerjinin dolum süresini ekler. En küçük sonucu seçer. |

Akıllı seçimde `puan = varış zamanı + uçuşun pil tüketimi / 6`. Şarj noktası saniyede 6 pil puanı doldurur. Kalkış öncesi bekleme, tırmanma, rüzgâr ve iniş süreleri varış zamanına dahildir. Bu değerlendirme tek uçuş ayağı içindir. Sonradan oluşabilecek şarj kuyruklarını veya tüm filonun gelecekteki hareketlerini eniyilemez. Kovanlar arası dönüş politikası ayrı bir ayardır.

## Nasıl ölçüldü?

Her koşuda üç kovan, 12 şarj noktası, karışık başlangıç pili, akıllı dönüş, dengeli dans, 1,5 birim ek uçuş aralığı ve [aynı rüzgâr dizisi](hava-sahasi.md) var. 7–11. saniyelerde radyo kesiliyor. 22. saniyede toplam hedefin %10’u kadar ek gıda ihtiyacı bildiriliyor. Bu istekler hedefe dahil. Karşılaştırmada otomatik robot arızası kapalı. Kısıtlı koşuda R1, 18. saniyeden 45. saniyeye kadar bütün katmanlarda kapalı. İki boyutlu deneydeki 17–55 saniye takvimi farklı olduğu için aşağıdaki tablolar yalnızca 3B uçuşları karşılaştırıyor.

Depo kökünde Node.js 20 veya üzeriyle çalıştırabilirsin. Ek paket gerekmez.

```sh
node scripts/altitude-sweep.js
node --test tests/altitude.test.js
node scripts/build.js
```

Betik her satırdaki teslimat kimliklerini, görev sahiplerini, dönüşleri, rezervi, katmanları, çatı geçişlerini, irtifa değişimlerini ve temasları otomatik kontrol eder. Zamanlar simülasyon saatine aittir. Tablolarda **16/32/48** ilk müsait kalkışı, **Akıllı** aynı üç katmanda maliyet karşılaştırmasını gösterir.

### 36 robot · 100 kapsül

| Seyir (br) | R1 | Son teslim (sn) | Bitiş (sn) | Bina üstü | Yeni rota | Yatay yol (br) | Tırmanış (br) | Dikey pil | Toplam pil | En yakın geçiş (br) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 16 | Açık | 209,97 | 237,70 | 0 | 0 | 70254,50 | 3248,00 | 338,33 | 3436,24 | 13,76 |
| 16/32/48 | Açık | 243,10 | 270,17 | 37 | 0 | 70323,16 | 5072,00 | 528,33 | 3688,61 | 13,60 |
| Akıllı | Açık | 209,97 | 237,70 | 0 | 0 | 70254,50 | 3280,00 | 341,67 | 3439,17 | 13,76 |
| 16 | 18–45 sn kapalı | 209,97 | 237,70 | 0 | 13 | 70265,14 | 3248,00 | 338,33 | 3436,86 | 13,76 |
| 16/32/48 | 18–45 sn kapalı | 247,77 | 277,37 | 39 | 9 | 70221,57 | 5184,00 | 540,00 | 3703,25 | 13,69 |
| Akıllı | 18–45 sn kapalı | 209,97 | 237,70 | 0 | 13 | 70265,14 | 3280,00 | 341,67 | 3439,79 | 13,76 |

### 100 robot · 1.000 kapsül

| Seyir (br) | R1 | Son teslim (sn) | Bitiş (sn) | Bina üstü | Yeni rota | Yatay yol (br) | Tırmanış (br) | Dikey pil | Toplam pil | En yakın geçiş (br) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 16 | Açık | 830,30 | 871,80 | 0 | 0 | 676119,26 | 32048,00 | 3338,33 | 33263,94 | 13,60 |
| 16/32/48 | Açık | 879,07 | 926,47 | 292 | 0 | 677555,35 | 52592,00 | 5478,33 | 35761,88 | 13,61 |
| Akıllı | Açık | 807,17 | 846,03 | 5 | 0 | 684117,44 | 34080,00 | 3550,00 | 33627,41 | 13,60 |
| 16 | 18–45 sn kapalı | 829,83 | 871,23 | 0 | 39 | 684638,82 | 32048,00 | 3338,33 | 33462,69 | 13,60 |
| 16/32/48 | 18–45 sn kapalı | 870,07 | 919,60 | 302 | 31 | 677068,63 | 52064,00 | 5423,33 | 35711,90 | 13,61 |
| Akıllı | 18–45 sn kapalı | 803,27 | 846,97 | 1 | 40 | 676621,50 | 33840,00 | 3525,00 | 33250,47 | 13,60 |

12 koşuda toplam 6.600 teslimat doğrulandı. Temas ve engel ihlali kaydedilmedi. Her satır aynı girdilerle tekrar üretilebilir. Tek harita ve belirli rüzgâr dizisiyle yapılan bu karşılaştırma genel bir performans garantisi vermez. Örneğin 100 robot ve açık R1 ile akıllı seçim daha erken bitmesine rağmen sabit 16 birimden daha fazla pil tüketti.

**Bina üstü** robot merkezinin doğrudan binanın yatay sınırına girdiği geçiş sayısıdır. Dış tamponda seyretmek geçiş sayılmaz. **Yeni rota** R1 değişiklikleri nedeniyle yeniden planlanan uçuşları sayar. **Yatay yol** uçuş düzlemindeki toplam mesafedir. Her koşu yerde başlayıp yerde bittiğinden toplam alçalma tırmanışa eşittir. Arayüz ve CSV’deki toplam uçuş mesafesi her iki dikey yönü de içerir. **Dikey pil** toplam pil tüketiminin bir parçasıdır.

## Hareket ve denetimler

- [Bina geometrisi](../src/airspace.js) her seyir düzleminde geçilemeyen bölgeleri belirler. Merkezden 8 birim payla B1 için en az 26, B2 için 42, B3 için 66 birim gerekir. Bu nedenle 32 birim B1’i, 48 birim B1 ile B2’yi aşar. Yüksekliği 58 olan B3 her düzlemde dolaşılır. R1’in yüksekliğine sınır konulmadı.
- [Rota planlayıcı](../src/traffic.js) dikey tırmanış, sabit irtifada seyir ve dikey iniş için ayrı zaman aralıkları ayırır. Yatay rotayı görünür köşeler arasında bulur. Aynı kalkış anındaki robotlar farklı katmanlarda ilerleyebilir. Uygun boşluk bulamazlarsa 0,2 saniyelik adımlarla sonraki zamanı denerler. R1 değişince mevcut seyir katmanı korunur. Güvenli bir zaman veya rota bulunamazsa kapatma isteği reddedilir.
- [Motor](../src/engine.js) saniyede 30 adımda, iki robotun hareketi boyunca merkezleri arasındaki en kısa 3B mesafeyi hesaplar. Benzer biçimde her hareket parçası bina hacimleriyle karşılaştırılır. Temas eşiği 12 birimdir. Planlanan aralık 12,1 birim artı seçilen ek paydır. Yerde bekleyenler ve gözlem yerine ulaşmış keşif robotları uçuş trafiğinden çıkar. Radyo mesafesine yükseklik farkı dahildir.
- Yükseliş ve alçalış hızı saniyede 16 birimdir. Modelde her 12 birim yükseliş ve her 48 birim alçalış 1 pil puanı harcar. Yatay uçuş maliyeti, rüzgâra göre hesaplanan tüketimin `1 + irtifa / 800` katıdır. Bir kapsülü bırakmanın maliyeti 1 puandır. Bekleme için enerji yazılmaz. Asgari rezerv 8 puandır.
- [Görev devri](../src/relay.js) sırasında devre dışı kalan taşıyıcı ve kapsülü son x, y, z konumunda sabit kabul edilir. Yeni robot aynı noktaya ulaşınca kapsülü alır. Arıza tırmanışta, seyirde veya inişte olsa da aynı görev kimliği korunur. Teslimat ancak bırakma tamamlanınca sayılır.
- **Verileri indir** ile alınan CSV, irtifa etkinse 9 ek sütun içerir. Bunlar irtifa kuralı, tepe irtifası, toplam yükselme ve alçalma, dikey tüketim, bina üstü geçişler ve her üç katmandaki plan sayılarıdır. Rota değişiklikleri de plan sayısına dahildir. Tek kovanlı kayıtta 109, üç kovanlı kayıtta 137, bağlantı kesintisi de kaydedildiyse 160 sütun vardır.

## Sınırlar

Harita, bina yükseklikleri, rüzgâr ve enerji katsayıları temsilidir. Eğik görünüm sabit açılı bir izdüşümdür. Rotalar okunabilmeleri için bina arkasında da çizilir. Uçuş modeli üç ayrık seyir katmanı ile dikey hareketleri kapsar. Serbest açılı manevra, ivme, hava türbülansı, arızalı aracın düşüşü ve gerçek uçuş donanımı modellenmez. Görev kayıtları ayrılabilse de hava trafiği ortak saat ve tüm uçuş rezervasyonları üzerinden planlanır.
