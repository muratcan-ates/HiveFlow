# Komşularla uçuş koordinasyonu

Bir robotun radyo menzilini uzatınca daha çok plan duyar. Bu, merkezde yenilenen plan sayısını düşürebilir. **Daha uzun menzil her zaman daha erken bitiş sağlamadı.** 100 robotlu üç katman deneyinde 120 birimden 240 birime geçiş, merkezde yenilenen plan sayısını 15’ten 1’e düşürdü. Mesaj sayısı 7.407 arttı ve son robot 6,90 saniye daha geç döndü.

## Aynı robotu iki kez izle

Tarayıcıda `index.html` dosyasını veya derlenmiş tek dosyayı aç. **Arıza deneyi** menüsünden sırayla iki deneyi başlat. Her ikisinde 36 robot, üç kovan, 12 şarj noktası ve 100 kapsül var.

1. **Komşu koordinasyonu** deneyinde 23. saniye civarında duraklat ve **HF-023** robotunu seç. Robot, 17,07. saniyede HF-011, HF-014, HF-017 ve HF-020’nin planlarını duydu. A bölgesine uçmak için ilk tercihi olan 48 birim yerine 16 birimi seçti.
2. **Sessiz kalkış** deneyinde aynı ana gel. 16. saniyede yalnızca komşuların plan paylaşımı durdu. Robot bu kez mesaj almadı ve 48 birimi seçti. Kovan bağlantısı açık kaldı. 19. saniyede paylaşım yeniden başladı.
3. **Sonuca git → Görevler → Kanal ve merkez** ile ikinci deneydeki altı müdahaleyi incele. İlk 17 taşıyıcıdan 12’si kendi planıyla kalkabildi. Merkez beş planı yeniledi. 18. saniyede R1 kapanınca yeniden hesaplanan dört rotadan birine daha müdahale etti.

| Hazır deney | Mesaj | Komşuyla | Tek başına | Merkezde yenilenen | Tercihini değiştiren | Bitiş (sn) | Toplam pil |
|---|---:|---:|---:|---:|---:|---:|---:|
| Komşu koordinasyonu | 631 | 177 | 38 | 0 | 48 | 257,60 | 3534,73 |
| Sessiz kalkış | 577 | 159 | 50 | 6 | 49 | 257,60 | 3540,58 |

Her iki deneyde 215 plan kabul edildi. İletişim kesintisi rota kararlarını ve pil tüketimini değiştirdi. İki operasyon da aynı anda bitti.

**Kendi deneyin için** Standart plan → Sürekli operasyon → Hava sahası → Binalar ve rüzgâr yolunu izle. İrtifa menüsünde **3B · Üç katman** veya **3B · Akıllı seçim**, ardından **Uçuş planı → Komşularla** seç. Menzili 60, 120 veya 240 birime ayarla. Uçuş sırasında **Paylaşımı durdur** mevcut planları korur. **Paylaşımı aç** sonraki kararları etkiler.

**Haritayı okurken** sarı çizgiler o anda birbirini duyabilen robotlardan bir örnek gösterir. Bir robotu seçince menzili ve tüm güncel komşuları görünür. Seçili robotun son kararında duyduğu komşular bu sırada uzaklaşmış olabilir. Harita katmanını kapatmak haberleşmeyi kesmez.

## Bir uçuş planı nasıl seçiliyor?

1. Geçerli planlar korunur. Yeni rezervasyon gerektiğinde önce havadaki robotlar, ardından yerdekiler karar verir. Aynı grupta küçük robot kimliği önce gelir.
2. Robot, üç boyutlu uzaklığı menzile eşit veya daha küçük olan ve planı önceden ayrılmış komşulardan zamanlı rota parçalarını, hedefi ve irtifayı alır. Bir komşu başka bir robotun mesajını iletmez. Ağ bölünmüşse karşı taraftan plan alınmaz. Kovanla bağlantı kuramayan iki robot birbirini hâlâ duyabilir.
3. Robot kendi uçuş seçenekleriyle duyduğu rotaları karşılaştırır. Üç katman kuralı ilk uygun kalkışta en kısa yatay yolu arar. Akıllı seçim her katmanın ilk uygun planı için varış anına tüketilecek pilin şarj süresini ekler. Şarj hızı saniyede 6 pil puanıdır.
4. Aynı bölgeye teslimat yapan veya aynı kovana dönen komşuların en çok kullandığı irtifa önerilir. Eşitlikte daha alçak katman seçilir. Robot ancak uygulanabilir bir önerinin varış ve şarj toplamı ilk tercihinden en fazla bir saniye uzunsa ona uyar. Bu sınır tek karar içindir. Sonraki şarj sıraları ve diğer robotların beklemeleri toplam süreyi değiştirebilir.
5. Merkez, öneriyi robotun duyamadığı rezervasyonlarla karşılaştırır. Çakışmada yalnızca etkilenen robotun planını tüm rezervasyonlarla yeniden hesaplar. Plan grubunun tamamı başarılı olunca değişiklikler ve sayaçlar kaydedilir. Reddedilen denemeler sayılmaz.

## Sonuçları tekrarla

Node.js 20 veya üzeriyle depo kökünde çalıştır.

```sh
node --test tests/peers.test.js
node scripts/peer-sweep.js
```

Tarama iki filo boyutunda her irtifa kuralını merkezi planla ve üç ayrı komşu menziliyle çalıştırır. Üç kovana akıllı dönüş, 12 şarj noktası, karışık başlangıç pili, dengeli dans, binalar ve rüzgâr ile 1,5 birim ek ayrım kullanılır. Otomatik robot arızası kapalıdır. Radyo 7–11. saniyelerde kesilir. R1 18–45. saniyelerde kapalıdır. C bölgesinin talebi 22. saniyede 10 kapsül artar. Bu taramada ek sessiz kalkış kesintisi yoktur.

