# Daha büyük filo ne zaman daha hızlı?

**1.000 kapsül dağıtılırken son yardımın ulaşması ile bütün filonun tekrar göreve hazır olması farklı anlar.** Sabit kalkışta 500 robot son kapsülü 250 robotluk filodan 3,27 saniye önce teslim etti. Buna karşılık bütün taşıyıcıların dönüp şarjlarını tamamlaması 75,10 saniye daha uzun sürdü.

## Nerede bekledik?

Aynı 12 şarj yuvası, karışık başlangıç pili, uyarlı plan kanalı ve v1.6 alt sürü kuralıyla ölçülen süreler aşağıda. Süre birimi simülasyon saniyesidir.

| Ölçüm | 250 robot | 500 robot |
|---|---:|---:|
| En az bir kez uçan taşıyıcı | 247 | 497 |
| Keşif robotu | 3 | 3 |
| En büyük kalkış dalgası | 96 | 96 |
| Başlangıçta şarj sırasına giren taşıyıcı, yuva alanlar dahil | 161 | 323 |
| Son teslim | 623,83 | 620,57 |
| Son dönüş | 648,93 | 646,83 |
| Son dönüşten bitişe | 25,00 | 102,20 |
| Tam bitiş | 673,93 | 749,03 |
| Şarj yuvalarının dolu kaldığı süre | %98,42 | %99,07 |

Dönüş sonrasındaki 77,20 saniyelik ek süre, son dönüşün 2,10 saniye daha erken olmasını fazlasıyla aşıyor. Her şarj yuvası saniyede 6 pil puanı veriyor. 12 yuvanın kuramsal toplam kapasitesi saniyede 72 puan. Karışık pilde 500 robot daha fazla başlangıç şarjı gerektiriyor. Bütün taşıyıcılar ilk görevlerini alıyor ve deney her biri %100 pile döndüğünde sona eriyor.

**Kontrol deneyleri.** Başlangıç pilini koruyup yuva sayısını 24’e çıkardığımızda bitiş farkı 0,97 saniyeye düştü. Yuva sayısı 12 iken bu kez robotları dolu pille başlattığımızda 500 robot 18,20 saniye erken bitirdi. Akıllı dönüş sırasında yuva ve pil bilgileri rota seçimini de etkiler. Bu iki müdahale şarjın önemini gösteriyor. Süre farkı her sahada aynı olmayabilir.

## Yeni kalkış ve paylaşım kuralları

1. **Dalga boyutu.** İlk dalganın mevcut sınırı korunur. Sonraki dalgalarda bilinen görev sayısı `N`, dalga tavanı `C` ve hazır taşıyıcı sayısı `A` ise hedef `min(A, ceil(N / ceil(N / C)))` olur. Son dalganın çok küçük kalması önlenir. Şarjdan çıkacak robot için beklenmez. Örneğin 405 iş ve 96 kişilik üst sınırda ilk dengeli dalga 81 taşıyıcı ister.
2. **Kovanların teklifleri.** Bağlantı varken aynı görevler ve aynı iniş noktaları için iki teklif hazırlanır. İlki kullanım sayısına göre sıralanmış taşıyıcıları kullanır. Diğeri henüz uçmamış taşıyıcılara öncelik verir, büyük aday havuzlarını kovanların payına göre dengeler ve göreve yakınlığı dikkate alır. Tekrar uçan taşıyıcılar ikişer çıkışlık kullanım sınıflarında karşılaştırılır. İkinci teklif yalnızca toplam düz hat mesafesi kısalırsa kabul edilir.
3. **Paylaşım.** Yüklemeden önce ikinci teklif yüzünden kalkış kovanı değişen her görev bir kez kaydedilir. Uçuşta olan bir kapsül el değiştirmez. Kovanlar birbirinden ayrıyken yalnızca o kovana ait kayıtlar kullanılır. Arıza sonucu kapsül devri ayrı izlenir.
4. **Kalkış planları.** Hem dalga hem plan kanalı uyarlıysa yerdeki kararlar kalabalık gruplarda 1,5–3 saniyeye yayılır. En az 12 komşu olduğunda karar beklemeyen alıcılara değişmeyen planı gönderme aralığı 3 saniyeye çıkar. Yeni rotalar, yeni komşular ve karar zamanı yaklaşan alıcılar öncelik alır. 1,5 saniyelik mesaj geçerlilik süresi değişmez. Eski bilgi kullanılamadığında merkezi kontrol gerekebilir.
5. **Dönüş.** Birlikte dönen robotların ortalama konumuna yakın park yerleri önce değerlendirilir. Engel, doluluk, enerji, uçuş aralığı ve dönüş rezervasyonu kontrolleri korunur. Kovanlar ayrıyken ortak önceliklendirme yapılmaz.

