/** 手机拍照导入页：服务端托管的单文件 HTML（无框架、无外部资源）。 */

export function renderMobilePage(): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="dark">
<title>拍照导入题目 · Motive Studio</title>
<style>
  :root {
    --bg: #0f1513;
    --panel: #192321;
    --border: #2d3d38;
    --primary: #2dd4bf;
    --text: #e8f1ee;
    --muted: #7b918a;
    --danger: #f87171;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
  html { -webkit-text-size-adjust: 100%; }
  body {
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    min-height: 100vh;
    padding: 20px 16px 120px;
  }
  .top { padding-bottom: 16px; }
  .brand { font-size: 12px; letter-spacing: 2px; color: var(--muted); text-transform: uppercase; }
  h1 { font-size: 22px; margin-top: 4px; }
  .sub { font-size: 13px; color: var(--muted); margin-top: 4px; }
  section { margin-bottom: 16px; }
  h2 { font-size: 16px; margin: 20px 0 8px; }
  .hidden { display: none !important; }
  .thumbs { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin-bottom: 12px; }
  .thumb { position: relative; border: 1px solid var(--border); border-radius: 10px; overflow: hidden; background: var(--panel); }
  .thumb img { display: block; width: 100%; height: 130px; object-fit: cover; cursor: pointer; }
  .thumb-del {
    position: absolute; top: 6px; right: 6px;
    width: 30px; height: 30px; border-radius: 8px;
    border: none; background: rgba(15, 21, 19, 0.8); color: var(--text);
    font-size: 16px; line-height: 1;
  }
  .thumb-crop {
    position: absolute; top: 6px; left: 6px;
    width: 30px; height: 30px; border-radius: 8px;
    border: none; background: rgba(15, 21, 19, 0.8); color: var(--text);
    display: flex; align-items: center; justify-content: center;
  }
  #crop-overlay {
    position: fixed; inset: 0; z-index: 50;
    display: flex; flex-direction: column;
    background: rgba(11, 16, 15, 0.94);
  }
  .crop-head {
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    padding: 12px 14px;
  }
  .crop-title { font-size: 15px; font-weight: 600; }
  .crop-cancel {
    border: 1px solid var(--border); background: transparent; color: var(--text);
    border-radius: 8px; padding: 8px 12px; font-size: 13px;
  }
  .crop-done {
    border: none; background: var(--primary); color: #0f1513;
    border-radius: 8px; padding: 8px 14px; font-size: 13px; font-weight: 600;
  }
  .crop-done:disabled { opacity: 0.45; }
  .crop-stage {
    position: relative; flex: 1; min-height: 0; overflow: hidden;
    touch-action: none; user-select: none; -webkit-user-select: none;
  }
  .crop-stage img { position: absolute; display: block; pointer-events: none; }
  #crop-box {
    position: absolute; border: 1px solid var(--primary);
    cursor: move;
    transform-origin: center;
  }
  .crop-mask { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .crop-stem {
    position: absolute; top: -26px; left: 50%; width: 1px; height: 26px;
    background: var(--primary); pointer-events: none;
  }
  .crop-handle {
    position: absolute; width: 22px; height: 22px; border-radius: 50%;
    background: var(--primary); border: 2px solid rgba(11, 16, 15, 0.55);
  }
  .crop-handle[data-h="nw"] { top: -11px; left: -11px; cursor: nwse-resize; }
  .crop-handle[data-h="rotate"] { top: -37px; left: 50%; margin-left: -11px; cursor: grab; }
  .crop-handle[data-h="n"] { top: -11px; left: 50%; margin-left: -11px; cursor: ns-resize; }
  .crop-handle[data-h="ne"] { top: -11px; right: -11px; cursor: nesw-resize; }
  .crop-handle[data-h="e"] { top: 50%; right: -11px; margin-top: -11px; cursor: ew-resize; }
  .crop-handle[data-h="se"] { bottom: -11px; right: -11px; cursor: nwse-resize; }
  .crop-handle[data-h="s"] { bottom: -11px; left: 50%; margin-left: -11px; cursor: ns-resize; }
  .crop-handle[data-h="sw"] { bottom: -11px; left: -11px; cursor: nesw-resize; }
  .crop-handle[data-h="w"] { top: 50%; left: -11px; margin-top: -11px; cursor: ew-resize; }
  .crop-hint { font-size: 12px; color: var(--muted); text-align: center; padding: 10px 14px 18px; }
  .pick-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 12px; }
  button { font-family: inherit; cursor: pointer; }
  .pick {
    min-height: 48px; border-radius: 10px;
    border: 1px solid var(--border); background: var(--panel); color: var(--text);
    font-size: 15px;
  }
  .primary {
    width: 100%; min-height: 48px; border-radius: 10px; border: none;
    background: var(--primary); color: #0f1513; font-size: 16px; font-weight: 600;
  }
  .primary:disabled { opacity: 0.45; }
  .hint { font-size: 12px; color: var(--muted); margin-top: 8px; text-align: center; }
  .progress { text-align: center; padding: 48px 0; }
  .spinner {
    width: 32px; height: 32px; margin: 0 auto 14px;
    border: 3px solid var(--border); border-top-color: var(--primary);
    border-radius: 50%; animation: spin 0.9s linear infinite;
  }
  @keyframes spin { to { transform: rotate(360deg); } }
  .q-card { border: 1px solid var(--border); border-radius: 10px; background: var(--panel); padding: 12px; margin-bottom: 10px; }
  .preview-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 20px 0 8px; }
  .preview-head h2 { margin: 0; }
  .preview-head .pick { min-height: 40px; padding: 0 14px; font-size: 14px; }
  .q-head { display: flex; align-items: center; gap: 10px; font-size: 14px; color: var(--muted); min-height: 24px; }
  .q-head input[type="checkbox"] { width: 20px; height: 20px; accent-color: var(--primary); }
  .q-card textarea {
    width: 100%; margin-top: 10px; min-height: 110px; resize: vertical;
    border: 1px solid var(--border); border-radius: 8px; background: var(--bg);
    color: var(--text); font-size: 16px; line-height: 1.6; padding: 10px;
    font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  }
  .target { border: 1px solid var(--border); border-radius: 10px; background: var(--panel); padding: 14px; }
  .sub-inline { font-size: 12px; font-weight: 400; color: var(--muted); }
  .prompt-box textarea {
    width: 100%; min-height: 72px; resize: vertical;
    border: 1px solid var(--border); border-radius: 8px; background: var(--bg);
    color: var(--text); font-size: 16px; line-height: 1.5; padding: 10px;
    font-family: inherit;
  }
  .radio { display: flex; align-items: center; gap: 10px; min-height: 44px; font-size: 15px; }
  .radio input[type="radio"] { width: 20px; height: 20px; accent-color: var(--primary); }
  select, .target input[type="text"] {
    width: 100%; min-height: 44px; border-radius: 8px; margin-bottom: 10px;
    border: 1px solid var(--border); background: var(--bg); color: var(--text);
    font-size: 16px; padding: 0 12px;
  }
  #commit-bar {
    position: fixed; left: 0; right: 0; bottom: 0;
    padding: 12px 16px calc(12px + env(safe-area-inset-bottom));
    background: rgba(15, 21, 19, 0.94); border-top: 1px solid var(--border);
  }
  .done { text-align: center; padding: 48px 0; }
  .done-icon {
    width: 56px; height: 56px; margin: 0 auto 16px; border-radius: 50%;
    background: rgba(45, 212, 191, 0.15); color: var(--primary);
    font-size: 28px; line-height: 56px;
  }
  .error {
    margin: 12px 0; padding: 12px; border-radius: 10px;
    border: 1px solid rgba(248, 113, 113, 0.4); background: rgba(248, 113, 113, 0.1);
    color: var(--danger); font-size: 14px;
  }
  .mono { font-variant-numeric: tabular-nums; }
