'use strict';

(() => {
  const $ = id => document.getElementById(id);
  const $$ = selector => document.querySelectorAll(selector);
  const text = (id, value) => { $(id).textContent = value; };
  const decimal = value => value.toFixed(2).replace('.', ',');
  const zoneTypes = { A: 'Sağlık malzemesi', B: 'İçme suyu', C: 'Gıda paketi' };
  const accents = { A: 'mint', B: 'blue', C: 'purple' };
  const descriptions = {
    balanced: 'Kapsüller üç bölgeye olabildiğince eşit dağıtılır.',
    urgent: 'Kapsüllerin yaklaşık %60’ı sağlık malzemesi olarak A bölgesine gider.',
    corridor: 'Filo, dar bir geçitte sıklaşır ve ardından üç bölgeye ayrılır.',
    braking: 'Öndeki bir robot 9. saniyede 2,5 saniyeliğine durur.',
  };
  const layers = { routes: $('routes'), trails: $('trails'), separation: $('separation') };
  const map = flightMap($('map'), layers);
  const theatre = document.querySelector('.theatre');
  let s, count = 36, speed = 1, playing = false, previous = 0, frame = 0;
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
    return { count, scenario: $('scenario').value, adaptive: $('adaptive').checked };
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

  function paint() {
    map.draw(s);
    const active = s.drones.filter(d => d.state === 'flight').length;
    text('time','00:' + String(Math.floor(s.time)).padStart(2,'0'));
    text('flying', active);
    text('dropping', count - active - s.stats.delivered);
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
      const state = d.state === 'done' ? 'Teslim edildi' : d.state === 'drop' ?
        'İnişte' : d.avoiding ? 'Yakın geçiş' : 'Görevde';
      text('tooltip','HF-' + String(d.id).padStart(3,'0') + ' → ' + d.target + ' · ' + state);
    }
  }

  function record() {
    const { time, stats, drones, zones, scenario, adaptive } = s;
    samples.push([scenario, count, adaptive ? 'açık' : 'kapalı', decimal(time),
      drones.filter(d => d.state === 'flight').length,
      drones.filter(d => d.state === 'drop').length, stats.delivered,
      ...zones.map(z => z.delivered), decimal(stats.minDistance),
      stats.interventions, stats.collisions, s.finished ? 'evet' : 'hayır']);
    sampledSecond = Math.floor(time);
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
    text('reaction',s.adaptive ? 'Robotlar yaklaşan komşularına göre hızlarını ve yönlerini ayarlar.' :
      'Yerel tepki kapalı. Son mesafe kontrolü çalışmaya devam eder.');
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
      onChange(Number(button.dataset[key]));
    }));
  }
  bindChoice('count', n => { count = n; reset(); });
  bindChoice('speed', n => { speed = n; });
  $('scenario').addEventListener('change',reset);
  $('adaptive').addEventListener('change',reset);
  $('play').addEventListener('click',togglePlay);
  $('reset').addEventListener('click',reset);
  $('layers').addEventListener('click',() => toggleLayers($('layerPanel').hidden));
  for (const el of Object.values(layers)) el.addEventListener('change',paint);
  $('expand').addEventListener('click',toggleExpand);
  document.addEventListener('pointerdown', e => {
    if (!e.target.closest('#layerPanel,#layers')) toggleLayers(false);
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
  $('map').addEventListener('pointermove', e => {
    const drone = map.locate(s,e);
    if (!drone) clearTip();
    else {
      tooltipId = drone.id;
      const tip = $('tooltip');
      const rect = theatre.querySelector('.stage').getBoundingClientRect();
      tip.hidden = false;
      tip.style.left = Math.min(rect.width-195,e.clientX-rect.left+9) + 'px';
      tip.style.top = Math.max(6,e.clientY-rect.top-44) + 'px';
    }
    if (!playing) paint();
  });
  $('map').addEventListener('pointerleave', () => { clearTip(); if (!playing) paint(); });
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

  // Use fresh independent runs; the mission on screen stays paused and intact.
  $('compare').addEventListener('click', () => {
    const config = settings();
    text('conditions',$('scenario').selectedOptions[0].textContent + ' · ' + config.count + ' robot');
    text('breakdown','İki koşu hesaplanıyor…');
    openDialog($('results'));
    setTimeout(() => {
      const rows = [true,false].map(adaptive => {
        const run = HiveEngine.create({...config,adaptive});
        run.step(60);
        return [run.stats.delivered + ' / ' + config.count,run.finished ? decimal(run.time) + ' sn' : 'Süre aşıldı',
          decimal(run.stats.minDistance) + ' br',run.stats.interventions,run.stats.collisions];
      });
      const fields = ['Teslimat','Süre','En az mesafe','Müdahale','Temas'];
      $('breakdown').innerHTML = '<table><thead><tr><th>Tepki</th><th>Açık</th><th>Kapalı</th></tr></thead><tbody>' +
        fields.map((name,i) => '<tr><th scope="row">'+name+'</th><td>'+rows[0][i]+'</td><td>'+rows[1][i]+'</td></tr>').join('') + '</tbody></table>';
    },30);
  });

  $('save').addEventListener('click', () => {
    const header = 'senaryo;robot;tepki;saniye;ucusta;iniste;teslim;A;B;C;en_az_mesafe;mudahale;temas_adimi;tamamlandi';
    const lines = samples.slice();
    if (lines.at(-1)[3] !== decimal(s.time)) { record(); lines.push(samples.pop()); }
    const csv = [header,...lines.map(row => row.join(';'))].join('\r\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['\ufeff',csv], {type:'text/csv;charset=utf-8'}));
    link.download = 'HiveFlow-' + s.scenario + '-' + count + (s.adaptive ? '-acik' : '-kapali') + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href),2000);
  });

  reset();
})();
