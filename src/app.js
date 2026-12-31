'use strict';

(() => {
  const $ = id => document.getElementById(id);
  const $$ = selector => document.querySelectorAll(selector);
  const text = (id, value) => {
    const node = $(id);
    if (node.textContent !== String(value)) node.textContent = value;
  };
  const decimal = value => value.toFixed(2).replace('.', ',');
  const zoneTypes = { A: 'Sağlık malzemesi', B: 'İçme suyu', C: 'Gıda paketi' };
  const accents = { A: 'mint', B: 'blue', C: 'purple' };
  const descriptions = {
    balanced: 'Kapsüller üç bölgeye olabildiğince eşit dağıtılır.',
    urgent: 'Kapsüllerin yaklaşık %60’ı sağlık malzemesi olarak A bölgesine gider.',
    corridor: 'Filo, dar bir geçitte sıklaşır ve ardından üç bölgeye ayrılır.',
    braking: 'Öndeki bir robot 9. saniyede 2,5 saniyeliğine durur.',
  };
  const models = {
    density: 'Kalabalıkta robotlar daha erken yavaşlar ve daha az yana açılır.',
    fixed: 'Yaklaşan komşuların itme etkileri önceki sürümdeki gibi toplanır.',
    off: 'Komşuya tepki kapalı. Son mesafe kontrolü çalışmaya devam eder.',
  };
  const layers = { density: $('density'), routes: $('routes'), trails: $('trails'), separation: $('separation') };
  const map = flightMap($('map'), layers);
  const theatre = document.querySelector('.theatre');
  let s, speed = 1, playing = false, previous = 0, frame = 0;
  let count = Number(document.querySelector('[data-count][aria-pressed=true]').dataset.count);
  let samples, sampledSecond, tooltipId;

  for (const [id, name] of Object.entries(zoneTypes)) {
    const row = document.createElement('div');
    row.className = 'zone';
    row.style.setProperty('--accent', 'var(--' + accents[id] + ')');
    row.innerHTML = '<b>' + id + '</b><span>' + name + '</span><output id="zone' + id +
      '"></output><div class="track"><i id="bar' + id + '"></i></div>';
    $('zones').append(row);
  }

  function settings() {
    const mode = document.querySelector('[data-response][aria-pressed=true]').dataset.response;
    return { count, scenario: $('scenario').value, mode };
  }

  function syncControls() {
    const mode = s.finished ? 'done' : playing ? 'running' : s.time ? 'paused' : 'ready';
    const status = { done:'Tamamlandı', running:'Uçuşta', paused:'Duraklatıldı', ready:'Hazır' };
    const action = { done:'Tekrar', running:'Duraklat', paused:'Devam', ready:'Başlat' };
    $('status').dataset.mode = mode;
    text('status',status[mode]);
    $('play').querySelector('use').setAttribute('href',playing ? '#i-pause' : '#i-play');
    $('play').querySelector('span').textContent = action[mode];
  }

  function survey() {
    let flying = 0, dropping = 0, density = 0, held = 0;
    for (const d of s.drones) {
      if (d.state === 'done') continue;
      if (d.state === 'flight') flying++;
      else dropping++;
      density += d.density;
      if (d.held) held++;
    }
    return { flying, dropping, held, mean: flying + dropping ? 100 * density / (flying + dropping) : null };
  }

  function paint() {
    map.draw(s);
    const { flying, dropping, mean, held } = survey();
    text('time','00:' + String(Math.floor(s.time)).padStart(2,'0'));
    text('flying',flying);
    text('dropping',dropping);
    text('neighbors',mean === null ? '—' : '%' + Math.round(mean));
    text('waiting',held);
    text('peak',s.stats.maxHeld);
    $('waiting').classList.toggle('busy',held > 0);
    $('colorKey').hidden = !layers.density.checked;
    $('unitKey').hidden = layers.density.checked;
    text('landed',s.stats.delivered);
    text('distance',decimal(s.stats.minDistance));
    text('contacts',s.stats.collisions);
    text('holds',s.stats.interventions);
    $('contacts').style.color = s.stats.collisions ? 'var(--amber)' : '';
    text('percent','%' + Math.floor(100 * s.stats.delivered / count));
    for (const z of s.zones) {
      text('zone'+z.id,z.delivered + ' / ' + z.demand);
      $('bar'+z.id).style.width = (100 * z.delivered / z.demand) + '%';
    }
    if (tooltipId) {
      const d = s.drones.find(d => d.id === tooltipId);
      const pause = s.disruption;
      const braking = pause && pause.id === d.id && s.time >= pause.start && s.time < pause.end;
      const state = d.state === 'done' ? 'Teslim edildi' : d.state === 'drop' ?
        'İnişte' : braking ? 'Fren' : d.held ? 'Bekliyor' : d.avoiding ? 'Yakın geçiş' : 'Görevde';
      text('tipName','HF-' + String(d.id).padStart(3,'0') + ' → ' + d.target + ' · ' + state);
      const densityLabel = 'Yoğunluk %' + Math.round(100*d.density) + ' · ' + d.neighbors + ' komşu';
      text('tipDetails',d.state === 'done' ? '' : densityLabel);
      const peer = d.held ? ' · HF-' + String(d.heldBy).padStart(3,'0') + ' yakın' : '';
      text('tipStops',d.holds + ' müdahale' + peer);
    }
  }

  function sampleRow() {
    const { time, stats, zones, scenario, mode } = s;
    const { flying, dropping, mean, held } = survey();
    return [scenario, count, mode, decimal(time), flying, dropping, stats.delivered,
      ...zones.map(z => z.delivered), decimal(stats.minDistance),
      stats.interventions, stats.collisions, s.finished ? 'evet' : 'hayır',
      mean === null ? '' : decimal(mean), held, stats.maxHeld, stats.blocked,
      s.disruption ? decimal(stats.slowSteps * HiveEngine.DT) : ''];
  }

  function record() {
    samples.push(sampleRow());
    sampledSecond = Math.floor(s.time);
  }

  function clearTip() {
    tooltipId = null;
    map.clear();
    $('tooltip').hidden = true;
  }

  function reset() {
    cancelAnimationFrame(frame);
    playing = false;
    s = HiveEngine.create(settings());
    samples = [];
    record();
    clearTip();
    syncControls();
    text('summary',descriptions[s.scenario]);
    text('outof',' / ' + count);
    text('reaction',models[s.mode]);
    paint();
  }

  function animate(now) {
    if (!playing) return;
    // Avoid simulating a long background-tab interval in one frame.
    const elapsed = Math.max(0, Math.min((now - previous)/1000,.15));
    previous = now;
    s.step(elapsed * speed);
    if (Math.floor(s.time) !== sampledSecond || s.finished) record();
    paint();
    if (s.finished) {
      playing = false;
      syncControls();
      text('announce',count+' kapsül '+decimal(s.time)+' saniyede teslim edildi. Temas '+s.stats.collisions+'.');
    } else frame = requestAnimationFrame(animate);
  }

  function togglePlay() {
    if (s.finished) reset();
    playing = !playing;
    syncControls();
    if (playing) {
      previous = performance.now();
      frame = requestAnimationFrame(animate);
    } else cancelAnimationFrame(frame);
  }

  function toggleLayers(open) {
    $('layers').setAttribute('aria-expanded', String(open));
    $('layerPanel').hidden = !open;
  }

  function toggleExpand() {
    const large = theatre.classList.toggle('large');
    $('expand').setAttribute('aria-pressed',String(large));
    $('expand').querySelector('use').setAttribute('href',large ? '#i-close' : '#i-expand');
    const name = large ? 'Haritayı küçült' : 'Haritayı büyüt';
    $('expand').setAttribute('aria-label',name);
    $('expand').title = name;
    for (const element of $$('header,.heading,aside,.metrics,footer')) element.inert = large;
    paint();
  }

  function bindChoice(key, onChange) {
    const choices = $$('[data-' + key + ']');
    choices.forEach(button => button.addEventListener('click', () => {
      if (button.getAttribute('aria-pressed') === 'true') return;
      choices.forEach(other => other.setAttribute('aria-pressed', String(other === button)));
      onChange(button.dataset[key]);
    }));
  }
  bindChoice('count', n => { count = Number(n); reset(); });
  bindChoice('speed', n => { speed = Number(n); });
  bindChoice('response', reset);
  $('scenario').addEventListener('change',reset);
  $('play').addEventListener('click',togglePlay);
  $('reset').addEventListener('click',reset);
  $('layers').addEventListener('click',() => toggleLayers($('layerPanel').hidden));
  for (const el of Object.values(layers)) el.addEventListener('change',paint);
  $('expand').addEventListener('click',toggleExpand);
  document.addEventListener('pointerdown', e => {
    if (!e.target.closest('#layerPanel,#layers')) toggleLayers(false);
    if (tooltipId && e.target !== $('map')) { clearTip(); paint(); }
  });
  document.addEventListener('keydown', e => {
    if (document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape') {
      if (!$('layerPanel').hidden) { toggleLayers(false); $('layers').focus(); }
      else if (theatre.classList.contains('large')) toggleExpand();
    }
    if (e.code === 'Space' && !e.repeat && e.target === document.body) {
      e.preventDefault();
      togglePlay();
    }
  });
  document.addEventListener('visibilitychange',() => {
    if (document.hidden && playing) togglePlay();
  });
  function inspect(e) {
    const drone = map.locate(s,e);
    if ((drone?.id ?? null) === tooltipId) return;
    if (!drone) clearTip();
    else {
      tooltipId = drone.id;
      const tip = $('tooltip');
      const rect = theatre.querySelector('.stage').getBoundingClientRect();
      tip.hidden = false;
      const x = e.clientX - rect.left, y = e.clientY - rect.top;
      const beside = x + 245 < rect.width || x > 245;
      const left = x + 245 < rect.width ? x + 42 : x > 245 ? x - 245 : x - 105;
      tip.style.left = Math.max(5, Math.min(rect.width-205,left)) + 'px';
      tip.style.top = Math.max(6, Math.min(rect.height-85,beside ? y-41 : y<90 ? y+13 : y-93)) + 'px';
    }
    if (!playing) paint();
  }
  $('map').addEventListener('pointermove', inspect);
  $('map').addEventListener('pointerdown', inspect);
  $('map').addEventListener('pointerleave', e => {
    if (e.pointerType === 'touch' || !tooltipId) return;
    clearTip();
    if (!playing) paint();
  });
  window.addEventListener('resize',paint);

  function openDialog(dialog) {
    if (playing) togglePlay();
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  $('guideOpen').addEventListener('click', () => openDialog($('guide')));
  $('guideClose').addEventListener('click', () => $('guide').close());
  for (const dialog of $$('dialog')) dialog.addEventListener('click', e => {
    if (e.target === dialog) dialog.close();
  });

  // Number of robot-steps stopped by the guard in each second. Every row
  // shares one scale, including quiet intervals before and after disruption.
  function holdChart(runs) {
    const high = Math.max(...runs.flatMap(row => row.bins));
    if (!high) return '<p class="interpretation">Üç modelde de son kontrolün müdahalesi gerekmedi.</p>';
    const duration = Math.max(...runs.map(row => row.bins.length));
    const bars = runs.map(({name,bins}) => {
      const points = Array.from({length:duration},(_,index) => {
        const value = bins[index] || 0;
        const height = 100*value/high;
        return '<i style="height:'+height+'%" title="'+index+'–'+(index+1)+' sn · '+value+' müdahale"></i>';
      });
      const chart = bins.some(Boolean) ? points.join('') : '<span>Müdahale yok</span>';
      return '<span>'+name+'</span><div class="barline">'+chart+'</div>';
    });
    return '<h3>Saniye başına son kontrol müdahaleleri</h3><div class="bars">'+bars.join('')+
      '<div class="scale"><span>0 sn</span><span>En yüksek '+high+'</span><span>'+duration+' sn</span></div></div>';
  }

  function outcome(runs) {
    const [density,fixed] = runs.map(row => row.run);
    if (runs.some(({run}) => !run.finished)) return '60 saniyede tamamlanmayan görev var.';
    const change = 100 * (fixed.time - density.time) / fixed.time;
    const effect = change ? '%' + Math.abs(change).toFixed(1).replace('.', ',') +
      ' daha ' + (change > 0 ? 'kısa' : 'uzun') + ' sürede' : 'aynı sürede';
    return 'Yoğunluğa göre uyarlanan model, görevi sabit modele kıyasla ' + effect + ' tamamladı.';
  }

  function present(runs) {
    const fields = [
      ['Süre (sn)', r => r.finished ? decimal(r.time) : '>60'],
      ['Teslim', r => r.stats.delivered],
      ['En az aralık (br)', r => decimal(r.stats.minDistance)],
      ['Müdahale', r => r.stats.interventions],
      ['Bekletilen robot', r => r.stats.blocked],
      ['Aynı anda en çok', r => r.stats.maxHeld],
      ['Temas', r => r.stats.collisions],
    ];
    const braking = Boolean(runs[0].run.disruption);
    if (braking) fields.push(['Yavaş uçuş (robot·sn)', r => decimal(r.stats.slowSteps * HiveEngine.DT)]);
    const titles = runs.map(row => '<th scope="col">'+row.name+'</th>').join('');
    const body = fields.map(([field,read]) => '<tr><th scope="row">'+field+'</th>'+
      runs.map(row => '<td>'+read(row.run)+'</td>').join('')+'</tr>').join('');
    $('breakdown').innerHTML = '<p class="focus">'+outcome(runs)+'</p>'+
      '<table><thead><tr><th scope="col">Tepki</th>'+titles+'</tr></thead><tbody>'+body+'</tbody></table>'+
      holdChart(runs) + (braking ? '<p class="interpretation">Yavaş uçuş, fren başladıktan sonra ' +
        '1 br/sn altında geçen sürelerin toplamıdır. Zorunlu duruş ve inişler hariçtir.</p>' : '');
  }

  // Keep interactive flight untouched and let the dialog paint between chunks.
  let comparisonTimer;
  $('results').addEventListener('close', () => clearTimeout(comparisonTimer));
  $('compare').addEventListener('click', () => {
    const config = settings();
    text('conditions',$('scenario').selectedOptions[0].textContent + ' · ' + config.count + ' robot');
    text('breakdown','Üç model aynı görevde deneniyor…');
    openDialog($('results'));
    const runs = [['density','Uyarlı'],['fixed','Sabit'],['off','Kapalı']].map(([mode,name]) => ({
      name, run: HiveEngine.create({...config,mode}), bins: [],
    }));
    function advance() {
      if (!$('results').open) return;
      const deadline = performance.now() + 14;
      for (const {run,bins} of runs) {
        while (!run.finished && bins.length < 60) {
          const before = run.stats.interventions;
          run.step(1);
          bins.push(run.stats.interventions - before);
          if (performance.now() >= deadline) {
            comparisonTimer = setTimeout(advance,0);
            return;
          }
        }
      }
      present(runs);
    }
    comparisonTimer = setTimeout(advance,20);
  });

  $('save').addEventListener('click', () => {
    const header = 'senaryo;robot;tepki;saniye;ucusta;iniste;teslim;A;B;C;en_az_mesafe;mudahale;temas_adimi;tamamlandi;ortalama_yogunluk_yuzde;bekleyen;es_zamanli_en_cok_bekleyen;bekletilen_tekil_robot;yavas_ucus_robot_saniye';
    const lines = samples.slice();
    if (lines.at(-1)[3] !== decimal(s.time)) lines.push(sampleRow());
    const csv = [header,...lines.map(row => row.join(';'))].join('\r\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['\ufeff',csv], {type:'text/csv;charset=utf-8'}));
    link.download = 'HiveFlow-' + s.scenario + '-' + count + '-' + s.mode + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href),2000);
  });

  reset();
})();
