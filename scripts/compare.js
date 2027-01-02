'use strict';

// With --stress, repeat the 100-robot experiment with different leaders,
// braking windows and density inputs. Only stdout goes into the report.
const assert = require('node:assert/strict');
const { create, DT, RADIUS } = require('../src/engine.js');
const scenarios = {
  balanced: 'Dengeli',
  urgent: 'A öncelikli',
  corridor: 'Dar geçit',
  braking: 'Ani yavaşlama',
};
const modes = {
  fixed: { label: 'Sabit (0.1)', mode: 'fixed' },
  off: { label: 'Kapalı', mode: 'off' },
  density: { label: 'Uyarlı', mode: 'density' },
};
const controls = {
  low: { label: 'Yeni, ρ = 0', mode: 'density', densityOverride: 0 },
  mid: { label: 'Yeni, ρ = 0,5', mode: 'density', densityOverride: 0.5 },
};
const fmt = n => n.toFixed(2).replace('.', ',');
const row = (...cells) => '| ' + cells.join(' | ') + ' |';
const mean = values => values.reduce((a,b) => a + b, 0) / values.length;
const total = values => values.reduce((a,b) => a + b, 0);

function experiment(count, scenario, models, pause) {
  const group = {};
  let baseline;
  for (const [key, {label, ...options}] of Object.entries(models)) {
    const s = create({ count, scenario, ...options });
    if (pause) Object.assign(s.disruption, pause);
    const initial = { drones: s.drones, zones: s.zones, disruption: s.disruption };
    if (!baseline) baseline = structuredClone(initial);
    else assert.deepEqual(initial, baseline);
    s.step(60);
    const { minDistance, interventions, collisions, slowSteps, delivered } = s.stats;
    const message = JSON.stringify({ count, scenario, key, pause, delivered });
    assert.ok(s.finished && delivered === count, message);
    for (const z of s.zones) assert.equal(z.delivered, z.demand, message);
    assert.ok(Number.isFinite(minDistance) && minDistance > 2 * RADIUS, message);
    assert.equal(collisions, 0, message);
    group[key] = { label, time:s.time, delivered, minDistance, interventions, collisions, slow:slowSteps*DT };
  }
  return group;
}

function reference() {
  const rows = [];
  for (const [scenario, name] of Object.entries(scenarios)) {
    for (const count of [12, 36, 64, 100]) {
      const result = experiment(count, scenario, modes);
      for (const r of Object.values(result)) {
        rows.push(row(name, count, r.label, r.delivered, fmt(r.time), fmt(r.minDistance),
          r.interventions, r.collisions));
      }
    }
  }
  return [
    '# Üç tepki modelinin karşılaştırması',
    '',
    'Arayüzdeki her görev ve filo boyutu için başlangıç konumları, teslim yuvaları, kotalar ve varsa fren olayı birebir eşleştirildi. Üç model de aynı son mesafe kontrolünden geçiyor. Her satır tek bir simülasyon koşusudur.',
    '',
    'Süre, son kapsülün teslim edildiği simülasyon saniyesidir. En az aralık, adımların arası da dahil olmak üzere etkin robot merkezleri arasındaki en kısa mesafedir. Bir müdahale, son kontrolün bir robotu bir adım bekletmesidir. Temas sütunu en az bir çiftin 12 birim veya daha yakına geldiği adımları sayar.',
    '',
    '| Senaryo | Robot | Tepki | Teslim | Süre (sn) | En az aralık | Müdahale | Temas |',
    '| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |',
    ...rows,
    '',
    '## Kapsam',
    '',
    'Ani yavaşlamada bir robot 9 ile 11,5 saniye arasında durur. [Bekleme dökümü](teshis.md) bu duruştan sonra hangi çiftlerin gecikme yaşadığını gösterir. [Ek deneyler](stres.md) fren yapan robotu, zamanı ve yoğunluk girdisini değiştirir.',
    '',
    'Dört senaryo ve dört filo boyutuyla toplam ' + rows.length + ' koşu var. Bunlar sabit başlangıçlar kullanıyor. Sonuçlar gerçek uçuş güvenliğini ölçmez. Raporu yeniden üretmek için depo kökünde `node scripts/compare.js > docs/deneyler.md` komutunu çalıştır.',
  ];
}

