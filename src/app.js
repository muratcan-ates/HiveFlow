'use strict';

(() => {
  const $ = id => document.getElementById(id);
  const $$ = selector => document.querySelectorAll(selector);
  const text = (id, value) => {
    const node = $(id);
    if (node.textContent !== String(value)) node.textContent = value;
  };
  const decimal = value => value.toFixed(2).replace('.', ',');
  const clock = value => [...(value >= 3600 ? [Math.floor(value / 3600)] : []),
    Math.floor(value / 60) % 60, Math.floor(value % 60)]
    .map(n => String(n).padStart(2, '0')).join(':');
  const unit = id => id == null ? '—' : 'HF-' + String(id).padStart(3,'0');
  const taskLabel = t => t.target + '·' + t.id;
  const totalTasks = () => s.discovery ? s.tasks.length : count;
  const objective = () => s.operation?.target ?? totalTasks();
  const waitingTasks = () => s.zones.reduce((n,z) => n + z.waiting,0);
  const scoutRole = d => d.temporaryScout ? 'Geçici keşif' : d.role === 'scout' ? 'Keşif' : 'Taşıyıcı';
  const policyName = () => $('policy').selectedOptions[0].textContent;
  const zoneTypes = { A: 'Sağlık malzemesi', B: 'İçme suyu', C: 'Gıda paketi' };
  const accents = { A: 'mint', B: 'blue', C: 'purple' };
  const descriptions = {
    continuous: 'Taşıyıcılar teslimattan sonra kovana dönüp şarj olur ve yeni kapsülle yola çıkar.',
    discovery: 'Keşif robotları ihtiyacı ölçer. Taşıyıcılar kovana ulaşan raporlara göre yola çıkar.',
    recharge: 'Robotlar kovanda şarj olup yeniden görev alabilir. Şarj sürecini haritanın altında izleyebilirsin.',
    network: 'Yeni görevler için bağlı robotların kalan pili ve teklif süresi dikkate alınır.',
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
  const layers = { radio: $('radioLayer'), density: $('density'), routes: $('routes'), trails: $('trails'),
    separation: $('separation'), tilt: $('tilt'), peers: $('peerLayer'), groups: $('groupLayer') };
  const map = flightMap($('map'), layers);
  const theatre = document.querySelector('.theatre');
  let s, speed = 1, playing = false, previous = 0, frame = 0;
  let fastForward = false, lastPaint = 0;
  let count = Number(document.querySelector('[data-count][aria-pressed=true]').dataset.count);
  let samples, sampledSecond, sampledEvents, tooltipId;
  let selectedId = null, selectable = '', initialBids;
  let previousPlan = null, watch;

  for (const [id, name] of Object.entries(zoneTypes)) {
    const row = document.createElement('div');
    row.className = 'zone';
    row.style.setProperty('--accent', 'var(--' + accents[id] + ')');
    row.innerHTML = '<b>' + id + '</b><span>' + name + '</span><output id="zone' + id +
      '"></output><div class="track"><i id="bar' + id + '"></i></div>' +
      '<small id="zoneState' + id + '"></small>' +
      '<button data-need="' + id + '" aria-label="' + id + ' bölgesine 2 kapsüllük ' +
      name.toLocaleLowerCase('tr') + ' ihtiyacı ekle" aria-describedby="needHint">+2</button>';
    $('zones').append(row);
  }

  const supportsPeers = altitude => altitude === 'layers' || altitude === 'adaptive';
  const usesRelay = () => s.peers?.channel?.mode === 'relay' || Boolean(s.peers?.channel?.adaptive);
  const packetFormat = new Intl.NumberFormat('tr-TR');
  const packetCount = n => packetFormat.format(n);
  const lossRate = c => c.sent ? '%' + (100*c.dropped/c.sent).toFixed(1).replace('.',',') : '—';

  const energyPoints = value => value.toFixed(4).replace('.',',');
  const skipRate = a => a.opportunities ? '%' + (100*a.skipped/a.opportunities).toFixed(1).replace('.',',') : '—';
  const choicePath = choice => unit(choice.from) + ' → ' + unit(choice.via);

  function settings() {
    const mode = document.querySelector('[data-response][aria-pressed=true]').dataset.response;
    const scenario = $('scenario').value;
    const options = { count, scenario, mode };
    const discovery = scenario === 'discovery' || scenario === 'continuous';
    const network = scenario === 'network' || scenario === 'recharge' || discovery;
    if (scenario === 'relay' || network) options.autoFail = $('autoFail').checked;
    if (network) {
      options.autoOutage = $('autoBlackout').checked;
      options.power = $('battery').value;
    }
    if (discovery) {
      options.policy = $('policy').value;
      options.autoSurge = $('autoSurge').checked;
    }
    if (scenario === 'continuous') {
      options.target = Number($('target').value);
      options.ports = Number($('ports').value);
      options.hiveMode = $('hiveMode').value;
      options.environment = $('environment').value;
      options.altitude = options.environment === 'off' ? 'off' : $('altitude').value;
      options.coordination = supportsPeers(options.altitude) ? $('coordination').value : 'central';
      if (options.hiveMode !== 'single' && supportsPeers(options.altitude)) {
        options.dispatch = $('dispatch').value;
        options.chargingPolicy = $('chargingPolicy').value;
        options.emergency = options.chargingPolicy === 'mission' && $('emergency').checked;
        options.parallel = options.chargingPolicy === 'mission' && $('parallel').checked;
        options.dynamicCapacity = options.parallel && $('dynamicCapacity').checked;
        options.predictiveCharging = options.dynamicCapacity && $('predictiveCharging').checked;
        options.adaptiveFleet = options.predictiveCharging && options.dispatch==='adaptive' && $('adaptiveFleet').checked;
        options.multiObjective = options.adaptiveFleet && $('multiObjective').checked;
        options.chargeBalance = options.multiObjective && $('chargeBalance').checked;
        options.relocation = options.chargeBalance && $('relocation').checked;
        options.relocationEfficiency = options.relocation && $('relocationEfficiency').checked;
      }
      if (options.coordination === 'local') {
        options.peerRange = Number($('peerRange').value);
        options.channel = $('channel').value;
        if (options.channel !== 'instant') {
          options.delayMs = Number($('delayMs').value);
          options.loss = Number($('loss').value);
          options.seed = Number($('seed').value);
          options.radioPower = $('radioPower').checked;
          if (options.channel === 'adaptive') options.subswarm = $('subswarm').checked;
          if (options.subswarm && options.radioPower) options.elections = $('elections').checked;
        }
      }
      options.drill = $('drill').value;
    }
    return options;
  }

  function selectCount(n) {
    count = n;
    for (const button of $$('[data-count]')) {
      button.setAttribute('aria-pressed',String(Number(button.dataset.count) === count));
    }
  }

  function applyPlan(plan) {
    selectCount(plan.count);
    for (const button of $$('[data-response]')) {
      button.setAttribute('aria-pressed',String(button.dataset.response === plan.mode));
    }
    $('battery').value = plan.power;
    $('policy').value = plan.policy;
    $('target').value = plan.target;
    $('ports').value = plan.ports;
    $('hiveMode').value = plan.hiveMode;
    $('environment').value = plan.environment ?? 'off';
    $('altitude').value = plan.altitude ?? 'off';
    $('coordination').value = plan.coordination ?? 'central';
    $('peerRange').value = plan.peerRange ?? 120;
    $('channel').value = plan.channel ?? 'instant';
    $('delayMs').value = plan.delayMs ?? 300;
    $('loss').value = plan.loss ?? 20;
    $('seed').value = plan.seed ?? 42;
    $('radioPower').checked = plan.radioPower ?? (plan.channel === 'adaptive');
    $('subswarm').checked = Boolean(plan.subswarm);
    $('elections').checked = Boolean(plan.elections);
    $('dispatch').value = plan.dispatch ?? 'fixed';
    $('chargingPolicy').value = plan.chargingPolicy ?? 'full';
    $('emergency').checked = Boolean(plan.emergency);
    $('parallel').checked = Boolean(plan.parallel);
    $('dynamicCapacity').checked = Boolean(plan.dynamicCapacity);
    $('predictiveCharging').checked = Boolean(plan.predictiveCharging);
    $('adaptiveFleet').checked = Boolean(plan.adaptiveFleet);
    $('multiObjective').checked = Boolean(plan.multiObjective);
    $('chargeBalance').checked = Boolean(plan.chargeBalance);
    $('relocation').checked = Boolean(plan.relocation);
    $('relocationEfficiency').checked = Boolean(plan.relocationEfficiency);
    $('autoFail').checked = plan.autoFail;
    $('autoBlackout').checked = plan.autoOutage;
    $('autoSurge').checked = plan.autoSurge;
  }

  function changeDrill() {
    const drill = $('drill').value;
    if (drill === 'none') {
      if (previousPlan) applyPlan(previousPlan);
      previousPlan = null;
    } else {
      // Keep the original controls when switching directly between drills.
      previousPlan ??= settings();
      const economy = ['economy','leadership','election'].includes(drill);
      const local = economy || ['neighbors','silence','regroup'].includes(drill);
      applyPlan(['energy','parallel','dynamic','predictive','fleetplan','objective','chargebalance','relocation','relocationefficiency'].includes(drill) ? {
        count:drill==='relocationefficiency'?500:36, mode:'density', policy:'fairDance', power:'mixed',target:100,ports:drill==='relocationefficiency'?12:3,
        environment:'wind',altitude:'layers',coordination:'local',channel:'adaptive',
        radioPower:true,seed:drill==='relocationefficiency'?42:4,subswarm:true,elections:true,hiveMode:'smart',
        dispatch:'adaptive',chargingPolicy:'mission',emergency:true,parallel:drill!=='energy',
        dynamicCapacity:['dynamic','predictive','fleetplan','objective','chargebalance','relocation','relocationefficiency'].includes(drill),
        predictiveCharging:['predictive','fleetplan','objective','chargebalance','relocation','relocationefficiency'].includes(drill),adaptiveFleet:['fleetplan','objective','chargebalance','relocation','relocationefficiency'].includes(drill),multiObjective:['objective','chargebalance','relocation','relocationefficiency'].includes(drill),
        chargeBalance:['chargebalance','relocation','relocationefficiency'].includes(drill),relocation:['relocation','relocationefficiency'].includes(drill),
        relocationEfficiency:drill==='relocationefficiency',
        autoFail:false,autoOutage:true,autoSurge:true,
      } : local || ['hub','partition','weather','altitude'].includes(drill) ? {
        count:36, mode:'density', policy:'fairDance', power:'mixed', target:100, ports:12,
        environment:local || drill === 'weather' || drill === 'altitude' ? 'wind' : 'off',
        altitude:local || drill === 'altitude' ? 'layers' : 'off',
        coordination:local ? 'local' : 'central',
        channel:economy ? 'adaptive' : drill === 'regroup' ? 'relay' : 'instant',
        radioPower:economy, seed:economy || drill === 'regroup' ? 4 : 42,
        subswarm:drill === 'leadership' || drill === 'election', elections:drill === 'election',
        hiveMode:'smart', autoFail:drill === 'partition', autoOutage:true, autoSurge:true,
      } : { count:12, mode:'density', policy:'dance', power:'full', target:100, ports:12, hiveMode:'single',
        autoFail:drill === 'handover', autoOutage:false, autoSurge:false });
    }
    reset();
    text('announce',$('drill').selectedOptions[0].textContent + ' hazır. ' + $('drillHint').innerText);
  }

  function editPlan() {
    // Editing a preset creates a normal run without scheduled drill events.
    if (previousPlan) {
      previousPlan = null;
      $('drill').value = 'none';
      text('announce','Plan değişti. Arıza deneyinden çıkıldı.');
    }
    reset();
  }

  function syncControls() {
    const mode = s.stranded ? 'incomplete' : s.finished ? 'done' : playing ? 'running' : s.time ? 'paused' : 'ready';
    const status = { incomplete:'Eksik teslim', done:'Tamamlandı', running:s.charging || s.discovery ? 'Çalışıyor' : 'Uçuşta', paused:'Duraklatıldı', ready:'Hazır' };
    const action = { incomplete:'Tekrar', done:'Tekrar', running:'Duraklat', paused:'Devam', ready:'Başlat' };
    $('status').dataset.mode = mode;
    text('status',playing && fastForward ? 'Hızlandırıldı' : status[mode]);
    const waiting = Boolean(s.mesh?.awaiting && !s.finished);
    theatre.classList.toggle('awaiting',waiting);
    $('play').disabled = waiting;
    $('toEnd').disabled = s.finished || waiting;
    $('toEnd').setAttribute('aria-pressed',String(fastForward));
    $('toEnd').querySelector('span').textContent = fastForward ? 'Hıza dön' : 'Sonuca git';
    $('toEnd').title = fastForward ? 'Seçtiğin oynatma hızına dön' : 'En yüksek hızda bitir. Duraklat ile istediğin an durdurabilirsin.';
    for (const button of $$('[data-speed]')) {
      button.setAttribute('aria-pressed',String(!fastForward && Number(button.dataset.speed) === speed));
    }
    $('play').querySelector('use').setAttribute('href',playing ? '#i-pause' : '#i-play');
    $('play').querySelector('span').textContent = action[mode];
  }

  function survey() {
    let flying = 0, dropping = 0, density = 0, held = 0;
    for (const d of s.drones) {
      if (d.staged) continue;
      if (d.state === 'flight' || d.state === 'returning' || d.state === 'scouting') flying++;
      else if (d.state === 'drop') dropping++;
      else continue;
      density += d.density;
      if (d.held) held++;
    }
    return { flying, dropping, held, mean: flying + dropping ? 100 * density / (flying + dropping) : null };
  }

  function taskState(t) {
    if (t.status === 'loading') return 'Yükleniyor';
    if (t.status === 'waiting') return s.finished ? 'Sahipsiz' : 'Atama bekliyor';
    if (t.status === 'open' && s.net && !s.finished) return 'Teklif bekliyor';
    if (t.status === 'flight') return t.pickup ? 'Almaya gidiyor' : 'Yolda';
    return { queued:'Sırada', drop:'İnişte', delivered:'Teslim edildi', open:'Sahipsiz' }[t.status];
  }

  function strandedTitle(reason) {
    if (reason === 'noRoute') return 'Uygun uçuş rotası yok';
    if (reason === 'noHub') return 'Güvenli dönüş rotası yok';
    if (reason === 'hubOffline') return 'Açık kovanlarda taşıyıcı yok';
    if (reason === 'unreported') return 'Keşif raporu eksik';
    if (reason === 'capacity') return 'Taşıyıcı kalmadı';
    if (reason === 'timeout') return 'Süre doldu';
    if (reason === 'energy') return 'Yeterli pil kalmadı';
    if (reason === 'offline') return 'Bağlı aday kalmadı';
    return 'Sağlıklı robot kalmadı';
  }

  const airErrors = {
    occupied:'Uçuş için gereken alan dolu.',
    capacity:'Açık kovanlarda yeterli park yeri yok.',
    traffic:'Yeni rotaların uçuş saatleri çakışıyor.',
    energy:'Yeni rota için yeterli pil yok.',
  };
  const windSpeed = ({x,y}) => decimal(Math.hypot(x,y));
  const windAngle = ({x,y}) => Math.atan2(y,x) * 180 / Math.PI;
  function windDirection(wind) {
    const directions = ['Doğuya','Güneydoğuya','Güneye','Güneybatıya','Batıya','Kuzeybatıya','Kuzeye','Kuzeydoğuya'];
    return directions[(Math.round(windAngle(wind)/45) + 8) % 8];
  }
  const windInfo = wind => wind.x || wind.y ? windDirection(wind) + ' ' + windSpeed(wind) + ' br/sn' : 'Rüzgâr yok';

  const changeReasons = { failed:'Arıza', muted:'Radyo kapalı', split:'Kovan ayrılığı', quorum:'Çoğunluk kaybı',
    range:'Menzil değişti', route:'Rota değişti' };
  const leaderPath = e => unit(e.from) + ' → ' + unit(e.robotId);
  const electionLabels = {
    electionStarted:'Seçim başladı', electionWon:'Lider onaylandı',
    electionTimeout:'Seçim süresi doldu', electionAborted:'Seçim iptal edildi',
  };
  const dispatchReasons = { capacity:'Mevcut kapasite', balanced:'Yük dengeleme', local:'Kovanlar ayrı' };
  const electionWait = e => Number.isFinite(e.wait) ? ' · ' + decimal(e.wait) + ' sn bekleme' : '';
  const teamRole = team => team.confirmed === false ? 'Aday ' : 'Lider ';

  function eventText(e, detailed = false) {
    const hub = 'K' + e.hubId;
    const route = 'K' + e.previousHubId + ' → ' + hub;
    if (electionLabels[e.type]) return [electionLabels[e.type] + ' · ' + unit(e.robotId),
      'Grup ' + e.groupId + ' · ' + e.round + '. tur · ' + e.amount + ' oy, ' + e.needed + ' gerekli' +
      (e.type === 'electionStarted' ? '' : electionWait(e)) +
      (e.reason === 'failed' && e.from ? ' · Arıza ' + unit(e.from) : '')];
    switch (e.type) {
      case 'chargeBooked': return [unit(e.robotId) + ' için şarj ayrıldı',
        hub + ' · Yuva ' + e.port + ' · Tahmini ' + decimal(e.start) + '–' + decimal(e.end) +
        ' sn · Hedef ' + pct(e.goal)];
      case 'chargeCancelled': return [unit(e.robotId) + ' şarj rezervasyonu iptal edildi',hub + ' · Yuva ' + e.port];
      case 'cohortComplete': return [hub + ' · ' + e.wave + '. dalga kapandı',
        e.amount + ' taşıyıcı ayrılmıştı · ' + e.returned + ' dönüş tamamlandı'];
      case 'capacityShare': return ['Dinamik kapasite · ' + hub + ' · ' + e.wave + '. dalga',
        'Taban pay ' + e.base + ' · Ayrılan ' + e.amount + ' · Pay üstü ' + e.borrowed];
      case 'workloadMove': return [unit(e.robotId) + ' dönüş planında farklı kovana yönlendirildi',
        route + (e.adaptive ? ' · Uyarlı plan' : ' · Normal plan')];
      case 'fleetCapacity': return ['Öngörülü filo kapasitesi · ' + (e.borrowFrom!=null ? 'K'+e.borrowFrom+' → ' : '') + hub + ' · ' + e.wave + '. dalga',
        'Önceki sınır ' + e.base + ' · Yeni sınır ' + e.limit + ' · Ayrılan ' + e.amount +
        ' · Tahmini hazır olma ufku ' + chargeTime(e.beforeReady) + ' → ' + chargeTime(e.afterReady) +
        ' · Fark ' + chargeTime(e.forecastSaved)];
      case 'fleetDispatch': return ['Öngörülü filo görevi · ' + (e.hubId == null ? 'Kovanlar' : hub) + ' · ' + e.wave + '. dalga',
        e.amount + ' taşıyıcı · Tahmini en geç hazır olma ' + chargeTime(e.beforeReady) + ' → ' +
        chargeTime(e.afterReady) + ' · Tahmini pil ' + decimal(e.beforeEnergy) + ' → ' + decimal(e.afterEnergy) + ' puan'];
      case 'balanceDispatch': return ['Şarj yükü · Görev planı' + (e.hubId!=null ? ' · '+hub : '') +
          (e.wave!=null ? ' · '+e.wave+'. dalga' : ''),
        (e.amount!=null ? e.amount+' taşıyıcı · ' : '') +
        'Tahmini hazır olma ' + chargeTime(e.beforeReady) + ' → ' + chargeTime(e.afterReady) +
        ' · Tahmini yük / nokta ' + chargeTime(e.beforeLoad) + ' → ' + chargeTime(e.afterLoad) +
        ' · Tahmini pil ' + objectiveNumber(e.beforeEnergy) + ' → ' + objectiveNumber(e.afterEnergy) + ' puan'];
      case 'balanceReturn': return ['Şarj yükü · Dönüş planı' + (e.hubId!=null ? ' · '+hub : ''),
        (e.amount!=null ? e.amount+' taşıyıcı · ' : '') + 'Tahmini kovan ufku farkı ' + chargeTime(e.loadBefore) +
        ' → ' + chargeTime(e.loadAfter) + ' · Bitiş farkı ' + chargeTime(e.tailSaved) +
        ' · Pil farkı ' + objectiveNumber(e.energySaved) + ' puan'];
      case 'relocateStart': return ['Yer değiştirme · '+unit(e.robotId)+' · Kalkış',
        relocationRoute(e)+' · Tahmini süre '+chargeTime(e.seconds)+' · Tahmini pil '+objectiveNumber(e.energy)+
        ' puan · Tahmini hazırlık farkı '+chargeTime(e.readySaved)];
      case 'relocateArrive': return ['Yer değiştirme · '+unit(e.robotId)+' · Varış',
        relocationRoute(e)+' · '+chargeTime(e.seconds)+' · Gerçek pil maliyeti '+objectiveNumber(e.energy)+' puan'];
      case 'relocateFailed': return ['Yer değiştirme · '+unit(e.robotId)+' · Tamamlanamadı',
        relocationRoute(e)+' · '+chargeTime(e.seconds)+' · Gerçek pil maliyeti '+objectiveNumber(e.energy)+' puan'];
      case 'objectiveDispatch': return ['Çok hedefli görev · ' + (e.hubId == null ? 'Kovanlar' : hub) + ' · ' + e.wave + '. dalga',
        e.amount + ' taşıyıcı' + (e.strategy==='exchange' ? ' · Aday değişimi' : e.strategy==='standby' ? ' · Yedek taşıyıcı' : '') +
        ' · Tahmini hazır olma ' + chargeTime(e.beforeReady) + ' → ' + chargeTime(e.afterReady) +
        ' · Tahmini pil ' + objectiveNumber(e.beforeEnergy) + ' → ' + objectiveNumber(e.afterEnergy) + ' puan' +
        ' · Gecikme senaryosu ' + chargeTime(e.beforeRobust) + ' → ' + chargeTime(e.afterRobust)];
      case 'objectiveReturn': return ['Çok hedefli dönüş · ' + (e.hubId == null ? 'Kovanlar' : hub),
        (e.amount!=null ? e.amount + ' taşıyıcı · ' : '') + 'Tahmini bitiş farkı ' + chargeTime(e.tailSaved) + ' · Pil farkı ' + objectiveNumber(e.energySaved) +
        ' puan · Hazır olma farkı ' + objectiveNumber(e.readySaved) + ' robot·sn' +
        ' · Son varış farkı ' + chargeTime(e.arrivalSaved)];
      case 'objectiveQueue': return ['Çok hedefli şarj sırası · ' + hub,
        unit(e.previousRobotId) + ' yerine ' + unit(e.robotId) + ' · Tahmini bitiş farkı ' + chargeTime(e.forecastSaved) +
        ' · Hazır olma farkı ' + objectiveNumber(e.readySaved) + ' robot·sn · Gecikme senaryosu farkı ' + chargeTime(e.robustSaved)];
      case 'predictiveDispatch': return ['Öngörülü görev planı · ' + (e.hubId == null ? 'Kovanlar' : hub) + ' · ' + e.wave + '. dalga',
        e.amount + ' taşıyıcı · Tahmini en geç hazır olma ' + chargeTime(e.beforeReady) + ' → ' +
        chargeTime(e.afterReady) + ' · Tahmini pil ' + decimal(e.beforeEnergy) + ' → ' + decimal(e.afterEnergy) + ' puan'];
      case 'predictiveReturn': return ['Öngörülü dönüş planı · ' + (e.hubId == null ? 'Kovanlar' : hub),
        e.amount + ' taşıyıcı · Tahmini bitiş ufku farkı ' + chargeTime(e.tailSaved) +
        ' · Pil farkı ' + decimal(e.energySaved) + ' puan · Hazır olma farkı ' + decimal(e.readySaved) + ' robot·sn'];
      case 'earlyReturn': return ['Erken dönüş · ' + hub + ' · ' + e.wave + '. dalga',
        e.amount + ' taşıyıcı, tüm dalgayı beklemeden teslim sonrası dönüşe başladı'];
      case 'chargeQueueOptimized': return ['Öngörülü şarj sırası · ' + hub,
        unit(e.previousRobotId) + ' yerine ' + unit(e.robotId) + ' · Tahmini bitiş kazancı ' + chargeTime(e.forecastSaved)];
      case 'priorityWave': return ['Sağlık önceliği · ' + e.wave + '. dalga',
        e.amount + '/' + e.total + ' sağlık · ' + e.protected + ' korunan su/gıda seçimi'];
      case 'dispatchShare': return ['Kalkış paylaşımı · ' + route,e.wave + '. dalga · ' +
        unit(e.from) + ' → ' + unit(e.robotId) + ' · Görev ' + e.taskId + ' · Hedef ' + e.target];
      case 'groupFormed': return ['Alt sürü ' + e.groupId + ' kuruldu',
        (s.election ? 'Aday ' : 'Lider ') + unit(e.robotId) + ' · ' + e.amount + ' robot · Hedef ' + e.target];
      case 'groupLeader': return ['Alt sürü ' + e.groupId + ' · ' + leaderPath(e),
        (changeReasons[e.reason] ?? 'Lider değişti') + ' · ' + e.amount + ' robot · Hedef ' + e.target + electionWait(e)];
      case 'groupClosed': return ['Alt sürü ' + e.groupId + ' dağıldı',
        (e.confirmed === false ? 'Aday ' : 'Önceki lider ') + unit(e.robotId) + ' · Hedef ' + e.target +
        (changeReasons[e.reason] ? ' · ' + changeReasons[e.reason] : '')];
      case 'groupGuide': return [unit(e.robotId) + ' liderin irtifasını seçti',
        'Alt sürü ' + e.groupId + ' · Lider ' + unit(e.from) + ' · Hedef ' + e.target];
      case 'peerPaused': return ['Komşu paylaşımı durdu','Mevcut uçuşlar ve kovan radyosu etkilenmedi'];
      case 'peerResumed': return ['Komşu paylaşımı açıldı','Yeni uçuşlar komşu mesajlarını kullanabilir'];
      case 'peerRound': return [e.amount + ' uçuş planlandı · ' + e.messages + ' komşu mesajı',
        e.coordinated + ' komşuyla · ' + e.solo + ' tek başına · ' + e.fallbacks + ' merkezde' +
          (detailed ? ' · ' + e.aligned + ' irtifa uyumu · ' + e.switches + ' irtifa değişimi' : '')];
      case 'peerChoice': return [unit(e.robotId) + ' komşu önerisini izledi',
        e.oldLevel + ' → ' + e.level + ' br · ' + e.amount + ' plan mesajı'];
      case 'peerFallback': return [unit(e.robotId) + ' için merkez planı yeniledi',
        unit(e.from) + ' ile çakışma öngörüldü · Seyir ' + e.level + ' br'];
      case 'peerSwitch': return [unit(e.robotId) + ' aracısını değiştirdi',
        unit(e.from) + ' → ' + unit(e.via) + ' · ' + e.degree + ' komşu · ' +
        (e.reach ? e.reach + ' ek robot menzilde' : 'Yedek yol')];
      case 'peerRelay': return [unit(e.robotId) + ' aktarımla ' + e.amount + ' plan mesajı aldı',
        unit(e.from) + ' → ' + unit(e.via) + ' → ' + unit(e.robotId) +
        (e.direct ? ' · ' + e.direct + ' doğrudan mesaj' : ' · Doğrudan mesaj yok') +
        (e.isolated ? ' · Kovanlar ayrı' : '')];
      case 'zoneClosed':
      case 'zoneOpened': return [e.type === 'zoneClosed' ? 'R1 uçuşa kapatıldı' : 'R1 uçuşa açıldı',
        e.amount ? e.amount + ' rota yeniden planlandı' : 'Mevcut rotalar korundu'];
      case 'zoneRejected': return ['R1 değişikliği uygulanamadı',airErrors[e.reason]];
      case 'hubRejected': return [hub + ' kapatılamadı',airErrors[e.reason]];
      case 'rerouted': return [unit(e.robotId) + ' rotasını değiştirdi','Kalan yol ' + decimal(e.amount) + ' br'];
      case 'overflight': return [unit(e.robotId) + ' bina üzerinden geçti',
        e.buildingId + ' · İrtifa ' + e.level + ' br · Çatıdan yükseklik ' + (e.level-e.height) + ' br'];
      case 'wind': return ['Rüzgâr değişti',windInfo(e)];
      case 'split': return ['Kovanlar arası bağlantı kesildi',e.amount + ' ortak görev · Kovanlar yerel çalışıyor'];
      case 'merged': return ['Kovan kayıtları eşitlendi',e.amount + ' görev güncellendi · Bağlantı kuruldu'];
      case 'localWave': return [hub + ' yerel görevleri dağıttı',e.amount + ' kapsül · Kesinti ' + e.epoch];
      case 'localReport': return [hub + ' yerel rapor aldı',e.target + ' bölgesi · ' + e.amount + ' yeni görev'];
      case 'syncWait': return ['Kovan bağlantısı bekleniyor',e.amount + ' görev eşitlenmeyi bekliyor'];
      case 'hubDown': return [hub + ' kapandı',e.amount + ' yükleme kesildi'];
      case 'hubUp': return [hub + ' açıldı',e.amount + ' robot hizmete döndü'];
      case 'reassigned': return [e.target + '·' + e.taskId + ' yeniden atandı',route + ' · ' + unit(e.robotId)];
      case 'diverted': return [unit(e.robotId) + ' dönüş rotasını değiştirdi',route + ' · Kovan arızası'];
      case 'returnPlan': return [unit(e.robotId) + ' için dönüş planlandı',route];
    }
    const [title, detail] = missionEvent(e,detailed);
    return [title,s.hubs && e.hubId ? [hub,detail].filter(Boolean).join(' · ') : detail];
  }

  function missionEvent(e, detailed) {
    const robot = unit(e.robotId);
    const task = e.taskId == null ? '' : e.target + '·' + e.taskId;
    const power = Number.isFinite(e.battery) ? 'Pil ' + pct(e.battery) : '';
    switch (e.type) {
      case 'detected': return [robot + (e.repeated ? ' yeniden taradı' : ' ihtiyaç tespit etti'),
        [e.target + ' bölgesi',e.amount && e.amount + ' yeni kapsül',
          e.repeated && e.repeated + ' tekrar gözlem','Öncelik ' + e.priority].filter(Boolean).join(' · ')];
      case 'reported': return [e.target + ' raporu kovana ulaştı',
        robot + ' · ' + e.amount + ' kapsül · Ort. ' + decimal(e.wait) + ' sn' +
        (detailed ? ' · En eski ' + decimal(e.oldestWait) + ' sn · En yeni ' + decimal(e.latestWait) +
          ' sn · ' + Math.round(e.bearing) + '° · ' + Math.round(e.distance) +
          ' br · Sinyal ' + decimal(e.signal) : '')];
      case 'wave': return [e.wave + '. dalga yola çıktı',
        e.amount + ' taşıyıcı · A ' + e.allocations.A + ' · B ' + e.allocations.B + ' · C ' + e.allocations.C];
      case 'loading': return [e.wave + '. dalga hazırlanıyor', e.amount + ' kapsül yükleniyor' +
        (s.energy ? ' · Pil kontrolü' : ' · 2 sn')];
      case 'sortie': return [robot + (e.recovery ? ' kurtarma uçuşunda' : e.reload ? ' yeni yükle kalktı' : ' kalktı'),
        [task, Number.isFinite(e.departureCharge) && 'Kalkış pili ' + pct(e.departureCharge),
        e.partial && 'Kısmi şarjla'].filter(Boolean).join(' · ')];
      case 'home': return [robot + ' kovana ulaştı', power];
      case 'delivered': return [robot + ' teslim etti', task];
      case 'replacement': return [robot + (e.temporary ? ' geçici keşifte' : ' keşfi devraldı'),
        unit(e.from) + ' yerine · ' + e.target + ' bölgesi'];
      case 'resumed': return [robot + ' yeniden taşıyıcı',
        e.target + ' bölgesi · ' + (e.reason === 'timeout' ? 'Tarama süresi doldu' : 'Tarama tamamlandı')];
      case 'skippedFailure': return ['Otomatik arıza atlandı', ['leadership','election'].includes(s.drill) ?
        'O anda uygun lider yoktu' : 'O anda uçuşta taşıyıcı yoktu'];
      case 'surge': return [e.target + ' bölgesinde ihtiyaç arttı',
        e.amount + ' ek kapsül · ' + (e.reason === 'manual' ? 'Elle eklendi' :
          e.reason === 'drill' ? 'Arıza deneyi' : 'Otomatik artış')];
      case 'drain': return [robot + ' pil kaybı', pct(e.before) + ' → ' + pct(e.battery)];
      case 'recall': {
        const reason = e.reason === 'reserve' ? 'Pil yetersiz' :
          e.forTaskId ? taskLabel(s.tasks[e.forTaskId-1]) + ' için pil yetersiz' : '';
        return [robot + (e.reason === 'manual' ? ' kovana çağrıldı' : ' dönüşe hazırlanıyor'),
          [reason,task && task + ' bırakıldı',power].filter(Boolean).join(' · ')];
      }
      case 'returning': return [robot + ' kovana dönüyor', 'Kalkış pili ' + pct(e.battery)];
      case 'waiting': return [robot + ' şarj sırasına girdi', power];
      case 'charging': return [robot + ' şarja başladı', 'Başlangıç ' + pct(e.battery) + ' · ' +
        (s.operation ? decimal(e.wait) + ' sn bekleme' : 'Saniyede +' + s.charging.rate + ' puan') +
        (Number.isFinite(e.goal) ? ' · Hedef ' + pct(e.goal) + ' · Yuva ' + e.port : '')];
      case 'chargeResumed': return [robot + ' şarja devam etti', power];
      case 'charged': return [robot + (e.partial ? ' kısmi şarjı tamamladı' : ' şarj oldu'),
        power + ' · ' + (e.partial ? 'Hedef ' + pct(e.goal) : 'Göreve hazır')];
      case 'rejoined': return [robot + ' yeniden uçuşta', task + ' · Kalkış pili ' + pct(e.battery)];
      case 'outage': return ['Radyo ağı kesildi', 'Onaylı uçuşlar sürüyor'];
      case 'restored': return ['Radyo ağı geri geldi', 'Bağlantılar güncellendi'];
      case 'muted': return [robot + ' radyosu kapalı', s.discovery ? 'Veri gönderemez' : 'Teklif gönderemez'];
      case 'unmuted': return [robot + ' radyosu açık', 'Ağ erişimi etkinleştirildi'];
      case 'pending': return [task + ' teklif bekliyor', 'Önceki taşıyıcı ' + robot];
      case 'failed': return [robot + ' devre dışı', [task,e.reason === 'battery' && 'Pil rezervi sınırında'].filter(Boolean).join(' · ')];
      case 'handover': return [e.from === e.robotId ? robot + ' görevini geri aldı' : unit(e.from) + ' → ' + robot,
        detailed && s.net ? task : task + ' · ' + e.bids + ' teklif' +
          (s.operation ? ' · ' + decimal(e.wait) + ' sn' : '')];
      case 'pickup': return [robot + ' kapsülü aldı', task];
      case 'recovered': return s.operation ? [robot + ' kapsülü kurtardı', task] :
        [robot + ' teslim etti', task + ' · Kurtarıldı'];
      case 'stranded': return [strandedTitle(e.reason), task];
    }
  }

  const pct = value => '%' + Math.round(value);
  function radioState(d) {
    if (d.state === 'failed') return 'Devre dışı';
    if (d.muted) return 'Radyo kapalı';
    if (s.net.blackout) return 'Ağ kesildi';
    if (d.hops == null) return 'Bağlantı yok';
    return d.hops === 1 ? 'Doğrudan' : d.hops + ' atlama';
  }

  function energyMean() {
    const active = count - s.stats.failed;
    return active ? s.drones.reduce((sum,d) => sum + (d.state === 'failed' ? 0 : d.battery), 0) / active : null;
  }

  function refreshNetwork(selected) {
    const net = s.net;
    const mean = energyMean();
    text('connected', net.connected + '/' + (count - s.stats.failed));
    const radiosOff = !net.connected && count > s.stats.failed &&
      s.drones.every(d => d.state === 'failed' || d.muted);
    text('linkStatus', net.blackout ? 'Kesinti' : radiosOff ? 'Kapalı' : !net.connected ? 'Bağlantı yok' : s.mesh?.split ? 'Radyo' : 'Bağlı');
    text('avgBattery', mean == null ? '—' : pct(mean));
    const pending = net.pending + (s.discovery ? waitingTasks() : 0);
    text('pending', pending);
    text('pendingLabel', s.stranded ? 'Sahipsiz' : s.discovery ? 'Atama bekleyen' : 'Teklif bekleyen');
    $('networkBar').classList.toggle('offline', net.blackout || !net.connected);
    $('networkBar').classList.toggle('low', mean != null && mean < 20);
    $('pending').classList.toggle('busy', pending > 0);
    const muted = Boolean(selected?.muted);
    $('mute').disabled = !selected;
    $('mute').classList.toggle('muted', muted);
    text('muteAction', muted ? 'Radyoyu aç' : 'Radyoyu kapat');
    return radiosOff;
  }

  function refreshDiscovery() {
    const { scoutCount, pending, reported, wave } = s.discovery;
    text('scoutCount',scoutCount);
    text('carrierCount',count - s.stats.failed - scoutCount);
    text('reported',reported + '/' + s.zones.length);
    text('pendingReports',pending);
    $('pendingReports').classList.toggle('busy',pending > 0);
    text('wave',wave);
    $('wave').parentElement.title=s.parallel ? 'Kovanların hazırladığı taşıyıcı dalgalarının sayısı' : 'Kovandan çıkan taşıyıcı grubu sayısı';
    for (const button of $$('[data-need]')) button.disabled = !s.canAddNeed(button.dataset.need,2);
    text('needHint',s.finished ? 'Yeni deneme için Tekrar düğmesine bas.' :
      !s.canAddNeed('A',2) ? 'Bu koşuda ek ihtiyaç sınırına ulaşıldı.' :
      s.operation ? '+2 ile bölge ihtiyacı ve hedef birlikte artar.' : '+2 ile o bölgeye iki kapsüllük ihtiyaç ekle.');
  }

  const endTimeLabel = () => s.energy ? 'Göreve hazır bitiş' : s.hubs ? 'Operasyon sonu' : 'Kovan hazır';
  const chargeTime = n => Number.isFinite(n) ? decimal(n) + ' sn' : '—';
  const objectiveNumber = n => Number.isFinite(n) ? decimal(n) : '—';
  function balanceLiveHint() {
    if (s.mesh?.split || s.net?.blackout) return ' · Tahmin askıda';
    const byHive=s.energy?.balance?.byHive ?? [];
    const hottest=byHive.reduce((best,h)=>s.hubs?.find(x=>x.id===h.id)?.online &&
      Number.isFinite(h.ready) && h.ready>0 && (!best || h.ready>best.ready) ? h : best,null);
    return hottest ? ' · K'+hottest.id+' tahmini hazır olma '+chargeTime(hottest.ready) : '';
  }
  const relocationRoute = r => (r.sourceHubId!=null ? 'K'+r.sourceHubId : '—')+' → '+(r.destHubId!=null ? 'K'+r.destHubId : '—');
  const transferState = d => d.relocating ? 'Kapsülsüz yer değiştirme · '+relocationRoute(d.relocating) : '';
  function bookingText(r) {
    return 'K' + r.hubId + ' · Yuva ' + r.port + ' · ' +
      decimal(r.start) + '–' + decimal(r.end) + ' sn (tahmini) · Hedef ' + pct(r.goal);
  }
  function chargeHint(d) {
    if (!s.energy || !d || d.role !== 'carrier') return '';
    const r = s.energy.reservations.get(d.id);
    const goal = Number.isFinite(d.chargeGoal) ? ' · Hedef pil ' + pct(d.chargeGoal) : '';
    if (r) return ' · Rezervasyon ' + bookingText(r);
    if (d.state === 'charging') return goal + ' · Yuva ' + (d.chargePort ?? '—');
    if (d.preflight || d.scoutTopup || d.rescueTopup) return goal + ' · Ek dolum';
    return goal;
  }
  const mergeTime = () => s.drill === 'partition' ? 150 : ['regroup','economy','leadership','election'].includes(s.drill) ? 60 : 0;
  const meshActive = () => s.mesh && (s.mesh.epoch > 0 || mergeTime() > 0);
  const scheduledMerge = () => s.time < mergeTime();

  // The cohort's origin remains its label even if a closed hive causes
  // its returning members to divert to other facilities.
  function parallelSnapshot() {
    const p=s.operation.parallel, rows=s.hubs.map(h=>{
      const c=[...p.cohorts.values()].find(c=>c.hubId===h.id);
      const members=c ? c.members.map(id=>s.drones[id-1]).filter(d=>d?.cohort===c.id) : [];
      const ready=s.drones.filter(d=>d.hubId===h.id && d.role==='carrier' && d.state==='done' &&
        !d.target && !d.queue.length && d.hops!=null).length;
      let phase=c?.phase ?? (h.online ? (ready ? 'ready' : h.queue.length||h.docks.length ? 'charging' : 'idle') : 'closed');
      if (phase==='loading' && members.some(d=>d.preflight)) phase='topup';
      const label={ready:'Hazır',idle:'Bekliyor',closed:'Kapalı',charging:'Şarjda',loading:'Yüklemede',
        topup:'Ek şarj',flight:'Teslimatta',returning:'Dönüşte'}[phase] ?? 'Bekliyor';
      return {h,c,members,ready,phase,label};
    });
    return {rows,reserved:rows.reduce((n,r)=>n+r.members.length,0)};
  }

  function refreshParallel() {
    const p=s.operation.parallel;
    if (!p) return;
    const {rows,reserved}=parallelSnapshot();
    text('parallelNow',p.cohorts.size + '/3 açık dalga');
    text('parallelCapacity','Ayrılan ' + reserved + '/' + s.discovery.waveSize);
    if (s.dynamicCapacity) {
      const a=s.discovery.dynamicCapacity, w=p.workload;
      text('dynamicLive', 'Pay üstü ayrılan ' + packetCount(a?.borrowed ?? 0) +
        ' · Uyarlı dönüş ' + packetCount(w?.adaptiveMoves ?? 0));
    }
    for (const {h,c,members,ready,phase,label} of rows) {
      $('parallelK'+h.id).dataset.phase=phase;
      text('parallelState'+h.id,label);
      text('parallelDetail'+h.id,c ? 'D' + c.id + ' · ' + members.length + ' robot' +
        (!h.online ? ' · Kapalı' : '') : !h.online ? h.parked.length + ' yerde' :
        (ready ? ready+' hazır' : h.docks.length+' şarjda'));
    }
  }

  function cohortHint(d) {
    if (!d || d.cohort==null || !s.operation?.parallel) return '';
    const c=s.operation.parallel.cohorts.get(d.cohort);
    return c ? ' · K' + c.hubId + ' dalga ' + c.id : '';
  }

  function operationState() {
    let returning = 0, loading = 0;
    for (const d of s.drones) {
      if (d.state === 'returning' && !d.staged) returning++;
      if (d.state === 'loading') loading++;
    }
    return { returning, loading };
  }

  function pendingAge() {
    let oldest = null;
    for (const request of s.net.requests.values()) {
      if (oldest === null || request.time < oldest) oldest = request.time;
    }
    return oldest === null ? null : s.time-oldest;
  }

  function watchStatus() {
    const { pending, reservations } = s.net;
    if (s.stranded) return [strandedTitle(s.endReason), 'Ayrıntılar için Görevler ekranını aç.'];
    if (['parallel','dynamic','predictive','fleetplan','objective','chargebalance','relocation','relocationefficiency'].includes(s.drill) && !s.mesh?.split && !s.net.blackout && !s.hubs.some(h=>!h.online) && !pending) {
      const p=s.operation.parallel;
      if (s.finished) return ['Göreve hazır · ' + chargeTime(s.time),s.predictiveCharging && s.operation.lastDelivery != null ?
        'Son teslimden hazır bitişe ' + chargeTime(s.time-s.operation.lastDelivery) :
        p.completed + ' dalga kapandı · ' + chargeTime(p.overlapSeconds) + ' örtüşen dalga süresi'];
      if (s.relocation) {
        const r=s.operation.relocation;
        return [s.time ? p.cohorts.size + '/3 açık kovan dalgası' :
            s.relocationEfficiency ? 'Enerji duyarlı yer değiştirme deneyi' : 'Kovanlar arası yer değiştirme deneyi',
          s.time ? packetCount(r?.arrived ?? 0)+' varış · '+packetCount(r?.active ?? 0)+' kapsülsüz uçuş'+
            (s.relocationEfficiency ? ' · Enerji duyarlı seçim':'') :
            s.relocationEfficiency ? 'Teslimat ve normal dönüşler tamamlanınca ek uçuşun tahmini faydası ve pil maliyeti karşılaştırılır.' :
            'Tüm teslimatlardan sonra uygun boş taşıyıcılar için güvenli yer değiştirme değerlendirilir.'];
      }
      if (s.chargeBalance) {
        const d=s.operation.dispatch?.balance,r=s.operation.balanceReturn;
        return [s.time ? p.cohorts.size + '/3 açık kovan dalgası' : 'Dinamik şarj yükü deneyi',
          s.time ? 'Seçilen görev ' + packetCount(d?.accepted ?? 0) + ' · Dönüş ' +
            packetCount(r?.accepted ?? 0) + balanceLiveHint() :
            'Kovanların şarj yükü ve beklenen dönüşleri karşılaştırılır. Şarj noktası sayısı korunur.'];
      }
      if (s.multiObjective) {
        const d=s.operation.dispatch?.multi,r=s.operation.multiReturn,q=s.energy?.multiQueue;
        return [s.time ? p.cohorts.size + '/3 açık kovan dalgası' : 'Çok hedefli optimizasyon deneyi',
          s.time ? 'Seçilen görev ' + packetCount(d?.accepted ?? 0) + ' · Dönüş ' +
            packetCount(r?.accepted ?? 0) + ' · Şarj ' + packetCount(q?.accepted ?? 0) :
            'Son görevlerde hazır olma, pil maliyeti ve gecikme dayanıklılığı için alternatifler karşılaştırılır.'];
      }
      if (s.adaptiveFleet) {
        const a=s.discovery.fleet, d=s.operation.dispatch?.fleet;
        return [s.time ? p.cohorts.size + '/3 açık kovan dalgası' : 'Öngörülü filo planı deneyi',
          s.time ? 'Seçilen kapasite ' + packetCount(a?.accepted ?? 0) + ' · Seçilen görev ' +
            packetCount(d?.accepted ?? 0) : 'Kalkış öncesi tahmini şarj yükü karşılaştırılır.'];
      }
      if (s.predictiveCharging) {
        const e=s.energy.predictive, d=s.operation.dispatch?.predictive;
        return [s.time ? p.cohorts.size + '/3 açık kovan dalgası' : 'Öngörülü şarj deneyi',
          s.time ? 'Seçilen dönüş ' + packetCount(e?.accepted ?? 0) + ' · Seçilen görev ' +
            packetCount(d?.accepted ?? 0) + ' · Şarj sırası değişimi ' + packetCount(e?.queueReorders ?? 0) :
            'Tahmini hazır olma zamanı ve pil maliyeti karşılaştırılır.'];
      }
      if (s.dynamicCapacity) {
        const a=s.discovery.dynamicCapacity;
        return [s.time ? p.cohorts.size + '/3 açık kovan dalgası' : 'Dinamik kapasite deneyi',
          s.time ? 'Pay üstü ayrılan ' + packetCount(a?.borrowed ?? 0) +
            ' · Uyarlı dönüş ' + packetCount(p.workload?.adaptiveMoves ?? 0) :
            '3 kovan · Ortak taşıyıcı sınırı ' + s.discovery.waveSize];
      }
      return [s.time ? p.cohorts.size + '/3 açık kovan dalgası' : 'Eş zamanlı kovan deneyi',
        s.time ? 'Kovanların anlık görev aşamaları haritanın altında.' : '3 kovan · Ortak uçuş kapasitesi ' +
        s.discovery.waveSize + ' taşıyıcı'];
    }
    if (s.drill === 'energy' && !s.mesh?.split && !s.hubs.some(h=>!h.online) && !pending) {
      if (s.finished) return ['Göreve hazır · ' + chargeTime(s.time),
        'Tahmini tam dolum ' + chargeTime(s.energy.fullAt) + ' · ' + s.energy.early + ' kısmi kalkış'];
      if (!s.time) return ['Göreve göre şarj deneyi','3 şarj noktası · Sağlık yardımı öncelikli.'];
      return [s.energy.reservations.size + ' şarj rezervasyonu',s.energy.partial +
        ' kısmi dolum · ' + s.energy.early + ' %100 altı kalkış'];
    }
    if (s.groups && !s.mesh?.awaiting) {
      if (s.finished) return ['Operasyon tamamlandı',s.groups.changes + ' lider değişimi · ' +
        s.groups.failovers + ' arızada devir'];
      const failure = watch.leaderFailure;
      if (failure && s.time-failure.time < 10) {
        if (failure.type === 'electionStarted') {
          const team = s.groups.teamOf(failure.robotId);
          if (team?.id === failure.groupId && team.confirmed === false) {
            return ['Lider arızası · ' + unit(failure.from),'Grup ' + team.id + ' · Aday ' + unit(team.leader) +
              (team.electionState === 'timeout' ? ' yeniden deneyecek.' : ' oy bekliyor.')];
          }
        } else {
          if (failure.type === 'groupClosed') return ['Lider arızası · ' + unit(failure.robotId),
            'Grup ' + failure.groupId + ' dağıldı. Yeni lider seçilemedi.'];
          return ['Liderlik devredildi · ' + leaderPath(failure),
            'Alt sürü ' + failure.groupId + ' · ' + decimal(failure.time) + ' sn' + electionWait(failure) +
            (!s.election && s.mesh?.split && scheduledMerge() ? ' · Eşitleme 60. sn’de.' : '')];
        }
      }
      if (s.drill === 'election' && s.time < 24) {
        return ['24. sn’de lider arızası','Turuncu çember aday, turkuaz baklava lider.'];
      }
      if (s.drill === 'leadership' && s.time < 24) {
        return ['24. sn’de lider arızası',s.mesh?.split ? 'Kovanlar ayrı · Eşitleme 60. sn’de.' :
          'Turkuaz baklavalar liderleri gösterir.'];
      }
      if (watch.skipped && s.time-watch.skipped.time < 10) return eventText(watch.skipped);
    }
    if (s.mesh?.split) {
      if (s.mesh.awaiting && !scheduledMerge()) {
        return ['Bağlantı bekleniyor','Kayıtları eşitlemek için Yeniden bağla düğmesine bas.'];
      }
      const detail = s.peers?.channel ? s.peers.channel.isolated + ' planda yerel bilgi' :
        s.mesh.localAssigned + ' yerel atama';
      return ['Kovanlar yerel çalışıyor',detail + ' · ' +
        (scheduledMerge() ? 'Eşitleme ' + mergeTime() + '. sn’de.' : 'Görevler ekranında kayıtları karşılaştır.')];
    }
    if (s.drill === 'partition' && s.time < 12 && !s.finished) {
      return ['Kovanlar arası kesinti planlandı','12–150. sn arasında yerel çalışma.'];
    }
    if (s.mesh?.merges && (s.drill === 'partition' || (s.finished && !s.peers?.channel))) {
      return ['Kayıtlar eşitlendi',s.mesh.merged + ' görev güncellendi · ' + s.mesh.localDelivered + ' yerel teslim'];
    }
    if (s.drill === 'hub' && s.time < 15 && !s.finished && s.hubs[1].online) {
      return ['K2 için arıza planlandı','15. sn’de yükleme kesilir. 105. sn’de K2 yeniden açılır.'];
    }
    if (s.peers && !s.finished) {
      if (s.net.blackout) return ['Radyo kesintisi','Önceki planlar sürüyor. Radyo 11. sn’de açılır.'];
      const silence = s.drill === 'silence' && s.time < 19;
      if (!s.peers.enabled) return ['Plan paylaşımı durdu',silence ?
        'Kovan radyosu açık. Paylaşım 19. sn’de başlar.' : 'Kovan radyosu açık. Önceki planlar sürüyor.'];
      if (s.drill === 'economy' && s.time < 20) return [
        s.airspace.closed ? 'R1 uçuşa kapalı' : 'Yoğunluğa göre aracı seçimi',
        'Radyo tüketimini görmek için bir robot seç.'];
      if (s.drill === 'regroup' && s.time < 20) return [
        s.airspace.closed ? 'R1 uçuşa kapalı' : 'Pembe oklar plan aktarımını gösterir',
        '18. sn’de HF-006’yı seç ve mesaj yolunu izle.'];
      if (silence && s.time < 16) return ['Sessiz kalkış','16–19. sn arasında komşular plan paylaşmayacak.'];
      if (!s.time) return ['Komşu ağı · ' + s.peers.range + ' br','Bağlantılarını görmek için uçuşta bir robot seç.'];
    }
    if (['weather','altitude','neighbors','silence'].includes(s.drill) && !s.finished) {
      const [start,end] = s.drill === 'weather' ? [17,55] : [18,45];
      if (s.airspace.closed && s.time < end) return ['R1 uçuşa kapalı',end + '. sn’de alan yeniden açılır.'];
      if (s.drill === 'altitude' && !s.time) {
        return ['Üç irtifada uçuş','Bir robot seç ve yükselişini izle. R1, ' + start + '. sn’de kapanır.'];
      }
      if (s.time < start) return ['R1 uçuşa açık',start + '–' + end + '. sn arasında kısıtlama planlandı.'];
    }
    if (pending) {
      const candidate = reservations.keys().next().value;
      const detail = candidate ? unit(candidate) + ' kurtarma için ayrıldı' : 'Uygun taşıyıcı bekleniyor';
      return [pending + ' görev devir bekliyor',detail + ' · En uzun ' + decimal(pendingAge()) + ' sn'];
    }
    const temporary = s.drones.find(d => d.temporaryScout && d.state !== 'failed');
    if (temporary) {
      return [unit(temporary.id) + ' geçici keşifte',temporary.target + ' bölgesi taranıyor. Ardından taşımaya dönecek.'];
    }
    if (s.hubs) {
      const closed = s.hubs.filter(h => !h.online);
      if (closed.length) {
        const parked = closed.reduce((n,h) => n + h.parked.length,0);
        const opens = s.drill === 'hub' && s.time < 105 && !s.hubs[1].online;
        return [closed.map(h => 'K' + h.id).join(' ve ') + ' kapalı',
          parked + ' robot yerde bekliyor.' + (opens ? ' K2, 105. sn’de açılır.' : '')];
      }
      if (s.drill === 'hub' && s.time >= 105) {
        return ['K2 tekrar açık','Görevler ekranında kovan arızalarını inceleyebilirsin.'];
      }
      if (!s.time && !s.airspace) return ['Üç kovan hazır','Komşu koordinasyonu deneyini seç ve bir robotu izle.'];
    }
    if (watch.last?.type === 'resumed') {
      return [unit(watch.last.robotId) + ' yeniden taşıyıcı',
        s.discovery.temporaryScans + ' geçici keşif · ' + s.discovery.resumed + ' role dönüş'];
    }
    if (watch.last?.type === 'handover') {
      const e = watch.last, task = s.tasks[e.taskId-1];
      return [taskLabel(task) + ' · ' + unit(e.from) + ' → ' + unit(e.robotId),
        decimal(e.wait) + ' sn’de devredildi · ' + taskState(task)];
    }
    if (watch.skipped) return eventText(watch.skipped);
    if (s.drill === 'scout') {
      return ['Tek taşıyıcı kaldı','13. sn’de keşif robotu arızalanır. 18. sn’de A’ya 2 kapsül eklenir.'];
    }
    if (s.drill === 'handover') {
      return ['Başlangıçta yedi radyo kapalı','20. sn’de bir taşıyıcı arızalanır. Görevi kimin aldığını izle.'];
    }
    if (s.peers) {
      const p = s.peers;
      if (p.channel) {
        const c = p.channel;
        const status = s.finished ? 'Operasyon tamamlandı' : s.mesh?.merges ? 'Kayıtlar eşitlendi' : 'Plan paketleri';
        if (c.adaptive) return [status,packetCount(c.adaptive.skipped) + ' gönderim atlandı · ' +
          packetCount(c.adaptive.switches) + ' aracı değişimi'];
        return [status,usesRelay() ? c.recovered + ' planda bilgi yalnızca aktarımla ulaştı.' :
          packetCount(c.received) + ' paket alındı · ' + packetCount(c.usedDirect) + ' mesaj kullanıldı'];
      }
      return [s.finished ? 'Operasyon tamamlandı' : 'Komşu ağı · ' + p.range + ' br',
        p.messages + ' plan mesajı · ' + p.aligned + ' irtifa uyumu · ' + p.switches + ' irtifa değişimi'];
    }
    if (s.airspace?.altitude) {
      const a = s.airspace;
      const hint = a.altitude === 'adaptive' ? 'Varış ve şarj süresine göre irtifa seçilir.' :
        a.altitude === 'layers' ? 'İlk uygun kalkışta en kısa yatay yol aranır.' : 'Tüm uçuşlarda seyir irtifası 16 birimdir.';
      return [s.finished ? 'Operasyon tamamlandı' : $('altitude').selectedOptions[0].textContent,
        s.time ? 'En yüksek irtifa ' + height(a.peakAltitude) + ' · Dikey uçuş ' + decimal(a.verticalEnergy) + ' puan' : hint];
    }
    if (s.finished) return ['Operasyon tamamlandı','Kayıtları Görevler ekranında inceleyebilirsin.'];
    if (s.airspace) return [$('environment').selectedOptions[0].textContent,
      s.time ? s.airspace.detours + ' dolaylı rota · ' + s.airspace.violations + ' saha ihlali' :
        'R1’i kapatarak rotaların nasıl değiştiğini izle.'];
    return s.time ? [policyName(),'Açık devir talebi yok.'] :
      ['Görev devrini izle','Bir deney seçtiğinde ilgili plan baştan başlar.'];
  }

  function setupHubs() {
    for (const id of ['hubBar','hubReport','switchFilter','meshFilter']) $(id).hidden = !s.hubs;
    $('hubControls').replaceChildren();
    if (!s.hubs) return;
    text('hubTitle',s.hiveMode === 'smart' ? 'Akıllı dönüş' : 'En yakın');
    for (const h of s.hubs) {
      const row = document.createElement('div');
      row.id = 'hub' + h.id;
      row.innerHTML = '<strong>K' + h.id + ' <span id="hubState' + h.id + '"></span></strong>' +
        '<span id="hubLoad' + h.id + '"></span><button data-hub="' + h.id + '"></button>';
      const button = row.querySelector('button');
      button.addEventListener('click',() => {
        const changed = s.setHub(h.id,!h.online);
        if (!changed && !s.airspace) return;
        if (changed) text('announce','K' + h.id + (h.online ? ' açıldı.' : ' kapatıldı.'));
        record();
        syncControls();
        paint();
      });
      $('hubControls').append(row);
    }
  }

  function refreshHubs() {
    const m = s.mesh;
    $('meshBar').classList.toggle('split',m.split);
    text('meshState',m.split ? 'Kovanlar ayrı' : m.merges ? 'Kayıtlar eşit' : 'Kovanlar bağlı');
    text('partition',m.split ? 'Yeniden bağla' : 'Bağlantıyı kes');
    $('partition').disabled = s.finished;
    $('meshCounts').hidden = !meshActive();
    text('localDelivered',m.localDelivered);
    text('meshPending',m.pending);
    text('reassigned',s.operation.reassigned);
    text('diversions',s.operation.diversions);
    const online = s.hubs.filter(h => h.online).length;
    const booked = new Map();
    if (s.energy) for (const r of s.energy.reservations.values()) booked.set(r.hubId,(booked.get(r.hubId)||0)+1);
    for (const h of s.hubs) {
      const row = $('hub' + h.id);
      row.classList.toggle('closed',!h.online);
      text('hubState' + h.id,h.online ? 'Açık' : 'Kapalı');
      text('hubLoad' + h.id,h.online ? 'Şarj ' + h.docks.length + '/' + h.ports + ' · Sıra ' + h.queue.length +
        (s.energy ? ' · Ayrılan ' + (booked.get(h.id)||0) : '') :
        h.parked.length + ' robot yerde');
      const button = row.lastElementChild;
      const last = h.online && online === 1;
      const action = h.online ? 'Kapat' : 'Aç';
      if (button.textContent !== action) {
        button.textContent = action;
        button.setAttribute('aria-label','K' + h.id + ' kovanını ' + action.toLowerCase());
      }
      if (button.disabled !== (s.finished || last)) button.disabled = s.finished || last;
      const title = last ? 'En az bir kovan açık kalmalı' : '';
      if (button.title !== title) button.title = title;
    }
  }

  const height = z => z.toFixed(1).replace(/\.0$/,'').replace('.',',') + ' br';
  const levelHint = d => 'İrtifa ' + height(d.z) + (d.itinerary?.level ? ' · Seyir ' + d.itinerary.level + ' br' : '');

  function describeMap() {
    const angle = s.airspace?.altitude && layers.tilt.checked ? 'eğik' : 'üstten';
    const showPeers = s.peers?.enabled && !s.net.blackout && layers.peers.checked;
    $('map').setAttribute('aria-label','Kovandan A, B ve C bölgelerine uçan robotların ' + angle +
      ' temsili görünümü. Anlık veriler haritanın altında ve görev panelinde.' +
      (showPeers ? ' Sarı çizgiler doğrudan bağlantıları örnekler. Bütün komşularını görmek için bir robot seç.' : '') +
      (showPeers && usesRelay() ? ' Pembe kesikli oklar plan aktarımlarını, pembe halka aracı robotu gösterir.' : '') +
      (showPeers && s.peers.channel?.adaptive ? ' Mavi halka son seçilen aracıyı kısa süre gösterir.' : '') +
      (s.groups && layers.groups.checked ? ' Turkuaz baklavalar liderleri, kesikli çizgiler seçilen alt sürüyü gösterir.' : '') +
      (s.election && layers.groups.checked ? ' Turuncu çemberler lider adaylarını gösterir.' : ''));
  }

  function setupAltitude() {
    const enabled = Boolean(s.airspace?.altitude);
    theatre.classList.toggle('altitude',enabled);
    $('altitudeChoice').hidden = !s.airspace;
    $('coordinationChoice').hidden = !supportsPeers(s.airspace?.altitude);
    theatre.classList.toggle('local',Boolean(s.peers));
    for (const id of ['peerChoice','peerBar','peerFilter','peerSafetyFilter','peerReport','rangeChoice','channelChoice']) $(id).hidden = !s.peers;
    for (const id of ['channelControls','channelBar','channelReport']) $(id).hidden = !s.peers?.channel;
    for (const id of ['relayKey','relayFilter','relayUse']) $(id).hidden = !usesRelay();
    const channel = s.peers?.channel;
    for (const id of ['delegateFilter','skipMetric','bridgeMetric','adaptiveReport']) $(id).hidden = !channel?.adaptive;
    $('subswarmOption').hidden = !channel?.adaptive;
    $('electionOption').hidden = $('electionHint').hidden = !s.groups;
    $('elections').disabled = !s.groups || !channel?.energy;
    if ($('elections').disabled) $('elections').checked = false;
    text('electionHint',channel?.energy ? 'Adaylar oy bekler. Her iletim pil tüketir.' :
      'Seçim için radyo pil maliyetini aç.');
    for (const id of ['electionLive','electionReport','electionFilter']) $(id).hidden = !s.election;
    for (const id of ['groupBar','groupChoice','groupReport','groupFilter','leaderFilter','failoverFilter']) $(id).hidden = !s.groups;
    for (const id of ['radioMetric','powerReport']) $(id).hidden = !channel?.energy;
    $('efficiencyBar').hidden = !channel?.adaptive && !channel?.energy;
    $('radioRows').replaceChildren();
    text('flightEnergyLabel',channel?.energy ? 'Uçuş tüketimi' : 'Pil tüketimi');
    text('relayUse','');
    $('packetPaths').hidden = true;
    $('pathList').replaceChildren();
    if (s.peers?.channel) text('channelMode',$('channel').selectedOptions[0].textContent + ' · ' + s.peers.channel.delayMs + ' ms');
    for (const id of ['tiltChoice','altimeter','altitudeReport']) $(id).hidden = !enabled;
    text('dimensions',enabled ? '3B' : '2B');
    text('densityLabel',enabled ? 'İrtifa renkleri' : 'Komşu yoğunluğu');
    if (enabled) {
      for (const z of [16,32,48]) $('level'+z).parentElement.hidden = !s.airspace.levels.includes(z);
    }
    describeMap();
  }

  // Colour and count a flight by its assigned cruise level, including vertical
  // movement. A selected robot's readout always shows its actual height.
  function refreshAltitude() {
    const counts = {16:0,32:0,48:0};
    for (const d of s.drones) {
      if (d.staged || !d.itinerary || !['flight','returning','scouting'].includes(d.state)) continue;
      counts[d.itinerary.level]++;
    }
    $('levelCounts').classList.toggle('plain',!layers.density.checked);
    for (const z of s.airspace.levels) text('level'+z,counts[z]);
    const selected = s.drones[selectedId-1];
    text('altitudeReadout',selected ? unit(selected.id) + ' · ' + height(selected.z) :
      'Bina üstü geçiş ' + s.airspace.overflights);
  }

  // Flights can separate or lose radio contact after agreeing on a plan.
  // Keep the live radio graph distinct from the messages behind that choice.
  const peerModes = {local:'Komşuyla',solo:'Tek başına',fallback:'Merkezde yenilendi'};
  function directPeers(id) {
    const ids = [];
    for (const {from,to} of s.peers.links) {
      if (from===id) ids.push(to);
      else if (to===id) ids.push(from);
    }
    return ids;
  }

  function decisionHint(d,choice) {
    if (!d) return '';
    if (!choice) return d.listenUntil != null ? 'Kalkış için komşuları dinliyor' : 'Etkin uçuş planı yok';
    const via = choice.packets?.filter(m => m.via != null).length;
    if (via && choice.ids.length === 1) {
      const m = choice.packets[0];
      return peerModes[choice.mode] + ' · ' + unit(m.from) + ' → ' + unit(m.via) + ' → ' + unit(m.to);
    }
    return peerModes[choice.mode] + ' · ' + choice.ids.length + ' plan mesajı' +
      (via ? ' · ' + via + ' aktarımla' : choice.preferred ? ' · Öneri ' + choice.preferred + ' br' : '');
  }

  function refreshPeers() {
    const p = s.peers;
    const d = s.drones[selectedId-1];
    const choice = d?.itinerary?.peer;
    text('peerScope',d ? unit(d.id) : 'Komşu ağı · ' + p.range + ' br');
    const unavailable = !p.enabled || s.net.blackout;
    if ($('peerBar').classList.contains('offline') !== unavailable) {
      $('peerBar').classList.toggle('offline',unavailable);
      describeMap();
    }
    text('peerRadio',p.enabled ? 'Paylaşımı durdur' : 'Paylaşımı aç');
    $('peerRadio').disabled = s.finished;
    text('peerLinks',!p.enabled ? 'Paylaşım kapalı' : s.net.blackout ? 'Kesinti' : d?.muted ? 'Radyo kapalı' :
      d ? directPeers(d.id).length + ' anlık komşu' : p.links.length + ' anlık bağlantı');
    $('peerTotals').hidden = Boolean(d);
    $('peerDecision').hidden = !d;
    text('peerCoordinated',p.coordinated);
    text('peerSolo',p.solo);
    text('peerFallbacks',p.fallbacks);
    text('peerDecision',decisionHint(d,choice));
    if (p.channel) {
      const c = p.channel;
      text('inTransit',packetCount(c.pending));
      text('packetCount',packetCount(c.received));
      text('lossRate',lossRate(c));
      text('viaCount',packetCount(c.usedRelay));
      if (c.adaptive) {
        text('skipRate',skipRate(c.adaptive));
        text('bridgePair',c.adaptive.last ? choicePath(c.adaptive.last) : '—');
      }
      if (c.energy) {
        text('radioScope',d ? unit(d.id) + ' radyo' : 'Filo radyosu');
        text('radioUsage',energyPoints((d ? d.radioEnergy : c.energy).total) + ' puan');
      }
    }
  }

  // The channel counts individual transmissions. Plans use only the latest
  // eligible copy from each sender, so one decision can use far fewer messages.
  function channelReport(c,packets) {
    text('channelTitle','Plan kanalı · ' + $('channel').selectedOptions[0].textContent);
    text('channelSummary',c.delayMs + ' ms/adım · %' + c.loss + ' kayıp olasılığı · Dizi ' + c.seed +
      ' · ' + packetCount(c.sent) + ' paket gönderildi');
    const counts = [c.received,c.dropped,c.rejected,c.pending];
    ['received','dropped','rejected','queuedPackets'].forEach((id,i) => {
      text(id,packetCount(counts[i]));
      $('packetChart').children[i].style.flexGrow = counts[i];
    });
    text('channelTraffic',(c.sent ? 'Gerçekleşen kayıp ' + lossRate(c) + '. ' : '') +
      'Geçersiz paketler, bağlantı veya plan değiştiğinde kullanılamayan iletimlerdir.');
    text('channelUse','Kararlarda kullanılan mesajlar · ' + packetCount(c.usedDirect) + ' doğrudan' +
      (usesRelay() ? ' · ' + packetCount(c.usedRelay) + ' aktarımla' : '') +
      (s.peers.messages ? ' · En eski mesaj ' + c.maxAgeMs + ' ms' : '') +
      (s.mesh?.epoch ? '. Kovanlar ayrıyken ' + c.isolated + ' planda yerel mesaj kullanıldı.' : ''));
    if (usesRelay()) text('relayUse','Aracı robotlar ' + packetCount(c.forwarded) + ' paket gönderdi. ' +
      c.recovered + ' planda bilgi yalnızca aktarımla ulaştı. Bu sayıya merkezde yenilenen planlar da dahildir.');
    if (!packets?.length) {
      $('pathList').replaceChildren();
      return;
    }
    $('packetPaths').hidden = false;
    $('pathList').replaceChildren(...packets.map(m => {
      const li = document.createElement('li');
      li.textContent = unit(m.from) + (m.via != null ? ' → ' + unit(m.via) : '') + ' → ' + unit(m.to) +
        ' · ' + m.ageMs + ' ms';
      li.classList.toggle('relayed',m.via != null);
      return li;
    }));
  }

  function efficiencyReport(c,selected) {
    if (c.adaptive) {
      const a = c.adaptive, last = a.last;
      $('skipTrack').firstElementChild.style.width = (a.opportunities ? 100*a.skipped/a.opportunities : 0) + '%';
      text('skipSummary',a.opportunities ? packetCount(a.opportunities) + ' olası doğrudan gönderimden ' +
        packetCount(a.skipped) + ' tanesi atlandı (' + skipRate(a) + ').' : 'Henüz doğrudan gönderim fırsatı oluşmadı.');
      text('delegateCount',packetCount(a.elections));
      text('delegateChanges',packetCount(a.switches));
      text('forwardGroups',packetCount(a.forwardedGroups));
      text('lastDelegate',last ? decimal(last.time) + ' sn · ' + unit(last.from) + ', ' + last.degree +
        ' komşusu arasından ' + unit(last.via) + ' robotunu seçti. ' + (last.reach ?
          'Aracı, menzil dışındaki ' + last.reach + ' robota daha erişebiliyordu.' :
          'Aracı, doğrudan bağlantı için yedek bir yol sundu.') : 'Henüz aracı seçilmedi.');
    }
    const power = c.energy;
    if (!power) return;
    text('txCost',energyPoints(power.txCost));
    text('rxCost',energyPoints(power.rxCost));
    text('radioTotal',energyPoints(power.total));
    text('powerSummary',(s.election ? 'Plan ve seçim toplamı · ' : '') +
      packetCount(power.txCount) + ' gönderim · ' + packetCount(power.rxCount) +
      ' alım · Uçuş ve radyo toplamı ' + energyPoints(s.airspace.energy + power.total) + ' pil puanı.');
    $('powerDenied').hidden = !power.blockedTx && !power.blockedRx;
    text('powerDenied','Pil rezervini korumak için ' + packetCount(power.blockedTx) + ' gönderim ve ' +
      packetCount(power.blockedRx) + ' alım engellendi.');
    $('selectedPower').hidden = !selected;
    if (selected) {
      const e = selected.radioEnergy;
      text('selectedPower',unit(selected.id) + ' · Gönderim ' + energyPoints(e.txCost) + ' · Alım ' +
        energyPoints(e.rxCost) + ' · Toplam ' + energyPoints(e.total) + ' puan');
    }
    $('energyByRobot').open = false;
    const ranked = s.drones.slice().sort((a,b)=>b.radioEnergy.total-a.radioEnergy.total || a.id-b.id);
    const peak = ranked[0].radioEnergy.total;
    $('radioRows').replaceChildren(...ranked.map(d => {
      const row = document.createElement('tr');
      const name = document.createElement('th');
      name.scope = 'row';
      name.textContent = unit(d.id);
      row.append(name);
      row.classList.toggle('chosen',d===selected);
      const e = d.radioEnergy;
      row.insertCell().textContent = packetCount(e.txCount);
      row.insertCell().textContent = packetCount(e.rxCount);
      const cell = row.insertCell();
      cell.textContent = energyPoints(e.total);
      cell.style.setProperty('--share',(peak ? e.total/peak*100 : 0) + '%');
      return row;
    }));
  }

  function refreshGroups() {
    const g = s.groups;
    const e = s.election;
    // Keep the failed leader's group in view during a ballot unless the
    // operator has explicitly selected another robot.
    const failure = watch.leaderFailure;
    const successor = e && failure && s.time-failure.time < 10 ?
      g.teams.find(t=>t.id === failure.groupId) : null;
    const team = selectedId ? g.teamOf(selectedId) : successor ?? g.teamOf(g.candidate) ??
      (e ? g.teams.find(t=>t.confirmed === false) : null);
    if (e) text('electionLive',e.confirmed + ' lider · ' + e.pending + ' oylama' +
      (e.cooling ? ' · ' + e.cooling + ' beklemede' : '') + ' · ' + packetCount(e.sent) +
      ' seçim paketi · ' + energyPoints(e.energy) + ' puan');
    text('groupState',g.teams.length + ' alt sürü · ' + g.active + ' robot · ' + g.failovers + ' arızada devir');
    text('groupDetail',s.finished ? 'Toplam ' + g.formed + ' alt sürü kuruldu.' :
      !s.peers.enabled || s.net.blackout ? 'Plan paylaşımı durdu.' :
      team ? teamRole(team) + unit(team.leader) + ' · Grup ' + team.id + ' → ' + team.target +
        (team.confirmed === false ? team.electionState === 'timeout' ? ' · Tekrar bekliyor' : ' · Oy bekliyor' :
          ' · ' + team.members.length + '/' + team.capacity + ' robot') :
      selectedId ? unit(selectedId) + ' bir grupta değil.' :
      g.teams.length ? 'Bir gruptan robot seç.' : 'Aynı hedefe giden komşular bekleniyor.');
    $('failLeader').disabled = !team || team.confirmed === false || s.finished;
    watch.visibleLeader = $('failLeader').disabled ? null : team.leader;
  }

  function electionReport(e) {
    text('electionSummary',s.finished ? 'Seçim kayıtları · Tüm operasyon' :
      e.confirmed + ' onaylı lider · ' + e.pending + ' oylama' + (e.cooling ? ' · ' + e.cooling + ' grup beklemede' : ''));
    text('wonCount',packetCount(e.won));
    text('retryCount',packetCount(e.retries));
    text('electionCost',energyPoints(e.energy));
    text('electionStats',packetCount(e.started) + ' seçim · ' + packetCount(e.timeouts) +
      ' zaman aşımı · ' + packetCount(e.aborted) + ' iptal');
    text('electionTraffic',packetCount(e.sent) + ' seçim paketi · ' + packetCount(e.requests) + ' istek · ' +
      packetCount(e.votes) + ' oy. ' + packetCount(e.received) + ' alındı, ' + packetCount(e.dropped) +
      ' kayıp, ' + packetCount(e.rejected) + ' geçersiz, ' + packetCount(e.inFlight) +
      ' yolda. Seçim gideri toplam radyo tüketimine dahildir.');
    const last = e.last;
    text('electionLast',last ? 'Son onay · ' + decimal(last.time) + ' sn · Grup ' + last.groupId +
      ' · ' + unit(last.robotId) + ' · ' + last.amount + ' oy' + electionWait(last) : 'Henüz lider onayı yok.');
  }

  function groupReport(g) {
    if (s.election) electionReport(s.election);
    text('groupSummary',g.formed + ' alt sürü kuruldu. Şu anda ' + g.teams.length + ' grupta ' +
      g.active + ' robot var. Aynı anda en fazla ' + g.peak + ' grup çalıştı.');
    text('leaderChanges',g.changes);
    text('leaderFailovers',g.failovers);
    text('leaderPlans',g.guided);
    const f = watch.failover;
    $('groupFailover').hidden = !f;
    if (f) text('groupFailover','Arızada lider devri · ' + decimal(f.time) + ' sn · Grup ' +
      f.groupId + ' · ' + leaderPath(f) + ' · Hedef ' + f.target + electionWait(f));
    $('groupLast').hidden = Boolean(f && g.last === f);
    text('groupLast',g.last ? 'Son lider değişimi · ' + decimal(g.last.time) + ' sn · Grup ' +
      g.last.groupId + ' · ' + leaderPath(g.last) + ' · ' + (changeReasons[g.last.reason] ?? g.last.target) :
      'Henüz lider değişmedi.');
    text('groupRelay','Robotlar ' + g.relays + ' kez kendi liderini aracı seçti. ' +
      'Lider değişimleri kapsül devirlerinden ayrı sayılır.');
    const team = g.teamOf(selectedId);
    $('groupSelection').hidden = !team;
    if (team) text('groupSelection','Grup ' + team.id + ' · Hedef ' + team.target + ' · ' + teamRole(team) +
      unit(team.leader) + ' · Üyeler ' + team.members.map(unit).join(', ') + ' · Kapasite ' + team.capacity);
  }

  function peerReport() {
    if (s.groups) groupReport(s.groups);
    const p = s.peers;
    const channel = !p.enabled ? 'Paylaşım kapalı' : s.net.blackout ? 'Radyo kesintisi' : 'Paylaşım açık';
    text('peerSummary',channel + ' · ' + p.range + ' br menzil · ' + p.links.length + ' anlık bağlantı · ' +
      p.messages + ' plan mesajı · ' + p.plans + ' uçuş planı');
    text('reportCoordinated',p.coordinated);
    text('reportSolo',p.solo);
    text('reportFallbacks',p.fallbacks);
    text('peerStats','Önerilen irtifaya uyan ' + p.aligned + ' plan · İlk tercihin değiştiği ' + p.switches + ' plan');
    text('peerChecks','Uçuş çiftleri yerelde ' + p.localChecks + ', merkezde ' + p.remoteChecks +
      ' kez kontrol edildi. Tekrar denenen adaylar da sayılır.' +
      (p.fallbacks ? ' Yenilenen planları Kanal ve merkez filtresinde inceleyebilirsin.' : ''));
    const d = s.drones[selectedId-1];
    const choice = d?.itinerary?.peer;
    $('packetPaths').open = false;
    $('packetPaths').hidden = true;
    if (p.channel) {
      channelReport(p.channel,choice?.packets);
      efficiencyReport(p.channel,d);
    }
    $('peerSelection').hidden = !d;
    if (!d) return text('peerSelection','');
    const names = ids => ids.length ? ids.map(unit).join(', ') : 'yok';
    text('peerSelection',unit(d.id) + ' · Şimdiki komşular ' + names(directPeers(d.id)) + '. ' +
      (choice ? peerModes[choice.mode] + ' · Plan sırasında mesaj alınanlar ' + names(choice.ids) + '. ' +
        (choice.preferred ? 'Öneri ' + choice.preferred + ' br · ' : '') + 'Seyir ' + d.itinerary.level + ' br.' :
        decisionHint(d,choice) + '.'));
  }

  function refreshAirspace() {
    const { closed, wind, rerouted, lastError } = s.airspace;
    $('airBar').classList.toggle('closed',closed);
    text('airState',closed ? 'R1 uçuşa kapalı' : 'R1 uçuşa açık');
    text('restriction',closed ? 'R1’i aç' : 'R1’i kapat');
    $('restriction').disabled = s.finished;
    $('airError').hidden = !lastError;
    const reason = lastError && watch.rejection?.reason === lastError ? eventText(watch.rejection)[0] : 'Rota planlanamadı';
    text('airError',lastError ? reason + '. ' + airErrors[lastError] : '');
    const calm = !(wind.x || wind.y);
    text('windValue',calm ? 'yok' : windSpeed(wind) + ' br/sn');
    text('windDirection',calm ? '' : windDirection(wind));
    $('windArrow').toggleAttribute('hidden',calm);
    $('windArrow').style.transform = 'rotate(' + windAngle(wind) + 'deg)';
    text('reroutes',rerouted);
    if (s.airspace.altitude) refreshAltitude();
    if (s.peers) refreshPeers();
    if (s.groups) refreshGroups();
  }

  function refreshOperation() {
    const { ports, docks, queue, cycles, reloads } = s.operation;
    const dispatch = s.operation.dispatch;
    if (dispatch) text('dispatchLive',dispatch.waves ? (s.parallel ? 'Son hazırlanan dalga · ' : 'Son dalga · ') + dispatch.lastSize +
      ' taşıyıcı · ' + dispatchReasons[dispatch.reason] + '. Toplam ' + dispatch.unique + ' farklı taşıyıcı.' :
      'İlk dalga için bölge raporları bekleniyor.');
    const { returning, loading } = operationState();
    if (s.hubs) refreshHubs();
    if (s.operation.parallel) refreshParallel();
    if (s.airspace) refreshAirspace();
    text('occupied',docks.length + '/' + (s.operation.activePorts ?? ports));
    text('onReturn',returning);
    text('inQueue',queue.length);
    text('loading',loading);
    text('chargeLabel',s.energy ? 'Dolum' : 'Tam dolum');
    text('fullCharges',cycles);
    if (s.energy) {
      text('energyPartial',s.energy.partial + ' kısmi dolum');
      text('energyReserved',s.energy.reservations.size + ' aktif rezervasyon');
      text('energyEarly',s.energy.early + ' %100 altı kalkış');
      if (s.predictiveCharging) {
        const p=s.energy.predictive, d=dispatch?.predictive;
        text('predictiveLive','Öngörü · ' + packetCount(p?.accepted ?? 0) + ' dönüş, ' +
          packetCount(d?.accepted ?? 0) + ' görev planı seçildi');
      }
      if (s.adaptiveFleet) {
        const a=s.discovery.fleet,d=dispatch?.fleet;
        text('fleetPlanLive', 'Filo planı · ' + packetCount(a?.accepted ?? 0) + ' kapasite, ' +
          packetCount(d?.accepted ?? 0) + ' görev seçildi' +
          (s.mesh?.split || s.net.blackout ? ' · Yerel/mevcut plan' : ''));
      }
      if (s.multiObjective) {
        const d=dispatch?.multi,r=s.operation.multiReturn,q=s.energy?.multiQueue;
        text('objectiveLive','Çok hedefli · ' + packetCount(d?.accepted ?? 0) + ' görev, ' +
          packetCount(r?.accepted ?? 0) + ' dönüş, ' + packetCount(q?.accepted ?? 0) + ' şarj sırası seçildi');
      }
      if (s.relocation) {
        const r=s.operation.relocation;
        text('relocationLive',(s.relocationEfficiency ? 'Enerji duyarlı yer değiştirme' : 'Yer değiştirme')+' · '+packetCount(r?.arrived ?? 0)+' varış, '+packetCount(r?.active ?? 0)+
          ' kapsülsüz uçuş'+(s.mesh?.split || s.net?.blackout ? ' · Yeni plan askıda' : ''));
      }
      if (s.chargeBalance) {
        const d=s.operation.dispatch?.balance,r=s.operation.balanceReturn;
        text('balanceLive','Şarj yükü · ' + packetCount(d?.accepted ?? 0) + ' görev, ' +
          packetCount(r?.accepted ?? 0) + ' dönüş seçildi' + balanceLiveHint());
      }
    }
    text('reloads',reloads);
    $('inQueue').classList.toggle('busy',queue.length > 0);
    const [summary,detail] = watchStatus();
    text('drillStatus',summary);
    text('drillDetail',detail);
    $('drillBar').classList.toggle('pending', s.net.pending > 0 || s.stranded || s.mesh?.split || s.hubs?.some(h => !h.online) === true);
  }

  function discoveryState(d) {
    if (d.relocating) return transferState(d);
    if (d.staged) return 'Kalkış sırası bekliyor';
    if (d.state === 'parked') return 'Kapalı kovanda';
    if (s.net.reservations.has(d.id)) return 'Kurtarmaya ayrıldı';
    if (d.temporaryScout && d.state !== 'failed') return 'Geçici keşif';
    if (d.state === 'scouting') return 'Tarama uçuşu';
    if (d.state === 'watch') return 'Bölgeyi izliyor';
    if (d.state === 'done' && !d.target && !d.queue.length) return 'Kovanda hazır';
    return '';
  }

  function zoneState(z) {
    if (z.detected > z.demand) return (z.detected-z.demand) + ' kapsül · İletim bekliyor';
    if (!z.demand) return s.finished ? 'Rapor alınamadı' : 'Keşif bekleniyor';
    if (z.delivered === z.demand) return 'Teslimat tamamlandı';
    const active = z.assigned + ' görevde';
    const unassigned = z.demand-z.assigned-z.delivered;
    if (!unassigned) return active;
    if (s.finished) return unassigned + ' açık görev';
    if (!z.waiting) return active + ' · Devir bekliyor';
    if (s.discovery.policy === 'fairDance') return active + ' · ' + z.skips + ' kez atlandı';
    return active + ' · ' + (s.discovery.policy === 'dance' ?
      'Sinyal ' + decimal(z.signal) : unassigned + ' sırada');
  }

  const service = {
    staged:'Dönüş bekliyor', returning:'Kovana dönüyor', waiting:'Şarj sırasında', charging:'Şarjda', loading:'Yüklemede',
  };

  function chargingState() {
    const { dock, queue, returns, cycles, rejoined } = s.charging;
    const charging = dock == null ? null : s.drones[dock - 1];
    let returning = 0, ready = 0;
    for (const d of s.drones) {
      if (d.state === 'staged' || d.state === 'returning') returning++;
      if (d.readyAfterCharge && d.state === 'done' && !d.queue.length) ready++;
    }
    return { returning, charging, ready, waiting:queue.length, returns, cycles, rejoined };
  }

  function refreshCharging(selected) {
    const { returning, charging, ready, waiting, cycles, rejoined } = chargingState();
    text('returning',returning);
    text('chargeQueue',waiting);
    text('cycles',cycles);
    text('rejoined',rejoined);
    text('dockLabel',charging ? unit(charging.id) + ' şarjda' : ready ? ready + ' robot hazır' : 'Şarj noktası boş');
    $('dock').classList.toggle('busy',Boolean(charging || ready));
    $('dockMeter').hidden = $('dockPower').hidden = !charging;
    $('dockMeter').value = charging?.battery ?? 0;
    text('dockPower',charging ? pct(charging.battery) : '');
    $('recall').disabled = !selected || !s.canRecall(selected.id);
    $('drain').disabled = !selected || !s.canDrain(selected.id);
  }

  function eligible(d) {
    if (s.discovery) return !s.finished && d.state !== 'failed';
    return d.state === 'flight' || d.state === 'drop' || Boolean(service[d.state]) ||
      (d.state === 'done' && d.queue.length);
  }

  function selectableRobot(d) {
    return s.net ? !s.finished && d.state !== 'failed' : eligible(d);
  }

  function refreshRelay() {
    const available = s.drones.filter(selectableRobot);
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
    $('fail').disabled = !selected || !eligible(selected);
    const radiosOff = s.net && refreshNetwork(selected);
    if (s.charging) refreshCharging(selected);
    if (s.discovery) refreshDiscovery();
    if (s.operation) refreshOperation();
    const open = totalTasks() - s.stats.delivered;
    const hint = selected && s.net ? 'Pil ' + pct(selected.battery) + ' · ' + radioState(selected) :
      selected ? unit(selected.id) + (selected.target ? ' · ' + selected.target + ' bölgesi' : '') +
      (selected.queue.length ? ' · ' + selected.queue.length + ' görev sırada' : '') :
      s.finished ? 'Yeni deneme için Tekrar düğmesine bas.' : 'Haritadan veya listeden bir robot seç.';
    const role = selected && (selected.staged ? discoveryState(selected) : s.discovery ? (s.net.reservations.has(selected.id) ? 'Kurtarmaya ayrıldı' :
      transferState(selected) || service[selected.state] || discoveryState(selected) || scoutRole(selected)) : service[selected.state]);
    text('faultHint',(s.hubs && selected?.hubId ? 'K' + selected.hubId + ' · ' : '') + (role ? role + ' · ' + hint : hint) +
      (s.airspace?.altitude && selected ? ' · ' + levelHint(selected) : '') + chargeHint(selected) + cohortHint(selected));
    text('failed',s.stats.failed);
    text('handovers',s.stats.handovers);
    text('recovered',s.stats.recovered);
    const event = s.events.at(-1);
    let title, detail;
    if (s.operation && !s.time && !s.stats.failed && (!event || ['waiting','charging'].includes(event.type))) {
      title = s.operation.target + ' kapsül planlandı';
      detail = s.discovery.scoutCount + ' keşif robotu · ' + s.operation.activePorts + ' şarj noktası';
    } else if (s.stranded) {
      title = strandedTitle(s.endReason);
      detail = s.discovery ? (open ? open + ' açık görev · ' : '') +
        s.discovery.reported + '/' + s.zones.length + ' bölge bildirildi' : open + ' kapsül teslim edilemedi';
    } else if (s.finished) {
      title = s.stats.delivered + ' kapsül teslim edildi';
      detail = s.operation ? 'Son teslim ' + decimal(s.operation.lastDelivery) + ' sn · ' + endTimeLabel() + ' ' + decimal(s.time) + ' sn' :
        decimal(s.time) + ' sn · Tüm görevler tamamlandı';
    } else if (s.net?.blackout) {
      title = event?.type === 'pending' && s.drones[event.robotId-1].state === 'failed'
        ? unit(event.robotId) + ' devre dışı' : 'Ağ kesildi';
      detail = (s.discovery?.pending ? s.discovery.pending + ' kapsül için rapor bekleniyor' :
        s.net.pending ? s.net.pending + ' görev bekliyor' : 'Uçuşlar sürüyor') + ' · Kesinti 11. sn’de biter';
    } else if (radiosOff) {
      title = 'Radyolar kapalı';
      detail = s.discovery ? 'Keşif raporları için radyoları aç.' :
        s.net.pending ? 'Yeni teklifler için radyoları aç.' : 'Onaylı uçuşlar sürüyor';
    } else if (s.net?.idleSince != null) {
      title = 'Son teklifler bekleniyor';
      detail = 'Uçuşlar bitti · Ek süre 5 saniye';
    } else if (s.mesh?.awaiting) {
      title = 'Yerel çalışma durdu';
      detail = 'Kayıtları eşitle veya kapalı bir kovanı aç.';
    } else if (s.operation && s.operation.target === s.stats.delivered) {
      title = 'Teslimatlar tamamlandı';
      detail = 'Son dönüşler ve şarj işlemleri sürüyor';
    } else if (s.operation && event?.type === 'returning') {
      title = 'Taşıyıcılar kovana dönüyor';
      detail = s.operation.returns + ' dönüş tamamlandı · ' + s.stats.delivered + ' teslim';
    } else if (event) {
      [title, detail] = eventText(event);
      const task = s.tasks[event.taskId-1];
      if (event.type === 'handover' && task) detail += ' · ' + taskState(task);
      if (event.type === 'pickup') detail += ' · Teslim yolunda';
      if (event.type === 'restored' && s.net?.pending) detail = s.net.pending + ' görev teklif bekliyor';
    } else if (s.discovery) {
      title = s.time ? 'Keşif robotları tarama yapıyor' : 'Keşif uçuşu hazır';
      detail = 'İlk raporlar bekleniyor · ' + policyName();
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
    $('colorKey').hidden = !layers.density.checked || Boolean(s.airspace?.altitude);
    $('unitKey').hidden = layers.density.checked;
    text('landed',s.stats.delivered);
    text('distance',decimal(s.stats.minDistance));
    text('contacts',s.stats.collisions);
    text('holds',s.stats.interventions);
    $('contacts').style.color = s.stats.collisions ? 'var(--amber)' : '';
    const total = objective();
    const incomplete = s.discovery && !s.operation && (!s.finished || s.stranded);
    // Continuous scenarios show the planned target, discovery follows reports.
    text('outof',total ? ' / ' + total : ' / —');
    text('percent',!total || (s.stats.delivered === total && incomplete) ? '—' :
      '%' + Math.floor(100 * s.stats.delivered / total));
    for (const z of s.zones) {
      text('zone'+z.id,z.demand ? z.delivered + ' / ' + z.demand : '—');
      $('bar'+z.id).style.width = (z.demand ? 100 * z.delivered / z.demand : 0) + '%';
      if (s.discovery) text('zoneState'+z.id,zoneState(z));
    }
    if (tooltipId) {
      const d = s.drones.find(d => d.id === tooltipId);
      const pause = s.disruption;
      const braking = pause && pause.id === d.id && s.time >= pause.start && s.time < pause.end;
      const state = (s.discovery && discoveryState(d)) || service[d.state] || (d.state === 'failed' ? 'Devre dışı' : d.state === 'done' && d.queue?.length ? 'Devir bekliyor' :
        d.state === 'done' && d.charges && !d.target ? 'Göreve hazır' :
        d.state === 'done' ? 'Teslim edildi' :
        d.state === 'drop' ? 'İnişte' : d.leg === 'pickup' ? 'Kapsüle gidiyor' :
        braking ? 'Fren' : d.held ? 'Bekliyor' : d.avoiding ? 'Yakın geçiş' : 'Görevde');
      text('tipName',unit(d.id) + (d.target && !service[d.state] ? ' → ' + d.target : '') + ' · ' + state);
      const densityLabel = 'Yoğunluk %' + Math.round(100*d.density) + ' · ' + d.neighbors + ' komşu';
      text('tipDetails',s.net ? (s.hubs && d.hubId ? 'K' + d.hubId + ' · ' : '') + 'Pil ' + pct(d.battery) + ' · ' + radioState(d) : d.state === 'done' || d.state === 'failed' ? '' : densityLabel);
      const peer = d.held ? ' · ' + unit(d.heldBy) + ' yakın' : '';
      const team = s.groups?.teamOf(d.id);
      text('tipStops',s.airspace?.altitude ? levelHint(d) + (team ? ' · Grup ' + team.id +
        (team.leader === d.id ? team.confirmed === false ? ' adayı' : ' lideri' : '') : '') :
        d.queue?.length ? d.queue.length + ' görev sırada' : d.holds + ' müdahale' + peer);
      if (s.energy) text('tipStops',$('tipStops').textContent + chargeHint(d) + cohortHint(d));
    }
  }

  // A manual split can occur after hours of ordinary operation. Capture
  // the original replicas too, but keep the legacy export until a split.
  const meshColumns = ['kovanlar_ayri','kesinti_sayisi','esitleme_sayisi','esitlenen_gorev',
    'kayit_farki','yerel_atama','yerel_teslim','esitleme_bekleniyor',
    ...[1,2,3].flatMap(id => ['bilinen_gorev','bilinen_teslim','kayit_farki','yerel_atama','yerel_teslim']
      .map(name => 'K' + id + '_' + name))];
  const airColumns = ['hava_sahasi','bina_sayisi','R1_kapali','ruzgar_x','ruzgar_y','ruzgar_hizi',
    'ucus_mesafesi_br','pil_tuketimi_puan','yeniden_planlanan_rota','dolambacli_rota','saha_ihlali','son_kisit_hatasi'];
  const altitudeColumns = ['irtifa_modu','en_yuksek_irtifa_br','toplam_yukselme_br','toplam_alcalma_br',
    'dikey_ucus_puan','bina_ustu_gecis','seyir_16_plan','seyir_32_plan','seyir_48_plan'];
  const peerColumns = ['ucus_koordinasyonu','komsu_menzili_br','komsu_kanali_acik','anlik_komsu_bagi','ucus_plani','plan_mesaji',
    'komsuyla_plan','tek_basina_plan','merkezde_yenilenen_plan','irtifa_uyumu','irtifa_degisim','yerel_kontrol','merkez_kontrol'];
  const channelColumns = ['plan_kanali','gecikme_ms','kayip_olasiligi_yuzde','kayip_dizisi',
    'gonderilen_paket','alinan_paket','kayip_paket','gecersiz_paket','yoldaki_paket','aktarilan_paket',
    'dogrudan_mesaj','aktarimla_mesaj','yalniz_aktarimla_plan','kesintide_mesajli_plan','en_eski_mesaj_ms'];
  const adaptiveColumns = ['dogrudan_gonderim_firsati','atlanan_gonderim','araci_secimi','araci_degisimi','yeniden_yayin'];
  const energyColumns = ['radyo_gonderim','radyo_alim','radyo_gonderim_puan','radyo_alim_puan','radyo_toplam_puan',
    'pil_engeli_gonderim','pil_engeli_alim'];
  const groupColumns = ['alt_suru_sayisi','alt_suru_uyesi','kurulan_alt_suru','en_cok_alt_suru',
    'lider_degisimi','arizada_lider_devri','liderle_plan','lider_araci_secimi',
    'son_lider_degisim_sn','son_grup','onceki_lider','yeni_lider','grup_hedefi','lider_degisim_nedeni'];
  const electionColumns = ['onayli_lider','suren_secim','yeniden_secim_bekleyen','baslayan_secim',
    'onaylanan_secim','tekrar_turu','secim_zaman_asimi','iptal_edilen_secim','secim_istek','secim_oy',
    'secim_gonderim','secim_alim','secim_kayip','secim_gecersiz','secim_yolda','secim_pil_puan',
    'son_onay_sn','son_onay_grup','son_onay_lider','son_onay_oy','son_onay_gerekli','son_onay_bekleme_sn'];
  const dispatchColumns = ['kalkis_modu','planlanan_dalga','kucultulen_dalga','son_dalga_boyutu',
    'en_buyuk_dalga','farkli_tasiyici','dalga_nedeni','kalkis_paylasimi','son_paylasim_sn',
    'ilk_kalkis_kovani','yeni_kalkis_kovani','son_donus_sn','donus_sonrasi_sn'];
  const chargeColumns = ['sarj_kurali','kismi_dolum','yuzde_100_alti_kalkis','sarj_rezervasyonu',
    'kullanilan_rezervasyon','iptal_rezervasyon','aktif_rezervasyon','kovan_degisen_donus',
    'yuva_degisen_rezervasyon','ek_dolum','sarjla_eklenen_puan','tahmini_tam_dolum_sn'];
  const parallelColumns = ['es_zamanli_kovan','aktif_kovan_dalgasi','ayrilan_tasiyici','ayrilan_dalga','kapanan_dalga',
    'en_cok_acik_dalga','ortusen_kalkis','ortusme_sn','en_cok_ayrilan_tasiyici','en_cok_ucan_tasiyici',
    ...[1,2,3].flatMap(id=>['dalga','asama','ayrilan'].map(name=>'K'+id+'_paralel_'+name))];
  const dynamicColumns = ['dinamik_kapasite','kapasite_karari','taban_pay_ustu_ayrilan','son_kapasite_kovan',
    'son_taban_pay','son_ust_sinir','son_ayrilan','son_hazir','son_bekleyen','son_bos_kapasite','son_pay_ustu',
    'kovan_degisen_donus','uyarli_kovan_degisen_donus','incelenen_donus_plani','secilen_uyarli_donus_plani',
    'ongorulen_pil_kazanci_puan','ongorulen_hazirlik_kazanci_robot_sn',
    'son_donus_robot','son_donus_onceki_kovan','son_donus_yeni_kovan','son_donus_uyarli',
    ...[1,2,3].flatMap(id=>['toplam_ayrilan','en_buyuk_dalga','gelen','giden'].map(n=>'K'+id+'_kapasite_'+n))];
  const predictiveColumns = ['ongorulu_sarj','ongorulu_donus_incelenen','ongorulu_donus_secilen','ongorulu_donus_guvenlik_reddi',
    'ongorulen_donus_pil_kazanci_puan','ongorulen_donus_hazirlik_kazanci_robot_sn','ongorulen_donus_ufku_kazanci_toplam_sn',
    'ongorulu_sarj_sira_degisimi','ongorulen_sarj_kuyruk_ufku_kazanci_toplam_sn',
    'ongorulu_rezervasyon','ongorulu_kullanilan_rezervasyon','ongorulu_varis_hatasi_toplam_sn','ongorulu_varis_hatasi_en_buyuk_sn',
    'ongorulu_gorev_incelenen','ongorulu_gorev_secilen','ongorulen_gorev_hazirlik_kazanci_toplam_sn','ongorulen_gorev_pil_kazanci_puan',
    'son_ongorulu_gorev_kovan','son_ongorulu_gorev_dalga','son_ongorulu_gorev_onceki_hazirlik_sn',
    'son_ongorulu_gorev_yeni_hazirlik_sn','son_ongorulu_gorev_onceki_pil_puan','son_ongorulu_gorev_yeni_pil_puan',
    'ongorulu_erken_donus_grubu','ongorulu_erken_donus_robotu','ongorulu_erken_donus_reddi',
    'gercek_son_teslim_hazir_bitis_sn'];
  const fleetPlanColumns = ['ongorulu_filo','filo_kapasite_incelenen','filo_kapasite_secilen',
    'filo_kapasite_ongorulen_kazanc_toplam_sn','K1_filo_kapasite_secilen','K2_filo_kapasite_secilen','K3_filo_kapasite_secilen',
    'son_filo_kapasite_kovan','son_filo_kapasite_dalga','son_filo_kapasite_taban','son_filo_kapasite_sinir',
    'son_filo_kapasite_ayrilan','son_filo_kapasite_onceki_hazirlik_sn','son_filo_kapasite_yeni_hazirlik_sn',
    'son_filo_kapasite_ongorulen_kazanc_sn','filo_gorev_incelenen','filo_gorev_secilen',
    'filo_gorev_ongorulen_hazirlik_kazanci_toplam_sn','filo_gorev_ongorulen_pil_kazanci_puan',
    'son_filo_gorev_kovan','son_filo_gorev_dalga','son_filo_gorev_tasiyici',
    'son_filo_gorev_onceki_hazirlik_sn','son_filo_gorev_yeni_hazirlik_sn',
    'son_filo_gorev_onceki_pil_puan','son_filo_gorev_yeni_pil_puan'];
  const objectiveColumns = ['cok_hedefli','cok_hedefli_gorev_incelenen','cok_hedefli_gorev_secilen',
    'cok_hedefli_gorev_tahmini_hazirlik_farki_toplam_sn','cok_hedefli_gorev_tahmini_pil_farki_toplam_puan',
    'cok_hedefli_gorev_stres_farki_toplam_sn','son_cok_hedefli_gorev_kovan','son_cok_hedefli_gorev_dalga',
    'son_cok_hedefli_gorev_strateji','son_cok_hedefli_gorev_onceki_hazirlik_sn','son_cok_hedefli_gorev_yeni_hazirlik_sn',
    'son_cok_hedefli_gorev_onceki_pil_puan','son_cok_hedefli_gorev_yeni_pil_puan',
    'son_cok_hedefli_gorev_onceki_stres_sn','son_cok_hedefli_gorev_yeni_stres_sn',
    'cok_hedefli_donus_incelenen','cok_hedefli_donus_secilen','cok_hedefli_donus_guvenlik_reddi',
    'cok_hedefli_donus_tahmini_pil_farki_toplam_puan','cok_hedefli_donus_tahmini_hazirlik_farki_toplam_robot_sn',
    'cok_hedefli_donus_tahmini_bitis_farki_toplam_sn','cok_hedefli_donus_tahmini_son_varis_farki_toplam_sn',
    'son_cok_hedefli_donus_kovan','son_cok_hedefli_donus_pil_farki_puan','son_cok_hedefli_donus_hazirlik_farki_robot_sn',
    'son_cok_hedefli_donus_bitis_farki_sn','son_cok_hedefli_donus_son_varis_farki_sn',
    'cok_hedefli_sarj_incelenen','cok_hedefli_sarj_secilen','cok_hedefli_sarj_tahmini_bitis_farki_toplam_sn',
    'cok_hedefli_sarj_tahmini_hazirlik_farki_toplam_robot_sn','cok_hedefli_sarj_stres_farki_toplam_sn',
    'son_cok_hedefli_sarj_kovan','son_cok_hedefli_sarj_robot','son_cok_hedefli_sarj_onceki_robot',
    'son_cok_hedefli_sarj_bitis_farki_sn','son_cok_hedefli_sarj_hazirlik_farki_robot_sn','son_cok_hedefli_sarj_stres_farki_sn',
    'cok_hedefli_gercek_son_teslim_sn','cok_hedefli_gercek_hazir_bitis_sn','cok_hedefli_gercek_teslim_sonrasi_sn',
    'cok_hedefli_gercek_ucus_ve_radyo_pil_puani'];
  const balanceColumns = ['dinamik_sarj_yuku','sarj_yuku_ornek','sarj_yuku_en_yuksek_nokta_sn',
    'sarj_yuku_son_ornek_sn',
    'sarj_yuku_gorev_incelenen','sarj_yuku_gorev_secilen','sarj_yuku_gorev_hazirlik_farki_toplam_sn',
    'sarj_yuku_gorev_pil_farki_toplam_puan','sarj_yuku_gorev_tahmini_yuk_farki_toplam_sn',
    'son_sarj_yuku_gorev_kovan','son_sarj_yuku_gorev_dalga','son_sarj_yuku_gorev_strateji',
    'son_sarj_yuku_gorev_tasiyici','son_sarj_yuku_gorev_onceki_hazirlik_sn','son_sarj_yuku_gorev_yeni_hazirlik_sn',
    'son_sarj_yuku_gorev_onceki_pil_puan','son_sarj_yuku_gorev_yeni_pil_puan',
    'son_sarj_yuku_gorev_onceki_nokta_yuku_sn','son_sarj_yuku_gorev_yeni_nokta_yuku_sn',
    'sarj_yuku_donus_incelenen','sarj_yuku_donus_secilen','sarj_yuku_donus_guvenlik_reddi',
    'sarj_yuku_donus_pil_farki_toplam_puan','sarj_yuku_donus_hazirlik_farki_toplam_robot_sn',
    'sarj_yuku_donus_bitis_farki_toplam_sn','sarj_yuku_donus_varis_farki_toplam_sn',
    'son_sarj_yuku_donus_kovan','son_sarj_yuku_donus_tasiyici',
    'son_sarj_yuku_donus_onceki_ufuk_farki_sn','son_sarj_yuku_donus_yeni_ufuk_farki_sn',
    ...[1,2,3].flatMap(id=>['is_nokta_sn','en_yuksek_is_nokta_sn','en_uzun_sira',
      'dolu_nokta_sn','bos_nokta_sn','tahmini_hazirlik_ufku_sn'].map(k=>'K'+id+'_sarj_yuku_'+k))];
  const relocationColumns = ['yer_degistirme','yer_degistirme_incelenen','yer_degistirme_baslatilan',
    'yer_degistirme_varan','yer_degistirme_basarisiz','yer_degistirme_reddedilen',
    'yer_degistirme_ucusta','yer_degistirme_en_yuksek_ucusta','yer_degistirme_gercek_pil_puan',
    'yer_degistirme_gercek_ucus_robot_sn','yer_degistirme_tahmini_hazirlik_farki_toplam_sn',
    'son_yer_degistirme_olay','son_yer_degistirme_zaman_sn','son_yer_degistirme_robot','son_yer_degistirme_kaynak_kovan','son_yer_degistirme_hedef_kovan',
    'son_yer_degistirme_tahmini_hazirlik_farki_sn'];
  const relocationEfficiencyColumns = ['enerji_duyarli_yer_degistirme','enerji_duyarli_elenen_aday',
    'yer_degistirme_planlanan_pil_puan','yer_degistirme_tahmini_filo_ufku_farki_toplam_sn'];
  const priorityColumns = ['acil_oncelik','A_rapor','A_bekleme','A_gorevde','A_teslim',
    'A_ilk_teslim_sn','A_son_teslim_sn','A_ilk_5_dk','oncelikli_dalga','korunan_secim'];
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
        decimal(e.time) + ' sn ' + eventText(e,true).filter(Boolean).join(' · ') +
          (Number.isFinite(e.cost) ? ' · ' + decimal(e.cost) + ' br' : '') + handoverInfo(e));
      row.push(stats.failed,stats.handovers,stats.recovered,
        s.tasks.filter(t => t.status === 'queued').length,
        s.tasks.filter(t => t.status === 'open').length,events.join(' | '));
    }
    if (s.net) {
      const mean = energyMean();
      row.push(s.net.power, s.net.autoOutage ? 'evet' : 'hayır', s.net.blackout ? 'evet' : 'hayır',
        s.net.connected, count-stats.failed, s.net.maxHops,
        mean == null ? '' : decimal(mean), s.net.excluded,
        s.drones.filter(d => d.muted && d.state !== 'failed').length);
    }
    if (s.charging) {
      const { returns, returning, waiting, charging, cycles, rejoined } = chargingState();
      row.push(returns, returning, waiting, charging?.id ?? '', charging ? decimal(charging.battery) : '',
        cycles, rejoined);
    }
    if (s.discovery) {
      const { policy, autoSurge, scoutCount, reported, pending, wave } = s.discovery;
      row.push(policy, autoSurge ? 'evet' : 'hayır', scoutCount, count-stats.failed-scoutCount,
        reported, pending, wave, totalTasks(), waitingTasks());
      for (const z of zones) {
        row.push(z.detected, z.demand, z.assigned, z.demand ? z.priority : '', z.demand ? decimal(z.signal) : '');
      }
    }
    if (s.operation) {
      const op = s.operation;
      const { returning, loading } = operationState();
      row.push(op.target, op.ports, op.docks.length, op.queue.length, op.peakQueue,
        op.started, decimal(op.waitTotal), decimal(op.maxWait), returning, op.returns, op.cycles,
        loading, op.sorties, op.reloads, op.lastDelivery == null ? '' : decimal(op.lastDelivery));
      const wait = pendingAge();
      row.push(s.drill, s.net.pending, wait == null ? '' : decimal(wait), s.net.reservations.size,
        watch.maxWait == null ? '' : decimal(watch.maxWait), s.discovery.temporaryScans, s.discovery.resumed,
        ...zones.map(z => s.discovery.policy === 'fairDance' ? z.skips : ''));
    }
    if (s.discovery) {
      row.push(s.discovery.observed, s.discovery.repeated, watch.skipped ? 'evet' : 'hayır',
        totalTasks() ? decimal(watch.reportWait / totalTasks()) : '',
        totalTasks() ? decimal(watch.oldestWait) : '');
    }
    if (s.hubs) {
      row.push(s.hiveMode,s.operation.activePorts,s.operation.reassigned,s.operation.diversions);
      for (const h of s.hubs) {
        row.push(h.online ? 'evet' : 'hayır',h.ports,h.docks.length,h.queue.length,h.parked.length,
          h.departures,h.delivered,h.cycles);
      }
    }
    if (s.airspace) {
      const a = s.airspace;
      row.push(a.mode,a.buildings.length,a.closed ? 'evet' : 'hayır',decimal(a.wind.x),decimal(a.wind.y),
        windSpeed(a.wind),decimal(a.distance),decimal(a.energy),a.rerouted,a.detours,a.violations,a.lastError ?? '');
      if (a.altitude) row.push(a.altitude,decimal(a.peakAltitude),decimal(a.climb),decimal(a.descent),
        decimal(a.verticalEnergy),a.overflights,...a.levelCounts);
    }
    if (s.peers) {
      const p = s.peers;
      row.push('local',p.range,p.enabled ? 'evet' : 'hayır',p.links.length,p.plans,p.messages,p.coordinated,p.solo,p.fallbacks,
        p.aligned,p.switches,p.localChecks,p.remoteChecks);
      const c = p.channel;
      if (c) row.push(c.mode,c.delayMs,c.loss,c.seed,c.sent,c.received,c.dropped,c.rejected,c.pending,c.forwarded,
        c.usedDirect,c.usedRelay,c.recovered,c.isolated,c.maxAgeMs);
      const a = c?.adaptive, e = c?.energy;
      if (a) row.push(a.opportunities,a.skipped,a.elections,a.switches,a.forwardedGroups);
      if (e) row.push(e.txCount,e.rxCount,energyPoints(e.txCost),energyPoints(e.rxCost),energyPoints(e.total),
        e.blockedTx,e.blockedRx);
    }
    if (count > 100) row.push(s.discovery.waveSize);
    if (s.groups) {
      const g = s.groups, l = g.last;
      row.push(g.teams.length,g.active,g.formed,g.peak,g.changes,g.failovers,g.guided,g.relays,
        l ? decimal(l.time) : '',l?.groupId,l?.from,l?.robotId,l?.target,l?.reason);
    }
    if (s.election) {
      const e = s.election, l = e.last;
      row.push(e.confirmed,e.pending,e.cooling,e.started,e.won,e.retries,e.timeouts,e.aborted,e.requests,e.votes,
        e.sent,e.received,e.dropped,e.rejected,e.inFlight,energyPoints(e.energy),l ? decimal(l.time) : '',
        l?.groupId,l?.robotId,l?.amount,l?.needed,l ? decimal(l.wait) : '');
    }
    if (s.operation?.dispatch) {
      const d = s.operation.dispatch, l = d.lastShare;
      row.push(s.dispatchMode,d.waves,d.adjusted,d.lastSize,d.peak,d.unique,d.reason,d.shared,
        l ? decimal(l.time) : '',l?.previousHubId,l?.hubId,watch.lastHome == null ? '' : decimal(watch.lastHome),
        s.finished && !s.stranded && watch.lastHome != null ? decimal(s.time-watch.lastHome) : '');
    }
    if (s.energy) {
      const e=s.energy;
      row.push(s.chargingPolicy,e.partial,e.early,e.booked,e.used,e.cancelled,e.reservations.size,
        e.moved,e.switched,e.topups,energyPoints(e.added),Number.isFinite(e.fullAt) ? decimal(e.fullAt) : '');
      if (s.priority) {
        const p=s.priority;
        row.push('evet',p.reported,p.waiting,p.assigned,p.delivered,
          p.first==null?'':decimal(p.first),p.last==null?'':decimal(p.last),p.by300,p.waves,p.protected);
      }
    }
    if (s.operation?.parallel) {
      const p=s.operation.parallel, {rows,reserved}=parallelSnapshot();
      row.push('evet',p.cohorts.size,reserved,p.started,p.completed,p.peak,p.overlap,decimal(p.overlapSeconds),
        p.reservedPeak,p.airbornePeak);
      for (const {c,phase,members} of rows) row.push(c?.id ?? '',phase,members.length);
    }
    if (s.dynamicCapacity) {
      const a=s.discovery.dynamicCapacity, l=a?.last, w=s.operation.parallel?.workload;
      const m=w?.lastMove;
      row.push('evet',a?.decisions ?? 0,a?.borrowed ?? 0,l?.hubId ?? '',
        l?.base ?? '',l?.limit ?? '',l?.amount ?? '',l?.ready ?? '',l?.backlog ?? '',l?.remaining ?? '',l?.borrowed ?? '',
        w?.moves ?? 0,w?.adaptiveMoves ?? 0,w?.plans ?? 0,w?.accepted ?? 0,
        energyPoints(w?.forecastEnergySaved ?? 0),decimal(w?.forecastReadySaved ?? 0),
        m?.robotId ?? '',m?.previousHubId ?? '',m?.hubId ?? '',m ? (m.adaptive ? 'evet' : 'hayır') : '');
      for(const id of [1,2,3]) row.push(a?.byHive[id-1] ?? 0,a?.peakByHive[id-1] ?? 0,
        w?.incoming[id-1] ?? 0,w?.outgoing[id-1] ?? 0);
    }
    if (s.predictiveCharging) {
      const e=s.energy?.predictive,d=s.operation.dispatch?.predictive,l=d?.last,r=s.operation.earlyReturn;
      const f=n=>Number.isFinite(n) ? decimal(n) : '';
      row.push('evet',e?.plans ?? 0,e?.accepted ?? 0,e?.guardRejected ?? 0,
        f(e?.forecastEnergySaved),f(e?.forecastReadySaved),f(e?.forecastTailSaved),
        e?.queueReorders ?? 0,f(e?.forecastQueueTailSaved),e?.booked ?? 0,e?.used ?? 0,
        f(e?.etaErrorTotal),f(e?.etaErrorMax),d?.evaluated ?? '',d?.accepted ?? '',
        f(d?.readySaved),f(d?.energySaved),l?.hubId ?? '',l?.wave ?? '',
        f(l?.beforeReady),f(l?.afterReady),f(l?.beforeEnergy),f(l?.afterEnergy),
        r?.batches ?? 0,r?.robots ?? 0,r?.rejected ?? 0,
        s.finished && !s.stranded && s.operation.lastDelivery!=null ? decimal(s.time-s.operation.lastDelivery) : '');
    }
    if (s.adaptiveFleet) {
      const a=s.discovery.fleet,d=s.operation.dispatch?.fleet,l=a?.last,m=d?.last;
      const f=n=>Number.isFinite(n) ? decimal(n) : '';
      row.push('evet',a?.evaluated ?? 0,a?.accepted ?? 0,f(a?.forecastSaved),
        ...[1,2,3].map(id=>a?.byHive[id-1] ?? 0),
        l?.hubId ?? '',l?.wave ?? '',l?.base ?? '',l?.limit ?? '',l?.amount ?? '',
        f(l?.beforeReady),f(l?.afterReady),f(l?.forecastSaved),
        d?.evaluated ?? '',d?.accepted ?? '',f(d?.readySaved),f(d?.energySaved),
        m?.hubId ?? '',m?.wave ?? '',m?.amount ?? '',f(m?.beforeReady),f(m?.afterReady),
        f(m?.beforeEnergy),f(m?.afterEnergy));
    }
    if (s.multiObjective) {
      const d=s.operation.dispatch?.multi,r=s.operation.multiReturn,q=s.energy?.multiQueue;
      const l=d?.last,m=r?.last,k=q?.last;
      const f=n=>Number.isFinite(n) ? decimal(n) : '';
      const done=s.finished && !s.stranded && s.operation.lastDelivery!=null;
      row.push('evet',d?.evaluated ?? 0,d?.accepted ?? 0,f(d?.readySaved),f(d?.energySaved),f(d?.robustSaved),
        l?.hubId ?? '',l?.wave ?? '',l?.strategy ?? '',f(l?.beforeReady),f(l?.afterReady),f(l?.beforeEnergy),f(l?.afterEnergy),
        f(l?.beforeRobust),f(l?.afterRobust),r?.evaluated ?? 0,r?.accepted ?? 0,r?.guardRejected ?? 0,
        f(r?.energySaved),f(r?.readySaved),f(r?.tailSaved),f(r?.arrivalSaved),m?.hubId ?? '',
        f(m?.energySaved),f(m?.readySaved),f(m?.tailSaved),f(m?.arrivalSaved),
        q?.evaluated ?? 0,q?.accepted ?? 0,f(q?.tailSaved),f(q?.readySaved),f(q?.robustSaved),
        k?.hubId ?? '',k?.robotId ?? '',k?.previousRobotId ?? '',f(k?.forecastSaved),f(k?.readySaved),f(k?.robustSaved),
        f(s.operation.lastDelivery),done ? f(s.time) : '',done ? f(s.time-s.operation.lastDelivery) : '',
        energyPoints((s.airspace?.energy ?? 0)+(s.peers?.channel?.energy?.total ?? 0)));
    }
    if (s.chargeBalance) {
      const b=s.energy?.balance,d=s.operation.dispatch?.balance,r=s.operation.balanceReturn;
      const l=d?.last,m=r?.last;
      const f=n=>Number.isFinite(n) ? decimal(n) : '';
      row.push('evet',b?.samples ?? 0,f(b?.peak),f(b?.last?.time),
        d?.evaluated ?? 0,d?.accepted ?? 0,f(d?.readySaved),f(d?.energySaved),f(d?.loadSaved),
        l?.hubId ?? '',l?.wave ?? '',l?.strategy ?? '',l?.amount ?? '',
        f(l?.beforeReady),f(l?.afterReady),f(l?.beforeEnergy),f(l?.afterEnergy),f(l?.beforeLoad),f(l?.afterLoad),
        r?.evaluated ?? 0,r?.accepted ?? 0,r?.guardRejected ?? 0,
        f(r?.energySaved),f(r?.readySaved),f(r?.tailSaved),f(r?.arrivalSaved),m?.hubId ?? '',m?.amount ?? '',
        f(m?.loadBefore),f(m?.loadAfter));
      for (const id of [1,2,3]) {
        const h=b?.byHive?.find(x=>x.id===id);
        row.push(f(h?.work),f(h?.peakWork),h?.peakQueue ?? 0,f(h?.busySeconds),f(h?.idleSeconds),f(h?.ready));
      }
    }
    if (s.relocation) {
      const r=s.operation.relocation,l=r?.last;
      const f=n=>Number.isFinite(n) ? decimal(n) : '';
      row.push('evet',r?.evaluated ?? 0,r?.accepted ?? 0,r?.arrived ?? 0,r?.failed ?? 0,
        r?.rejected ?? 0,r?.active ?? 0,r?.peak ?? 0,Number.isFinite(r?.energy) ? energyPoints(r.energy) : '',f(r?.seconds),
        f(r?.readySaved),l?.type ?? '',f(l?.time),l?.robotId ?? '',l?.sourceHubId ?? '',l?.destHubId ?? '',f(l?.readySaved));
    }
    if (s.relocationEfficiency) {
      const r=s.operation.relocation;
      row.push('evet',r?.deferred ?? 0,Number.isFinite(r?.plannedEnergy) ? energyPoints(r.plannedEnergy) : '',
        Number.isFinite(r?.forecastTailSaved) ? decimal(r.forecastTailSaved) : '');
    }
    if (s.mesh) {
      const m = s.mesh;
      row.push(m.split ? 'evet' : 'hayır',m.epoch,m.merges,m.merged,m.pending,m.localAssigned,m.localDelivered,
        m.awaiting ? 'evet' : 'hayır');
      for (const r of m.replicas) {
        row.push(r.known,r.delivered,r.pending,r.localAssigned,r.localDelivered);
      }
    }
    return row;
  }

  function record() {
    // Process only new events, including a complete handover inside one frame.
    if (s.discovery) {
      for (let i=sampledEvents;i<s.events.length;i++) {
        const e = s.events[i];
        if (e.type === 'home') watch.lastHome = e.time;
        if (e.type === 'electionStarted' && e.reason === 'failed' && e.from) {
          watch.leaderFailure = e;
          text('announce','Grup ' + e.groupId + ' için ' + unit(e.robotId) + ' oy bekliyor.');
        }
        if (e.reason === 'failed' && (e.type === 'groupLeader' || (e.type === 'groupClosed' && e.confirmed !== false))) {
          watch.leaderFailure = e;
          if (e.type === 'groupLeader') watch.failover = e;
          text('announce',e.type === 'groupLeader' ? 'Alt sürü ' + e.groupId + ' için yeni lider ' +
            unit(e.robotId) + '.' : 'Lider arızası nedeniyle grup ' + e.groupId + ' dağıldı.');
        }
        if (e.type === 'peerPaused' || e.type === 'peerResumed') text('announce',eventText(e)[0] + '.');
        if (e.type === 'zoneRejected' || e.type === 'hubRejected') watch.rejection = e;
        if (e.type === 'handover') {
          watch.maxWait = Math.max(watch.maxWait ?? 0,e.wait);
          watch.last = e;
        } else if (e.type === 'resumed') watch.last = e;
        else if (e.type === 'skippedFailure') watch.skipped = e;
        else if (e.type === 'reported') {
          watch.reportWait += e.wait * e.amount;
          watch.oldestWait = Math.max(watch.oldestWait,e.oldestWait);
        }
      }
    }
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
    fastForward = playing = false;
    const multi = $('scenario').value === 'continuous' && $('hiveMode').value !== 'single';
    const largeFleet = multi && $('environment').value !== 'off' && supportsPeers($('altitude').value);
    for (const button of $$('[data-count]')) button.disabled = Number(button.dataset.count) > 100 && !largeFleet;
    if (count > 100 && !largeFleet) {
      selectCount(100);
      text('announce','Bu planda üst sınır 100 robot. Filo 100 robota indirildi.');
    }
    const one = $('ports').options[0];
    one.hidden = one.disabled = multi;
    if (multi && $('ports').value === '1') $('ports').value = '12';
    $('dispatchChoice').hidden = !largeFleet;
    if (!largeFleet) $('dispatch').value = 'fixed';
    $('energyChoice').hidden = !largeFleet;
    if (!largeFleet) $('chargingPolicy').value='full';
    const mission=largeFleet && $('chargingPolicy').value==='mission';
    $('priorityOption').hidden=!mission;
    $('parallelOption').hidden=!mission;
    if (!mission) {
      $('emergency').checked=false;
      $('parallel').checked=false;
    }
    const parallel=mission && $('parallel').checked;
    $('dynamicCapacityOption').hidden=!parallel;
    if (!parallel) $('dynamicCapacity').checked=false;
    const dynamic=parallel && $('dynamicCapacity').checked;
    $('predictiveOption').hidden=!dynamic;
    if (!dynamic) $('predictiveCharging').checked=false;
    const fleetPlan=dynamic && $('predictiveCharging').checked && $('dispatch').value==='adaptive';
    $('fleetPlanOption').hidden=!fleetPlan;
    if (!fleetPlan) $('adaptiveFleet').checked=false;
    const multiObjective=fleetPlan && $('adaptiveFleet').checked;
    $('objectiveOption').hidden=!multiObjective;
    if (!multiObjective) $('multiObjective').checked=false;
    const chargeBalance=multiObjective && $('multiObjective').checked;
    $('balanceOption').hidden=!chargeBalance;
    if (!chargeBalance) $('chargeBalance').checked=false;
    const relocation=chargeBalance && $('chargeBalance').checked;
    $('relocationOption').hidden=!relocation;
    if (!relocation) $('relocation').checked=false;
    const relocationEfficiency=relocation && $('relocation').checked;
    $('relocationEfficiencyOption').hidden=!relocationEfficiency;
    if (!relocationEfficiency) $('relocationEfficiency').checked=false;
    s = HiveEngine.create(settings());
    for (const id of ['dispatchLive','dispatchReport','dispatchFilter']) $(id).hidden = !s.operation?.dispatch;
    for (const id of ['energyLive','energyReport','energyFilter']) $(id).hidden=!s.energy;
    for (const id of ['priorityReport','priorityFilter']) $(id).hidden=!s.priority;
    for (const id of ['parallelLive','parallelReport','parallelFilter']) $(id).hidden=!s.operation?.parallel;
    for (const id of ['dynamicLive','dynamicReport','dynamicFilter']) $(id).hidden=!s.dynamicCapacity;
    for (const id of ['predictiveLive','predictiveReport','predictiveFilter']) $(id).hidden=!s.predictiveCharging;
    for (const id of ['fleetPlanLive','fleetPlanReport','fleetPlanFilter']) $(id).hidden=!s.adaptiveFleet;
    for (const id of ['objectiveLive','objectiveReport','objectiveFilter']) $(id).hidden=!s.multiObjective;
    for (const id of ['balanceLive','balanceReport','balanceFilter']) $(id).hidden=!s.chargeBalance;
    for (const id of ['relocationLive','relocationReport','relocationFilter']) $(id).hidden=!s.relocation;
    $('relocationEfficiencyReport').hidden=!s.relocationEfficiency;
    $('fleetHint').hidden = largeFleet && count <= 100 && !s.parallel;
    text('fleetHint',s.parallel ? 'Kovan dalgalarının toplam taşıyıcı sınırı ' + s.discovery.waveSize + '.' :
      largeFleet ? 'Her dalgada en fazla ' + s.discovery.waveSize + ' taşıyıcı kalkar.' :
      '250, 500 ve 1.000 için sürekli operasyonda 3 kovan, açık hava sahası ve çok katmanlı irtifa seç.');
    setupHubs();
    for (const id of ['airBar','airReport','airFilter']) $(id).hidden = !s.airspace;
    $('environmentChoice').hidden = !s.operation;
    setupAltitude();
    text('routesLabel',s.airspace ? 'Uçuş rotaları' : 'Görev hatları');
    const relay = Boolean(s.tasks);
    const network = Boolean(s.net);
    theatre.classList.toggle('relay',relay);
    theatre.classList.toggle('network',network);
    theatre.classList.toggle('recharge',Boolean(s.charging));
    theatre.classList.toggle('discovery',Boolean(s.discovery));
    theatre.classList.toggle('continuous',Boolean(s.operation));
    theatre.classList.toggle('airspace',Boolean(s.airspace));
    for (const id of ['operationBar','hiveChoice','operationControls','operationReport','eventControls','toEnd','drillBar','fairDance','serviceReport']) {
      $(id).hidden = !s.operation;
    }
    for (const button of $$('[data-speed]')) {
      const n = Number(button.dataset.speed);
      button.hidden = s.operation ? n === .5 || n === 2 : n > 4;
      if (button.hidden && n === speed) speed = 1;
    }
    for (const id of ['scoutBar','discoveryControls','needHint','scoutReport']) $(id).hidden = !s.discovery;
    text('zoneTitle',s.operation ? 'Hedefe ilerleme' : s.discovery ? 'Bildirilen ihtiyaçlar' : 'Yardım bölgeleri');
    text('ledgerTitle',s.operation ? 'Operasyon raporu' : s.discovery ? 'Keşif ve görevler' : 'Görevler ve devirler');
    text('bidLabel',s.discovery ? 'Dalga' : 'Teklif');
    text('taskNote',s.parallel ? 'Her kapsül ayrı bir görevdir. Dalga kimliği yükleme aşamasında ayrılır. Kovanlar aynı anda farklı dalgaları çalıştırabilir.' :
      s.discovery ? 'Her kapsül ayrı bir görevdir. Dalga, taşıyıcının kaçıncı grupta yola çıktığını gösterir. Bir dalgada en fazla ' +
      s.discovery.waveSize + ' taşıyıcı çıkar. Sonraki dalga, önceki grubun uçuşları bitince başlar.' :
      'Görevler bölge ve numarayla gösterilir. Teklif sütunu ilk dağıtımda göreve gelen teklif sayısını verir.');
    for (const id of ['chargeBar','chargeSummary','recall','drain']) $(id).hidden = !s.charging;
    for (const id of ['networkBar','radioChoice','blackoutOption','powerOption','mute','networkReport']) {
      $(id).hidden = !network;
    }
    text('assignmentLabel',s.charging ? 'Yeni atama' : 'Devir');
    text('historyTitle', s.operation ? 'Operasyon geçmişi' : s.discovery ? 'Keşif ve dağıtım geçmişi' :
      s.charging ? 'Şarj, ağ ve görev geçmişi' : network ? 'Ağ ve devir geçmişi' : 'Devir geçmişi');
    text('autoLabel', s.discovery ? 'Arıza 20. sn' : network ? 'Arıza 8. sn' : '8. saniyede otomatik arıza');
    $('relayLog').hidden = $('faultControls').hidden = !relay;
    text('compare',relay ? 'Görevler' : 'Karşılaştır');
    $('compare').setAttribute('aria-controls',relay ? 'ledger' : 'results');
    initialBids = s.tasks?.reduce((sum,task) => sum + task.bids,0);
    selectable = null;
    selectedId = null;
    watch = { last:null, skipped:null, maxWait:null, reportWait:0, oldestWait:0 };
    sampledEvents = 0;
    samples = [];
    record();
    clearTip();
    syncControls();
    text('summary',s.relocationEfficiency ? 'Tüm teslimatlar ve normal dönüşler tamamlanınca uygun transferlerin pil maliyeti ve tahmini filo hazırlık kazancı birlikte değerlendirilir. Yeterli ekonomik fayda yoksa taşıyıcı mevcut kovanda kalır.' : s.relocation ? 'Tüm teslimatlar tamamlandıktan sonra şarj yükünü hafifletmek için kapsülsüz taşıyıcının başka kovana fiziksel geçişi değerlendirilir. Teslimat sayısı değişmez.' : s.chargeBalance ? 'Kovanların mevcut ve öngörülen şarj yükleri karşılaştırılır; yeni görev ve dönüş seçenekleri güvenlik sınırları içinde değerlendirilir.' : s.multiObjective ? 'Son görevlerin atama, dönüş ve şarj seçenekleri birden fazla hedef ve gecikme tahminiyle değerlendirilir. Önceki dalgaların planı ve güvenlik sınırları korunur.' : s.adaptiveFleet ? 'Kalkış öncesinde bilinen talep ve tahmini şarj yüküyle seçenekler karşılaştırılır. Güvenli uçuş ve ortak kapasite denetimi sürer.' : s.predictiveCharging ? 'Dönüş ve görev planlarında tahmini hazır olma süresi ile pil maliyeti birlikte değerlendirilir. Güvenli uçuş denetimi sürer.' : s.dynamicCapacity ? 'Kovanlar görev yüküne ve hazır taşıyıcılara göre ortak kapasiteyi paylaşır. Güvenli uçuş denetimi sürer.' : s.parallel ? 'Kovanlar kendi dalgalarını bağımsız hazırlar. Uçuşlar ortak güvenlik ve kapasite denetiminden geçer.' :
      s.peers ? 'Yakın robotlar uçuş planlarını paylaşır. Merkez, tüm planları çakışmalara karşı kontrol eder.' : s.hubs ? 'Kesintide her kovan kendi görevlerini yönetir. ' +
      (s.hiveMode === 'smart' ? 'Dönüşte yol ve şarj süresi birlikte değerlendirilir.' :
        'Taşıyıcı ulaşabileceği en yakın açık kovana döner.') : descriptions[s.scenario]);
    text('model',s.airspace ? 'Ek uçuş aralığı' : 'Yaklaşma tepkisi');
    const labels = s.airspace ? { density:'1,5 br',fixed:'0,75 br',off:'0 br' } :
      { density:'Yoğunluğa göre',fixed:'Sabit',off:'Kapalı' };
    for (const button of $$('[data-response]')) {
      button.textContent = labels[button.dataset.response];
    }
    text('reaction',s.airspace ? 'Kalkışlar 12,1 birim ve seçtiğin ek aralığa göre zamanlanır.' : models[s.mode]);
    paint();
  }

  function animate(now) {
    if (!playing) return;
    // Avoid simulating a long background-tab interval in one frame.
    const elapsed = Math.max(0, Math.min((now - previous)/1000,.15));
    previous = now;
    // Bound work to keep long runs interruptible on slower devices. Every
    // event since the previous sample is exported, even at the highest speed.
    let remaining = fastForward ? Infinity : elapsed * speed;
    const deadline = performance.now() + (fastForward ? 24 : 12);
    do {
      const step = s.operation ? Math.min(.25,remaining) : remaining;
      s.step(step);
      remaining -= step;
      if (Math.floor(s.time) !== sampledSecond || s.finished || (s.events && s.events.length !== sampledEvents)) record();
      if (s.mesh?.awaiting && !scheduledMerge() && !s.finished) {
        playing = fastForward = false;
        syncControls();
        paint();
        text('announce','Yerel çalışma durdu. Kayıtları eşitlemek için Yeniden bağla düğmesine bas.');
        return;
      }
    } while (remaining > 0 && !s.finished && performance.now() < deadline);
    if (!fastForward || s.finished || now-lastPaint >= 90) {
      paint();
      lastPaint = now;
    }
    if (s.finished) {
      fastForward = playing = false;
      syncControls();
      text('announce',s.stranded ? 'Eksik teslim. ' + strandedTitle(s.endReason) + '.' :
        s.stats.delivered+' kapsül '+decimal(s.operation?.lastDelivery ?? s.time)+' saniyede teslim edildi. Temas '+s.stats.collisions+'.');
    } else frame = requestAnimationFrame(animate);
  }

  function togglePlay() {
    if (!playing && $('play').disabled) return;
    if (s.finished) reset();
    playing = !playing;
    if (!playing && fastForward) {
      fastForward = false;
      paint();
    }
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
  bindChoice('count', n => { count = Number(n); editPlan(); });
  bindChoice('speed', n => {
    speed = Number(n);
    fastForward = false;
    syncControls();
  });
  $('toEnd').addEventListener('click', () => {
    if (!s.operation || s.finished) return;
    fastForward = !fastForward;
    if (!playing) togglePlay();
    else syncControls();
  });
  bindChoice('response', editPlan);
  $('peerRadio').addEventListener('click', () => {
    if (!s.peers || !s.setPeerRadio(!s.peers.enabled)) return;
    record();
    paint();
  });
  $('restriction').addEventListener('click', () => {
    if (!s.airspace || s.finished) return;
    s.setRestriction(!s.airspace.closed);
    // Include unsuccessful attempts in the report and the event stream.
    record();
    syncControls();
    paint();
  });
  $('partition').addEventListener('click', () => {
    if (!s.mesh || !s.setPartition(!s.mesh.split)) return;
    record();
    syncControls();
    paint();
  });
  $('drill').addEventListener('change',changeDrill);
  $('channel').addEventListener('change',() => {
    $('radioPower').checked = $('channel').value === 'adaptive';
    $('subswarm').checked = false;
    editPlan();
  });
  $('scenario').addEventListener('change',() => {
    if (previousPlan) applyPlan(previousPlan);
    if ($('scenario').value !== 'continuous' && $('policy').value === 'fairDance') $('policy').value = 'dance';
    $('battery').value = $('scenario').value === 'recharge' ? 'limited' : 'mixed';
    editPlan();
  });
  $('environment').addEventListener('change',() => {
    if ($('environment').value === 'off') {
      $('altitude').value = 'off';
      $('coordination').value = 'central';
    }
    editPlan();
  });
  $('altitude').addEventListener('change',() => {
    if (!supportsPeers($('altitude').value)) $('coordination').value = 'central';
    editPlan();
  });
  for (const id of ['autoFail','autoBlackout','battery','target','ports','hiveMode','coordination','peerRange',
    'radioPower','subswarm','elections','dispatch','chargingPolicy','emergency','parallel','dynamicCapacity','predictiveCharging','adaptiveFleet','multiObjective','chargeBalance','relocation','relocationEfficiency','delayMs','loss','seed','policy','autoSurge']) {
    $(id).addEventListener('change',editPlan);
  }
  for (const button of $$('[data-need]')) button.addEventListener('click', () => {
    if (!s.discovery || !s.addNeed(button.dataset.need,2)) return;
    record();
    syncControls();
    paint();
  });
  for (const id of ['drain','recall']) $(id).addEventListener('click', () => {
    if (!s.charging || !selectedId || !s[id](selectedId)) return;
    record();
    paint();
  });
  $('mute').addEventListener('click', () => {
    const d = s.drones.find(item => item.id === selectedId);
    if (!s.net || !d || !s.mute(d.id, !d.muted)) return;
    record();
    syncControls();
    paint();
  });
  $('failTarget').addEventListener('change',() => {
    selectedId = Number($('failTarget').value) || null;
    paint();
  });
  function afterFailure() {
    if (s.finished) {
      fastForward = playing = false;
      cancelAnimationFrame(frame);
    }
    record();
    syncControls();
    paint();
  }
  $('fail').addEventListener('click', () => {
    if (selectedId && s.fail(selectedId)) afterFailure();
  });
  // The suggested leader may change during a click or a fast-forward frame.
  // Never substitute another robot for the one displayed to the operator.
  $('failLeader').addEventListener('pointerdown', () => { watch.pressedLeader = watch.visibleLeader; });
  $('failLeader').addEventListener('click', e => {
    const id = e.detail ? watch.pressedLeader : watch.visibleLeader;
    if (id && id === watch.visibleLeader && s.failLeader(id)) afterFailure();
    else text('announce','Lider değişti. Güncel lideri kontrol ederek tekrar dene.');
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
  for (const layer of [layers.tilt,layers.peers,layers.groups]) {
    layer.addEventListener('change',() => { clearTip(); describeMap(); });
  }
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
    if (d && selectableRobot(d)) {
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

  function handoverInfo(e) {
    if (e.type !== 'handover' || !Number.isFinite(e.wait)) return '';
    return ' · ' + decimal(e.wait) + ' sn bekleme · ' + e.hops + ' atlama. ' +
      'Son turda ' + e.invited + ' robot davet edildi. ' +
      (e.invalidated ? e.invalidated + ' iletim yarıda kaldı. ' : '') +
      (e.excluded ? e.excluded + ' robotun pili yetmedi. ' : '') +
      e.bids + ' geçerli teklif alındı.';
  }

  function meshReport() {
    $('meshReport').hidden = !meshActive();
    if (!meshActive()) return;
    const m = s.mesh;
    text('meshSummary',$('meshState').textContent + ' · ' + m.pending + ' kayıt farkı · ' +
      m.localAssigned + ' yerel atama · ' + m.localDelivered + ' yerel teslim · ' +
      m.merges + ' eşitleme · ' + m.merged + ' görev güncellemesi');
    $('meshRows').replaceChildren(...m.replicas.map(r => {
      const row = document.createElement('tr');
      const name = document.createElement('th');
      name.scope = 'row';
      name.textContent = 'K' + r.hubId;
      row.append(name);
      for (const n of [r.known,r.delivered,r.pending,r.localAssigned,r.localDelivered]) {
        row.insertCell().textContent = n;
      }
      return row;
    }));
    text('meshNote','Her satır o kovanın bildiği görevleri ve teslimleri gösterir. Aynı iş birden fazla kayıtta görünebilir. ' +
      'Yerel sayaçlar tüm kesintileri kapsar. Harita ve genel toplamlar sürünün tamamını gösterir.');
  }

  function parallelReport() {
    const p=s.operation.parallel;
    if (!p) return;
    const {rows,reserved}=parallelSnapshot();
    text('parallelSummary',p.cohorts.size + ' açık · ' + p.started + ' ayrılan · ' + p.completed + ' kapanan dalga.');
    text('parallelPeak',p.peak);
    text('parallelAirbornePeak',p.airbornePeak);
    text('parallelTime',chargeTime(p.overlapSeconds));
    text('parallelStats',p.overlap + ' dalga başka bir kovanın uçuşu sürerken kalktı. ' +
      'En çok ayrılan taşıyıcı ' + p.reservedPeak + '/' + s.discovery.waveSize + '. Şu an ayrılan ' + reserved + '.');
    $('parallelRows').replaceChildren(...rows.map(({h,c,members,label})=>{
      const tr=document.createElement('tr');
      const th=document.createElement('th');
      th.scope='row';
      th.textContent='K'+h.id+(!h.online ? ' (kapalı)' : '');
      tr.append(th);
      for (const value of [c?.id ?? '—',label,members.length]) tr.insertCell().textContent=value;
      return tr;
    }));
    const d=s.drones[selectedId-1], hint=cohortHint(d);
    $('parallelSelected').hidden=!hint;
    if (hint) text('parallelSelected',unit(d.id)+hint);
  }

  function dynamicReport() {
    const a=s.discovery?.dynamicCapacity;
    if (!s.dynamicCapacity || !a) return;
    const w=s.operation.parallel.workload,l=a.last;
    text('dynamicSummary','Ortak sınır ' + s.discovery.waveSize + ' taşıyıcı. İlk tur ve ağ bölünmesinde taban pay geçerlidir. Sayaçlar ayrılan bağımsız dalgaları kapsar.');
    text('dynamicDecisions',packetCount(a.decisions));
    text('dynamicBorrowed',packetCount(a.borrowed));
    text('dynamicMoves',packetCount(w?.adaptiveMoves ?? 0));
    text('dynamicLast',l ? 'Son karar: K' + l.hubId + ' · Taban pay ' + l.base +
      ' · Üst sınır ' + l.limit + ' · Ayrılan ' + l.amount + ' · Hazır ' + l.ready +
      ' · Bekleyen ' + l.backlog + '.' : 'Henüz kapasite kararı alınmadı.');
    text('dynamicWorkload',w ? packetCount(w.accepted) + '/' + packetCount(w.plans) +
      ' uyarlı dönüş planı seçildi. ' + packetCount(w.moves) + ' dönüş farklı kovana yönlendirildi. ' +
      'Öngörülen pil kazancı ' + decimal(w.forecastEnergySaved) +
      ' puan, toplam hazır olma kazancı ' + decimal(w.forecastReadySaved) +
      ' robot·sn (operasyon süresinden farklıdır).' : 'Henüz dönüş paylaşımı kaydı yok.');
    $('dynamicRows').replaceChildren(...s.hubs.map(h=>{
      const tr=document.createElement('tr');
      const th=document.createElement('th');
      th.scope='row';
      th.textContent='K'+h.id;
      tr.append(th);
      for (const n of [a.byHive[h.id-1],a.peakByHive[h.id-1],w?.incoming[h.id-1] ?? 0,w?.outgoing[h.id-1] ?? 0]) {
        tr.insertCell().textContent=packetCount(n);
      }
      return tr;
    }));
  }

  function predictiveReport() {
    if (!s.predictiveCharging) return;
    const e=s.energy?.predictive,d=s.operation.dispatch?.predictive,r=s.operation.earlyReturn;
    const n=value=>packetCount(value ?? 0), f=value=>decimal(value ?? 0);
    text('predictiveSummary','Dönüş ve görev planı sayıları seçilen / incelenen biçimindedir. ' +
      n(e?.guardRejected) + ' dönüş alternatifi güvenlik denetiminde elendi.');
    text('predictiveReturns',n(e?.accepted)+'/'+n(e?.plans));
    text('predictiveTasks',d ? n(d.accepted)+'/'+n(d.evaluated) : '—');
    text('predictiveQueues',n(e?.queueReorders));
    text('predictiveForecast','Dönüş planı tahminleri · Toplam pil farkı '+f(e?.forecastEnergySaved)+
      ' puan · Hazır olma farkı '+f(e?.forecastReadySaved)+' robot·sn · Bitiş ufku farkları toplamı '+f(e?.forecastTailSaved)+' sn.');
    text('predictiveDispatch',d ? 'Görev planı tahminleri · Toplam en geç hazır olma farkı '+f(d.readySaved)+
      ' sn · Gidiş-dönüş pil farkı '+f(d.energySaved)+' puan.' : 'Uyarlı kalkış kapalı; görev planı karşılaştırması yok.');
    text('predictiveQueueNote','Şarj sırası tahminleri · Toplam kuyruk bitiş ufku farkı '+f(e?.forecastQueueTailSaved)+' sn.');
    text('predictiveEarlyReturn','Erken dönüş · '+n(r?.batches)+' grup, '+n(r?.robots)+
      ' taşıyıcı · '+n(r?.rejected)+' reddedilen kontrol.');
    text('predictiveAccuracy','Öngörülü şarj kaydı · '+n(e?.booked)+' oluşturulan, '+n(e?.used)+
      ' kullanılan · Ort. varış zamanı hatası '+(e?.used ? chargeTime(e.etaErrorTotal/e.used) : '—')+
      ' · En büyük hata '+(e?.used ? chargeTime(e.etaErrorMax) : '—')+'.');
    const tail=s.finished && !s.stranded && s.operation.lastDelivery!=null ? s.time-s.operation.lastDelivery : null;
    text('predictiveTail','Gerçek ölçüm · Son teslimden göreve hazır bitişe: '+chargeTime(tail)+
      (tail==null ? ' (operasyon tamamlanınca hesaplanır).' : '.'));
  }

  function fleetPlanReport() {
    if (!s.adaptiveFleet) return;
    const a=s.discovery.fleet,d=s.operation.dispatch?.fleet,lastCapacity=a?.last,lastDispatch=d?.last;
    const n=value=>packetCount(value ?? 0),f=value=>decimal(value ?? 0);
    const unavailable=s.mesh?.split || s.net.blackout;
    text('fleetPlanSummary','Kapasite ve görev sayıları seçilen / incelenen biçimindedir. ' +
      (unavailable ? 'Bağlantı kesik; mevcut veya yerel plan korunuyor.' :
        s.hubs.some(h=>!h.online) ? 'Kovan kapalı; mevcut plan korunuyor.' :
        'Tahmin uygun alternatif göstermediğinde mevcut plan korunur.'));
    text('fleetPlanCapacity',n(a?.accepted)+'/'+n(a?.evaluated));
    text('fleetPlanDispatch',n(d?.accepted)+'/'+n(d?.evaluated));
    text('fleetPlanLimit',n(s.discovery.waveSize));
    text('fleetPlanEstimates','Karar tahminlerinin toplamı · Kapasite '+f(a?.forecastSaved)+
      ' sn · Görev hazır olma '+f(d?.readySaved)+' sn · Görev pili '+f(d?.energySaved)+' puan.');
    text('fleetPlanHiveCounts','Seçilen kapasite kararları · '+[1,2,3].map(id=>'K'+id+' '+n(a?.byHive[id-1])).join(' · '));
    text('fleetPlanLastCapacity',lastCapacity ?
      'Son kapasite kararı · '+eventText({...lastCapacity,type:'fleetCapacity'}).join(' · ') :
      'Henüz alternatif kapasite seçilmedi.');
    text('fleetPlanLastDispatch',lastDispatch ?
      'Son görev kararı · '+eventText({...lastDispatch,type:'fleetDispatch'}).join(' · ') :
      'Henüz alternatif görev planı seçilmedi.');
    const done=s.finished && !s.stranded && s.operation.lastDelivery!=null;
    text('fleetPlanActual','Gerçek ölçüm · '+(done ? 'Son teslim ' : 'Şu ana kadarki son teslim ')+chargeTime(s.operation.lastDelivery)+
      ' · Göreve hazır bitiş '+chargeTime(done ? s.time : null)+
      ' · Teslim sonrası '+chargeTime(done ? s.time-s.operation.lastDelivery : null)+
      (done ? '.' : ' (operasyon tamamlanınca ölçülür).'));
  }

  function objectiveReport() {
    if (!s.multiObjective) return;
    const d=s.operation.dispatch?.multi,r=s.operation.multiReturn,q=s.energy?.multiQueue;
    const n=value=>packetCount(value ?? 0),f=value=>decimal(value ?? 0);
    text('objectiveDispatchCount',n(d?.accepted)+'/'+n(d?.evaluated));
    text('objectiveReturnCount',n(r?.accepted)+'/'+n(r?.evaluated));
    text('objectiveQueueCount',n(q?.accepted)+'/'+n(q?.evaluated));
    text('objectiveGuard','Güvenlik nedeniyle reddedilen dönüş seçeneği: '+n(r?.guardRejected)+'.');
    text('objectiveDispatchEstimates','Görev tahmini fark toplamı · Hazır olma '+f(d?.readySaved)+' sn · Pil '+f(d?.energySaved)+
      ' puan · Gecikme senaryosu '+f(d?.robustSaved)+' sn.');
    text('objectiveReturnEstimates','Dönüş tahmini fark toplamı · Bitiş '+f(r?.tailSaved)+' sn · Pil '+f(r?.energySaved)+
      ' puan · Hazır olma '+f(r?.readySaved)+' robot·sn · Son varış '+f(r?.arrivalSaved)+' sn.');
    text('objectiveQueueEstimates','Şarj sırası tahmini fark toplamı · Bitiş '+f(q?.tailSaved)+' sn · Hazır olma '+
      f(q?.readySaved)+' robot·sn · Gecikme senaryosu '+f(q?.robustSaved)+' sn.');
    for (const [id,value,type,label] of [
      ['objectiveLastDispatch',d,'objectiveDispatch','görev planı'],
      ['objectiveLastReturn',r,'objectiveReturn','dönüş planı'],
      ['objectiveLastQueue',q,'objectiveQueue','şarj sırası']]) {
      text(id,value?.last ? 'Son karar · '+eventText({...value.last,type}).join(' · ') :
        'Henüz alternatif '+label+' seçilmedi.');
    }
    const done=s.finished && !s.stranded && s.operation.lastDelivery!=null;
    const energy=(s.airspace?.energy ?? 0)+(s.peers?.channel?.energy?.total ?? 0);
    text('objectiveActual','Gerçek ölçüm · '+(done ? 'Son teslim ' : 'Şu ana kadarki son teslim ')+chargeTime(s.operation.lastDelivery)+
      ' · Göreve hazır bitiş '+chargeTime(done ? s.time : null)+
      ' · Teslim sonrası '+chargeTime(done ? s.time-s.operation.lastDelivery : null)+
      ' · Uçuş ve radyo '+energyPoints(energy)+' pil puanı'+
      (done ? '.' : ' (göreve hazır bitiş operasyon tamamlanınca ölçülür).'));
  }

  function balanceReport() {
    if (!s.chargeBalance) return;
    const b=s.energy?.balance,d=s.operation.dispatch?.balance,r=s.operation.balanceReturn;
    const n=value=>packetCount(value ?? 0),f=value=>objectiveNumber(value ?? 0);
    text('balanceDispatchCount',n(d?.accepted)+'/'+n(d?.evaluated));
    text('balanceReturnCount',n(r?.accepted)+'/'+n(r?.evaluated));
    text('balancePeak',chargeTime(b?.peak));
    text('balanceGuard','Güvenlik nedeniyle reddedilen dönüş: '+n(r?.guardRejected)+'.');
    const hives=(b?.byHive ?? []).map(h=>{
      const card=document.createElement('div');
      card.className='balanceHive';
      const capacity=h.busySeconds+h.idleSeconds;
      const use=capacity>0 ? Math.min(100,Math.max(0,100*h.busySeconds/capacity)) : null;
      const title=document.createElement('div');
      title.className='balanceHiveTitle';
      const name=document.createElement('strong');
      name.textContent='Kovan '+h.id;
      const usage=document.createElement('span');
      usage.textContent=use===null ? '—' : '%'+decimal(use);
      title.append(name,usage);
      const meter=document.createElement('progress');
      meter.max=100;
      meter.value=use ?? 0;
      meter.setAttribute('aria-label','Kovan '+h.id+' şarj noktası kullanım oranı');
      if (use===null) meter.setAttribute('aria-valuetext','Henüz ölçüm yok');
      const line=(label,value)=>{
        const row=document.createElement('div');
        row.className='balanceHiveRow';
        const key=document.createElement('span'),val=document.createElement('b');
        key.textContent=label;val.textContent=value;row.append(key,val);return row;
      };
      card.append(title,meter,
        line('Mevcut iş',f(h.work)+' nokta·sn'),
        line('En yüksek iş',f(h.peakWork)+' nokta·sn'),
        line('En uzun sıra',n(h.peakQueue)+' robot'),
        line('Dolu nokta süresi',f(h.busySeconds)+' nokta·sn'),
        line('Boş nokta süresi',f(h.idleSeconds)+' nokta·sn'),
        line('Tahmini hazır olma',chargeTime(h.ready)));
      return card;
    });
    $('balanceHives').replaceChildren(...hives);
    text('balanceMeasurements',n(b?.samples)+' yük ölçümü'+(Number.isFinite(b?.last?.time) ?
      ' · Son örnek: '+chargeTime(b.last.time) : '')+(b?.last?.hiveId!=null ?
      ' · En yoğun K'+b.last.hiveId+' · '+chargeTime(b.last.workPerPort)+'/nokta' : '')+'.');
    text('balanceDispatchEstimates','Görev tahmini fark toplamı · Hazır olma '+f(d?.readySaved)+
      ' sn · Nokta yükü '+f(d?.loadSaved)+' sn · Pil '+f(d?.energySaved)+' puan.');
    text('balanceReturnEstimates','Dönüş tahmini fark toplamı · Bitiş '+f(r?.tailSaved)+' sn · Pil '+
      f(r?.energySaved)+' puan · Hazır olma '+f(r?.readySaved)+' robot·sn · Son varış '+f(r?.arrivalSaved)+' sn.');
    text('balanceLastDispatch',d?.last ? 'Son karar · '+eventText({...d.last,type:'balanceDispatch'}).join(' · ') :
      'Henüz alternatif görev planı seçilmedi.');
    text('balanceLastReturn',r?.last ? 'Son karar · '+eventText({...r.last,type:'balanceReturn'}).join(' · ') :
      'Henüz alternatif dönüş planı seçilmedi.');
    const done=s.finished && !s.stranded && s.operation.lastDelivery!=null;
    const energy=(s.airspace?.energy ?? 0)+(s.peers?.channel?.energy?.total ?? 0);
    text('balanceActual','Gerçek ölçüm · '+(done ? 'Son teslim ' : 'Şu ana kadarki son teslim ')+chargeTime(s.operation.lastDelivery)+
      ' · Göreve hazır bitiş '+chargeTime(done ? s.time : null)+
      ' · Teslim sonrası '+chargeTime(done ? s.time-s.operation.lastDelivery : null)+
      ' · Uçuş ve radyo '+energyPoints(energy)+' pil puanı'+
      (done ? '.' : ' (göreve hazır bitiş operasyon tamamlanınca ölçülür).'));
  }

  function relocationReport() {
    if (!s.relocation) return;
    const r=s.operation.relocation;
    const n=value=>packetCount(value ?? 0),f=value=>objectiveNumber(value ?? 0);
    text('relocationCount',n(r?.accepted)+'/'+n(r?.evaluated));
    text('relocationArrivals',n(r?.arrived)+'/'+n(r?.active));
    text('relocationRejected',n(r?.rejected)+'/'+n(r?.failed));
    text('relocationCost','Ölçülen yer değiştirme maliyeti · '+energyPoints(r?.energy ?? 0)+' pil puanı · '+f(r?.seconds)+
      ' tamamlanan/sonlanan robot·sn · Eş zamanlı en fazla '+n(r?.peak)+' yer değiştirme.');
    text('relocationForecast','Seçilen planların tahmini hazırlık farkı toplamı: '+chargeTime(r?.readySaved ?? 0)+'.');
    if (s.relocationEfficiency) {
      text('relocationDeferred',n(r?.deferred));
      text('relocationPlannedEnergy',Number.isFinite(r?.plannedEnergy) ? energyPoints(r.plannedEnergy)+' puan' : '—');
      text('relocationTailSaved',Number.isFinite(r?.forecastTailSaved) ? chargeTime(r.forecastTailSaved) : '—');
    }
    text('relocationLast',r?.last ? 'Son kayıt · '+chargeTime(r.last.time)+' · '+eventText(r.last).join(' · ') :
      'Henüz uygun bir yer değiştirme başlatılmadı.');
  }

  function energyReport() {
    const e=s.energy;
    if (!e) return;
    text('energySummary','Görev ihtiyacına göre kalkış · ' + e.topups + ' ek dolum · ' +
      decimal(e.added) + ' pil puanı yüklendi.');
    text('partialCharges',packetCount(e.partial));
    text('earlyDepartures',packetCount(e.early));
    text('reservedCharges',packetCount(e.reservations.size));
    text('energyBookings',e.booked + ' oluşturulan · ' + e.used + ' kullanılan · ' + e.cancelled +
      ' iptal edilen rezervasyon · ' + e.switched + ' yuva değişimi · ' + e.moved + ' farklı kovana dönüş.');
    text('energyForecast',s.finished && !s.stranded ? 'Göreve hazır bitiş ' + chargeTime(s.time) +
      ' · Aynı şarj noktalarıyla tahmini tam dolum ' + chargeTime(e.fullAt) + '.' :
      'Tam dolum tahmini operasyon tamamlandığında hesaplanır.');
    const chosen=s.drones[selectedId-1];
    $('selectedReservation').hidden=!chosen;
    if (chosen) text('selectedReservation',unit(chosen.id)+chargeHint(chosen));
    const bookings=[...e.reservations].sort((a,b)=>a[1].start-b[1].start || a[0]-b[0]);
    const make=(label)=> {
      const li=document.createElement('li');
      li.textContent=label;
      return li;
    };
    $('reservationList').replaceChildren(...(bookings.length ? bookings.map(([id,r])=>make(unit(id)+' · '+bookingText(r))) :
      [make('Aktif şarj rezervasyonu yok.')]));
    $('reservationDetails').open=bookings.length>0;
    if (s.priority) {
      const p=s.priority;
      text('prioritySummary',p.reported + ' bildirilen · ' + p.waiting + ' atama bekleyen · ' + p.assigned +
        ' görevde · ' + p.delivered + ' teslim edilen sağlık kapsülü.');
      text('priorityFirst',chargeTime(p.first));
      text('priorityLast',chargeTime(p.last));
      text('priority300',p.by300);
      text('priorityStats',p.waves + ' sağlık öncelikli dalga · ' + p.protected +
        ' korunan su veya gıda seçimi. Teslim sayısı fiziki teslimat kayıtlarına dayanır.');
    }
  }
  function networkReport() {
    const net = s.net;
    text('networkSummary', net.connected + '/' + (count - s.stats.failed) + ' bağlı · En çok ' +
      net.maxHops + ' atlama · ' + net.excluded + ' teklif pil nedeniyle elendi · ' +
      net.invalidated + ' iletim yarıda kaldı');
    if (s.charging) {
      const { returns, returning, waiting, charging, cycles, rejoined } = chargingState();
      const status = charging ? unit(charging.id) + ' şarjda ' + pct(charging.battery) : 'Şarj noktası boş';
      text('chargeSummary', status + ' · ' + returns + ' dönüş talebi · ' + returning + ' dönüşte · ' +
        waiting + ' sırada · ' + cycles + ' tam dolum · Şarjdan sonra ' + rejoined + ' uçuş');
    }
    if (s.discovery) {
      const { scoutCount, reported, pending, wave } = s.discovery;
      text('scoutSummary', policyName() + ' · ' + scoutCount + ' keşif robotu · ' +
        (count - s.stats.failed - scoutCount) + ' taşıyıcı · ' + reported + '/' + s.zones.length +
        ' bölge bildirildi · ' + wave + ' dalga' + (pending ? ' · ' + pending + ' kapsül için iletim bekleniyor' : ''));
      text('observationSummary',s.discovery.observed + ' yeni ihtiyaç · ' + s.discovery.repeated + ' tekrar gözlem' +
        (totalTasks() ? ' · İlk tespitten rapora ortalama ' + decimal(watch.reportWait / totalTasks()) +
          ' sn · En uzun ' + decimal(watch.oldestWait) + ' sn' : ''));
      function zoneRow(z,values) {
        const row = document.createElement('tr');
        const name = document.createElement('th');
        name.scope = 'row';
        name.textContent = z.id;
        name.style.color = 'var(--' + accents[z.id] + ')';
        row.append(name);
        for (const value of values) {
          row.insertCell().textContent = z.demand ? value : '—';
        }
        return row;
      }
      $('reportRows').replaceChildren(...s.zones.map(z =>
        zoneRow(z,[z.demand,z.assigned,z.delivered,decimal(z.signal)])));
      if (s.operation) {
        const duration = n => n === null ? '—' : decimal(n) + ' sn';
        $('serviceRows').replaceChildren(...s.zones.map(z => zoneRow(z,[
          duration(z.service.first),z.service.by300,duration(z.service.longestGap),
        ])));
      }
    }
    if (s.operation) {
      const op = s.operation;
      const { lastDelivery, dispatch } = op;
      parallelReport();
      dynamicReport();
      predictiveReport();
      fleetPlanReport();
      objectiveReport();
      balanceReport();
      relocationReport();
      energyReport();
      const lastHome = watch.lastHome;
      const complete = s.finished && !s.stranded;
      // A manual fault can remove the last returning carrier. Do not chart
      // an earlier wave's return as the time spent returning after delivery.
      const hasReturn = complete && lastHome != null && lastDelivery != null && lastHome >= lastDelivery;
      const seconds = n => n == null ? '—' : decimal(n) + ' sn';
      text('lastDropTime',seconds(lastDelivery));
      text('lastHomeTime',seconds(lastHome));
      text('afterHomeTime',complete && lastHome != null ? seconds(s.time-lastHome) : '—');
      const track = $('timingTrack');
      track.hidden = !hasReturn;
      if (hasReturn) {
        [lastDelivery,lastHome-lastDelivery,s.time-lastHome].forEach((n,i)=>{
          track.children[i].style.flexGrow = Math.max(0,n);
        });
      }
      text('timingNote',complete ? (hasReturn ? 'Son teslimden sonra dönüş ' + seconds(lastHome-lastDelivery) +
        ' sürdü. ' : 'Son teslimden sonra dönüş kaydı yok. ') + endTimeLabel() + ' · ' + seconds(s.time) + '.' :
        'Son teslim ve dönüş zamanları operasyon boyunca güncellenir. Dönüş sonrası süre, tüm teslimatlar ve şarj tamamlanınca hesaplanır.');
      if (dispatch) {
        text('dispatchWaves',dispatch.waves);
        text('dispatchPeak',dispatch.peak || '—');
        text('dispatchUnique',dispatch.unique);
        text('dispatchSummary',dispatch.waves ? (s.parallel ? 'Son hazırlanan dalga · ' : 'Son dalga · ') + dispatch.lastSize + ' taşıyıcı · ' +
          dispatchReasons[dispatch.reason] + '. ' + dispatch.adjusted + ' dalga sabit plana göre küçültüldü.' :
          'İlk dalga henüz planlanmadı.');
        const share = dispatch.lastShare;
        text('dispatchShare',share ? 'Yükleme öncesinde ' + dispatch.shared + ' görev için kalkış kovanı değişti. ' +
          'Son paylaşım · ' + decimal(share.time) + ' sn · K' + share.previousHubId + ' → K' +
          share.hubId + ' · ' + unit(share.robotId) + '.' : 'Henüz kovanlar arasında kalkış paylaşımı yapılmadı.');
      }
      const average = op.started ? decimal(op.waitTotal / op.started) + ' sn' : '—';
      text('maxHandover',watch.maxWait == null ? '—' : decimal(watch.maxWait) + ' sn');
      text('temporaryScans',s.discovery.temporaryScans);
      text('resumed',s.discovery.resumed);
      const pending = pendingAge();
      text('rescueSummary', $('drill').selectedOptions[0].textContent + ' · ' + s.stats.recovered +
        ' kurtarılan kapsül · ' + net.pending + ' bekleyen devir' +
        (pending === null ? '' : ' · En eski talep ' + decimal(pending) + ' sn · Ayrılan taşıyıcı ' + net.reservations.size) +
        (watch.skipped ? ' · ' + eventText(watch.skipped).join(' · ') : ''));
      if (s.hubs) {
        meshReport();
        text('hubSummary',$('hubTitle').textContent + ' · ' + op.reassigned + ' yeniden atama · ' +
          op.diversions + ' zorunlu rota değişimi · ' + op.activePorts + '/' + op.ports + ' şarj noktası açık');
        $('hubRows').replaceChildren(...s.hubs.map(h => {
          const row = document.createElement('tr');
          const name = document.createElement('th');
          name.scope = 'row';
          name.textContent = 'K' + h.id + (h.online ? '' : ' kapalı');
          row.append(name);
          for (const value of [h.departures,h.delivered,h.cycles,h.online ? h.docks.length + '/' + h.ports : '—',h.queue.length]) {
            row.insertCell().textContent = value;
          }
          return row;
        }));
      }
      if (s.peers) peerReport();
      if (s.airspace) {
        const a = s.airspace;
        text('airSummary',$('environment').selectedOptions[0].textContent + ' · ' + $('airState').textContent +
          ' · ' + windInfo(a.wind));
        text('airDistance',decimal(a.distance) + ' br');
        text('airEnergy',decimal(a.energy) + ' puan');
        text('airViolations',a.violations);
        text('airStats',a.detours + ' dolaylı rota · ' + a.rerouted +
          ' rota değişikliği · ' + (s.peers?.channel?.energy ? 'Buradaki uçuş tüketimine radyo dahil değildir.' :
          'Pil tüketimi, tüm robotların harcadığı yüzde puanlarının toplamıdır.'));
        if (a.altitude) {
          text('altitudeTitle','İrtifa ve enerji · ' + $('altitude').selectedOptions[0].textContent);
          text('peakAltitude',height(a.peakAltitude));
          text('overflights',a.overflights);
          text('verticalEnergy',decimal(a.verticalEnergy) + ' puan');
          text('verticalStats','Toplam yükselme ' + decimal(a.climb) + ' br · Toplam alçalma ' +
            decimal(a.descent) + ' br. Dikey mesafe ve tüketim, yukarıdaki toplamlara dahildir.');
          text('levelStats','Rota planları · ' + a.levels.map((z,i)=>z+' br’de '+a.levelCounts[i]).join(' · ') +
            '. Yeniden planlanan rotalar da sayılır.');
        }
      }
      text('portUsage',op.docks.length + ' / ' + (op.activePorts ?? op.ports));
      text('peakQueue',op.peakQueue + ' robot');
      text('maxWait',op.started ? decimal(op.maxWait) + ' sn' : '—');
      text('operationSummary',op.queue.length + ' robot sırada · Şarj öncesi ortalama bekleme ' + average +
        ' · ' + op.cycles + (s.energy ? ' dolum · ' : ' tam dolum · ') + op.sorties + ' kalkış · ' + op.reloads + ' yeni yük · ' +
        op.returns + ' dönüş');
    }
    $('networkReport').querySelector('details:not(#reservationDetails)').open = false;
    $('robotRows').replaceChildren(...s.drones.map(d => {
      const row = document.createElement('tr');
      const name = document.createElement('th');
      name.scope = 'row';
      name.textContent = unit(d.id);
      row.append(name);
      const battery = row.insertCell();
      battery.textContent = pct(d.battery);
      battery.className = d.battery < 20 ? 'lowPower' : '';
      row.insertCell().textContent = radioState(d);
      const jobs = [d.taskId,...d.queue].filter(id => id !== null);
      const labels = jobs.map(id => taskLabel(s.tasks[id - 1])).join(', ');
      const cell = row.insertCell();
      cell.textContent = (d.state === 'loading' ? 'Yüklemede · ' : '') + (transferState(d) || labels || service[d.state] || (s.discovery &&
        (discoveryState(d) || (d.state === 'done' && 'Teslim edildi'))) ||
        (s.charging && d.state === 'done' ? (d.target ? 'Teslim edildi' : 'Göreve hazır') : '—'));
      if (d.staged && (labels || service[d.state])) cell.textContent = 'Kalkış bekliyor · ' + cell.textContent;
      if (s.hubs && d.hubId) cell.textContent = 'K' + d.hubId + ' · ' + cell.textContent;
      if (d.role === 'scout' && d.state !== 'failed') cell.textContent = d.target + ' · ' + cell.textContent;
      if (s.airspace?.altitude) {
        const note = document.createElement('small');
        note.textContent = levelHint(d);
        cell.append(note);
      }
      if (s.energy && d.role==='carrier') {
        const note=document.createElement('small');
        note.textContent=(chargeHint(d)+cohortHint(d)).replace(/^ · /,'');
        if (note.textContent) cell.append(note);
      }
      if (d.charges || d.sorties) {
        const note = document.createElement('small');
        note.textContent = d.charges + (s.energy ? ' dolum' : ' tam dolum') + (s.operation ? ' · ' + d.sorties + ' taşıma uçuşu' : '');
        cell.append(note);
      }
      return row;
    }));
    $('networkReport').querySelector('.robotScroll').scrollTop = 0;
  }

  // The shortlist reflects the actual bids at handover, not current positions.
  function shortlist(event) {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'En iyi teklifler';
    const table = document.createElement('table');
    table.setAttribute('aria-label',event.target + ' bölgesindeki ' + event.taskId +
      ' numaralı görev için en iyi teklifler, simülasyon birimiyle');
    const head = table.createTHead().insertRow();
    const labels = s.net ? ['Robot','Toplam yol','Atlama','Kalan pil'] : ['Robot','Kalan yol','Kapsüle ek yol','Toplam'];
    for (const label of labels) {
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
      if (s.net) {
        row.insertCell().textContent = decimal(offer.cost);
        row.insertCell().textContent = offer.hops;
        row.insertCell().textContent = '%' + decimal(offer.remaining);
      } else {
        for (const value of [offer.load, offer.distance, offer.cost]) row.insertCell().textContent = decimal(value);
      }
    }
    details.append(summary,table);
    if (s.net) {
      const note = document.createElement('p');
      note.textContent = 'Yol, kapsülü alana kadar gidilecek mesafedir. Pil tahmini ' +
        (s.operation ? 'teslimatı ve kovana dönüşü içerir.' : 'teslimatı da içerir.');
      details.append(note);
    }
    return details;
  }

  // Long operations produce thousands of events. Page the snapshot in the
  // dialog while leaving every event available in the CSV.
  const hubChanges = new Set(['hubDown','hubUp','hubRejected','reassigned','diverted']);
  const meshEvents = new Set(['split','merged','localWave','localReport','syncWait']);
  const peerSafety = new Set(['peerFallback','peerPaused','peerResumed']);
  const peerEvents = new Set([...peerSafety,'peerRound','peerChoice','peerRelay','peerSwitch']);
  const groupEvents = new Set(['groupFormed','groupLeader','groupClosed','groupGuide',...Object.keys(electionLabels)]);
  const airEvents = new Set(['zoneClosed','zoneOpened','zoneRejected','hubRejected','rerouted','overflight','wind']);
  const chargeEvents = new Set(['chargeBooked','chargeCancelled','chargeResumed','charged','charging','waiting']);
  const dynamicEvents = new Set(['capacityShare','workloadMove']);
  const predictiveEvents = new Set(['predictiveDispatch','predictiveReturn','chargeQueueOptimized','earlyReturn']);
  const fleetPlanEvents = new Set(['fleetCapacity','fleetDispatch']);
  const objectiveEvents = new Set(['objectiveDispatch','objectiveReturn','objectiveQueue']);
  const balanceEvents = new Set(['balanceDispatch','balanceReturn']);
  const relocationEvents = new Set(['relocateStart','relocateArrive','relocateFailed']);
  const hubEvents = new Set([...hubChanges,...chargeEvents,...dynamicEvents,...predictiveEvents,...fleetPlanEvents,...objectiveEvents,...balanceEvents,...relocationEvents,'dispatchShare','returnPlan','returning','home','waiting','charging','chargeResumed','charged','loading']);
  const rescueEvents = new Set(['failed','skippedFailure','pending','handover','pickup','recovered',
    'replacement','resumed','stranded']);
  const eventLimit = 40, taskLimit = 100;
  let eventRows, taskRows, eventOffset, taskOffset;
  function historyPage(offset) {
    eventOffset = offset;
    const end = s.operation ? Math.min(offset + eventLimit,eventRows.length) : eventRows.length;
    $('newer').disabled = !offset;
    $('older').disabled = end === eventRows.length;
    text('eventRange',end ? (offset+1) + '–' + end + ' / ' + eventRows.length : '0');
    text('emptyLog',s.operation && $('eventGroup').value === 'groupFailover' ? 'Henüz arızada liderlik devredilmedi.' :
      s.operation && $('eventGroup').value === 'groupLeader' ? 'Henüz lider değişmedi.' :
      s.operation && $('eventGroup').value === 'peerSwitch' ? 'Henüz aracı değişmedi.' :
      s.operation && $('eventGroup').value === 'peerRelay' ?
      'Henüz bir plan için aktarılan mesaj kullanılmadı.' : s.operation ? 'Bu grupta henüz olay yok.' :
      s.discovery ? 'Keşif robotları ihtiyaçları tespit ettiğinde ilk raporlar burada görünecek.' :
      s.charging ? 'Henüz kayıt yok. Bir robot seçip pil kaybını veya kovana dönüşü deneyebilirsin.' :
      'Henüz arıza yok. Haritadan bir robot seçip devre dışı bırakabilirsin.');
    $('emptyLog').hidden = eventRows.length !== 0;
    $('history').replaceChildren(...eventRows.slice(offset,end).map(e => {
      const row = document.createElement('li');
      const stamp = document.createElement('span');
      stamp.textContent = decimal(e.time) + ' sn';
      const body = document.createElement('div');
      const [title, detail] = eventText(e,true);
      const name = document.createElement('strong');
      name.textContent = title;
      const info = document.createElement('span');
      info.textContent = detail + (Number.isFinite(e.cost) ? ' · Tahmini yol ' + decimal(e.cost) + ' br' : '') + handoverInfo(e);
      body.append(name, info);
      row.append(stamp, body);
      if (e.offers?.length) row.append(shortlist(e));
      return row;
    }));
    $('history').scrollTop = 0;
  }

  function filterHistory() {
    const group = $('eventGroup').value;
    eventRows = s.events.filter(e => {
      if (!s.operation || group === 'all') return true;
      if (group === 'peers') return peerEvents.has(e.type);
      if (group === 'peerSafety') return peerSafety.has(e.type);
      if (group === 'groups') return groupEvents.has(e.type);
      if (group === 'elections') return Boolean(electionLabels[e.type]);
      if (group === 'fleetplan') return fleetPlanEvents.has(e.type);
      if (group === 'objective') return objectiveEvents.has(e.type);
      if (group === 'chargebalance') return balanceEvents.has(e.type);
      if (group === 'relocation') return relocationEvents.has(e.type);
      if (group === 'predictive') return predictiveEvents.has(e.type);
      if (group === 'dynamic') return dynamicEvents.has(e.type);
      if (group === 'parallel') return ['wave','loading','cohortComplete'].includes(e.type) && e.hubId!=null;
      if (group === 'energy') return chargeEvents.has(e.type) || (e.type==='sortie' && e.partial);
      if (group === 'priority') return e.type==='priorityWave' || (e.target==='A' &&
        ['reported','sortie','delivered'].includes(e.type));
      if (group === 'dispatchShare') return e.type === 'dispatchShare';
      if (group === 'groupFailover') return e.type === 'groupLeader' && e.reason === 'failed';
      if (group === 'peerRelay' || group === 'peerSwitch' || group === 'groupLeader') return e.type === group;
      if (group === 'air') return airEvents.has(e.type) || (e.type === 'stranded' && e.reason === 'noRoute');
      if (group === 'mesh') return meshEvents.has(e.type);
      if (group === 'switches') return hubChanges.has(e.type);
      if (group === 'hub') return hubEvents.has(e.type);
      if (group === 'rescue') return rescueEvents.has(e.type);
      return !groupEvents.has(e.type) && !peerEvents.has(e.type) && !airEvents.has(e.type) && !hubEvents.has(e.type) && e.type !== 'delivered' && e.type !== 'sortie';
    }).reverse();
    historyPage(0);
  }

  function taskPage(offset) {
    taskOffset = offset;
    const end = Math.min(offset+taskLimit,taskRows.length);
    $('taskControls').hidden = taskRows.length <= taskLimit;
    $('taskBack').disabled = !offset;
    $('taskNext').disabled = end === taskRows.length;
    text('taskRange',end ? (offset+1) + '–' + end + ' / ' + taskRows.length : '0');
    $('assignments').replaceChildren(...taskRows.slice(offset,end).map(t => {
      const row = document.createElement('tr');
      const label = document.createElement('th');
      label.scope = 'row';
      label.textContent = taskLabel(t) + (s.hubs && t.hubId ? ' · K' + t.hubId : '');
      label.style.color = 'var(--' + accents[t.target] + ')';
      row.append(label);
      if (t.transfers) row.className = 'transferred';
      for (const value of [s.discovery ? t.wave ?? '—' : t.bids, unit(t.originalOwner), unit(t.owner), taskState(t)]) {
        row.insertCell().textContent = value;
      }
      return row;
    }));
  }

  $('newer').addEventListener('click',() => historyPage(eventOffset - eventLimit));
  $('older').addEventListener('click',() => historyPage(eventOffset + eventLimit));
  $('eventGroup').addEventListener('change',filterHistory);
  $('taskBack').addEventListener('click',() => taskPage(taskOffset - taskLimit));
  $('taskNext').addEventListener('click',() => taskPage(taskOffset + taskLimit));

  // The report is a snapshot, so opening it cannot race a moving assignment.
  function openLedger() {
    openDialog($('ledger'));
    if (s.net) networkReport();
    const action = s.charging ? 'yeniden atama' : 'devir';
    text('ledgerStats',clock(s.time) + ' · ' + s.stats.delivered + '/' + (objective() || '—') +
      ' teslim · ' + s.stats.handovers + ' ' + action +
      (s.discovery ? '' : ' · İlk dağıtımda ' + initialBids + ' teklif'));
    $('eventGroup').value = s.relocation ? 'relocation' : s.chargeBalance ? 'chargebalance' : s.multiObjective ? 'objective' : s.adaptiveFleet ? 'fleetplan' : s.predictiveCharging ? 'predictive' : s.dynamicCapacity ? 'dynamic' : s.parallel ? 'parallel' : s.energy ? 'energy' : s.groups ? (s.groups.failovers ? 'groupFailover' : s.election ? 'elections' : s.groups.changes ? 'groupLeader' : 'groups') :
      s.peers?.channel?.adaptive?.switches ? 'peerSwitch' :
      usesRelay() && s.peers.channel.usedRelay ? 'peerRelay' :
      s.peers ? 'peers' : s.airspace ? 'air' : meshActive() ? 'mesh' : s.drill === 'hub' ? 'switches' :
      s.operation && s.drill !== 'none' ? 'rescue' : 'mission';
    filterHistory();
    taskRows = s.tasks.slice().sort((a,b) => (b.status === 'open') - (a.status === 'open') ||
      b.transfers - a.transfers || a.id - b.id);
    taskPage(0);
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
      (s.tasks ? ';devre_disi;' + (s.charging ? 'yeniden_atama' : 'devir') + ';kurtarilan;sirada;sahipsiz;olaylar' : '') +
      (s.net ? ';pil_profili;otomatik_kesinti;kesinti;bagli;saglikli;en_cok_atlama;ortalama_pil_yuzde;pil_nedeniyle_elenen;radyosu_kapali' : '') +
      (s.charging ? ';donus_talebi;donuste;sarj_sirasi;sarjdaki_robot;sarjdaki_pil_yuzde;tam_dolum;sarj_sonrasi_ucus' : '') +
      (s.discovery ? ';dagitim;otomatik_artis;kesif_robotu;tasiyici;bildirilen_bolge;iletim_bekleyen_kapsul;dalga;bildirilen_ihtiyac;atama_bekleyen' +
        s.zones.map(({id}) => ['tespit','ihtiyac','gorevde','oncelik','sinyal'].map(k => ';'+id+'_'+k).join('')).join('') : '') +
      (s.operation ? ';kapsul_hedefi;sarj_noktasi;sarjda;sarj_sirasi;en_uzun_sira;baslayan_sarj;toplam_bekleme_sn;en_uzun_bekleme_sn' +
        ';donuste;kovana_donus;' + (s.energy ? 'sarj_dongusu' : 'tam_dolum') + ';yuklemede;tasiyici_kalkisi;yeni_yukle_kalkis;son_teslim_sn' +
        ';ariza_deneyi;bekleyen_devir;bekleyen_en_eski_devir_sn;ayrilan_tasiyici;en_uzun_devir_sn;gecici_kesif;role_donus' +
        ';A_atlama;B_atlama;C_atlama' : '') +
      (s.discovery ? ';yeni_ihtiyac;tekrar_gozlem;ariza_atlandi;ortalama_rapor_bekleme_sn;en_uzun_rapor_bekleme_sn' : '') +
      (s.hubs ? ';kovan_modu;acik_sarj_noktasi;yeniden_atama;zorunlu_rota_degisimi' +
        s.hubs.map(h => ['acik','kapasite','sarjda','sira','park','kalkis','teslim','dolum']
          .map(key => ';K' + h.id + '_' + key).join('')).join('') : '') +
      (s.airspace ? ';' + airColumns.join(';') : '') +
      (s.airspace?.altitude ? ';' + altitudeColumns.join(';') : '') +
      (s.peers ? ';' + peerColumns.join(';') : '') +
      (s.peers?.channel ? ';' + channelColumns.join(';') : '') +
      (s.peers?.channel?.adaptive ? ';' + adaptiveColumns.join(';') : '') +
      (s.peers?.channel?.energy ? ';' + energyColumns.join(';') : '') +
      (count > 100 ? ';dalga_kapasitesi' : '') +
      (s.groups ? ';' + groupColumns.join(';') : '') +
      (s.election ? ';' + electionColumns.join(';') : '') +
      (s.operation?.dispatch ? ';' + dispatchColumns.join(';') : '') +
      (s.energy ? ';' + chargeColumns.join(';') : '') +
      (s.priority ? ';' + priorityColumns.join(';') : '') +
      (s.operation?.parallel ? ';' + parallelColumns.join(';') : '') +
      (s.dynamicCapacity ? ';' + dynamicColumns.join(';') : '') +
      (s.predictiveCharging ? ';' + predictiveColumns.join(';') : '') +
      (s.adaptiveFleet ? ';' + fleetPlanColumns.join(';') : '') +
      (s.multiObjective ? ';' + objectiveColumns.join(';') : '') +
      (s.chargeBalance ? ';' + balanceColumns.join(';') : '') +
      (s.relocation ? ';' + relocationColumns.join(';') : '') +
      (s.relocationEfficiency ? ';' + relocationEfficiencyColumns.join(';') : '') +
      (meshActive() ? ';' + meshColumns.join(';') : '');
    const lines = samples.slice();
    if (lines.at(-1)[3] !== decimal(s.time)) lines.push(sampleRow());
    const legacy = s.mesh && !meshActive();
    const csv = [header,...lines.map(row => (legacy ? row.slice(0,-meshColumns.length) : row).join(';'))].join('\r\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['\ufeff',csv], {type:'text/csv;charset=utf-8'}));
    link.download = 'HiveFlow-' + s.scenario + '-' + count + '-' + s.mode +
      (s.airspace ? '-' + s.airspace.mode : '') +
      (s.airspace?.altitude ? '-' + s.airspace.altitude : '') +
      (s.peers ? '-local' : '') +
      (s.peers?.channel ? '-' + [s.peers.channel.mode,s.peers.channel.delayMs + 'ms',
        s.peers.channel.loss + 'pct',s.peers.channel.seed].join('-') : '') +
      (s.peers?.channel?.energy ? '-power' : '') +
      (s.groups ? '-groups' : '') +
      (s.election && s.drill !== 'election' ? '-election' : '') +
      (s.operation?.dispatch ? '-waves' : '') +
      (s.energy ? '-mission-charge' : '') + (s.priority ? '-urgent' : '') +
      (s.operation?.parallel ? '-parallel' : '') +
      (s.dynamicCapacity && s.drill!=='dynamic' ? '-dynamic' : '') +
      (s.predictiveCharging && s.drill!=='predictive' ? '-predictive' : '') +
      (s.adaptiveFleet && s.drill!=='fleetplan' ? '-fleetplan' : '') +
      (s.multiObjective && s.drill!=='objective' ? '-objective' : '') +
      (s.chargeBalance && s.drill!=='chargebalance' ? '-chargebalance' : '') +
      (s.relocation && !['relocation','relocationefficiency'].includes(s.drill) ? '-relocation' : '') +
      (s.relocationEfficiency && s.drill!=='relocationefficiency' ? '-relocationefficiency' : '') +
      (s.hubs ? '-' + s.hiveMode : '') + (s.operation && s.drill !== 'none' ? '-' + s.drill : '') +
      (meshActive() && !mergeTime() ? '-partition' : '') + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href),2000);
  });

  reset();
})();
