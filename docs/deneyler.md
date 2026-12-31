# Üç tepki modelinin karşılaştırması

Arayüzdeki her görev ve filo boyutu için başlangıç konumları, teslim yuvaları, kotalar ve varsa fren olayı birebir eşleştirildi. Üç model de aynı son mesafe kontrolünden geçiyor. Her satır tek bir simülasyon koşusudur.

Süre, son kapsülün teslim edildiği simülasyon saniyesidir. En az aralık, adımların arası da dahil olmak üzere etkin robot merkezleri arasındaki en kısa mesafedir. Bir müdahale, son kontrolün bir robotu bir adım bekletmesidir. Temas sütunu en az bir çiftin 12 birim veya daha yakına geldiği adımları sayar.

| Senaryo | Robot | Tepki | Teslim | Süre (sn) | En az aralık | Müdahale | Temas |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| Dengeli | 12 | Sabit (0.1) | 12 | 25,33 | 23,64 | 0 | 0 |
| Dengeli | 12 | Kapalı | 12 | 25,33 | 23,51 | 0 | 0 |
| Dengeli | 12 | Uyarlı | 12 | 25,33 | 23,52 | 0 | 0 |
| Dengeli | 36 | Sabit (0.1) | 36 | 25,37 | 19,66 | 0 | 0 |
| Dengeli | 36 | Kapalı | 36 | 25,33 | 19,79 | 0 | 0 |
| Dengeli | 36 | Uyarlı | 36 | 25,33 | 19,75 | 0 | 0 |
| Dengeli | 64 | Sabit (0.1) | 64 | 25,87 | 18,31 | 0 | 0 |
| Dengeli | 64 | Kapalı | 64 | 25,33 | 18,28 | 0 | 0 |
| Dengeli | 64 | Uyarlı | 64 | 25,33 | 18,26 | 0 | 0 |
| Dengeli | 100 | Sabit (0.1) | 100 | 25,87 | 17,13 | 0 | 0 |
| Dengeli | 100 | Kapalı | 100 | 25,33 | 17,49 | 0 | 0 |
| Dengeli | 100 | Uyarlı | 100 | 25,37 | 17,49 | 0 | 0 |
| A öncelikli | 12 | Sabit (0.1) | 12 | 25,33 | 19,83 | 0 | 0 |
| A öncelikli | 12 | Kapalı | 12 | 25,33 | 19,79 | 0 | 0 |
| A öncelikli | 12 | Uyarlı | 12 | 25,33 | 19,84 | 0 | 0 |
| A öncelikli | 36 | Sabit (0.1) | 36 | 25,50 | 19,16 | 0 | 0 |
| A öncelikli | 36 | Kapalı | 36 | 25,33 | 18,81 | 0 | 0 |
| A öncelikli | 36 | Uyarlı | 36 | 25,33 | 18,82 | 0 | 0 |
| A öncelikli | 64 | Sabit (0.1) | 64 | 25,57 | 18,58 | 0 | 0 |
| A öncelikli | 64 | Kapalı | 64 | 25,37 | 18,28 | 0 | 0 |
| A öncelikli | 64 | Uyarlı | 64 | 25,37 | 18,28 | 0 | 0 |
| A öncelikli | 100 | Sabit (0.1) | 100 | 25,63 | 17,52 | 0 | 0 |
| A öncelikli | 100 | Kapalı | 100 | 25,33 | 17,49 | 0 | 0 |
| A öncelikli | 100 | Uyarlı | 100 | 25,33 | 17,49 | 0 | 0 |
| Dar geçit | 12 | Sabit (0.1) | 12 | 29,50 | 17,81 | 0 | 0 |
| Dar geçit | 12 | Kapalı | 12 | 29,50 | 17,32 | 0 | 0 |
| Dar geçit | 12 | Uyarlı | 12 | 29,50 | 17,34 | 0 | 0 |
| Dar geçit | 36 | Sabit (0.1) | 36 | 29,50 | 17,34 | 0 | 0 |
| Dar geçit | 36 | Kapalı | 36 | 29,50 | 17,32 | 0 | 0 |
| Dar geçit | 36 | Uyarlı | 36 | 29,50 | 17,30 | 0 | 0 |
| Dar geçit | 64 | Sabit (0.1) | 64 | 30,37 | 16,90 | 0 | 0 |
| Dar geçit | 64 | Kapalı | 64 | 29,50 | 17,32 | 0 | 0 |
| Dar geçit | 64 | Uyarlı | 64 | 29,50 | 17,29 | 0 | 0 |
| Dar geçit | 100 | Sabit (0.1) | 100 | 30,20 | 16,88 | 0 | 0 |
| Dar geçit | 100 | Kapalı | 100 | 29,47 | 17,32 | 0 | 0 |
| Dar geçit | 100 | Uyarlı | 100 | 29,47 | 17,29 | 0 | 0 |
| Ani yavaşlama | 12 | Sabit (0.1) | 12 | 25,33 | 12,13 | 60 | 0 |
| Ani yavaşlama | 12 | Kapalı | 12 | 25,33 | 13,35 | 62 | 0 |
| Ani yavaşlama | 12 | Uyarlı | 12 | 25,33 | 14,02 | 0 | 0 |
| Ani yavaşlama | 36 | Sabit (0.1) | 36 | 25,37 | 12,33 | 105 | 0 |
| Ani yavaşlama | 36 | Kapalı | 36 | 29,33 | 12,10 | 373 | 0 |
| Ani yavaşlama | 36 | Uyarlı | 36 | 25,33 | 14,55 | 0 | 0 |
| Ani yavaşlama | 64 | Sabit (0.1) | 64 | 25,87 | 12,63 | 214 | 0 |
| Ani yavaşlama | 64 | Kapalı | 64 | 28,77 | 12,11 | 522 | 0 |
| Ani yavaşlama | 64 | Uyarlı | 64 | 25,33 | 14,25 | 0 | 0 |
| Ani yavaşlama | 100 | Sabit (0.1) | 100 | 30,53 | 12,10 | 1103 | 0 |
| Ani yavaşlama | 100 | Kapalı | 100 | 25,33 | 12,10 | 495 | 0 |
| Ani yavaşlama | 100 | Uyarlı | 100 | 25,37 | 14,65 | 0 | 0 |

## Kapsam

Ani yavaşlamada bir robot 9 ile 11,5 saniye arasında durur. [Bekleme dökümü](teshis.md) bu duruştan sonra hangi çiftlerin gecikme yaşadığını gösterir. [Ek deneyler](stres.md) fren yapan robotu, zamanı ve yoğunluk girdisini değiştirir.

Dört senaryo ve dört filo boyutuyla toplam 48 koşu var. Bunlar sabit başlangıçlar kullanıyor. Sonuçlar gerçek uçuş güvenliğini ölçmez. Raporu yeniden üretmek için depo kökünde `node scripts/compare.js > docs/deneyler.md` komutunu çalıştır.
