'use strict';

// Run with Node.js. Only stdout is part of the reproducible Markdown report.
const assert = require('node:assert/strict');
const { create, DT, RADIUS } = require('../src/engine.js');

const scenarios = {
  balanced: 'Dengeli',
  urgent: 'A öncelikli',
  corridor: 'Dar geçit',
  braking: 'Ani fren',
};
const sizes = [12, 36, 64, 100];
const limit = 60;
const decimal = value => value.toFixed(2).replace('.', ',');

function run(sim) {
  // The engine stops on its first completed tick, or after the time budget.
  sim.step(limit);
  const { delivered, minDistance, interventions, collisions } = sim.stats;
  assert.ok([sim.time, minDistance, delivered, interventions, collisions].every(Number.isFinite));
  assert.equal(delivered, sim.zones.reduce((n, zone) => n + zone.delivered, 0));
  assert.equal(sim.finished, delivered === sim.drones.length);
  return { finished: sim.finished, time: sim.time, delivered, minDistance, interventions, collisions };
}

const pairs = [];
for (const [scenario, name] of Object.entries(scenarios)) {
  for (const count of sizes) {
    const on = create({ scenario, count, adaptive: true });
    const off = create({ scenario, count, adaptive: false });
    // Avoid attributing a change of initial conditions or assignments to steering.
    assert.deepEqual(on.drones, off.drones);
    assert.deepEqual(on.zones, off.zones);
    assert.deepEqual(on.disruption, off.disruption);
    pairs.push({ scenario, name, count, on: run(on), off: run(off) });
  }
}

const completed = pairs.filter(({ on, off }) => on.finished && off.finished);
const trials = pairs.flatMap(({ on, off }) => [on, off]);
const tally = (metric, sign, sample = completed) => sample.filter(({ on, off }) => {
  // Compare at the same precision as the visible results.
  return Math.sign(Number(on[metric].toFixed(2)) - Number(off[metric].toFixed(2))) === sign;
}).length;
const braking = completed.filter(pair => pair.scenario === 'braking');
const pause = create({ scenario: 'braking', count: sizes[0] }).disruption;
const finished = mode => pairs.filter(pair => pair[mode].finished).length;
const guarded = trials.filter(t => t.interventions > 0).length;
const contacted = trials.filter(t => t.collisions > 0).length;

const lines = [
  '# Yaklaşmaya tepki vermek neyi değiştiriyor?',
  '',
  `Dört senaryoyu dört farklı filo büyüklüğünde sınadık. Bu ${pairs.length} deneyin her birini aynı başlangıç konumları ve görevlerle iki kez çalıştırdık. İlkinde robotlar yaklaşan komşuya göre hızlarını ve yönlerini ayarladı. İkincisinde bu tepkiyi kapattık. Rota planı ve son mesafe denetimi iki koşulda da etkin kaldı.`,
  '',
  '## Sonuçlar',
  '',
  `- **Görev tamamlama.** Tepki açıkken ${finished('on')}/${pairs.length}, kapalıyken ${finished('off')}/${pairs.length} koşuda bütün kapsüller teslim edildi.`,
  `- **Ayrım.** Her iki koşulda da tamamlanan ${completed.length} karşılaştırmanın ${tally('minDistance', 1)} tanesinde tepki açıkken en küçük mesafe arttı, ${tally('minDistance', -1)} tanesinde azaldı, ${tally('minDistance', 0)} tanesinde aynı kaldı.`,
  `- **Süre.** Aynı karşılaştırmalarda tepki açıkken ${tally('time', -1)} görev daha erken, ${tally('time', 1)} görev daha geç, ${tally('time', 0)} görev aynı anda tamamlandı.`,
  `- **Koruma ve temas.** Toplam ${trials.length} koşunun ${guarded} tanesinde son denetim en az bir hareketi durdurdu. Temas kaydedilen koşu sayısı ${contacted}.`,
  `- **Ani fren.** Karşılaştırılabilen ${braking.length} filo büyüklüğünün ${tally('interventions', -1, braking)} tanesinde yerel tepki koruma müdahalelerini azalttı, ${tally('interventions', 1, braking)} tanesinde artırdı.`,
  '',
  '## Ölçümler',
  '',
  `Dengeli dağıtımda üç bölge yaklaşık eşit sayıda kapsül ister. A öncelikli senaryoda talebin yaklaşık %60’ı A bölgesindedir. Dar geçitte filo aynı açıklıktan geçer. Ani fren senaryosunda başlangıçta en önde yer alan robotlardan biri ${decimal(pause.start)} ile ${decimal(pause.end)} saniye arasında sabit tutulur. Bu zorunlu bekleme koruma müdahalesi sayılmaz.`,
  '',
  `Her satır tek koşudur. Süre son kapsülün teslim edildiği simülasyon saniyesidir. Görev ${limit} saniyede tamamlanmazsa süre yerine çizgi gösterilir. En küçük mesafe, etkin robotların merkezleri arasındaki en kısa uzaklıktır. Motor iki adım arasındaki hareketi de hesaba katar. Mesafe model birimiyle ifade edilir. Süre ve mesafeyi iki ondalık basamakla karşılaştırdık.`,
  '',
  `**Müdahale** bir robotun bir zaman adımında son denetim tarafından durdurulmasıdır. Birden çok robot veya art arda gelen adımlar sayıyı artırabilir. **Temas** ise hareketler uygulandığında merkezler arası mesafenin en az bir çiftte ${2 * RADIUS} birime veya altına indiği zaman adımlarını sayar. Bu yüzden müdahale sayısından kaç çarpışmanın önlendiğini çıkaramayız.`,
  '',
  '| Senaryo | Robot | Tepki | Teslim | Süre (sn) | En az mesafe | Müdahale | Temas |',
  '| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |',
];

for (const { name, count, on, off } of pairs) {
  for (const [mode, t] of [['Açık', on], ['Kapalı', off]]) {
    const time = t.finished ? decimal(t.time) : '—';
    lines.push(`| ${name} | ${count} | ${mode} | ${t.delivered}/${count} | ${time} | ${decimal(t.minDistance)} | ${t.interventions} | ${t.collisions} |`);
  }
}

lines.push(
  '',
  '## Sınırlar ve tekrarlama',
  '',
  'Bu sabit senaryolar rastgele seçilmiş bağımsız örnekler değildir. Aynı başlangıcı tekrarlamak yeni istatistiksel kanıt üretmez. Rota planlaması ve son denetim de sonucu etkiler. Ölçümler, yerel tepkinin tek başına çarpışmayı önlediğini veya gerçek uçuşta güvenli olduğunu göstermez.',
  '',
  `Simülasyon saniyesi başına ${Math.round(1 / DT)} adım kullanılır. Tabloyu güncel motorla yeniden üretmek için depo kökünde şu komutu çalıştırın.`,
  '',
  '```sh',
  'node scripts/compare.js > docs/deneyler.md',
  '```',
);
console.log(lines.join('\n'));
