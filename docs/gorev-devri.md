# Görev devri nasıl çalışıyor?

Bir teslimatın kimliği, taşıyıcının kimliğinden ayrıdır. **B·24** her zaman B bölgesindeki 24 numaralı görevin yuvasını ifade eder. Taşıyıcı değişse bile hedef ve talep aynı kalır.

## İlk dağıtım

1. Senaryo toplam talebi üç bölgeye olabildiğince eşit böler. Her kapsülün ayrı bir teslim yuvası vardır.
2. Her robot denemediği en yakın yuvaya teklif verir. Aynı görev için en kısa mesafeyi bildiren robot kazanır. Eşitlikte küçük robot kimliği önceliklidir. Daha iyi bir teklif eski kazananı sıradaki tercihine yönlendirir.
3. Her robotun bir görevi olduğunda, ters sıralanmış hedeflere giden robot çiftleri görevlerini takas edebilir. Bir takas ancak iki rotanın uzunluklarının kareleri toplamını azaltıyorsa yapılır. İlk teklif sayısı göreve bağlı kalır. Ekrandaki **İlk robot** takaslar bittikten sonraki taşıyıcıdır.

Bir robot bir göreve en çok bir kez teklif verir. Bu düzende 36 robotun ilk dağıtımı 600, 100 robotunki 4.516 teklif gerektirir. Bu sayı haberleşme paketi veya uçuş süresi ölçümü değildir.

## Arıza anı

Varsayılan deneyde 8. saniyede uçuşta olan en ilerideki robot devre dışı kalır. Bunun için yatay konumu en büyük taşıyıcı seçilir. Eşitlikte küçük kimlik kazanır. Manuel arıza otomatik olayı iptal etmez. Otomatik olayı istemiyorsan başlamadan önce kutuyu kapat.

Arızalanan robot uçuş düzleminden çıkar. Kapsül, taşıyıcı onu aldıysa son konumunda kalır. Henüz almaya gidiyorsa ilk konumunda bekler. İniş tamamlanmadıysa teslimat sayılmaz. Taşıyıcının varsa bekleyen görevleri de serbest bırakılır. Her görev için yeni teklifler alınır. Bir görev kazanıldıktan sonra diğer tekliflerin hesabına bu yeni yük de girer.

```text
teklif = mevcut ve sıradaki işlerin kalan yolu
       + son işin biteceği noktadan kapsüle uzaklık
```

Kapsülden teslim yuvasına olan yol her aday için aynıdır. Bu yüzden teklif kıyaslamasında çıkarılır. Robot hareket halindeyken kalan yol, düz çizgi üzerinden tahmin edilir. Bekleme, iniş ve rota izni süreleri puana eklenmez. Bu nedenle en düşük teklif her koşulda en erken teslimatı garanti etmez.

**Örnek** olarak 36 robotlu varsayılan deneyde HF-036 arızalandığında B·24 görevi için en iyi üç teklif aşağıdaki gibidir. Tüm mesafeler simülasyon birimidir.

| Aday | Kalan yol | Kapsüle ek yol | Toplam |
| --- | ---: | ---: | ---: |
| HF-020 | 457,44 | 325,10 | **782,54** |
| HF-014 | 444,45 | 343,14 | 787,58 |
| HF-019 | 477,57 | 324,45 | 802,03 |

HF-019 kendi işinden sonra kapsüle daha yakın olmasına rağmen daha uzun bir mevcut rotası var. HF-020 toplamda daha az yol bildirdiği için görevi alır.

## Teslim sırası

**İlk dalga** boyunca her sağlıklı robot ilk kapsülünü teslim eder. Devraldığı görevler ayrı bir kuyrukta bekler. Her robot aynı anda tek kapsül taşır.

**Geri alma uçuşları** ilk dalga tamamlanınca başlar. Robot son teslim konumundan kapsüle, oradan asıl teslim yuvasına gider. Bir rotanın iki parçası da diğer süren rotalara karşı kontrol edilir. Aralarında en az 14 birim açıklık kalıyorsa birlikte uçabilirler. Diğerleri, uygun rota açılana kadar yerde bekler. Aynı anda birden fazla uygun istek varsa robot kimliği sırası kullanılır.