</style>
</head>
<body>
<div class="top">
  <div class="brand">Motive Studio</div>
  <h1>拍照导入题目</h1>
  <p class="sub">拍摄题目图片，AI 识别后导入题组</p>
</div>

<section id="step-capture">
  <div id="thumbs" class="thumbs"></div>
  <div class="pick-row" id="pick-row">
    <button type="button" class="pick" id="btn-camera">拍照</button>
    <button type="button" class="pick" id="btn-gallery">相册选择</button>
  </div>
  <button type="button" class="primary" id="btn-extract" disabled>识别题目</button>
  <p class="hint" id="count-hint">已选 0 / 4 张，自动压缩后识别</p>
</section>

<section id="step-prompt">
  <h2>识别要求 <span class="sub-inline">可选，仅本次导入有效</span></h2>
  <div class="prompt-box">
    <textarea id="extra-prompt" placeholder="例如：只要第 5–8 题；只转写选择题"></textarea>
  </div>
</section>

<section id="step-target">
  <h2>导入位置</h2>
  <div class="target">
    <label class="radio"><input type="radio" name="target" value="existing" checked>加入已有题组</label>
    <div id="existing-wrap">
      <select id="group-select"></select>
    </div>
    <label class="radio"><input type="radio" name="target" value="new">新建题组</label>
    <div id="new-wrap" class="hidden">
      <input type="text" id="group-title" placeholder="题组名称（留空自动命名）">
    </div>
  </div>
