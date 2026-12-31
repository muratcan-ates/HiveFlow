# Ani yavaşlamada bekleme nerede birikiyor?

Öndeki robot 9. saniyede durur ve 2,5 saniye bekler. Komşu sütunu fren öncesi son örnekte, 55 birim yarıçaptaki ortalama komşu sayısını gösterir. Müdahale sayısı, son kontrolün durdurduğu robot adımı sayısıdır.

| Robot | Tepki | Komşu | 11,50 sn öncesi | 11,50 sn ve sonrası | Toplam müdahale | Yavaşlık (robot·sn) | Son teslim (sn) |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | Kapalı | 13,66 | 483 | 12 | 495 | 16,50 | 25,33 |
| 100 | Sabit | 13,56 | 355 | 748 | 1103 | 38,93 | 30,53 |
| 100 | Yoğunluğa göre | 13,66 | 0 | 0 | 0 | 1,23 | 25,37 |
| 36 | Kapalı | 5,28 | 109 | 264 | 373 | 12,43 | 29,33 |
| 36 | Sabit | 5,28 | 105 | 0 | 105 | 3,50 | 25,37 |
| 36 | Yoğunluğa göre | 5,28 | 0 | 0 | 0 | 0,90 | 25,33 |

Yavaşlık, fren başladığı andan görev sonuna kadar hızı 1 birim/sn altında kalan uçuş sürelerinin toplamıdır. İki robotun aynı anda birer saniye yavaşlaması toplam iki robot·sn eder. Öncünün zorunlu duruşu ve inişler hariçtir. Son teslim için üst sınır 60 saniyedir. Çizgi ölçüm bulunmadığını gösterir.

## Öncü harekete geçtikten sonra

Her koşu için en çok müdahale gören iki çift gösterilir. Soldaki robot bekletilir. İlk ve son müdahale arasında robot ilerlemiş olabilir. Bir çift için müdahale yoksa satır gösterilmez.

| Robot | Tepki | Bekleyen ← komşu | Adım | İlk–son (sn) | İlk adımda Δx | Hedefte Δx | Hedefte Δy |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 100 | Kapalı | 5 ← 12 | 3 | 11,73–13,70 | -12,90 | -20,00 | 0,00 |
| 100 | Kapalı | 12 ← 18 | 3 | 11,73–13,70 | -7,40 | -20,00 | 0,00 |
| 100 | Sabit | 6 ← 3 | 284 | 11,67–26,03 | -2,47 | 20,00 | 0,00 |
| 100 | Sabit | 18 ← 12 | 228 | 13,93–24,43 | -6,37 | 20,00 | 0,00 |
| 36 | Kapalı | 18 ← 5 | 233 | 13,20–24,30 | -2,68 | 60,00 | 0,00 |
| 36 | Kapalı | 6 ← 18 | 31 | 13,23–15,97 | -9,52 | -70,00 | 17,32 |

Farklar, bekletilen robotun koordinatından komşusunun koordinatı çıkarılarak bulunur. Örneğin ilk Δx negatif, hedefte Δx pozitif ve Δy sıfırsa arkadaki robotun aynı hat üzerinde daha ileriye gitmesi gerekir. Bu tablo hedef sırasındaki terslikleri gösterir. Yoğunluğun tek başına gecikmeye neden olduğunu kanıtlamaz.

Tabloyu yeniden üretmek için depo kökünde `node scripts/diagnose.js` komutunu çalıştır.