- **Son teslim** son kapsülün bırakıldığı andır. **Bitiş** son robotun dönüşünü de içerir. Süreler simülasyon saniyesidir. **Pil** tüm uçuşların tükettiği puanların toplamıdır.
- **Mesaj** kabul edilen bir plan için bir komşudan alınan zamanlı uçuş planıdır. **Komşuyla**, **tek başına** ve **merkezde yenilenen** birbirini dışlar. Toplamları gidiş, dönüş ve rota yenilemelerini kapsar. Merkezi plan seçiliyken bu sayaçlar yoktur.
- **İrtifa değişimi** komşu önerisiyle ilk tercihinden farklı bir katman seçen planları sayar. Öneriyle baştan uyuşan seçimler bu sütuna girmez. **En yakın** iki robot arasında ölçülen en küçük üç boyutlu uzaklıktır. Birim simülasyona aittir.

### 36 robot · 100 kapsül

| İrtifa | Planlama | Son teslim (sn) | Bitiş (sn) | Pil | Mesaj | Komşuyla | Tek başına | Merkezde yenilenen | İrtifa değişimi | En yakın (br) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Üç katman | Merkez | 247,77 | 277,37 | 3703,25 | — | — | — | — | — | 13,69 |
| Üç katman | 60 br | 235,87 | 257,60 | 3533,28 | 526 | 171 | 43 | 1 | 48 | 13,74 |
| Üç katman | 120 br | 235,87 | 257,60 | 3534,73 | 631 | 177 | 38 | 0 | 48 | 13,74 |
| Üç katman | 240 br | 236,87 | 258,60 | 3544,79 | 904 | 186 | 29 | 0 | 46 | 13,85 |
| Akıllı | Merkez | 209,97 | 237,70 | 3439,79 | — | — | — | — | — | 13,76 |
| Akıllı | 60 br | 209,97 | 237,70 | 3436,86 | 547 | 175 | 43 | 1 | 2 | 13,76 |
| Akıllı | 120 br | 209,97 | 237,70 | 3436,86 | 652 | 180 | 39 | 0 | 2 | 13,76 |
| Akıllı | 240 br | 209,97 | 237,70 | 3436,86 | 931 | 190 | 29 | 0 | 2 | 13,76 |

### 100 robot · 1.000 kapsül

| İrtifa | Planlama | Son teslim (sn) | Bitiş (sn) | Pil | Mesaj | Komşuyla | Tek başına | Merkezde yenilenen | İrtifa değişimi | En yakın (br) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Üç katman | Merkez | 870,07 | 919,60 | 35711,90 | — | — | — | — | — | 13,61 |
| Üç katman | 60 br | 855,33 | 894,33 | 34122,98 | 10173 | 1726 | 195 | 120 | 617 | 13,60 |
| Üç katman | 120 br | 832,40 | 874,83 | 33724,09 | 19584 | 1912 | 114 | 15 | 725 | 13,60 |
| Üç katman | 240 br | 840,70 | 881,73 | 34128,87 | 26991 | 1956 | 84 | 1 | 770 | 13,60 |
| Akıllı | Merkez | 803,27 | 846,97 | 33250,47 | — | — | — | — | — | 13,60 |
| Akıllı | 60 br | 820,20 | 860,83 | 33488,55 | 10160 | 1733 | 183 | 130 | 31 | 13,61 |
| Akıllı | 120 br | 820,17 | 866,47 | 33713,83 | 19467 | 1922 | 116 | 8 | 46 | 13,60 |
| Akıllı | 240 br | 812,27 | 855,77 | 33355,63 | 27047 | 1956 | 88 | 2 | 55 | 13,60 |

## Yorum ve sınırlar

16 koşuda 8.800 teslimat kaydedildi. Betik her görev kimliğinin kendi koşusunda tam bir kez teslim edildiğini, bütün robotların döndüğünü, pil rezervinin korunduğunu ve bekleyen görev kalmadığını denetler. Hiçbir koşuda temas veya saha ihlali kaydedilmedi.

100 robotlu üç katman deneyinde 120 birim menzil merkezi plana göre 44,77 saniye ve 1.987,81 pil puanı kazandırdı. Akıllı seçimde aynı menzil 19,50 saniye daha geç bitirdi. Karşılaştırmadaki en hızlı sonuç **846,97 saniye ile merkezi akıllı seçim** oldu. Bu sonuçlar sabit bir senaryoya aittir. Farklı haritalar veya arıza takvimleri için hız garantisi vermez.

Komşu modu, merkezi doğrulamayı ve simülasyonun her adımındaki mesafe kontrolünü korur. Sıfır plan yenilemesi, merkezin hiç kontrol yapmadığı anlamına gelmez. Yerel kontrol sayacı duyulan planlara karşı yapılan rota karşılaştırmalarını, merkez sayacı ise duyulmayan planlarla karşılaştırmaları ve yeniden planlama denemelerini sayar. Aynı robot çifti birden çok seçenek için karşılaştırılabilir.

Paylaşım planlama anında gerçekleşir. Radyo mesafesi, kesintiler ve ağ bölünmesi modellenir. Paket gecikmesi, rastgele mesaj kaybı ve gerçek verici enerji maliyeti modellenmez. Bu bir simülasyon deneyidir. Gerçek uçuşa uygunluk ya da işlemci performansı ölçülmez.
