const $ = (id) => document.getElementById(id);

const STAGES = [
  ['script', '理解故事'],
  ['voice', '合成配音'],
  ['score', '生成配乐'],
  ['render', '逐帧渲染'],
  ['compose', '合成成片'],
  ['assert', '硬断言自检'],
];

const stagesEl = $('stages');
stagesEl.innerHTML = STAGES.map(
  ([key, label], i) =>
    `<div class="stage" data-key="${key}"><div class="n">${String(i + 1).padStart(2, '0')}</div><div class="t">${label}</div></div>`,
).join('');

function setStage(key, label) {
  for (const el of stagesEl.children) {
    const k = el.dataset.key;
    const order = STAGES.findIndex(([s]) => s === k);
    const current = STAGES.findIndex(([s]) => s === key);
    el.classList.toggle('active', order === current);
    el.classList.toggle('done', order < current);
    if (order === current && label) el.querySelector('.t').textContent = label;
  }
}

function finishStages() {
  for (const el of stagesEl.children) {
    el.classList.remove('active');
    el.classList.add('done');
  }
}

function setStatus(text, mode) {
  $('status-text').textContent = text;
  const meta = document.querySelector('.meta');
  meta.className = `meta ${mode ?? ''}`;
}

const fmt = (ms) => {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
};

let source = null;

function reset() {
  $('script-body').innerHTML = '<p class="placeholder">正在思考…</p>';
  $('timeline-body').innerHTML = '<p class="placeholder">等待配音…</p>';
  $('assert-body').innerHTML = '';
  $('player').classList.add('hidden');
  $('result-placeholder').classList.remove('hidden');
  $('result-placeholder').textContent = '还没有成片';
  $('progress-wrap').classList.add('hidden');
  $('progress-bar').style.width = '0%';
  for (const el of stagesEl.children) el.classList.remove('active', 'done');
}

function setBusy(busy) {
  $('go').disabled = busy;
  $('golden').disabled = busy;
}

function start(params) {
  if (source) source.close();
  reset();
  setBusy(true);
  setStatus('生成中', 'busy');

  source = new EventSource(`/api/generate?${params.toString()}`);

  source.addEventListener('stage', (e) => {
    const { key, label } = JSON.parse(e.data);
    setStage(key, label);
  });

  source.addEventListener('log', (e) => {
    const { message } = JSON.parse(e.data);
    const body = $('script-body');
    if (body.querySelector('.placeholder')) body.innerHTML = '';
    const p = document.createElement('div');
    p.className = 'log';
    p.textContent = `· ${message}`;
    body.append(p);
    body.scrollTop = body.scrollHeight;
  });

  source.addEventListener('script', (e) => {
    const data = JSON.parse(e.data);
    const body = $('script-body');
    body.innerHTML = '';
    for (const [i, shot] of data.shots.entries()) {
      const div = document.createElement('div');
      div.className = 'shot';
      div.style.animationDelay = `${i * 55}ms`;
      const lines = shot.lines
        .map((l) => `<div class="line"><span class="who">${l.speaker}</span>${l.text}</div>`)
        .join('');
      div.innerHTML =
        `<div class="shot-head">${shot.id} · ${shot.camera} · ${shot.location} · ${shot.characters.join(' ')}</div>` +
        (lines || '<div class="line" style="color:var(--text-dim)">（无台词）</div>');
      body.append(div);
    }
    setStatus(`《${data.title}》· ${data.provider}`, 'busy');
  });

  source.addEventListener('timeline', (e) => {
    const data = JSON.parse(e.data);
    const body = $('timeline-body');
    body.innerHTML = '';
    for (const [i, l] of data.lines.entries()) {
      const div = document.createElement('div');
      div.className = 'cue';
      div.style.animationDelay = `${i * 45}ms`;
      div.innerHTML =
        `<span class="tc">${fmt(l.startMs)}</span><span class="who">${l.speaker}</span><span>${l.text}</span>`;
      body.append(div);
    }
    const foot = document.createElement('div');
    foot.className = 'log';
    foot.style.marginTop = '10px';
    foot.textContent = `共 ${(data.totalMs / 1000).toFixed(2)} 秒 · ${data.frames} 帧 @ ${data.fps}fps`;
    body.append(foot);
  });

  source.addEventListener('score', (e) => {
    const { tracks } = JSON.parse(e.data);
    const body = $('timeline-body');
    for (const t of tracks) {
      const div = document.createElement('div');
      div.className = 'log';
      div.textContent = `♪ ${t.kind} @${fmt(t.delayMs)} ${t.label}`;
      body.append(div);
    }
  });

  source.addEventListener('progress', (e) => {
    const { done, total } = JSON.parse(e.data);
    $('progress-wrap').classList.remove('hidden');
    $('result-placeholder').classList.add('hidden');
    $('progress-bar').style.width = `${(done / total) * 100}%`;
    $('progress-label').textContent = `${done} / ${total} 帧`;
  });

  source.addEventListener('assert', (e) => {
    const { results } = JSON.parse(e.data);
    $('assert-body').innerHTML = results
      .map(
        (r) =>
          `<div class="assert ${r.ok ? '' : 'bad'}"><span class="mark">${r.ok ? '✓' : '✗'}</span>` +
          `<span class="name">${r.name}</span><span>${r.detail}</span></div>`,
      )
      .join('');
  });

  source.addEventListener('done', (e) => {
    const data = JSON.parse(e.data);
    finishStages();
    $('progress-wrap').classList.add('hidden');
    $('result-placeholder').classList.add('hidden');
    const player = $('player');
    player.src = data.video;
    player.classList.remove('hidden');
    setStatus(data.allPass ? `《${data.title}》生成完毕` : `《${data.title}》有断言未通过`, data.allPass ? 'done' : 'fail');
    setBusy(false);
    source.close();
    source = null;
  });

  source.addEventListener('error', (e) => {
    let message = '连接中断';
    try {
      message = JSON.parse(e.data).message;
    } catch {
      /* EventSource 自身的网络错误没有 data */
    }
    $('result-placeholder').classList.remove('hidden');
    $('result-placeholder').innerHTML = `<span class="error">${message}</span>`;
    setStatus('失败', 'fail');
    setBusy(false);
    if (source) source.close();
    source = null;
  });
}

function commonParams() {
  const p = new URLSearchParams();
  p.set('jank', $('jank').value);
  p.set('quality', document.querySelector('input[name=quality]:checked').value);
  if ($('offline').checked) p.set('offline', '1');
  return p;
}

$('jank').addEventListener('input', () => {
  $('jank-value').textContent = $('jank').value;
});

$('go').addEventListener('click', () => {
  const story = $('story').value.trim();
  if (!story) {
    $('story').focus();
    return;
  }
  const p = commonParams();
  p.set('story', story);
  start(p);
});

$('golden').addEventListener('click', () => {
  const p = commonParams();
  p.set('golden', '1');
  start(p);
});
