# Fren zamanı ve yerel yoğunluk neyi değiştiriyor?

100 robotlu filoda dört farklı robotu dokuz farklı zaman aralığında durdurduk. Her görevde beş modeli aynı başlangıçtan çalıştırdık. Toplam 180 koşunun tamamında 100 kapsül teslim edildi ve temas kaydedilmedi. Bu bir duyarlılık incelemesidir. Başlangıçlar rastgele seçilmedi ve geliştirme sırasında bazılarını kullandık.

## Yoğunluğu ölçmenin etkisi

İlk deneyde 90 numaralı robot 9 ile 11,5 saniye arasında durdu. **Sabit (0.1)**, eski sürümün yaklaşan komşulardan gelen itmeleri topladığı modeldir. **Yeni, ρ = 0** ve **Yeni, ρ = 0,5** satırları ise yeni takip kuralını koruyup yalnızca yoğunluk girdisini sıfır veya yarım düzeyinde sabitler. **Uyarlı** satırında her robot kendi çevresinden ölçtüğü değeri kullanır.

| Tepki | Süre (sn) | En az aralık | Müdahale | Yavaş uçuş (robot·sn) |
| --- | ---: | ---: | ---: | ---: |
| Sabit (0.1) | 30,53 | 12,10 | 1103 | 38,93 |
| Kapalı | 25,33 | 12,10 | 495 | 16,50 |
| Uyarlı | 25,37 | 14,65 | 0 | 1,23 |
| Yeni, ρ = 0 | 25,37 | 13,74 | 0 | 14,40 |
| Yeni, ρ = 0,5 | 25,37 | 14,05 | 0 | 4,07 |

Yavaş uçuş, fren anından görevin sonuna kadar hızı 1 birim/sn altında kalan uçuş sürelerinin toplamıdır. Öncünün zorunlu duruşu ve inişler hariçtir. İki robotun aynı anda bir saniye beklemesi iki robot·sn eder. Hareket kuralının kendi yavaşlatmaları son kontrol müdahalesi sayılmaz.

## 36 farklı fren koşulu

Son sütun, uyarlı modelin satırdaki modele göre kaç görevde daha hızlı, eşit ve daha yavaş olduğunu gösterir. Süreleri yuvarlamadan karşılaştırdık. En az aralık tüm koşullardaki en küçük merkez mesafesidir. Müdahale sayıları toplandı. Diğer ölçüler 36 koşunun aritmetik ortalamasıdır.

| Tepki | Ort. süre (sn) | En az aralık | Toplam müdahale | Ort. yavaş uçuş (robot·sn) | Daha hızlı / eşit / daha yavaş |
| --- | ---: | ---: | ---: | ---: | ---: |
| Sabit (0.1) | 27,41 | 12,10 | 29601 | 29,12 | 32 / 0 / 4 |
| Kapalı | 27,18 | 12,10 | 38471 | 35,62 | 12 / 1 / 23 |
| Uyarlı | 25,94 | 14,00 | 0 | 8,39 | — |
| Yeni, ρ = 0 | 25,72 | 12,62 | 0 | 24,57 | 3 / 28 / 5 |
| Yeni, ρ = 0,5 | 25,72 | 14,00 | 0 | 11,50 | 2 / 29 / 5 |

## Koşul bazında süre farkı

Pozitif fark uyarlı modelin geç bitirdiğini gösterir. Farklar yuvarlama öncesi değerlerle hesaplandı. Son üç sütun uyarlı modele aittir.

