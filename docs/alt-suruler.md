# Alt sürüler ve lider devri

**500 robotla yapılan 1.000 teslimatlık deneyde 497 taşıyıcının tamamı en az bir kez görev aldı.** Üç robot keşif yaptı. 25. saniyede havada 96 taşıyıcı vardı. Alt sürüler açıkken merkez 36 daha az planı yeniledi. Operasyonun bitişi 2,86 saniye gecikti.

## Lideri kaybettiğinde grubun ne yapacağını izle

Tarayıcıda `index.html` veya çevrimdışı derlemeyi aç. **Arıza deneyi → Lider devri → Başlat** seç. 23. saniyede duraklat ve HF-007’yi seç. Harita katmanlarında **Alt sürüler ve liderler** açıkken her lider turkuaz baklavayla, seçili grubun bağlantıları kesikli çizgilerle görünür. Devam ettiğinde şu olayları **Görevler** ekranında izleyebilirsin.

| Simülasyon zamanı | Gözlem |
|---|---|
| 18 sn | R1 uçuşa kapanır. |
| 20 sn | Kovanlar birbirinden ayrılır. Her kovan kendi bölümüyle çalışır. |
| 24 sn | Grup 1’in lideri HF-004 devre dışı kalır. Aynı adımda HF-007 liderliği alır. |
| 24,43 sn | HF-034, 7 numaralı kapsülü kurtarma görevini alır. |
| 45 ve 60 sn | Önce R1 açılır, sonra kovan kayıtları birleşir. |
| 95,17 sn | HF-034 kurtardığı kapsülü A bölgesine teslim eder. |
| 320 sn | 100 teslimat ve 100 dönüş tamamlanır. Temas veya saha ihlali görülmez. |

Bu hazır deney 36 robot ve 4 numaralı kayıp dizisini kullanır. 53 grup kurulur. 50 lider değişiminin biri arıza kaynaklıdır. Rota, menzil ve bağlantı değişiklikleri de lideri değiştirebilir. **Arızada lider devri** filtresi yalnızca arızadan sonra yeni lider seçilen olayları gösterir. **Alt sürüler** filtresinde kapanan grupları da görebilirsin.

Kendi arızanı denemek için standart planda alt sürüleri aç. Bir grup üyesini seç ve çubuktaki liderin kimliğini kontrol et. **Lideri devre dışı bırak** seçili grubun liderine uygulanır. Sağ kalanlar arasında doğrudan bağ yoksa grup kapanır. Tek başına kalan robotlar görevlerine olağan planlarıyla devam edebilir.

## Seçim ve uçuş kararı

1. **Üyelik.** A, B veya C’ye teslimata hazırlanan, teslimata giden ya da kapsül indiren taşıyıcılar hedeflerine göre ayrılır. Dönüşte ortak hedef dönüş kovanıdır. Kovan bağlantısı kesildiğinde farklı kovanlar aynı grupta yer alamaz. Keşif, kapsül almaya gidiş, şarj, arıza ve susturulmuş radyo durumları grup dışındadır.
2. **Kapasite.** Aynı hedef ve bağlantı alanındaki uygun robot sayısı `N` olsun. Üst sınır lider dahil `min(8, 3 + floor(N / 4))` üyedir. Yalnız robotlar da bu yüke dahildir. Her üye lidere doğrudan üç boyutlu radyo menzilindedir. Grup en az iki üyeden oluşur ve bir robot yalnızca tek gruba katılır.
3. **Süreklilik.** Mevcut lider en az bir eski üyeyle bağlantısını korudukça önceliklidir. Yeniden seçimde önce en çok eski üyeye ulaşan aday, eşitlikte pili yüksek olan, sonra kimliği küçük olan kazanır. Yeni gruplarda aynı kural serbest adaylara uygulanır. En yakın üyeler kapasiteye kadar eklenir. Bağlar her 1/30 saniyede denetlenir. Normal katılım taraması 0,5 saniye aralıklıdır. Kopma, görev değişimi ve operatör müdahalesi erken değerlendirme başlatabilir.
4. **Uçuş.** Liderler kalkış öncesinde ilk planlama sıralarını alır. Üye ancak aynı hedefe ait geçerli bir lider mesajı almışsa o irtifaya öncelik verir. Plan, şarj dahil en iyi tekil seçeneğe göre en fazla bir saniye ekleyebilir. Mesaj yoksa normal komşu oylaması veya tekil seçim geçerlidir. Merkez duyulmayan rotalarla çakışmayı denetler ve gerekirse planı yeniler.
5. **Aktarım.** Uygun liderin aracı seçimindeki fayda puanı 1,5 ile çarpılır. Menzil, pil bütçesi, ek erişim ve yakın dönemdeki iş yükü hesaba katılır. Liderin seçilmesi zorunlu değildir.

