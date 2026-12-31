# Yaklaşmaya tepki vermek neyi değiştiriyor?

Dört senaryoyu dört farklı filo büyüklüğünde sınadık. Bu 16 deneyin her birini aynı başlangıç konumları ve görevlerle iki kez çalıştırdık. İlkinde robotlar yaklaşan komşuya göre hızlarını ve yönlerini ayarladı. İkincisinde bu tepkiyi kapattık. Rota planı ve son mesafe denetimi iki koşulda da etkin kaldı.

## Sonuçlar

- **Görev tamamlama.** Tepki açıkken 16/16, kapalıyken 16/16 koşuda bütün kapsüller teslim edildi.
- **Ayrım.** Her iki koşulda da tamamlanan 16 karşılaştırmanın 10 tanesinde tepki açıkken en küçük mesafe arttı, 5 tanesinde azaldı, 1 tanesinde aynı kaldı.
- **Süre.** Aynı karşılaştırmalarda tepki açıkken 2 görev daha erken, 9 görev daha geç, 5 görev aynı anda tamamlandı.
- **Koruma ve temas.** Toplam 32 koşunun 8 tanesinde son denetim en az bir hareketi durdurdu. Temas kaydedilen koşu sayısı 0.
- **Ani fren.** Karşılaştırılabilen 4 filo büyüklüğünün 3 tanesinde yerel tepki koruma müdahalelerini azalttı, 1 tanesinde artırdı.

## Ölçümler

Dengeli dağıtımda üç bölge yaklaşık eşit sayıda kapsül ister. A öncelikli senaryoda talebin yaklaşık %60’ı A bölgesindedir. Dar geçitte filo aynı açıklıktan geçer. Ani fren senaryosunda başlangıçta en önde yer alan robotlardan biri 9,00 ile 11,50 saniye arasında sabit tutulur. Bu zorunlu bekleme koruma müdahalesi sayılmaz.

Her satır tek koşudur. Süre son kapsülün teslim edildiği simülasyon saniyesidir. Görev 60 saniyede tamamlanmazsa süre yerine çizgi gösterilir. En küçük mesafe, etkin robotların merkezleri arasındaki en kısa uzaklıktır. Motor iki adım arasındaki hareketi de hesaba katar. Mesafe model birimiyle ifade edilir. Süre ve mesafeyi iki ondalık basamakla karşılaştırdık.

**Müdahale** bir robotun bir zaman adımında son denetim tarafından durdurulmasıdır. Birden çok robot veya art arda gelen adımlar sayıyı artırabilir. **Temas** ise hareketler uygulandığında merkezler arası mesafenin en az bir çiftte 12 birime veya altına indiği zaman adımlarını sayar. Bu yüzden müdahale sayısından kaç çarpışmanın önlendiğini çıkaramayız.

| Senaryo | Robot | Tepki | Teslim | Süre (sn) | En az mesafe | Müdahale | Temas |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| Dengeli | 12 | Açık | 12/12 | 25,33 | 23,64 | 0 | 0 |
| Dengeli | 12 | Kapalı | 12/12 | 25,33 | 23,51 | 0 | 0 |
| Dengeli | 36 | Açık | 36/36 | 25,37 | 19,66 | 0 | 0 |
| Dengeli | 36 | Kapalı | 36/36 | 25,33 | 19,79 | 0 | 0 |
| Dengeli | 64 | Açık | 64/64 | 25,87 | 18,31 | 0 | 0 |
| Dengeli | 64 | Kapalı | 64/64 | 25,33 | 18,28 | 0 | 0 |
| Dengeli | 100 | Açık | 100/100 | 25,87 | 17,13 | 0 | 0 |
| Dengeli | 100 | Kapalı | 100/100 | 25,33 | 17,49 | 0 | 0 |
| A öncelikli | 12 | Açık | 12/12 | 25,33 | 19,83 | 0 | 0 |
| A öncelikli | 12 | Kapalı | 12/12 | 25,33 | 19,79 | 0 | 0 |
| A öncelikli | 36 | Açık | 36/36 | 25,50 | 19,16 | 0 | 0 |
| A öncelikli | 36 | Kapalı | 36/36 | 25,33 | 18,81 | 0 | 0 |
| A öncelikli | 64 | Açık | 64/64 | 25,57 | 18,58 | 0 | 0 |
| A öncelikli | 64 | Kapalı | 64/64 | 25,37 | 18,28 | 0 | 0 |
| A öncelikli | 100 | Açık | 100/100 | 25,63 | 17,52 | 0 | 0 |
| A öncelikli | 100 | Kapalı | 100/100 | 25,33 | 17,49 | 0 | 0 |
| Dar geçit | 12 | Açık | 12/12 | 29,50 | 17,81 | 0 | 0 |
| Dar geçit | 12 | Kapalı | 12/12 | 29,50 | 17,32 | 0 | 0 |
| Dar geçit | 36 | Açık | 36/36 | 29,50 | 17,34 | 0 | 0 |
| Dar geçit | 36 | Kapalı | 36/36 | 29,50 | 17,32 | 0 | 0 |
| Dar geçit | 64 | Açık | 64/64 | 30,37 | 16,90 | 0 | 0 |
| Dar geçit | 64 | Kapalı | 64/64 | 29,50 | 17,32 | 0 | 0 |
| Dar geçit | 100 | Açık | 100/100 | 30,20 | 16,88 | 0 | 0 |
| Dar geçit | 100 | Kapalı | 100/100 | 29,47 | 17,32 | 0 | 0 |
| Ani fren | 12 | Açık | 12/12 | 25,33 | 12,13 | 60 | 0 |
| Ani fren | 12 | Kapalı | 12/12 | 25,33 | 13,35 | 62 | 0 |
| Ani fren | 36 | Açık | 36/36 | 25,37 | 12,33 | 105 | 0 |
| Ani fren | 36 | Kapalı | 36/36 | 29,33 | 12,10 | 373 | 0 |
| Ani fren | 64 | Açık | 64/64 | 25,87 | 12,63 | 214 | 0 |
| Ani fren | 64 | Kapalı | 64/64 | 28,77 | 12,11 | 522 | 0 |
| Ani fren | 100 | Açık | 100/100 | 30,53 | 12,10 | 1103 | 0 |
| Ani fren | 100 | Kapalı | 100/100 | 25,33 | 12,10 | 495 | 0 |

## Sınırlar ve tekrarlama

Bu sabit senaryolar rastgele seçilmiş bağımsız örnekler değildir. Aynı başlangıcı tekrarlamak yeni istatistiksel kanıt üretmez. Rota planlaması ve son denetim de sonucu etkiler. Ölçümler, yerel tepkinin tek başına çarpışmayı önlediğini veya gerçek uçuşta güvenli olduğunu göstermez.

Simülasyon saniyesi başına 30 adım kullanılır. Tabloyu güncel motorla yeniden üretmek için depo kökünde şu komutu çalıştırın.

```sh
node scripts/compare.js > docs/deneyler.md
```