## Lideri mesajla onaylama

**Arıza deneyi → Lider seçimi → Başlat** yolunu izle. 23. saniyede duraklatıp HF-025’i seç. 1× hızda ilerle. Bir arızadan sonra adayın onay beklediğini, oylama sırasında görevin nasıl kurtarıldığını **Görevler** bölümünde görebilirsin.

| Zaman | 36 robot ve 100 kapsüllük deney |
|---|---|
| 20,00 sn | Kovanlar ayrılır. Önceki oylamalar geçerliliğini yitirir. |
| 24,00 sn | HF-004 arızalanır. HF-025, A hedefli grubun adayıdır. |
| 24,43 sn | HF-034, 7 numaralı görevi kurtarmayı üstlenir. |
| 24,60 sn | HF-025 kendi oyu dahil 3 oy alır. Çoğunluk için 2 oy yeterlidir. |
| 60,00 sn | Kovan kayıtları birleşir. |
| 93,40 sn | Kurtarılan kapsül teslim edilir. |
| 301,17 sn | Son kapsül teslim edilir. |
| 318,47 sn | Son taşıyıcı kovana döner. |
| 326,37 sn | Son şarj tamamlanır. |

Bu gösterimde kayıp dizisi 4, gecikme tek yönde 300 ms ve paket kaybı olasılığı %20. **Lider devri** seçeneği, anlık seçimi kullanan eski gösterimi yeniden çalıştırır.

Aday, aynı hedefe giden ve doğrudan menzildeki robotlardan seçilir. Uygunluk sırası bağlantı sayısı, kalan pil ve robot kimliğine dayanır. Aday kendisine oy verir. Diğer üyelerden her birine ayrı bir istek gönderir. Ulaşan isteğe üyenin pili yeterliyse ayrı bir oy paketiyle yanıt verilir. Geçerli oy sayısı grup boyutunun yarısından büyük olmalıdır. Onay bekleyen aday lider olarak irtifa öneremez, aktarma önceliği alamaz ve lider arızası düğmesiyle seçilemez.

- Tek yönde 300 ms gecikmede bir tur 600 ms sürer. Çoğunluk oluşmazsa eksik oylar yeniden istenir. Üç turun ardından 2 saniyelik bekleme uygulanır. İletişim yoksa uçuşlar olağan yerel planla sürer.
- Seçim sırasında aday veya üye listesi değişirse uçuş hâlindeki eski oylar geçersiz sayılır. Onaylı lider, halen bağlı seçmenleri çoğunluğu oluşturduğu sürece görevini koruyabilir. Kovanlar ayrıldığında veya birleştiğinde önceki oylar silinir.
- Seçim için 336 istek ve 225 oy gönderildi. Bu 561 paketin 379’u alındı, 118’i kayboldu ve 64’ü geçerliliğini yitirdi. 134 seçimin 88’i onaylandı ve 46’sı iptal edildi. 38 tekrar turu seçim sayısına ayrıca eklenmez.
- Kayıp paketler dahil gerçekleşen gönderimler, teslim alınan paketler ve uçuş rezervi ortak radyo pil hesabına tabidir. Seçimin 0,1560 puanlık maliyeti toplam 3,5621 radyo puanına dahildir. Plan paketleri ve seçim paketleri raporda ayrı sayılır.