</section>

<section id="step-progress" class="progress hidden">
  <div class="spinner"></div>
  <p id="progress-text">AI 识别中…</p>
</section>

<section id="step-preview" class="hidden">
  <div class="preview-head">
    <h2>识别结果 <span id="q-count" class="mono"></span></h2>
    <button type="button" class="pick" id="btn-reextract">重新识别</button>
  </div>
  <p class="sub">勾选需要导入的题目，内容可直接编辑</p>
  <div id="questions" style="margin-top: 12px;"></div>
</section>

<section id="step-done" class="done hidden">
  <div class="done-icon">✓</div>
  <h2>导入成功</h2>
  <p class="sub" id="done-msg"></p>
  <div style="margin-top: 24px;">
    <button type="button" class="primary" id="btn-again">再拍一页</button>
  </div>
</section>

<p id="error" class="error hidden"></p>

<div id="commit-bar" class="hidden">
  <button type="button" class="primary" id="btn-commit">导入 0 道题目</button>
</div>

<div id="crop-overlay" class="hidden">
  <div class="crop-head">
    <button type="button" class="crop-cancel" id="crop-cancel">取消</button>
    <span class="crop-title">裁剪图片</span>
    <button type="button" class="crop-done" id="crop-done" disabled>完成</button>
  </div>
  <div class="crop-stage" id="crop-stage">
    <img id="crop-img" alt="待裁剪图片">
    <svg id="crop-mask" class="crop-mask" aria-hidden="true">
      <path id="crop-mask-path" fill="rgba(11, 16, 15, 0.62)" fill-rule="evenodd"></path>
    </svg>
    <div id="crop-box">
      <span class="crop-stem"></span>
      <span class="crop-handle" data-h="rotate" aria-label="旋转选框"></span>
      <span class="crop-handle" data-h="nw"></span>
      <span class="crop-handle" data-h="n"></span>
      <span class="crop-handle" data-h="ne"></span>
      <span class="crop-handle" data-h="e"></span>
      <span class="crop-handle" data-h="se"></span>
      <span class="crop-handle" data-h="s"></span>
      <span class="crop-handle" data-h="sw"></span>
      <span class="crop-handle" data-h="w"></span>
    </div>
  </div>
  <p class="crop-hint" id="crop-hint">拖动选框调整区域，拖动圆点缩放，顶部圆点旋转，完成后替换原图</p>
</div>

<input type="file" id="file-camera" accept="image/*" capture="environment" multiple hidden>
<input type="file" id="file-gallery" accept="image/*" multiple hidden>