Dönüşte ayrılan düz rotalarda hız en fazla 60 birim/sn olur. İlk dalgadaki yerel yön düzeltmeleri bu rotalarda uygulanmaz. Her aşamada [adımlar arasındaki en kısa mesafeyi hesaplayan son kontrol](model.md) çalışır. Teslimat yalnızca kapsülün inişi tamamlanıp görev sahibi doğrulandıktan sonra sayılır.

| Görev durumu | Anlamı |
| --- | --- |
| `queued` | Yeni sahibi belli, alma uçuşu bekleniyor. |
| `flight` | Taşıyıcı kapsülü almaya veya teslim etmeye gidiyor. |
| `drop` | Kapsül teslim yuvasında inişte. |
| `delivered` | Teslim tamamlandı. Görev yeniden açılamaz. |
| `open` | Görevi üstlenecek sağlıklı robot kalmadı. |

Bir devir sahip değişikliğini, bir kurtarma ise el değiştirmiş bir görevin başarıyla tamamlanmasını sayar. Tek bir görevin iki kez el değiştirmesi iki devir ve en fazla bir kurtarma üretir.

## İki arızayı tekrarla

Depo kökünde Node.js ile çalıştırılabilecek örnek aşağıdadır. Önce otomatik arıza oluşur. Ardından kazanan robot bir saniye sonra devre dışı bırakılır.

```js
const { create } = require('./src/engine.js');
const s = create({ scenario: 'relay', count: 36, mode: 'density', autoFail: true });
s.step(8);
const winner = s.events.find(e => e.type === 'handover').robotId;
s.step(1);
s.fail(winner);
s.step(120);
console.table(s.events);
console.log(s.time, s.stats, s.stranded);
```

HF-020 devre dışı kaldığında kendi C·31 görevini HF-014 alır. HF-036’dan devralmış olduğu B·24 görevi HF-019’a geçer. Sonuç 3 devir, 2 kurtarma, 36 teslimat ve 42,53 simülasyon saniyesidir.

`s.fail(id)` aktif bir uçuşu, inişi veya devralma kuyruğu dolu bir robotu devre dışı bırakabiliyorsa `true` döndürür. Geçersiz veya zaten devre dışı bir robot için durumu değiştirmeden `false` döndürür. Sonuç okunurken hem `finished` hem `stranded` kontrol edilir. Tüm robotlar devre dışı kalırsa motor beklemeyi keser ve kalan açık görevleri bildirir.

## Kontroller ve kapsam

`node --test` ilk teklifleri, eşitlikleri, konum sürekliliğini, yeniden devri, inişte arızayı, kuyrukları, tekil teslimatı ve paralel rotalardaki en küçük aralığı sınar. `node scripts/relay-sweep.js` aşağıdaki sabit koşulları yeniden çalıştırır.

| Deney | Koşu | Hedefin tamamı | Teslim | Devir | Kurtarma | Temas adımı |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1–100 robot, yoğunluğa göre, 8. saniyede arıza | 100 | 99 | 5.049 | 99 | 99 | 0 |
| Beş filo boyutu, üç tepki modu, arızasız | 15 | 15 | 648 | 0 | 0 | 0 |
| Aynı filolar, 4, 8 ve 12. saniyelerde arıza | 15 | 15 | 648 | 54 | 45 | 0 |

Tek robot arızalandığında teslimat 0/1 kalır. Son iki satır 4, 12, 36, 64 ve 100 robotla çalışır. Üç arıza deneyinde sırayla 1, 2 ve 3 numaralı robotlar devre dışı kalır.

**Model sınırı** olarak her robotun tüm teklifleri aynı turda alabildiği ve arızaların anında fark edildiği kabul edilir. Teklifler tek simülatör içinde değerlendirilir. Görev kaydı, rota izni ve son mesafe denetimi ortaktır. Ağ bölünmesi, gecikme, enerji, enkaz veya kapsülü fiziksel olarak kavrama modellenmez. Arıza anında yükün sağlam ve erişilebilir kaldığı varsayılır. Bu sonuçlar gerçek uçuş güvenliği kanıtı değildir.