## Tekrarlanabilir karşılaştırma

Node.js 20 veya üzerinde depo kökünde çalıştır.

```sh
node --test
node scripts/fleet-sweep.js
node scripts/build.js
```

Tek filo için `node scripts/fleet-sweep.js 500` kullanılabilir. Örneğin `node scripts/fleet-sweep.js 500 base wave both` yalnızca üç seçili deneyi çalıştırır. Derleme tüm kaynakları `dist/HiveFlow.html` içine gömer.

İki filoda da 1.000 kapsül, üç kovan, akıllı dönüş, 12 şarj yuvası, karışık başlangıç pili, dengeli dans, üç irtifa katmanı, binalar ve rüzgâr var. Uyarlı plan kanalı, alt sürüler ve radyo pil maliyeti açık. Menzil 120 birim, gecikme 300 ms, kayıp olasılığı %20 ve dizi 42. Radyo 7–11 saniyede kesiliyor. R1 18–45 saniyede kapalı. Kovanlar 20–60 saniyede ayrı. 22. saniyedeki ek ihtiyaç toplam hedefe dahil.

- **Sabit** v1.6 ile aynı kuralları kullanır. **24 yuva** ve **Tam pil** yalnızca başlıkta belirtilen tek ayarı değiştirir.
- **Uyarlı** yeni kalkış, paylaşım, bekleme ve dönüş kurallarını birlikte etkinleştirir. **+ oy** yalnızca mesajla lider seçimini ekler. Uyarlı ile sabit karşılaştırması bu kuralların toplam etkisini gösterir.
- **Son şarj** son dönüşten görevin sonuna kadar geçen süredir. **Merkez** merkezde yeniden hesaplanan planları sayar. **Paylaşım** yüklemeden önce kalkış kovanı değişen görev sayısıdır. Toplam pil, uçuş ve teslimatla radyo tüketiminin toplamıdır. İlk dolum için istasyondan çekilen enerji bu sütunda yer almaz.

| Filo | Yöntem | Son teslim | Son dönüş | Son şarj | Bitiş | Yuva doluluğu % | Paylaşım | Merkez | Plan paketi | Seçim paketi | Seçim pili | Radyo pili | Toplam pil |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 250 | Sabit | 623,83 | 648,93 | 25,00 | 673,93 | 98,42 | 0 | 760 | 717890 | 0 | 0,000 | 228,147 | 42173,095 |
| 250 | 24 yuva | 548,07 | 568,43 | 17,37 | 585,80 | 52,61 | 0 | 729 | 757530 | 0 | 0,000 | 241,076 | 38797,518 |
| 250 | Tam pil | 628,93 | 648,17 | 42,17 | 690,33 | 84,53 | 0 | 756 | 715550 | 0 | 0,000 | 227,381 | 41989,785 |
| 250 | Sabit + oy | 614,93 | 638,40 | 31,83 | 670,23 | 99,03 | 0 | 773 | 713223 | 8801 | 2,473 | 229,177 | 42206,190 |
| 250 | Uyarlı | 579,87 | 600,53 | 62,80 | 663,33 | 88,55 | 320 | 547 | 486666 | 0 | 0,000 | 155,215 | 36705,295 |
| 250 | Uyarlı + oy | 579,33 | 604,70 | 42,13 | 646,83 | 90,75 | 335 | 611 | 484132 | 8623 | 2,426 | 156,550 | 36680,398 |
| 500 | Sabit | 620,57 | 646,83 | 102,20 | 749,03 | 99,07 | 0 | 644 | 688491 | 0 | 0,000 | 219,967 | 42248,046 |
| 500 | 24 yuva | 547,17 | 571,77 | 15,00 | 586,77 | 58,65 | 0 | 630 | 684576 | 0 | 0,000 | 218,715 | 38379,672 |
| 500 | Tam pil | 623,87 | 648,37 | 23,77 | 672,13 | 87,01 | 0 | 704 | 682548 | 0 | 0,000 | 217,888 | 42078,270 |
| 500 | Sabit + oy | 622,23 | 646,30 | 100,13 | 746,43 | 99,21 | 0 | 672 | 689187 | 8739 | 2,468 | 222,616 | 42144,452 |
| 500 | Uyarlı | 564,77 | 592,07 | 80,40 | 672,47 | 98,95 | 321 | 576 | 485446 | 0 | 0,000 | 155,249 | 36729,001 |
| 500 | Uyarlı + oy | 567,97 | 596,83 | 72,67 | 669,50 | 98,94 | 308 | 606 | 485489 | 8693 | 2,439 | 157,622 | 36512,601 |

