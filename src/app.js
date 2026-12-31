'use strict';

(() => {
  const $ = id => document.getElementById(id);
  const $$ = selector => document.querySelectorAll(selector);
  const text = (id, value) => {
    const node = $(id);
    if (node.textContent !== String(value)) node.textContent = value;
  };
  const decimal = value => value.toFixed(2).replace('.', ',');
  const clock = value => [Math.floor(value / 60), Math.floor(value % 60)]
    .map(n => String(n).padStart(2, '0')).join(':');
  const unit = id => id == null ? '—' : 'HF-' + String(id).padStart(3,'0');
  const taskLabel = t => t.target + '·' + t.id;
  const zoneTypes = { A: 'Sağlık malzemesi', B: 'İçme suyu', C: 'Gıda paketi' };
  const accents = { A: 'mint', B: 'blue', C: 'purple' };
  const descriptions = {
    relay: 'Robotlar görevleri paylaşır ve arızada birbirlerinin kapsüllerini devralır.',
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
  let samples, sampledSecond, sampledEvents, tooltipId;
  let selectedId = null, selectable = '', initialBids;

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
    const scenario = $('scenario').value;
    const options = { count, scenario, mode };
    if (scenario === 'relay') options.autoFail = $('autoFail').checked;
    return options;
  }

  function syncControls() {
    const mode = s.stranded ? 'incomplete' : s.finished ? 'done' : playing ? 'running' : s.time ? 'paused' : 'ready';
    const status = { incomplete:'Eksik teslim', done:'Tamamlandı', running:'Uçuşta', paused:'Duraklatıldı', ready:'Hazır' };
    const action = { incomplete:'Tekrar', done:'Tekrar', running:'Duraklat', paused:'Devam', ready:'Başlat' };
    $('status').dataset.mode = mode;
    text('status',status[mode]);
    $('play').querySelector('use').setAttribute('href',playing ? '#i-pause' : '#i-play');
    $('play').querySelector('span').textContent = action[mode];
  }

  function survey() {
    let flying = 0, dropping = 0, density = 0, held = 0;
    for (const d of s.drones) {
      if (d.state === 'done' || d.state === 'failed') continue;
      if (d.state === 'flight') flying++;
      else dropping++;
      density += d.density;
      if (d.held) held++;
    }
    return { flying, dropping, held, mean: flying + dropping ? 100 * density / (flying + dropping) : null };
  }

  function taskState(t) {
    if (t.status === 'flight') return t.pickup ? 'Almaya gidiyor' : 'Yolda';
    return { queued:'Sırada', drop:'İnişte', delivered:'Teslim edildi', open:'Sahipsiz' }[t.status];
  }

  function eventText(e) {
    const robot = unit(e.robotId);
    const task = e.taskId == null ? '' : e.target + '·' + e.taskId;
    switch (e.type) {
      case 'failed': return [robot + ' devre dışı', task];
      case 'handover': return [unit(e.from) + ' → ' + robot, task + ' · ' + e.bids + ' teklif'];
      case 'pickup': return [robot + ' kapsülü aldı', task];
      case 'recovered': return [robot + ' teslim etti', task + ' · Kurtarıldı'];
      case 'stranded': return ['Sağlıklı robot kalmadı', task];
    }
  }

  function eligible(d) {
    return d.state === 'flight' || d.state === 'drop' || (d.state === 'done' && d.queue.length);
  }

  function refreshRelay() {
    const available = s.drones.filter(eligible);
    // Preserve a manual selection while it remains eligible. Never silently
    // disable another robot if the selected one finishes in the meantime.
    const ids = available.map(d => d.id).join(',');
    if (selectable !== ids) {
      selectable = ids;
      const placeholder = new Option(available.length ? 'Robot seç' : s.stranded ? 'Robot yok' : 'Görev yok','');
      $('failTarget').replaceChildren(placeholder,...available.map(d => new Option(unit(d.id),d.id)));
      if (!available.some(d => d.id === selectedId)) selectedId = null;
      $('failTarget').value = selectedId ?? '';
      $('failTarget').disabled = !available.length;
    }
    const selected = available.find(d => d.id === selectedId);
    $('fail').disabled = !selected;
    const open = count - s.stats.delivered;
    const hint = selected ? unit(selected.id) + (selected.target ? ' · ' + selected.target + ' bölgesi' : '') +
      (selected.queue.length ? ' · ' + selected.queue.length + ' görev sırada' : '') :
      s.finished ? 'Yeni deneme için Tekrar düğmesine bas.' : 'Haritadan veya listeden bir robot seç.';
    text('faultHint',hint);
    text('failed',s.stats.failed);
    text('handovers',s.stats.handovers);
    text('recovered',s.stats.recovered);
    const event = s.events.at(-1);
    let title, detail;
    if (s.stranded) {
      title = 'Sağlıklı robot kalmadı';
      detail = open + ' kapsül teslim edilemedi';
    } else if (s.finished) {
      title = s.stats.delivered + ' kapsül teslim edildi';
      detail = decimal(s.time) + ' sn · Tüm görevler tamamlandı';
    } else if (event) {
      [title, detail] = eventText(event);
      const task = s.tasks.find(t => t.id === event.taskId);
      if (event.type === 'handover' && task) detail += ' · ' + taskState(task);
      if (event.type === 'pickup') detail += ' · Teslim yolunda';
    } else {
      title = count + ' görev paylaşıldı';
      detail = initialBids + ' teklif · ' + (s.autoFail ? '8. saniyede arıza' : 'Otomatik arıza kapalı');
    }
    text('eventTitle',title);
    text('eventDetail',detail);
    $('relayLog').classList.toggle('incomplete',Boolean(s.stranded));
  }

  function paint() {
    if (s.tasks) refreshRelay();
    map.draw(s, selectedId);
    const { flying, dropping, mean, held } = survey();
    text('time',clock(s.time));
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
      const state = d.state === 'failed' ? 'Devre dışı' : d.state === 'done' && d.queue?.length ? 'Devir bekliyor' :
        d.state === 'done' ? 'Teslim edildi' :
        d.state === 'drop' ? 'İnişte' : d.leg === 'pickup' ? 'Kapsüle gidiyor' :
        braking ? 'Fren' : d.held ? 'Bekliyor' : d.avoiding ? 'Yakın geçiş' : 'Görevde';
      text('tipName',unit(d.id) + (d.target ? ' → ' + d.target : '') + ' · ' + state);
      const densityLabel = 'Yoğunluk %' + Math.round(100*d.density) + ' · ' + d.neighbors + ' komşu';
      text('tipDetails',d.state === 'done' || d.state === 'failed' ? '' : densityLabel);
      const peer = d.held ? ' · ' + unit(d.heldBy) + ' yakın' : '';
      text('tipStops',d.queue?.length ? d.queue.length + ' görev sırada' : d.holds + ' müdahale' + peer);
    }
  }

  function sampleRow() {
    const { time, stats, zones, scenario, mode } = s;
    const { flying, dropping, mean, held } = survey();
    const row = [scenario, count, mode, decimal(time), flying, dropping, stats.delivered,
      ...zones.map(z => z.delivered), decimal(stats.minDistance),
      stats.interventions, stats.collisions, s.finished && !s.stranded ? 'evet' : 'hayır',
      mean === null ? '' : decimal(mean), held, stats.maxHeld, stats.blocked,
      s.disruption ? decimal(stats.slowSteps * HiveEngine.DT) : ''];
    if (s.tasks) {
      const events = s.events.slice(sampledEvents).map(e =>
        decimal(e.time) + ' sn ' + eventText(e).filter(Boolean).join(' · ') +
          (Number.isFinite(e.cost) ? ' · ' + decimal(e.cost) + ' br' : ''));
      row.push(stats.failed,stats.handovers,stats.recovered,
        s.tasks.filter(t => t.status === 'queued').length,
        s.tasks.filter(t => t.status === 'open').length,events.join(' | '));
    }
    return row;
  }

  function record() {
    samples.push(sampleRow());
    sampledSecond = Math.floor(s.time);
    sampledEvents = s.events?.length ?? 0;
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
    const relay = Boolean(s.tasks);
    theatre.classList.toggle('relay',relay);
    $('relayLog').hidden = $('faultControls').hidden = !relay;
    text('compare',relay ? 'Görevler' : 'Karşılaştır');
    $('compare').setAttribute('aria-controls',relay ? 'ledger' : 'results');
    initialBids = s.tasks?.reduce((sum,task) => sum + task.bids,0);
    selectable = null;
    selectedId = null;
    sampledEvents = 0;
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
    if (Math.floor(s.time) !== sampledSecond || s.finished || (s.events && s.events.length !== sampledEvents)) record();
    paint();
    if (s.finished) {
      playing = false;
      syncControls();
      text('announce',s.stranded ? 'Eksik teslim. Robot kalmadı.' :
        count+' kapsül '+decimal(s.time)+' saniyede teslim edildi. Temas '+s.stats.collisions+'.');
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
  $('autoFail').addEventListener('change',reset);
  $('failTarget').addEventListener('change',() => {
    selectedId = Number($('failTarget').value) || null;
    paint();
  });
  $('fail').addEventListener('click', () => {
    if (!selectedId || !s.fail(selectedId)) return;
    if (s.finished) {
      playing = false;
      cancelAnimationFrame(frame);
    }
    record();
    syncControls();
    paint();
  });
  // On narrow screens keep manual failure controls beside the playback controls.
  const narrow = matchMedia('(max-width:960px)');
  function positionFaultControls() {
    if (narrow.matches) theatre.append($('faultControls'));
    else $('summary').after($('faultControls'));
  }
  positionFaultControls();
  narrow.addEventListener('change',positionFaultControls);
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
  $('map').addEventListener('click', e => {
    if (!s.tasks) return;
    const d = map.locate(s,e);
    if (d && eligible(d)) {
      selectedId = d.id;
      $('failTarget').value = selectedId;
      paint();
    }
  });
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

  // The shortlist reflects the actual bids at handover, not current positions.
  function shortlist(event) {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'En iyi teklifler';
    const table = document.createElement('table');
    table.setAttribute('aria-label',event.target + ' bölgesindeki ' + event.taskId +
      ' numaralı görev için en iyi teklifler, simülasyon birimiyle');
    const head = table.createTHead().insertRow();
    for (const label of ['Robot','Kalan yol','Kapsüle ek yol','Toplam']) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = label;
      head.append(th);
    }
    const body = table.createTBody();
    for (const offer of event.offers) {
      const row = body.insertRow();
      const robot = document.createElement('th');
      robot.scope = 'row';
      robot.textContent = unit(offer.robotId);
      if (offer.robotId === event.robotId) {
        row.className = 'winner';
        const winner = document.createElement('span');
        winner.textContent = 'Kazanan';
        robot.append(winner);
      }
      row.append(robot);
      for (const value of [offer.load, offer.distance, offer.cost]) row.insertCell().textContent = decimal(value);
    }
    details.append(summary,table);
    return details;
  }

  // The report is a snapshot, so opening it cannot race a moving assignment.
  function openLedger() {
    openDialog($('ledger'));
    text('ledgerStats',clock(s.time) + ' · ' + s.stats.delivered + '/' + count +
      ' teslim · ' + s.stats.handovers + ' devir · İlk dağıtımda ' + initialBids + ' teklif');
    $('emptyLog').hidden = s.events.length !== 0;
    $('history').replaceChildren(...s.events.slice().reverse().map(e => {
      const row = document.createElement('li');
      const stamp = document.createElement('span');
      stamp.textContent = decimal(e.time) + ' sn';
      const body = document.createElement('div');
      const [title, detail] = eventText(e);
      const name = document.createElement('strong');
      name.textContent = title;
      const info = document.createElement('span');
      info.textContent = detail + (Number.isFinite(e.cost) ? ' · Tahmini yol ' + decimal(e.cost) + ' br' : '');
      body.append(name, info);
      row.append(stamp, body);
      if (e.offers?.length) row.append(shortlist(e));
      return row;
    }));
    const sorted = s.tasks.slice().sort((a,b) => b.transfers - a.transfers || a.id - b.id);
    $('assignments').replaceChildren(...sorted.map(t => {
      const row = document.createElement('tr');
      const label = document.createElement('th');
      label.scope = 'row';
      label.textContent = taskLabel(t);
      label.style.color = 'var(--' + accents[t.target] + ')';
      row.append(label);
      if (t.transfers) row.className = 'transferred';
      for (const value of [t.bids, unit(t.originalOwner), unit(t.owner), taskState(t)]) {
        row.insertCell().textContent = value;
      }
      return row;
    }));
    $('history').scrollTop = 0;
  }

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
    if (s.tasks) return openLedger();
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
    const header = 'senaryo;robot;tepki;saniye;ucusta;iniste;teslim;A;B;C;en_az_mesafe;mudahale;temas_adimi;tamamlandi;ortalama_yogunluk_yuzde;bekleyen;es_zamanli_en_cok_bekleyen;bekletilen_tekil_robot;yavas_ucus_robot_saniye' +
      (s.tasks ? ';devre_disi;devir;kurtarilan;sirada;sahipsiz;olaylar' : '');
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
