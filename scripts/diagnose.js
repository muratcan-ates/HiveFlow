'use strict';

// Run on a fixed time grid. No rendering, random sampling or wall-clock timing.
const assert = require('node:assert/strict');
const { create, DT, SENSE } = require('../src/engine.js');
const names = { off: 'Kapalı', fixed: 'Sabit', density: 'Yoğunluğa göre' };
const fmt = x => Number.isFinite(x) ? x.toFixed(2).replace('.', ',') : '—';

function meanNeighbors(drones) {
  // Measure directly, including when steering is disabled.
  let n = 0;
  for (const a of drones) for (const b of drones) {
    if (a !== b && Math.hypot(a.x - b.x, a.y - b.y) <= SENSE) n++;
  }
  return n / drones.length;
}

function measure(count, mode) {
  const s = create({ count, mode, scenario: 'braking' });
  const label = [count, names[mode]];
  assert.equal(s.mode, mode);
  const { id, start, end } = s.disruption;
  const byId = new Map(s.drones.map(d => [d.id, d]));
  const pairs = new Map();
  let near, before = 0, slow = 0;
  while (!s.finished && s.time < 60) {
    if (s.time < start && s.time + DT >= start - 1e-9) near = meanNeighbors(s.drones);
    s.step(DT);
    if (s.time < end) before = s.stats.interventions;
    for (const d of s.drones) {
      if (s.time >= start && d.state === 'flight' &&
          !(d.id === id && s.time >= start && s.time < end) &&
          Math.hypot(d.vx, d.vy) < 1) slow++;
      if (s.time < end || !d.held) continue;
      const b = byId.get(d.heldBy);
      assert.ok(b && b !== d);
      const key = d.id + ' ← ' + b.id;
      if (!pairs.has(key)) pairs.set(key, {
        key, first: s.time, steps: 0, dx: d.x - b.x,
        slotX: d.slot?.x - b.slot?.x, slotY: d.slot?.y - b.slot?.y,
      });
      const p = pairs.get(key);
      p.steps++;
      p.last = s.time;
    }
  }
  assert.equal(slow, s.stats.slowSteps);
  assert.equal([...pairs.values()].reduce((sum, p) => sum + p.steps, 0), s.stats.interventions - before);
  return { label, near, before, total: s.stats.interventions, after: s.stats.interventions - before,
    slow: slow * DT, finish: s.finished ? s.time : null,
    pairs: [...pairs.values()].sort((a,b) => b.steps - a.steps).slice(0, 2) };
}

const runs = [100, 36].flatMap(n => Object.keys(names).map(mode => measure(n, mode)));
const row = (...cells) => '| ' + cells.map(x => x ?? '—').join(' | ') + ' |';

console.log([
  '# Ani yavaşlamada bekleme nerede birikiyor?',
  '',
  'Öndeki robot 9. saniyede durur ve 2,5 saniye bekler. Komşu sütunu fren öncesi son örnekte, 55 birim yarıçaptaki ortalama komşu sayısını gösterir. Müdahale sayısı, son kontrolün durdurduğu robot adımı sayısıdır.',
  '',
  '| Robot | Tepki | Komşu | 11,50 sn öncesi | 11,50 sn ve sonrası | Toplam müdahale | Yavaşlık (robot·sn) | Son teslim (sn) |',
  '| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |',
  ...runs.map(r => row(...r.label, fmt(r.near), r.before, r.after, r.total, fmt(r.slow), fmt(r.finish))),
  '',
  'Yavaşlık, fren başladığı andan görev sonuna kadar hızı 1 birim/sn altında kalan uçuş sürelerinin toplamıdır. İki robotun aynı anda birer saniye yavaşlaması toplam iki robot·sn eder. Öncünün zorunlu duruşu ve inişler hariçtir. Son teslim için üst sınır 60 saniyedir. Çizgi ölçüm bulunmadığını gösterir.',
  '',
  '## Öncü harekete geçtikten sonra',
  '',
  'Her koşu için en çok müdahale gören iki çift gösterilir. Soldaki robot bekletilir. İlk ve son müdahale arasında robot ilerlemiş olabilir. Bir çift için müdahale yoksa satır gösterilmez.',
  '',
  '| Robot | Tepki | Bekleyen ← komşu | Adım | İlk–son (sn) | İlk adımda Δx | Hedefte Δx | Hedefte Δy |',
  '| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: |',
  ...runs.flatMap(r => r.pairs.map(p => row(...r.label, p.key, p.steps,
    fmt(p.first) + '–' + fmt(p.last), fmt(p.dx), fmt(p.slotX), fmt(p.slotY)))),
  '',
  'Farklar, bekletilen robotun koordinatından komşusunun koordinatı çıkarılarak bulunur. Örneğin ilk Δx negatif, hedefte Δx pozitif ve Δy sıfırsa arkadaki robotun aynı hat üzerinde daha ileriye gitmesi gerekir. Bu tablo hedef sırasındaki terslikleri gösterir. Yoğunluğun tek başına gecikmeye neden olduğunu kanıtlamaz.',
  '',
  'Tabloyu yeniden üretmek için depo kökünde `node scripts/diagnose.js` komutunu çalıştır.',
].join('\n'));