Her satır bağımsız bir koşudur. Betik 12.000 teslimat ve 12.000 dönüşü doğruladı. Her görev kendi koşusunda bir kez teslim edildi. Kullanılan her taşıyıcı şarjını tamamladı. Temas veya hava sahası ihlali kaydedilmedi. Rakamlar iki ya da üç ondalığa yuvarlandığı için toplamlar son basamakta farklılık gösterebilir.

### Bulgular

- **Yardımın ulaşması.** 500 robotta sabit ayardan uyarlı kalkış ve mesajla seçime geçildiğinde son teslim 52,60 saniye erkene geldi. Yalnız uyarlı kalkışta son kapsül bundan 3,20 saniye önce teslim edildi.
- **Bir sonraki görev.** Aynı 12 yuvayla 500 robotun tam bitişi 749,03 saniyeden 669,50 saniyeye indi. Süre %10,62 kısaldı. 250 robotta ise 673,93 saniyeden 646,83 saniyeye indi. İki özellik birlikte açıkken 500 robot son kapsülü 250 robottan 11,37 saniye önce teslim etti, fakat 22,67 saniye sonra tam şarja ulaştı.
- **İletişim.** 500 robotta her iki seçenek açıkken 485.489 plan ve 8.693 seçim paketi gönderildi. Toplam gönderim sabit düzene göre %28,22 azaldı. Merkezin yenilediği plan sayısı 644’ten 606’ya indi. Tek başına uyarlı kalkışta 576 plan yenilendi.
- **Pil.** 500 robotun uçuş, teslimat ve radyo tüketimi toplamı 42.248,046 puandan 36.512,601 puana indi. Azalma %13,58. Seçim paketlerinin 2,439 puanlık bedeli yeni toplamın içindedir.
- **Kovan paylaşımı.** İki seçenek birlikte açıkken 500 robotta 308 görev için yükleme öncesi farklı bir kovanın teklifi kabul edildi. 497 taşıyıcının her biri en az bir kez kalktı. Üç keşif robotu bu sayıya dahil değildir.

### Sınırlar

Bunlar tek harita ve belirli kayıp dizileriyle elde edilen simülasyon sonuçlarıdır. Farklı talep dağılımı, rüzgâr ve pil profilleri sıralamayı değiştirebilir. Küçük bir dalga daha erken teslimle sonuçlansa da geri dönüş ve şarj kısıtları aynı kazancı görev sonunda korumayabilir.

Grup kurmak, aday belirlemek ve kovan tekliflerini karşılaştırmak için simülatör ortak durum bilgisi kullanır. Oylama mevcut grubun adayını onaylar. Birden çok adayın aynı anda yarıştığı dağıtık bir uzlaşma protokolü modellenmez. Oylamanın ve uçuş planlarının radyo maliyeti hesaba katılır. Komşu keşfi, boşta dinleme ve kovanlar arası tekliflerin haberleşme bedeli ayrıca hesaplanmaz. Merkezi çakışma kontrolü etkin kalır. Gerçek uçuş donanımında ölçüm yapılmadı.