| Fren yapan | Fren aralığı (sn) | Sabit (sn) | Uyarlı (sn) | Fark (sn) | En az aralık | Müdahale | Yavaş uçuş (robot·sn) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 90 | 9,00–11,50 | 30,53 | 25,37 | -5,17 | 14,65 | 0 | 1,23 |
| 90 | 8,00–10,00 | 25,87 | 25,37 | -0,50 | 14,67 | 0 | 0,90 |
| 90 | 10,00–13,00 | 25,87 | 25,37 | -0,50 | 14,50 | 0 | 1,67 |
| 90 | 12,00–14,50 | 25,87 | 25,37 | -0,50 | 14,94 | 0 | 1,37 |
| 90 | 9,00–10,00 | 25,87 | 25,37 | -0,50 | 15,68 | 0 | 0,07 |
| 90 | 9,00–13,00 | 29,40 | 25,37 | -4,03 | 14,03 | 0 | 5,73 |
| 90 | 9,00–15,00 | 29,40 | 25,37 | -4,03 | 14,00 | 0 | 17,47 |
| 90 | 5,00–7,50 | 25,87 | 29,37 | 3,50 | 14,08 | 0 | 9,17 |
| 90 | 14,00–16,50 | 25,87 | 25,37 | -0,50 | 14,96 | 0 | 1,40 |
| 84 | 9,00–11,50 | 29,27 | 25,37 | -3,90 | 14,74 | 0 | 2,07 |
| 84 | 8,00–10,00 | 29,27 | 25,37 | -3,90 | 14,83 | 0 | 0,77 |
| 84 | 10,00–13,00 | 25,87 | 25,37 | -0,50 | 14,82 | 0 | 4,50 |
| 84 | 12,00–14,50 | 25,87 | 25,37 | -0,50 | 14,98 | 0 | 3,10 |
| 84 | 9,00–10,00 | 25,87 | 25,37 | -0,50 | 15,70 | 0 | 0,00 |
| 84 | 9,00–13,00 | 29,23 | 25,37 | -3,87 | 14,22 | 0 | 9,47 |
| 84 | 9,00–15,00 | 29,97 | 25,63 | -4,33 | 14,00 | 0 | 23,87 |
| 84 | 5,00–7,50 | 30,47 | 29,17 | -1,30 | 14,01 | 0 | 6,50 |
| 84 | 14,00–16,50 | 25,90 | 25,37 | -0,53 | 15,09 | 0 | 2,67 |
| 71 | 9,00–11,50 | 25,87 | 29,73 | 3,87 | 14,01 | 0 | 16,73 |
| 71 | 8,00–10,00 | 25,87 | 25,37 | -0,50 | 14,97 | 0 | 1,10 |
| 71 | 10,00–13,00 | 29,13 | 25,37 | -3,77 | 14,07 | 0 | 10,13 |
| 71 | 12,00–14,50 | 29,10 | 25,37 | -3,73 | 14,22 | 0 | 6,87 |
| 71 | 9,00–10,00 | 25,87 | 25,37 | -0,50 | 15,48 | 0 | 0,50 |
| 71 | 9,00–13,00 | 29,27 | 29,70 | 0,43 | 14,01 | 0 | 22,53 |
| 71 | 9,00–15,00 | 29,23 | 29,30 | 0,07 | 14,00 | 0 | 38,27 |
| 71 | 5,00–7,50 | 25,87 | 25,37 | -0,50 | 14,97 | 0 | 2,40 |
| 71 | 14,00–16,50 | 25,80 | 25,37 | -0,43 | 14,57 | 0 | 6,27 |
| 88 | 9,00–11,50 | 25,87 | 25,37 | -0,50 | 14,69 | 0 | 6,17 |
| 88 | 8,00–10,00 | 25,87 | 25,37 | -0,50 | 14,79 | 0 | 2,50 |
| 88 | 10,00–13,00 | 28,83 | 25,37 | -3,47 | 14,44 | 0 | 10,70 |
| 88 | 12,00–14,50 | 25,87 | 25,37 | -0,50 | 14,92 | 0 | 7,43 |
| 88 | 9,00–10,00 | 25,87 | 25,37 | -0,50 | 15,51 | 0 | 0,40 |
| 88 | 9,00–13,00 | 30,30 | 25,37 | -4,93 | 14,05 | 0 | 21,27 |
| 88 | 9,00–15,00 | 30,33 | 25,40 | -4,93 | 14,00 | 0 | 46,17 |
| 88 | 5,00–7,50 | 25,87 | 25,37 | -0,50 | 15,03 | 0 | 3,17 |
| 88 | 14,00–16,50 | 25,87 | 25,37 | -0,50 | 15,32 | 0 | 7,67 |

Raporu yeniden üretmek için `node scripts/compare.js --stress > docs/stres.md` komutunu çalıştır. Kod, teslimat eksik kalırsa veya temas görülürse başarısız olur. Simülasyonda geçen süre bilgisayarın çalışma hızını ölçmez.