<script>
(function () {
  'use strict';
  var MAX_IMAGES = 20;
    var IMAGE_COUNT_WARN_THRESHOLD = 9;
  var MAX_EDGE = 1600;
  var MAX_BYTES = 4 * 1024 * 1024;
  var CROP_MIN = 48;
  var CROP_PAD = 16;
  var MAX_EXTRA_PROMPT = 2000;
  var token = new URLSearchParams(location.search).get('t') || '';
  var state = {
    status: 'idle',
    images: [],
    questions: [],
    groups: []
  };
  var crop = null; // 当前裁剪会话：{ index, initialized, rect, bounds, drag }

  function el(id) { return document.getElementById(id); }

  function showError(message) {
    var node = el('error');
    node.textContent = message;
    node.classList.remove('hidden');
  }
  function clearError() { el('error').classList.add('hidden'); }

  function setStatus(next) {
    state.status = next;
    el('step-capture').classList.toggle('hidden', next !== 'idle');
    el('step-prompt').classList.toggle('hidden', next !== 'idle' && next !== 'preview');
    el('step-target').classList.toggle('hidden', next !== 'idle' && next !== 'preview');
    el('step-progress').classList.toggle('hidden', next !== 'recognizing' && next !== 'committing');
    el('step-preview').classList.toggle('hidden', next !== 'preview');
    el('step-done').classList.toggle('hidden', next !== 'done');
    el('progress-text').textContent = next === 'committing' ? '导入中…' : 'AI 识别中…';
    updateCommitBar();
    clearError();
    window.scrollTo(0, 0);
  }

  function handleErr(err) {
    if (err && err.status === 403) {
      showError('访问凭证无效或已过期，请在桌面端重新扫码');
    } else {
      showError((err && err.message) || '请求失败，请重试');
    }
  }

  function api(path, options) {
    var config = options || {};
    var headers = { 'X-Mobile-Token': token };
    if (config.body) headers['Content-Type'] = 'application/json';
    return fetch(path, Object.assign({ headers: headers }, config)).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (!res.ok) {
          var err = new Error((body && body.message) || '请求失败');
          err.status = res.status;
          throw err;
        }
        return body;
      });
    });
  }

  function compressFile(file) {
    return new Promise(function (resolve, reject) {
      if (!/^image\\//.test(file.type)) { reject(new Error('仅支持图片文件')); return; }
      var reader = new FileReader();
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          var scale = Math.min(1, MAX_EDGE / Math.max(img.width, img.height));
          var w = Math.max(1, Math.round(img.width * scale));
          var h = Math.max(1, Math.round(img.height * scale));
          var canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          var dataUrl = canvas.toDataURL('image/jpeg', 0.82);
          var data = dataUrl.slice(dataUrl.indexOf(',') + 1);
          var bytes = Math.ceil(data.length * 3 / 4);
          if (bytes > MAX_BYTES) { reject(new Error('图片压缩后仍超过 4MB，请减少内容后重试')); return; }
          resolve({ mediaType: 'image/jpeg', data: data, preview: dataUrl });
        };
        img.onerror = function () { reject(new Error('图片读取失败')); };
        img.src = reader.result;
      };
      reader.onerror = function () { reject(new Error('图片读取失败')); };
      reader.readAsDataURL(file);
    });
  }

  function handleFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    var slots = MAX_IMAGES - state.images.length;
    if (slots <= 0) { showError('最多选择 ' + MAX_IMAGES + ' 张图片'); return; }
    if (files.length > slots) {
      files = files.slice(0, slots);
      showError('最多选择 ' + MAX_IMAGES + ' 张图片，已保留前 ' + slots + ' 张');
    }
    Promise.all(files.map(compressFile)).then(function (items) {
      state.images = state.images.concat(items);
      renderThumbs();
    }).catch(function (err) {
      showError(err.message || '图片处理失败');
    });
  }

  function renderThumbs() {
    var wrap = el('thumbs');
    wrap.innerHTML = '';
    state.images.forEach(function (img, index) {
      var cell = document.createElement('div');
      cell.className = 'thumb';
      var image = document.createElement('img');
      image.src = img.preview;
      image.alt = '第 ' + (index + 1) + ' 张图片';
      image.onclick = function () { openCrop(index); };
      var cropBtn = document.createElement('button');
      cropBtn.type = 'button';
      cropBtn.className = 'thumb-crop';
      cropBtn.setAttribute('aria-label', '裁剪第 ' + (index + 1) + ' 张图片');
      cropBtn.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/></svg>';
      cropBtn.onclick = function () { openCrop(index); };
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'thumb-del';
      del.setAttribute('aria-label', '删除第 ' + (index + 1) + ' 张图片');
      del.textContent = '×';
      del.onclick = function () {
        state.images.splice(index, 1);
        renderThumbs();
      };
      cell.appendChild(image);
      cell.appendChild(cropBtn);
      cell.appendChild(del);
      wrap.appendChild(cell);
    });
    el('btn-extract').disabled = state.images.length === 0;
    el('pick-row').classList.toggle('hidden', state.images.length >= MAX_IMAGES);
    var hint = '已选 ' + state.images.length + ' / ' + MAX_IMAGES + ' 张，点击缩略图可裁剪';
    if (state.images.length > IMAGE_COUNT_WARN_THRESHOLD) {
      hint += '；超过 9 张可能影响识别质量与速度，建议分批导入';
    }
    el('count-hint').textContent = hint;
  }

  function applyTargetMode(useNew) {
    document.querySelector('input[name="target"][value="existing"]').checked = !useNew;
    document.querySelector('input[name="target"][value="new"]').checked = useNew;
    el('existing-wrap').classList.toggle('hidden', useNew);
    el('new-wrap').classList.toggle('hidden', !useNew);
  }

  function loadGroups() {
    return api('/api/mobile/groups').then(function (body) {
      state.groups = body.groups || [];
      var select = el('group-select');
      var existingRadio = document.querySelector('input[name="target"][value="existing"]');
      var wasDisabled = existingRadio.disabled;
      // 刷新列表前记住当前选择，重建后尽量恢复，避免总是回到第一项
      var previousId = select.value;
      select.innerHTML = '';
      if (state.groups.length === 0) {
        existingRadio.disabled = true;
        applyTargetMode(true);
        return;
      }
      state.groups.forEach(function (group) {
        var option = document.createElement('option');
        option.value = group.id;
        option.textContent = group.title + '（' + group.questionCount + ' 题）';
        select.appendChild(option);
      });
      existingRadio.disabled = false;
      // 优先恢复此前选中的题组；该题组已不存在时回落到第一个有效题组
      select.value = previousId;
      if (select.selectedIndex < 0) select.selectedIndex = 0;
      // 从「暂无题组」恢复为有题组时，切回加入已有题组
      if (wasDisabled) applyTargetMode(false);
    });
  }

  function renderQuestions() {
    var wrap = el('questions');
    wrap.innerHTML = '';
    state.questions.forEach(function (q, index) {
      var card = document.createElement('div');
      card.className = 'q-card';
      var head = document.createElement('label');
      head.className = 'q-head';
      var box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = q.checked;
      box.onchange = function () { q.checked = box.checked; updateCommitBar(); };
      var label = document.createElement('span');
      label.textContent = '题目 ' + (index + 1);
      head.appendChild(box);
      head.appendChild(label);
      var area = document.createElement('textarea');
      area.value = q.content;
      area.oninput = function () { q.content = area.value; };
      card.appendChild(head);
      card.appendChild(area);
      wrap.appendChild(card);
    });
    el('q-count').textContent = '共 ' + state.questions.length + ' 道';
  }

  function updateCommitBar() {
    var bar = el('commit-bar');
    if (state.status !== 'preview') { bar.classList.add('hidden'); return; }
    bar.classList.remove('hidden');
    var count = 0;
    state.questions.forEach(function (q) {
      if (q.checked && q.content.trim()) count += 1;
    });
    el('btn-commit').textContent = '导入 ' + count + ' 道题目';
    el('btn-commit').disabled = count === 0;
  }

  el('btn-camera').onclick = function () { el('file-camera').click(); };
  el('btn-gallery').onclick = function () { el('file-gallery').click(); };
  el('file-camera').onchange = function () { handleFiles(this.files); this.value = ''; };
  el('file-gallery').onchange = function () { handleFiles(this.files); this.value = ''; };

  Array.prototype.forEach.call(document.querySelectorAll('input[name="target"]'), function (radio) {
    radio.onchange = function () {
      applyTargetMode(document.querySelector('input[name="target"]:checked').value === 'new');
    };
  });

  el('btn-extract').onclick = function () {
    if (state.images.length === 0) return;
    // 识别或导入进行中不允许同一会话重复发起请求
    if (state.status === 'recognizing' || state.status === 'committing') return;
    var extraPrompt = el('extra-prompt').value.trim();
    if (extraPrompt.length > MAX_EXTRA_PROMPT) {
      showError('附加要求不能超过 ' + MAX_EXTRA_PROMPT + ' 字符');
      return;
    }
    setStatus('recognizing');
    var images = state.images.map(function (img) {
      return { mediaType: img.mediaType, data: img.data };
    });
    var payload = { images: images };
    // 识别要求仅本次导入有效，识别与重新识别共用同一输入框
    if (extraPrompt) payload.extraPrompt = extraPrompt;
    api('/api/mobile/extract', { method: 'POST', body: JSON.stringify(payload) })
      .then(function (body) {
        state.questions = (body.questions || []).map(function (text) {
          return { content: text, checked: true };
        });
        if (state.questions.length === 0) {
          // 先切状态再显示错误，避免 setStatus 内部 clearError 把提示吞掉
          setStatus('idle');
          showError('未识别到题目，请调整图片后重试');
          return null;
        }
        return loadGroups()
          .catch(function () { /* 题组刷新失败不阻塞预览 */ })
          .then(function () {
            renderQuestions();
            setStatus('preview');
          });
      })
      .catch(function (err) {
        setStatus('idle');
        handleErr(err);
      });
  };

  el('btn-reextract').onclick = function () {
    // 返回拍摄步骤：保留已拍图片、缩略图、题组选择与附加要求，
    // 仅丢弃上一次识别结果；错误随 setStatus 统一清除
    state.questions = [];
    setStatus('idle');
  };

  el('btn-commit').onclick = function () {
    var checked = [];
    state.questions.forEach(function (q) {
      if (q.checked && q.content.trim()) checked.push(q.content.trim());
    });
    if (checked.length === 0) { showError('请至少选择一道题目'); return; }
    var useNew = document.querySelector('input[name="target"]:checked').value === 'new';
    var target;
    if (useNew) {
      target = { type: 'new', title: el('group-title').value.trim() };
    } else {
      var groupId = el('group-select').value;
      if (!groupId) { showError('请选择目标题组'); return; }
      target = { type: 'existing', groupId: groupId };
    }
    setStatus('committing');
    var payload = { target: target, questions: checked };
    // 原图一并提交，桌面端可核对识别结果
    if (state.images.length > 0) {
      payload.images = state.images.map(function (img) {
        return { mediaType: img.mediaType, data: img.data };
      });
    }
    api('/api/mobile/commit', {
      method: 'POST',
      body: JSON.stringify(payload)
    })
      .then(function (body) {
        el('done-msg').textContent = '已导入 ' + body.questions.length + ' 道题目到「' + body.groupTitle + '」，回到桌面端即可查看';
        setStatus('done');
      })
      .catch(function (err) {
        setStatus('preview');
        handleErr(err);
      });
  };

  el('btn-again').onclick = function () {
    state.images = [];
    state.questions = [];
    // 新一轮导入会话：清空附加要求
    el('extra-prompt').value = '';
    renderThumbs();
    setStatus('idle');
    loadGroups().catch(function () { /* 保持当前列表 */ });
  };

  // ---- 裁剪编辑器 ----
  var CROP_HINT = '拖动选框调整区域，拖动圆点缩放，顶部圆点旋转，完成后替换原图';

  // 与桌面端 crop-geometry.ts 完全一致的旋转几何公式（两端必须保持同步）
  function normalizeAngle(angle) {
    return (((angle + 180) % 360) + 360) % 360 - 180;
  }
  function pointerAngle(centerX, centerY, pointerX, pointerY) {
    return Math.atan2(pointerY - centerY, pointerX - centerX) * 180 / Math.PI;
  }
  function rotatedAngle(startAngle, startPointerAngle, currentPointerAngle) {
    var delta = normalizeAngle(currentPointerAngle - startPointerAngle);
    var angle = normalizeAngle(startAngle + delta);
    return Math.abs(angle) <= 3 ? 0 : angle;
  }
  function rotatePoint(x, y, angle) {
    var rad = angle * Math.PI / 180;
    var cos = Math.cos(rad);
    var sin = Math.sin(rad);
    return { x: x * cos - y * sin, y: x * sin + y * cos };
  }
  function toLocalDelta(dx, dy, angle) {
    var rotated = rotatePoint(dx, dy, -angle);
    return { dx: rotated.x, dy: rotated.y };
  }
  // 缩放后校正选框位置：局部中心位移 s 经 Rot(θ) 后与 s 的差值，
  // 使固定锚点在屏幕上不漂移；0° 时位移为零，与未旋转版本一致
  function shiftAnchor(start, resized, angle) {
    var shiftX = resized.x + resized.w / 2 - (start.x + start.w / 2);
    var shiftY = resized.y + resized.h / 2 - (start.y + start.h / 2);
    var rotated = rotatePoint(shiftX, shiftY, angle);
    return { x: resized.x + rotated.x - shiftX, y: resized.y + rotated.y - shiftY, w: resized.w, h: resized.h };
  }

  function clampNum(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  function resetCropHint() {
    var hint = el('crop-hint');
    hint.textContent = CROP_HINT;
    hint.style.color = '';
  }

  function showCropError(message) {
    var hint = el('crop-hint');
    hint.textContent = message;
    hint.style.color = 'var(--danger)';
  }

  function positionCropBox() {
    var box = el('crop-box');
    box.style.left = crop.rect.x + 'px';
    box.style.top = crop.rect.y + 'px';
    box.style.width = crop.rect.w + 'px';
    box.style.height = crop.rect.h + 'px';
    box.style.transform = 'rotate(' + crop.angle + 'deg)';
    // 蒙版：舞台矩形 + 旋转选框多边形，evenodd 挖洞（与桌面端 maskPath 公式一致）
    var cx = crop.rect.x + crop.rect.w / 2;
    var cy = crop.rect.y + crop.rect.h / 2;
    var hw = crop.rect.w / 2;
    var hh = crop.rect.h / 2;
    var corners = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]
      .map(function (p) { return rotatePoint(p[0], p[1], crop.angle); })
      .map(function (p) {
        return (cx + p.x).toFixed(2) + ',' + (cy + p.y).toFixed(2);
      })
      .join(' L');
    var stageW = el('crop-stage').clientWidth;
    var stageH = el('crop-stage').clientHeight;
    el('crop-mask-path').setAttribute('d',
      'M0 0 H' + stageW + ' V' + stageH + ' H0 Z M' + corners + ' Z');
  }

  function layoutCrop() {
    var img = el('crop-img');
    var stage = el('crop-stage');
    if (!crop || !img.naturalWidth || !stage.clientWidth) return;
    var availW = Math.max(stage.clientWidth - CROP_PAD * 2, CROP_MIN);
    var availH = Math.max(stage.clientHeight - CROP_PAD * 2, CROP_MIN);
    var scale = Math.min(availW / img.naturalWidth, availH / img.naturalHeight);
    crop.bounds = {
      left: (stage.clientWidth - img.naturalWidth * scale) / 2,
      top: (stage.clientHeight - img.naturalHeight * scale) / 2,
      width: img.naturalWidth * scale,
      height: img.naturalHeight * scale
    };
    img.style.left = crop.bounds.left + 'px';
    img.style.top = crop.bounds.top + 'px';
    img.style.width = crop.bounds.width + 'px';
    img.style.height = crop.bounds.height + 'px';
    var b = crop.bounds;
    if (!crop.initialized) {
      // 首次布局：居中放置 86% 的初始选框
      crop.initialized = true;
      crop.rect = {
        x: b.left + b.width * 0.07,
        y: b.top + b.height * 0.07,
        w: b.width * 0.86,
        h: b.height * 0.86
      };
    } else {
      // 窗口尺寸变化：把既有选框夹回图片区域
      crop.rect.w = clampNum(crop.rect.w, CROP_MIN, b.width);
      crop.rect.h = clampNum(crop.rect.h, CROP_MIN, b.height);
      crop.rect.x = clampNum(crop.rect.x, b.left, b.left + b.width - crop.rect.w);
      crop.rect.y = clampNum(crop.rect.y, b.top, b.top + b.height - crop.rect.h);
    }
    positionCropBox();
    el('crop-done').disabled = false;
  }

  function openCrop(index) {
    crop = { index: index, initialized: false, rect: null, bounds: null, drag: null, angle: 0 };
    var img = el('crop-img');
    img.src = state.images[index].preview;
    el('crop-done').disabled = true;
    resetCropHint();
    el('crop-overlay').classList.remove('hidden');
    // 图片可能已在缓存中，load 事件不再触发，这里兜底布局
    if (img.complete && img.naturalWidth > 0) layoutCrop();
  }

  function closeCrop() {
    crop = null;
    el('crop-overlay').classList.add('hidden');
  }

  function cropResizeRect(mode, start, dx, dy) {
    var b = crop.bounds;
    var x = start.x;
    var y = start.y;
    var w = start.w;
    var h = start.h;
    if (mode.indexOf('w') !== -1) {
      var nx = clampNum(x + dx, b.left, x + w - CROP_MIN);
      w = x + w - nx;
      x = nx;
    }
    if (mode.indexOf('e') !== -1) {
      w = clampNum(w + dx, CROP_MIN, b.left + b.width - x);
    }
    if (mode.indexOf('n') !== -1) {
      var ny = clampNum(y + dy, b.top, y + h - CROP_MIN);
      h = y + h - ny;
      y = ny;
    }
    if (mode.indexOf('s') !== -1) {
      h = clampNum(h + dy, CROP_MIN, b.top + b.height - y);
    }
    return { x: x, y: y, w: w, h: h };
  }

  function cropMoveRect(start, dx, dy) {
    var b = crop.bounds;
    return {
      x: clampNum(start.x + dx, b.left, b.left + b.width - start.w),
      y: clampNum(start.y + dy, b.top, b.top + b.height - start.h),
      w: start.w,
      h: start.h
    };
  }

  var stageEl = el('crop-stage');
  stageEl.addEventListener('pointerdown', function (event) {
    if (!crop || !crop.bounds || !crop.rect) return;
    var target = event.target;
    var handle = target.getAttribute ? target.getAttribute('data-h') : null;
    var mode;
    if (handle === 'rotate') {
      mode = 'rotate';
    } else if (handle) {
      mode = handle;
    } else if (target.closest && target.closest('#crop-box')) {
      mode = 'move';
    } else {
      return; // 框外按下不响应
    }
    event.preventDefault();
    if (mode === 'rotate') {
      // 旋转期间禁止触发普通选框移动或缩放，仅按指针角度差更新角度。
      // rect 是舞台相对坐标，clientX/Y 是视口坐标，须先换算到同一坐标系
      var stageBox = stageEl.getBoundingClientRect();
      var center = {
        x: crop.rect.x + crop.rect.w / 2 + stageBox.left,
        y: crop.rect.y + crop.rect.h / 2 + stageBox.top
      };
      crop.drag = {
        mode: mode,
        center: center,
        startAngle: crop.angle,
        startPointerAngle: pointerAngle(center.x, center.y, event.clientX, event.clientY)
      };
    } else {
      crop.drag = { mode: mode, start: Object.assign({}, crop.rect), startX: event.clientX, startY: event.clientY };
    }
    stageEl.setPointerCapture(event.pointerId);
  });
  stageEl.addEventListener('pointermove', function (event) {
    if (!crop || !crop.drag) return;
    if (crop.drag.mode === 'rotate') {
      var current = pointerAngle(crop.drag.center.x, crop.drag.center.y, event.clientX, event.clientY);
      crop.angle = rotatedAngle(crop.drag.startAngle, crop.drag.startPointerAngle, current);
      positionCropBox();
      return;
    }
    var dx = event.clientX - crop.drag.startX;
    var dy = event.clientY - crop.drag.startY;
    if (crop.drag.mode === 'move') {
      crop.rect = cropMoveRect(crop.drag.start, dx, dy);
    } else {
      // 缩放：屏幕位移先旋转到选框局部坐标系再复用原有缩放逻辑，
      // 并按选框角度校正位置，使固定锚点在屏幕上不漂移
      var local = toLocalDelta(dx, dy, crop.angle);
      var resized = cropResizeRect(crop.drag.mode, crop.drag.start, local.dx, local.dy);
      crop.rect = shiftAnchor(crop.drag.start, resized, crop.angle);
    }
    positionCropBox();
  });
  function endCropDrag(event) {
    if (!crop || !crop.drag) return;
    crop.drag = null;
    if (stageEl.hasPointerCapture(event.pointerId)) {
      stageEl.releasePointerCapture(event.pointerId);
    }
  }
  stageEl.addEventListener('pointerup', endCropDrag);
  stageEl.addEventListener('pointercancel', endCropDrag);

  el('crop-img').onload = function () { layoutCrop(); };
  el('crop-cancel').onclick = closeCrop;
  window.addEventListener('resize', function () {
    if (crop) layoutCrop();
  });

  el('crop-done').onclick = function () {
    if (!crop || !crop.bounds || !crop.rect) return;
    var img = el('crop-img');
    // 显示坐标 → 原始图片像素（等比缩放下 scaleX ≈ scaleY），只在输出时换算一次
    var scaleX = img.naturalWidth / crop.bounds.width;
    var scaleY = img.naturalHeight / crop.bounds.height;
    var outW = Math.max(Math.round(crop.rect.w * scaleX), 1);
    var outH = Math.max(Math.round(crop.rect.h * scaleY), 1);
    var canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    var context = canvas.getContext('2d');
    // 旋转后超出图片边界的区域以黑色填充
    context.fillStyle = '#000';
    context.fillRect(0, 0, outW, outH);
    // 选框中心在显示坐标系中相对图片左上角的位置
    var centerX = crop.rect.x + crop.rect.w / 2 - crop.bounds.left;
    var centerY = crop.rect.y + crop.rect.h / 2 - crop.bounds.top;
    // 反向旋转并缩放后绘制原图，使选框内容摆正并填满画布：
    // 原图按「显示尺寸」绘制（宽高必须是 bounds.width/height，否则图片会按
    // 原始像素再被 scale 放大 scaleX 倍，导致输出错位且只截到局部），
    // 偏移处于 scale 前的显示坐标系，选框中心落在画布中心
    context.save();
    context.translate(outW / 2, outH / 2);
    context.rotate(-crop.angle * Math.PI / 180);
    context.scale(scaleX, scaleY);
    context.drawImage(img, -centerX, -centerY, crop.bounds.width, crop.bounds.height);
    context.restore();
    var dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    var data = dataUrl.slice(dataUrl.indexOf(',') + 1);
    if (Math.ceil(data.length * 3 / 4) > MAX_BYTES) {
      showCropError('裁剪结果仍超过 4MB，请缩小选区后重试');
      return;
    }
    state.images[crop.index] = { mediaType: 'image/jpeg', data: data, preview: dataUrl };
    closeCrop();
    renderThumbs();
  };

  renderThumbs();
  // 进入页面即加载当前题组，拍照前就能看到导入位置
  loadGroups().catch(handleErr);
})();
</script>
</body>
</html>
`;
}

export function renderDeniedPage(): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>无法访问 · Motive Studio</title>
<style>
  body {
    margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
    background: #0f1513; color: #e8f1ee;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    padding: 24px;
  }
  .card {
    max-width: 360px; width: 100%; text-align: center;
    border: 1px solid #2d3d38; border-radius: 14px; background: #192321; padding: 36px 24px;
  }
  h1 { font-size: 20px; margin-bottom: 12px; }
  p { font-size: 14px; color: #e8f1ee; line-height: 1.7; }
  .hint { margin-top: 12px; font-size: 13px; color: #7b918a; }
</style>
</head>
<body>
<main class="card">
  <h1>无法访问</h1>
  <p>访问凭证无效或已过期，请重新扫码。</p>
  <p class="hint">请在桌面端重新打开「手机拍照导入」获取新的二维码。</p>
</main>
</body>
</html>
`;
}