function stress() {
  const models = { ...modes, ...controls };
  const windows = [[9,11.5], [8,10], [10,13], [12,14.5], [9,10], [9,13], [9,15], [5,7.5], [14,16.5]];
  const cases = [];
  for (const id of [90, 84, 71, 88]) {
    for (const [start,end] of windows) {
      const pause = { id, start, end };
      cases.push({ ...pause, ...experiment(100, 'braking', models, pause) });
    }
  }
  const overview = [], standard = [];
  for (const key of Object.keys(models)) {
    const results = cases.map(c => c[key]);
    const r = results[0];
    const durations = results.map(t => t.time);
    const distances = results.map(t => t.minDistance);
    const slower = cases.filter(c => c.density.time > c[key].time).length;
    const faster = cases.filter(c => c.density.time < c[key].time).length;
    const equal = cases.length - slower - faster;
    const wins = key === 'density' ? '—' : [faster,equal,slower].join(' / ');
    overview.push(row(r.label, fmt(mean(durations)), fmt(Math.min(...distances)),
      total(results.map(t => t.interventions)), fmt(mean(results.map(t => t.slow))), wins));
    standard.push(row(r.label, fmt(r.time), fmt(r.minDistance), r.interventions, fmt(r.slow)));
  }
  const detail = cases.map(c => row(c.id, fmt(c.start) + '–' + fmt(c.end), fmt(c.fixed.time),
    fmt(c.density.time), fmt(c.density.time - c.fixed.time), fmt(c.density.minDistance),
    c.density.interventions, fmt(c.density.slow)));
  return [
    '# Fren zamanı ve yerel yoğunluk neyi değiştiriyor?',
    '',
    '100 robotlu filoda dört farklı robotu dokuz farklı zaman aralığında durdurduk. Her görevde beş modeli aynı başlangıçtan çalıştırdık. Toplam ' + cases.length * Object.keys(models).length + ' koşunun tamamında 100 kapsül teslim edildi ve temas kaydedilmedi. Bu bir duyarlılık incelemesidir. Başlangıçlar rastgele seçilmedi ve geliştirme sırasında bazılarını kullandık.',
    '',
    '## Yoğunluğu ölçmenin etkisi',
    '',
    'İlk deneyde 90 numaralı robot 9 ile 11,5 saniye arasında durdu. **Sabit (0.1)**, eski sürümün yaklaşan komşulardan gelen itmeleri topladığı modeldir. **Yeni, ρ = 0** ve **Yeni, ρ = 0,5** satırları ise yeni takip kuralını koruyup yalnızca yoğunluk girdisini sıfır veya yarım düzeyinde sabitler. **Uyarlı** satırında her robot kendi çevresinden ölçtüğü değeri kullanır.',
    '',
    '| Tepki | Süre (sn) | En az aralık | Müdahale | Yavaş uçuş (robot·sn) |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...standard,
    '',
    'Yavaş uçuş, fren anından görevin sonuna kadar hızı 1 birim/sn altında kalan uçuş sürelerinin toplamıdır. Öncünün zorunlu duruşu ve inişler hariçtir. İki robotun aynı anda bir saniye beklemesi iki robot·sn eder. Hareket kuralının kendi yavaşlatmaları son kontrol müdahalesi sayılmaz.',
    '',
    '## 36 farklı fren koşulu',
    '',
    'Son sütun, uyarlı modelin satırdaki modele göre kaç görevde daha hızlı, eşit ve daha yavaş olduğunu gösterir. Süreleri yuvarlamadan karşılaştırdık. En az aralık tüm koşullardaki en küçük merkez mesafesidir. Müdahale sayıları toplandı. Diğer ölçüler 36 koşunun aritmetik ortalamasıdır.',
    '',
    '| Tepki | Ort. süre (sn) | En az aralık | Toplam müdahale | Ort. yavaş uçuş (robot·sn) | Daha hızlı / eşit / daha yavaş |',
    '| --- | ---: | ---: | ---: | ---: | ---: |',
    ...overview,
    '',
    '## Koşul bazında süre farkı',
    '',
    'Pozitif fark uyarlı modelin geç bitirdiğini gösterir. Farklar yuvarlama öncesi değerlerle hesaplandı. Son üç sütun uyarlı modele aittir.',
    '',
    '| Fren yapan | Fren aralığı (sn) | Sabit (sn) | Uyarlı (sn) | Fark (sn) | En az aralık | Müdahale | Yavaş uçuş (robot·sn) |',
    '| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...detail,
    '',
    'Raporu yeniden üretmek için `node scripts/compare.js --stress > docs/stres.md` komutunu çalıştır. Kod, teslimat eksik kalırsa veya temas görülürse başarısız olur. Simülasyonda geçen süre bilgisayarın çalışma hızını ölçmez.',
  ];
}

console.log((process.argv.includes('--stress') ? stress() : reference()).join('\n'));