**Liderle plan** sayacı geçerli lider önerisiyle eşleşen, merkezde yenilenmemiş planları sayar. Üyenin ilk tercihi zaten aynı olabilir. 36 robotluk deneyde bu sayaç 95’tir. **Liderin aracı seçilmesi** 220 kez görülür. Bu ikinci sayı bir seçim sayacıdır. Paket kaybolsa da artabilir. Radyo maliyeti gerçekleşen gönderim ve alımlar üzerinden ayrı hesaplanır.

**Model sınırı.** Simülatör konum, pil, görev ve bağlantı bilgisini seçim anında görebilir. Lider seçimi için ayrıca mesaj, bekleme süresi veya pil maliyeti uygulanmaz. Uçuş mesajları gecikebilir ve kaybolabilir. Örneğin %100 paket kaybında fiziksel yakınlığa göre grup kurulabilir ama liderden irtifa önerisi alınamaz. Merkezi çakışma kontrolü etkin kalır. Bu deney gerçek donanımda dağıtık uzlaşmayı veya uçuş güvenliğini doğrulamaz.

## Büyük filo ayarları

**Standart plan → Sürekli operasyon** içinde üç kovan, etkin bir hava sahası ve **3B · Üç katman** veya **Akıllı seçim** kullan. Böylece 250 ve 500 seçenekleri açılır. Grupları karşılaştırmak için **Uçuş planı → Komşularla** ve **Plan kanalı → Uyarlı** seç. **Alt sürüler** kutusu varsayılan olarak kapalıdır.

Motor 101–500 arasındaki tam sayıları bu koşullarda kabul eder. Her kovan, diğer ikisi kapandığında bütün filoyu alabilecek kadar park yeri ayırır. Yeni park düzeninde aralık 14 birimdir. R1, binalar ve keşif başlangıçları boş bırakılır. Dalga başına taşıyıcı sınırı `min(96, ceil((filo - 3) / 2))` olarak hesaplanır. Şarj, dönüş ve ikmal aynı simülasyon içinde sürer.

Gereksiz işleri azaltmak için büyük filoda her iletim adımında trafikteki robotların listesi bir kez oluşturulur. Hareketi olmayan park hâlindeki robotlar uçuş hesabından çıkarılır. İki aracın o adımda birbirine yaklaşabileceği en büyük mesafe, hem koruma eşiği hem de kaydedilen en küçük aralık için yetersizse ayrıntılı kontrol atlanır. Yakın çiftler için adım boyunca en yakın nokta hesaplanır.

## Deneyi yeniden çalıştır

Node.js 20 veya üzeri ile depo kökünde çalıştır.

```sh
node --test
node scripts/group-sweep.js
node scripts/build.js
```

Tek filo için `node scripts/group-sweep.js 250` kullanılabilir. Standart çıktı aşağıdaki tabloyu, hata çıkışı makineye bağlı çalışma sürelerini verir. Tablodaki bitiş simülasyon saatidir. 36 robotluk gösterim için `create({drill:'leadership'})`, özel senaryoda uyarlı kanala ek olarak `subswarm:true` kullanılır. Programatik arıza denemesi `s.failLeader()` ile başlatılır. İsteğe bağlı robot kimliği verilirse yalnızca o anki bir lider arızalandırılabilir.

### Deney düzeni

- Üç kovan, akıllı dönüş, toplam 12 şarj noktası, karışık başlangıç pili, dengeli dans, binalar ve rüzgâr, üç irtifa katmanı.
- 120 birim menzil, bağlantı başına 300 ms gecikme, %20 kayıp olasılığı, 42 numaralı dizi, uyarlı kanal ve radyo pil maliyeti açık.
- 7–11 saniye radyo kesintisi, 18–45 saniye R1 kapalı, 20–60 saniye kovanlar ayrı, 22. saniyede ek gıda talebi. Hedef, ek talep dahil toplam kapsül sayısıdır.
- Her 1.000 kapsüllük çift aynı ayarlarla sıfırdan başlar. Yalnızca alt sürüler açılır veya kapatılır. 200 kapsüllük ayrı arıza koşularında 24. saniyede uçan bir lider devre dışı bırakılır.

**Taşıyıcı** en az bir çıkış yapan farklı taşıyıcı sayısıdır. **25. sn** o anda irtifası sıfırın üstünde olan çalışan taşıyıcıları sayar. **Grup zirvesi** eşzamanlı en yüksek grup sayısıdır. **Rehberlik** liderle eşleşen planları, **Merkez** merkezi denetimde yenilenen planları gösterir. Radyo, uçuş ve toplam değerleri filo genelinde pil puanıdır. Uçuş sütunu teslimatı da içerir.

| Filo | Kapsül | Grup | Taşıyıcı | 25. sn | Grup zirvesi | Rehberlik | Paket | Radyo | Uçuş | Toplam | Merkez | Bitiş (sn) |
|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 100 | 1000 | Kapalı | 97 | 49 | 0 | 0 | 379664 | 119,329 | 34344,493 | 34463,822 | 469 | 932,50 |
| 100 | 1000 | Açık | 97 | 49 | 10 | 895 | 381888 | 120,175 | 34242,688 | 34362,863 | 441 | 939,60 |
| 100 | 200 | Arıza | 97 | 48 | 10 | 178 | 67270 | 21,006 | 8176,843 | 8197,849 | 88 | 287,27 |
| 250 | 1000 | Kapalı | 247 | 96 | 0 | 0 | 711432 | 226,001 | 41899,979 | 42125,980 | 756 | 668,10 |
| 250 | 1000 | Açık | 247 | 96 | 19 | 655 | 717890 | 228,147 | 41944,948 | 42173,095 | 760 | 673,93 |
| 250 | 200 | Arıza | 201 | 94 | 18 | 125 | 133105 | 42,049 | 8634,127 | 8676,176 | 199 | 214,93 |
| 500 | 1000 | Kapalı | 497 | 96 | 0 | 0 | 691262 | 220,635 | 41986,814 | 42207,449 | 680 | 746,17 |
| 500 | 1000 | Açık | 497 | 96 | 19 | 747 | 688491 | 219,967 | 42028,079 | 42248,046 | 644 | 749,03 |
| 500 | 200 | Arıza | 201 | 95 | 18 | 121 | 129543 | 41,008 | 8616,528 | 8657,536 | 166 | 262,97 |

Dokuz koşuda 6.600 teslimat ve 6.600 dönüş kaydedildi. Her görev kimliği kendi koşusunda yalnızca bir kez teslim edildi. Üç arıza koşusunun her birinde bir liderlik devri, bir görev devri ve bir kurtarma doğrulandı. Temas ve saha ihlali görülmedi. Her koşuda paketler ve robot başına radyo tüketimi filo toplamıyla karşılaştırıldı.

### Sonuçları nasıl okumalı?

- 100 robotta merkezde yenilenen planlar 469’dan 441’e indi. Toplam pil tüketimi 100,959 puan düştü. Operasyon 7,10 saniye uzadı.
- 250 robotta açık ve kapalı deneylerin ikisi de diğer filo boyutlarından hızlı tamamlandı. Alt sürüler açıldığında 4 ek plan yenilendi ve süre 5,83 saniye uzadı.
- 500 robotta yenilenen planlar %5,29 azaldı. 2.771 daha az paket gönderildi. Toplam pil tüketimi 40,597 puan arttı ve süre %0,38 uzadı.

Bu ölçümde 250 ve 500 robot aynı dalga sınırını, sahayı ve şarj noktalarını paylaşıyor. Sonuçlar tek kayıp dizisine ait. Filo büyüklüğünün etkisiyle kovanlara dönüş mesafelerinin ve dalga sırasının etkilerini ayırmak için bir sonraki deneyde bunları ayrı ayrı değiştirmek gerekir.
