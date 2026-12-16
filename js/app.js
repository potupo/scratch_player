(() => {
  'use strict';

  // 最初に開くゲームは default-project.txt に書く（作品のIDか共有URL）。
  // FALLBACK_PROJECT_ID は、そのファイルを読めなかった時だけ使う予備のID。
  const DEFAULT_PROJECT_FILE = 'default-project.txt';
  const FALLBACK_PROJECT_ID = '743160343';
  const projectElement = document.getElementById('project');
  // 設定画面下部の状態表示（ログ）は削除済み。各処理からの書き込みが失敗しないよう、画面に出ない要素で受け止める
  const statusElement = document.getElementById('status') || document.createElement('p');
  const loadingStatusElement = document.getElementById('loading-status');
  const settingsPanel = document.getElementById('settings-panel');
  const settingsToggle = document.getElementById('settings-toggle');
  const infoPanel = document.getElementById('info-panel');
  const infoToggle = document.getElementById('info-toggle');
  const wallpaperSelect = document.getElementById('wallpaper-select');
  const wallpaperFileInput = document.getElementById('wallpaper-file');
  const clearWallpaperButton = document.getElementById('clear-wallpaper');
  const customWallpaperRow = document.getElementById('custom-wallpaper-row');
  const customColorRow = document.getElementById('custom-color-row');
  const customShellColorInput = document.getElementById('custom-shell-color');
  const customButtonColorInput = document.getElementById('custom-button-color');
  const wallpaperSwatch = document.getElementById('wallpaper-swatch');
  const placeholder = document.getElementById('placeholder');
  const urlInput = document.getElementById('project-url');
  const ratingSection = document.getElementById('rating-section');
  const scratchProjectLink = document.getElementById('scratch-project-link');
  const projectInfoSection = document.getElementById('project-info-section');
  const projectCreditsSection = document.getElementById('project-credits-section');
  const projectInfoStatus = document.getElementById('project-info-status');
  const projectInstructions = document.getElementById('project-instructions');
  const projectCredits = document.getElementById('project-credits');
  const loadButton = document.getElementById('load-button');
  const sb3FileInput = document.getElementById('sb3-file');
  const gameTitleInput = document.getElementById('game-title');
  const gameDescriptionInput = document.getElementById('game-description');
  const exportHtmlButton = document.getElementById('export-html');
  const previewSb3Button = document.getElementById('preview-sb3');
  const qrUrlOutput = document.getElementById('qr-url-output');
  const qrOutput = document.getElementById('qr-output');
  const downloadQrButton = document.getElementById('download-qr');
  let selectedSb3File = null;
  let generatedQrCanvas = null;

  let scaffolding = null;
  let loadedProjectId = null;
  let hasLoadedProject = false;
  let loadSequence = 0;
  const heldKeys = new Set();

  function setStatus(message, showPlaceholder = true) {
    if (statusElement) statusElement.textContent = message;
    if (loadingStatusElement) loadingStatusElement.textContent = message;
    if (placeholder && showPlaceholder) placeholder.hidden = false;
  }

  function openSettings() {
    infoPanel.hidden = true;
    infoToggle.setAttribute('aria-expanded', 'false');
    settingsPanel.hidden = false;
    settingsToggle.setAttribute('aria-expanded', 'true');
  }

  function closeSettings() {
    settingsPanel.hidden = true;
    settingsToggle.setAttribute('aria-expanded', 'false');
  }

  function openInfo() {
    closeSettings();
    infoPanel.hidden = false;
    infoToggle.setAttribute('aria-expanded', 'true');
  }

  function closeInfo() {
    infoPanel.hidden = true;
    infoToggle.setAttribute('aria-expanded', 'false');
  }

  const WALLPAPER_DB_NAME = 'scratch-game-player';
  const WALLPAPER_STORE_NAME = 'settings';
  let customSkinObjectUrl = null;

  function openWallpaperDb() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(WALLPAPER_DB_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(WALLPAPER_STORE_NAME)) {
          request.result.createObjectStore(WALLPAPER_STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function saveCustomSkin(blob) {
    const db = await openWallpaperDb();
    await new Promise((resolve, reject) => {
      const transaction = db.transaction(WALLPAPER_STORE_NAME, 'readwrite');
      transaction.objectStore(WALLPAPER_STORE_NAME).put(blob, 'custom-skin');
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    db.close();
  }

  async function readCustomSkin() {
    const db = await openWallpaperDb();
    const blob = await new Promise((resolve, reject) => {
      const request = db.transaction(WALLPAPER_STORE_NAME, 'readonly')
        .objectStore(WALLPAPER_STORE_NAME).get('custom-skin');
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return blob;
  }

  async function deleteCustomSkin() {
    const db = await openWallpaperDb();
    await new Promise((resolve, reject) => {
      const transaction = db.transaction(WALLPAPER_STORE_NAME, 'readwrite');
      transaction.objectStore(WALLPAPER_STORE_NAME).delete('custom-skin');
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
    });
    db.close();
  }

  function setCustomSkin(blob) {
    if (customSkinObjectUrl) URL.revokeObjectURL(customSkinObjectUrl);
    customSkinObjectUrl = blob ? URL.createObjectURL(blob) : null;
  }

  function applyWallpaper(name) {
    const aliases = { default: 'classic', gradient: 'classic', grid: 'classic', gameboy: 'white' };
    const normalized = aliases[name] || name;
    const allowed = ['classic', 'white', 'red', 'berry', 'purple', 'yellow', 'teal', 'color', 'custom'];
    const selected = allowed.includes(normalized) ? normalized : 'classic';
    const playerLayout = document.querySelector('.player-layout');
    document.body.dataset.wallpaper = selected;
    wallpaperSelect.value = selected;
    customWallpaperRow.hidden = selected !== 'custom';
    if (customColorRow) customColorRow.hidden = selected !== 'color';
    if (selected === 'custom' && customSkinObjectUrl) {
      playerLayout.style.setProperty(
        '--player-skin-image', `linear-gradient(#10141b33, #10141b33), url("${customSkinObjectUrl}")`
      );
    } else {
      playerLayout.style.removeProperty('--player-skin-image');
    }
    try { localStorage.setItem('sgp-wallpaper', selected); }
    catch (error) { console.warn('Wallpaper setting could not be saved:', error); }
    updateWallpaperSwatch();
  }

  // 本体カラーの色の見本（本体の色・ABXYボタンの色）を、css/style.css の各カラーの値から読み取る。
  // 一瞬だけ body の data-wallpaper を切り替えて読み、すぐ元に戻す（画面には出ない）
  function readWallpaperColors(value) {
    const playerLayout = document.querySelector('.player-layout');
    if (!playerLayout) return null;
    const previous = document.body.dataset.wallpaper;
    document.body.dataset.wallpaper = value;
    const styles = getComputedStyle(playerLayout);
    // 色の見本はグラデーションを使わず単色にする。
    // 本体は --shell-mid（本体の中間の色）、ボタンはグラデーションの最初の色を使う
    const firstColor = value => (value.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|color\([^)]*\)/i) || [value])[0];
    const colors = {
      shell: styles.getPropertyValue('--shell-mid').trim(),
      button: firstColor(styles.getPropertyValue('--abxy-face').trim()),
      screen: styles.getPropertyValue('--screen-frame').trim()
    };
    document.body.dataset.wallpaper = previous;
    if (value === 'custom') {
      colors.shell = customSkinObjectUrl ? `url("${customSkinObjectUrl}")` : '';
    }
    return colors;
  }
  function paintSwatch(swatch, value) {
    const colors = readWallpaperColors(value);
    if (!swatch || !colors) return;
    swatch.classList.toggle('is-empty-image', !colors.shell);
    if (colors.shell) swatch.style.setProperty('--swatch-shell', colors.shell);
    else swatch.style.removeProperty('--swatch-shell');
    swatch.style.setProperty('--swatch-button', colors.button);
    if (colors.screen) swatch.style.setProperty('--swatch-screen', colors.screen);
  }
  // 選択欄の左の見本と、色付きの一覧の見本・選択中の印をまとめて更新する
  function updateWallpaperSwatch() {
    paintSwatch(wallpaperSwatch, wallpaperSelect.value);
    if (wallpaperPickerLabel) {
      wallpaperPickerLabel.textContent = wallpaperSelect.selectedOptions[0]?.textContent || '';
    }
    wallpaperPickerList?.querySelectorAll('.wallpaper-picker-option').forEach(item => {
      item.setAttribute('aria-selected', String(item.dataset.value === wallpaperSelect.value));
      paintSwatch(item.querySelector('.wallpaper-swatch'), item.dataset.value);
    });
  }

  // 色付きのプルダウン：元の選択欄（#wallpaper-select）の項目から、見本付きの一覧を作る
  const wallpaperPickerButton = document.getElementById('wallpaper-picker-button');
  const wallpaperPickerLabel = document.getElementById('wallpaper-picker-label');
  const wallpaperPickerList = document.getElementById('wallpaper-picker-list');
  function setWallpaperPickerOpen(open) {
    if (!wallpaperPickerList || !wallpaperPickerButton) return;
    wallpaperPickerList.hidden = !open;
    wallpaperPickerButton.setAttribute('aria-expanded', String(open));
  }
  if (wallpaperPickerList && wallpaperPickerButton) {
    for (const option of wallpaperSelect.options) {
      const item = document.createElement('li');
      item.className = 'wallpaper-picker-option';
      item.setAttribute('role', 'option');
      item.tabIndex = 0;
      item.dataset.value = option.value;
      item.innerHTML = '<span class="wallpaper-swatch" aria-hidden="true"><span class="wallpaper-swatch-button"></span></span><span></span>';
      item.lastElementChild.textContent = option.textContent;
      const choose = () => {
        setWallpaperPickerOpen(false);
        wallpaperSelect.value = option.value;
        wallpaperSelect.dispatchEvent(new Event('change'));
        updateWallpaperSwatch();
        wallpaperPickerButton.focus();
      };
      item.addEventListener('click', choose);
      item.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(); }
      });
      wallpaperPickerList.appendChild(item);
    }
    wallpaperPickerButton.addEventListener('click', () => setWallpaperPickerOpen(wallpaperPickerList.hidden));
    // 一覧の外を押したら閉じる
    document.addEventListener('pointerdown', event => {
      if (!wallpaperPickerList.hidden && !wallpaperPickerList.contains(event.target) && !wallpaperPickerButton.contains(event.target)) {
        setWallpaperPickerOpen(false);
      }
    });
  }

  // カスタムカラー：選んだ色を本体に反映して、このブラウザー内に保存する
  const DEFAULT_CUSTOM_COLORS = { shell: '#3f8fd2', button: '#f2c41a' };
  function isHexColor(value) { return /^#[0-9a-f]{6}$/i.test(value || ''); }
  // ボタンの色が明るい時は文字を黒っぽく、暗い時は白にする（文字が読めるように）
  function readableTextColor(hex) {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return luminance > 0.35 ? '#2b2a2f' : '#ffffff';
  }
  function applyCustomColors(colors, save = true) {
    const shell = isHexColor(colors?.shell) ? colors.shell : DEFAULT_CUSTOM_COLORS.shell;
    const button = isHexColor(colors?.button) ? colors.button : DEFAULT_CUSTOM_COLORS.button;
    document.body.style.setProperty('--custom-shell-color', shell);
    document.body.style.setProperty('--custom-button-color', button);
    document.body.style.setProperty('--custom-button-text', readableTextColor(button));
    if (customShellColorInput) customShellColorInput.value = shell;
    if (customButtonColorInput) customButtonColorInput.value = button;
    if (save) {
      try { localStorage.setItem('sgp-custom-colors', JSON.stringify({ shell, button })); }
      catch (error) { console.warn('Custom colors could not be saved:', error); }
    }
    updateWallpaperSwatch();
  }
  function restoreCustomColors() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem('sgp-custom-colors') || 'null'); }
    catch { saved = null; }
    applyCustomColors(saved || DEFAULT_CUSTOM_COLORS, false);
  }
  function onCustomColorInput() {
    applyCustomColors({ shell: customShellColorInput.value, button: customButtonColorInput.value });
  }
  customShellColorInput?.addEventListener('input', onCustomColorInput);
  customButtonColorInput?.addEventListener('input', onCustomColorInput);

  async function restoreWallpaper() {
    restoreCustomColors();
    try {
      const saved = localStorage.getItem('sgp-wallpaper') || 'classic';
      if (saved === 'custom') {
        const blob = await readCustomSkin();
        if (blob) setCustomSkin(blob);
        else applyWallpaper('classic');
      }
      applyWallpaper(saved === 'custom' ? (customSkinObjectUrl ? 'custom' : 'classic') : saved);
    } catch (error) {
      console.warn('Saved player appearance could not be restored:', error);
      applyWallpaper('classic');
    }
  }

  function extractProjectId(value) {
    const input = value.trim();
    if (/^\d+$/.test(input)) return input;

    let url;
    try { url = new URL(input); }
    catch { throw new Error('Scratchの共有URLまたは数字のプロジェクトIDを入力してください。'); }

    if (!/(^|\.)scratch\.mit\.edu$/i.test(url.hostname)) {
      throw new Error('Scratchの共有URLを入力してください。');
    }

    const match = url.pathname.match(/\/projects\/(\d+)/);
    if (!match) throw new Error('URLからプロジェクトIDを取得できませんでした。');
    return match[1];
  }

  function displayProjectInfo(projectInfo, projectId, expectedLoadSequence) {
    if (expectedLoadSequence !== loadSequence || loadedProjectId !== projectId) return;

    projectInfoSection.hidden = false;
    if (projectCreditsSection) projectCreditsSection.hidden = false;
    const instructions = typeof projectInfo.instructions === 'string' ? projectInfo.instructions.trim() : '';
    const credits = typeof projectInfo.description === 'string' ? projectInfo.description.trim() : '';

    projectInstructions.textContent = instructions || 'この作品には「操作方法」の記載がありません。';
    projectInstructions.classList.toggle('is-empty', !instructions);
    projectCredits.textContent = credits || 'この作品には「メモとクレジット」の記載がありません。';
    projectCredits.classList.toggle('is-empty', !credits);
    // 「Scratchの作品情報から取得しました」の表示は削除済み（要素があれば何も書かない）
  }

  async function fetchProjectData(projectId) {
    const metadataResponse = await fetch(`https://trampoline.turbowarp.org/api/projects/${projectId}`);
    if (!metadataResponse.ok) {
      throw new Error(`プロジェクト情報を取得できませんでした（HTTP ${metadataResponse.status}）。公開済みか確認してください。`);
    }

    const metadata = await metadataResponse.json();
    if (!metadata.project_token) throw new Error('プロジェクトの読み込みトークンを取得できませんでした。');

    const projectResponse = await fetch(
      `https://projects.scratch.mit.edu/${projectId}?token=${encodeURIComponent(metadata.project_token)}`
    );
    if (!projectResponse.ok) {
      throw new Error(`ゲームデータを取得できませんでした（HTTP ${projectResponse.status}）。`);
    }
    return {
      data: await projectResponse.arrayBuffer(),
      metadata
    };
  }

  function clearProjectMonitors() {
    if (!scaffolding) return;

    // Scaffolding 3.14.0 のプロジェクト切り替え時に残る旧モニターを明示的に削除する。
    // 内部プロパティを利用しているため、index.html のScaffoldingバージョン固定を維持すること。
    if (scaffolding._monitors instanceof Map) {
      for (const monitor of scaffolding._monitors.values()) {
        monitor.root?.remove();
      }
      scaffolding._monitors.clear();
    }
    scaffolding._monitorOverlay?.replaceChildren();
  }

  function createPlayer() {
    if (!window.Scaffolding) {
      throw new Error('ゲーム実行エンジンを読み込めませんでした。ページを再読み込みしてください。');
    }

    scaffolding = new window.Scaffolding.Scaffolding();
    scaffolding.width = 480;
    scaffolding.height = 360;
    scaffolding.resizeMode = 'preserve-ratio';
    scaffolding.setup();

    const storage = scaffolding.storage;
    storage.addWebStore(
      [storage.AssetType.ImageVector, storage.AssetType.ImageBitmap, storage.AssetType.Sound],
      asset => `https://assets.scratch.mit.edu/internalapi/asset/${asset.assetId}.${asset.dataFormat}/get/`
    );

    scaffolding.appendTo(projectElement);
    holdScriptsUntilStart();
  }

  // START を押すまでゲームを動かさない。
  // scaffolding.start() は中で緑の旗も押してしまうので、読み込み後は vm.start()（画面の表示だけ）を使う。
  // さらに、START を押すまではキー・クリック・タイマーなどで始まるスクリプトも動かないように止めておく。
  // START を押すと旗が押されて動き出し、STOP を押すとまた START 待ちに戻る。
  let isGameStarted = false;
  function holdScriptsUntilStart() {
    const runtime = scaffolding.vm.runtime;
    const startHats = runtime.startHats.bind(runtime);
    runtime.startHats = (...args) => (isGameStarted ? startHats(...args) : []);
  }
  function showProjectWithoutStarting() {
    isGameStarted = false;
    scaffolding.vm.start();
  }
  function startGame() {
    isGameStarted = true;
    scaffolding.greenFlag();
  }

  // ゲームの読み込みに失敗した時だけ、リンク入力欄の下に理由を表示する（message を空にすると消える）
  const loadErrorElement = document.getElementById('load-error');
  function showLoadError(message) {
    if (!loadErrorElement) return;
    loadErrorElement.textContent = message;
    loadErrorElement.hidden = !message;
  }

  async function loadProject(value) {
    const thisLoad = ++loadSequence;
    let projectId;

    try {
      showLoadError('');
      projectId = extractProjectId(value);
      loadButton.disabled = true;
      setStatus('ゲームデータを取得しています…');

      // 新しいゲームのデータ取得が成功するまでは、現在のゲームを止めない。
      const project = await fetchProjectData(projectId);
      if (thisLoad !== loadSequence) return false;

      setStatus('ゲームを準備しています…');
      if (!scaffolding) createPlayer();
      else {
        releaseAllKeys();
        scaffolding.stopAll();
      }

      clearProjectMonitors();
      await scaffolding.loadProject(project.data);
      if (thisLoad !== loadSequence) return false;

      showProjectWithoutStarting();
      loadedProjectId = projectId;
      hasLoadedProject = true;
      scratchProjectLink.href = `https://scratch.mit.edu/projects/${projectId}/`;
      ratingSection.hidden = false;
      // ゲーム読み込み時に取得済みのScratch作品メタデータを再利用する。
      // api.scratch.mit.eduへのブラウザー直アクセスはCORSで拒否されるため、追加fetchしない。
      displayProjectInfo(project.metadata, projectId, thisLoad);
      placeholder.hidden = true;
      applyKeyMapForProject(`project:${projectId}`);
      showUnsupportedKeyWarning();
      setStatus(`読み込み完了：${projectId}`, false);

      // 読み込み・VMへのロード・開始がすべて成功した場合だけ設定画面を閉じる。
      closeSettings();
      return true;
    } catch (error) {
      if (thisLoad === loadSequence) {
        setStatus(error.message || '読み込みに失敗しました。');
        showLoadError(error.message || '読み込みに失敗しました。');
        openSettings();
        console.error(error);
      }
      return false;
    } finally {
      if (thisLoad === loadSequence) loadButton.disabled = false;
    }
  }

  // ===== キー割り当て（作品ごとに保存） =====
  // 画面のボタン（十字キー・A・B・X・Y）を押した時に、ゲームへ送るキーを作品ごとに変えられるようにする。
  // 割り当ては localStorage に「sgp-keymap:作品の識別子」で保存する（Scratchの作品は project:ID、SB3は sb3:ファイル名）。
  // キーの名前は Scratch の呼び方（'up arrow'、'space'、'a' など）で持つ。
  const CONTROL_BUTTONS = [
    { id: 'ArrowUp', label: '↑', defaultKey: 'up arrow' },
    { id: 'ArrowDown', label: '↓', defaultKey: 'down arrow' },
    { id: 'ArrowLeft', label: '←', defaultKey: 'left arrow' },
    { id: 'ArrowRight', label: '→', defaultKey: 'right arrow' },
    { id: 'a', label: 'A', defaultKey: 'a' },
    { id: 'b', label: 'B', defaultKey: 'b' },
    { id: 'x', label: 'X', defaultKey: 'x' },
    { id: 'y', label: 'Y', defaultKey: 'y' }
  ];
  // 選択欄に並べるキー（Scratchの「○○キーが押されたとき」で選べるキー）
  const ASSIGNABLE_KEYS = [
    'up arrow', 'down arrow', 'left arrow', 'right arrow', 'space', 'enter',
    ...'abcdefghijklmnopqrstuvwxyz'.split(''),
    ...'0123456789'.split('')
  ];
  const KEYMAP_STORAGE_PREFIX = 'sgp-keymap:';
  const keymapGrid = document.getElementById('keymap-grid');
  const keymapResetButton = document.getElementById('keymap-reset');
  let currentKeyMapId = null;
  let keyMap = defaultKeyMap();
  let usedProjectKeys = [];

  function defaultKeyMap() {
    return Object.fromEntries(CONTROL_BUTTONS.map(button => [button.id, button.defaultKey]));
  }

  // ---- QRコード（アドレス）でキー割り当てを渡す ----
  // 初期と違うボタンだけを「ボタン:キー」のカンマ区切りで ?keys= に入れる（例：keys=up:w,left:a,x:z）
  // 矢印は短く up/down/left/right と書く
  const URL_BUTTON_NAMES = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', a: 'a', b: 'b', x: 'x', y: 'y' };
  const URL_KEY_NAMES = { 'up arrow': 'up', 'down arrow': 'down', 'left arrow': 'left', 'right arrow': 'right' };

  function keyMapToUrlValue(map) {
    return CONTROL_BUTTONS
      .filter(button => map[button.id] !== button.defaultKey)
      .map(button => `${URL_BUTTON_NAMES[button.id]}:${URL_KEY_NAMES[map[button.id]] || map[button.id]}`)
      .join(',');
  }

  function keyMapFromUrlValue(value) {
    if (!value) return null;
    const map = defaultKeyMap();
    let changed = false;
    for (const pair of value.split(',')) {
      const [buttonName, keyName] = pair.split(':').map(part => (part || '').trim().toLowerCase());
      const buttonId = Object.keys(URL_BUTTON_NAMES).find(id => URL_BUTTON_NAMES[id] === buttonName);
      const key = Object.keys(URL_KEY_NAMES).find(name => URL_KEY_NAMES[name] === keyName) || keyName;
      if (!buttonId || !ASSIGNABLE_KEYS.includes(key)) continue;
      map[buttonId] = key;
      changed = true;
    }
    return changed ? map : null;
  }

  // QRコードから開かれた時の割り当て。最初にその作品を読み込んだ時に一度だけ使い、この端末にも保存する
  const startupUrlParams = new URLSearchParams(window.location.search);
  let pendingUrlKeyMap = startupUrlParams.get('project')
    ? { id: `project:${startupUrlParams.get('project')}`, map: keyMapFromUrlValue(startupUrlParams.get('keys')) }
    : null;

  function scratchKeyLabel(key) {
    const labels = { space: 'スペース', enter: 'Enter', 'up arrow': '↑', 'down arrow': '↓', 'left arrow': '←', 'right arrow': '→' };
    return labels[key] || key.toUpperCase();
  }

  // Scratchのキー名を、ゲームへ送る時のキー名（ブラウザーのキー名）に直す
  function scratchKeyToEventKey(key) {
    const keys = { space: ' ', enter: 'Enter', 'up arrow': 'ArrowUp', 'down arrow': 'ArrowDown', 'left arrow': 'ArrowLeft', 'right arrow': 'ArrowRight' };
    return keys[key] || key;
  }

  function loadKeyMap(id) {
    const map = defaultKeyMap();
    if (!id) return map;
    try {
      const saved = JSON.parse(localStorage.getItem(KEYMAP_STORAGE_PREFIX + id) || 'null');
      if (saved && typeof saved === 'object') {
        for (const button of CONTROL_BUTTONS) {
          if (ASSIGNABLE_KEYS.includes(saved[button.id])) map[button.id] = saved[button.id];
        }
      }
    } catch (error) {
      console.warn('Key map could not be loaded:', error);
    }
    return map;
  }

  function saveKeyMap() {
    if (!currentKeyMapId) return;
    try {
      const isDefault = CONTROL_BUTTONS.every(button => keyMap[button.id] === button.defaultKey);
      if (isDefault) localStorage.removeItem(KEYMAP_STORAGE_PREFIX + currentKeyMapId);
      else localStorage.setItem(KEYMAP_STORAGE_PREFIX + currentKeyMapId, JSON.stringify(keyMap));
    } catch (error) {
      console.warn('Key map could not be saved:', error);
    }
  }

  function renderKeyMapControls() {
    if (!keymapGrid) return;
    keymapGrid.replaceChildren();
    for (const button of CONTROL_BUTTONS) {
      const row = document.createElement('label');
      row.className = 'keymap-row';
      const name = document.createElement('span');
      name.textContent = button.label;
      const select = document.createElement('select');
      select.dataset.button = button.id;
      select.setAttribute('aria-label', `${button.label}ボタンに割り当てるキー`);
      for (const key of ASSIGNABLE_KEYS) {
        const option = document.createElement('option');
        option.value = key;
        option.textContent = scratchKeyLabel(key);
        select.append(option);
      }
      select.value = keyMap[button.id];
      select.addEventListener('change', () => {
        releaseAllKeys();
        keyMap[button.id] = select.value;
        saveKeyMap();
        clearQrForKeyMapChange();
      });
      row.append(name, select);
      keymapGrid.append(row);
    }
  }

  // 作品を読み込んだ時に呼ぶ：その作品の割り当てを読み出し、設定欄を作り直す
  function applyKeyMapForProject(id) {
    releaseAllKeys();
    currentKeyMapId = id;
    keyMap = loadKeyMap(id);
    if (pendingUrlKeyMap && pendingUrlKeyMap.id === id) {
      if (pendingUrlKeyMap.map) {
        keyMap = pendingUrlKeyMap.map;
        saveKeyMap();
      }
      pendingUrlKeyMap = null;
    }
    usedProjectKeys = findUsedKeys();
    renderKeyMapControls();
  }

  keymapResetButton?.addEventListener('click', () => {
    releaseAllKeys();
    keyMap = defaultKeyMap();
    saveKeyMap();
    renderKeyMapControls();
    clearQrForKeyMapChange();
  });

  // QRコードには作った時点の割り当てが入っているので、割り当てを変えたら古いQRコードを消して作り直しを促す
  function clearQrForKeyMapChange() {
    if (!qrOutput.childElementCount) return;
    qrOutput.replaceChildren();
    generatedQrCanvas = null;
    downloadQrButton.hidden = true;
    showQrMessage('キー割り当てを変更したので、QRコードを作り直してください。');
  }

  // ===== 対応していないキーの警告 =====
  // 読み込んだ作品のブロックから「○○キーが押されたとき」「○○キーが押された？」のキーを集め、
  // 画面のボタンに割り当てられていないキーがあれば、ゲーム画面の上に数秒だけ警告を出す。
  // キーを変数などで決めているブロックは、遊ぶまでキーがわからないので対象外。「どれかのキー」も対象外。
  const KEY_WARNING_DURATION_MS = 6000; // 警告を表示しておく時間（ミリ秒）
  const keyWarningElement = document.getElementById('key-warning');
  let keyWarningTimer = null;

  // 作品が使っているキーを、すべて集める（「どれかのキー」は除く）
  function findUsedKeys() {
    const runtime = scaffolding?.vm?.runtime;
    if (!runtime) return [];
    const found = new Set();
    for (const target of runtime.targets) {
      if (!target.isOriginal) continue;
      const blocks = target.blocks?._blocks || {};
      for (const block of Object.values(blocks)) {
        let key = null;
        if (block.opcode === 'event_whenkeypressed') {
          key = block.fields?.KEY_OPTION?.value;
        } else if (block.opcode === 'sensing_keypressed') {
          const input = block.inputs?.KEY_OPTION;
          // 入力欄にほかのブロック（変数など）が入っている時は、キーが決まらないので調べない
          if (!input || input.block !== input.shadow) continue;
          key = blocks[input.block]?.fields?.KEY_OPTION?.value;
        }
        if (typeof key !== 'string' || !key) continue;
        key = key.toLowerCase();
        if (key !== 'any') found.add(key);
      }
    }
    return [...found];
  }

  // 使っているのに、どのボタンにも割り当てられていないキー
  function findUnsupportedKeys() {
    const assigned = new Set(Object.values(keyMap));
    return usedProjectKeys.filter(key => !assigned.has(key));
  }

  function hideKeyWarning() {
    if (!keyWarningElement) return;
    keyWarningElement.hidden = true;
    clearTimeout(keyWarningTimer);
  }

  // 警告文の中に入れる、操作方法ボタンと同じ見た目の小さなアイコン（右上のボタンのSVGを複製する）
  function createControllerIconBadge() {
    const badge = document.createElement('span');
    badge.className = 'key-warning-icon';
    badge.setAttribute('role', 'img');
    badge.setAttribute('aria-label', 'コントローラーのアイコン');
    const sourceIcon = document.querySelector('#info-toggle svg');
    if (sourceIcon) badge.append(sourceIcon.cloneNode(true));
    return badge;
  }

  // 警告は2種類。当てはまるものをすべて、1行ずつ表示する
  // ・割り当てられていないキーがある → 設定の「キー割り当て」で変更するよう促す
  // ・使っているキーの数がボタンの数（8個）より多い → すべてのキーは操作できないことを伝える
  function showUnsupportedKeyWarning() {
    if (!keyWarningElement) return;
    hideKeyWarning();
    const messages = [];
    const unassigned = findUnsupportedKeys();
    if (unassigned.length) {
      const names = unassigned.map(key => `「${scratchKeyLabel(key)}」`).join('');
      // 「{icon}」の所には、右上の操作方法ボタンと同じコントローラーのアイコンを入れる
      messages.push(`⚠ ${names}キーがボタンに割り当てられていません。操作方法{icon}の「キー割り当て」から変更してください。`);
    }
    if (usedProjectKeys.length > CONTROL_BUTTONS.length) {
      messages.push(`⚠ この作品は${usedProjectKeys.length}個のキーを使っていますが、ボタンは${CONTROL_BUTTONS.length}個です。すべてのキーは操作できません。`);
    }
    if (!messages.length) return;
    keyWarningElement.replaceChildren(...messages.map(message => {
      const line = document.createElement('p');
      message.split('{icon}').forEach((part, index) => {
        if (index > 0) line.append(createControllerIconBadge());
        line.append(part);
      });
      return line;
    }));
    keyWarningElement.hidden = false;
    keyWarningTimer = setTimeout(hideKeyWarning, KEY_WARNING_DURATION_MS);
  }
  keyWarningElement?.addEventListener('click', hideKeyWarning);

  function safeJson(value) {
    return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
  }

  async function createStandaloneHtml(file, title, description) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = '';
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
    }
    const base64 = btoa(binary);
    // CSSを読み込む。file:// で開いた場合は fetch が失敗するため、
    // 先にページへ適用済みのCSSStyleSheetからCSSルールを取得する。
    let css = '';
    const styleSheet = Array.from(document.styleSheets).find(sheet => {
      try {
        return sheet.href && new URL(sheet.href, document.baseURI).pathname.endsWith('/css/style.css');
      } catch (_) {
        return false;
      }
    });

    if (styleSheet) {
      try {
        css = Array.from(styleSheet.cssRules).map(rule => rule.cssText).join('\n');
      } catch (error) {
        console.warn('CSSOMからCSSを取得できませんでした。fetchを試します。', error);
      }
    }

    if (!css) {
      try {
        const cssUrl = new URL('css/style.css', document.baseURI);
        const cssResponse = await fetch(cssUrl.href);
        if (!cssResponse.ok) throw new Error(`HTTP ${cssResponse.status}`);
        css = await cssResponse.text();
      } catch (error) {
        throw new Error('プレイヤーCSSを取得できませんでした。index.htmlを直接開いている場合は、READMEの手順でローカルHTTPサーバーを起動してください。詳細: ' + (error.message || error));
      }
    }

    // ZIP内のD-pad SVG素材を、書き出しHTMLではdata URIにして単体動作を維持する。
    // （十字キーの穴 hole.svg も同じように埋め込む）
    const dpadStates = ['neutral', 'up', 'down', 'left', 'right', 'up-left', 'up-right', 'down-left', 'down-right'];
    const dpadAssetNames = [...dpadStates.map(state => `state-${state}.svg`), 'hole.svg', 'mask.svg'];
    await Promise.all(dpadAssetNames.map(async assetName => {
      const assetUrl = new URL(`assets/dpad/${assetName}`, document.baseURI);
      const response = await fetch(assetUrl.href);
      if (!response.ok) throw new Error(`D-pad素材を読み込めません: ${assetName}`);
      const svg = await response.text();
      const dataUrl = `data:image/svg+xml,${encodeURIComponent(svg)}`;
      const escapedName = assetName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      css = css.replace(new RegExp(`url\\([\\"']?(?:[^)]*\\/)?${escapedName}[\\"']?\\)`, 'g'), `url("${dataUrl}")`);
    }));
    css = css.replace(/<\/style/gi, '<\\/style');
    const titleLiteral = safeJson(title || 'Scratch Game');
    const descriptionLiteral = safeJson(description || '');

    // 出力HTMLはSB3を内包し、実行時に元のプレイヤー本体を必要としない。
    return `<!doctype html>
<html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
<meta name="theme-color" content="#111318"><meta name="description" content=${safeJson(description || title || 'Scratch game')}>
<title>${title.replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))}</title>
<style>${css}</style>
<script src="https://cdn.jsdelivr.net/npm/@turbowarp/packager@3.14.0/dist/scaffolding/scaffolding-min.js"><\/script>
</head><body data-wallpaper="classic">
<main class="player-layout">
<section class="controls dpad state-neutral" aria-label="方向キー">
<span class="dpad-hole" aria-hidden="true"></span><span class="dpad-key" aria-hidden="true"><span class="dpad-wall" style="--i:6"></span><span class="dpad-wall" style="--i:5"></span><span class="dpad-wall" style="--i:4"></span><span class="dpad-wall" style="--i:3"></span><span class="dpad-wall" style="--i:2"></span><span class="dpad-wall" style="--i:1"></span><span class="dpad-face"></span></span><button class="control up" data-key="ArrowUp" aria-label="上"></button><button class="control left" data-key="ArrowLeft" aria-label="左"></button><button class="control right" data-key="ArrowRight" aria-label="右"></button><button class="control down" data-key="ArrowDown" aria-label="下"></button></section>
<section class="game-area" aria-label="ゲーム画面"><div id="project" class="project"><div id="placeholder" class="placeholder"><div class="loader"></div><p id="loading-status">ゲームを準備しています…</p></div></div></section>
<section class="controls action-buttons" aria-label="アクションボタン">
<button class="control button-y" data-key="y" aria-label="Y">Y</button><button class="control button-x" data-key="x" aria-label="X">X</button><button class="control button-b" data-key="b" aria-label="B">B</button><button class="control button-a" data-key="a" aria-label="A">A</button></section>
<div class="system-buttons" aria-label="ゲーム操作"><button id="green-flag" class="system-button start-button" type="button"><svg class="system-button-icon flag-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="2.5" width="2.2" height="19" rx="1.1" fill="#2f6f2a"/><path d="M6.2 4.2c3-1.6 5.2 1.1 8.2 0s4-1.1 5.6-.2v8.6c-1.6-.9-2.6-.9-5.6.2s-5.2-1.6-8.2 0z" fill="#4cbf56" stroke="#2e8b38" stroke-width="1.2" stroke-linejoin="round"/></svg><span>START</span></button><button id="stop-button" class="system-button stop-button" type="button"><svg class="system-button-icon stop-icon" viewBox="0 0 24 24" aria-hidden="true"><polygon points="8,2.5 16,2.5 21.5,8 21.5,16 16,21.5 8,21.5 2.5,16 2.5,8" fill="#ec5959" stroke="#b84848" stroke-width="1.2" stroke-linejoin="round"/></svg><span>STOP</span></button></div></main>
<script>
(() => {
'use strict';
const PROJECT_B64 = ${safeJson(base64)};
const GAME_TITLE = ${titleLiteral};
const projectElement = document.getElementById('project');
const placeholder = document.getElementById('placeholder');
const heldKeys = new Set();
let scaffolding = null;
function status(message) { document.getElementById('loading-status').textContent = message; placeholder.hidden = false; }
function keyboard() { return scaffolding?.vm?.runtime?.ioDevices?.keyboard || null; }
function sendKey(key, isDown) {
 const device = keyboard();
 if (!device) return;
 device.postData({key, isDown});
}
function updateDpadTilt() {
 const dpad = document.querySelector('.dpad');
 if (!dpad) return;
 const up = dpadHeldKeys.has('ArrowUp') && !dpadHeldKeys.has('ArrowDown');
 const down = dpadHeldKeys.has('ArrowDown') && !dpadHeldKeys.has('ArrowUp');
 const left = dpadHeldKeys.has('ArrowLeft') && !dpadHeldKeys.has('ArrowRight');
 const right = dpadHeldKeys.has('ArrowRight') && !dpadHeldKeys.has('ArrowLeft');
 const directions = [];
 if (up) directions.push('up');
 if (down) directions.push('down');
 if (left) directions.push('left');
 if (right) directions.push('right');
 const state = directions.length ? directions.join('-') : 'neutral';
 dpad.classList.remove(...Array.from(dpad.classList).filter(name => name.startsWith('state-')));
 dpad.classList.add('state-' + state);
}
const activeDpadPointers = new Map();
const dpadHeldKeys = new Set();
const dpadReleaseTimers = new Map();
function getDpadDirectionKeys(event) {
 const rect = dpadElement.getBoundingClientRect();
 const dx = (event.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
 const dy = (event.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
 const keys = new Set();
 // Center dead-zone prevents accidental input when a finger rests near the pivot.
 if (Math.hypot(dx, dy) < 0.10) return keys;
 // Eight-way sectors: a diagonal activates both adjacent directions.
 if (Math.abs(dx) > Math.abs(dy) * 0.42) keys.add(dx < 0 ? 'ArrowLeft' : 'ArrowRight');
 if (Math.abs(dy) > Math.abs(dx) * 0.42) keys.add(dy < 0 ? 'ArrowUp' : 'ArrowDown');
 return keys;
}
function refreshDpadInput() {
 const nextKeys = new Set();
 for (const keys of activeDpadPointers.values()) {
  for (const key of keys) nextKeys.add(key);
 }
 for (const key of dpadHeldKeys) {
  if (!nextKeys.has(key) && !dpadReleaseTimers.has(key)) {
   // Scratchはフレーム単位でキー状態を読むため、短すぎるタップを取りこぼさないよう短い保持時間を設ける。
   const timer = setTimeout(() => {
    dpadReleaseTimers.delete(key);
    const stillHeld = [...activeDpadPointers.values()].some(keys => keys.has(key));
    if (!stillHeld && dpadHeldKeys.has(key)) {
     sendKey(key, false); heldKeys.delete(key); dpadHeldKeys.delete(key); updateDpadTilt();
    }
   }, 45);
   dpadReleaseTimers.set(key, timer);
  }
 }
 for (const key of nextKeys) {
  const timer = dpadReleaseTimers.get(key);
  if (timer) { clearTimeout(timer); dpadReleaseTimers.delete(key); }
  if (!dpadHeldKeys.has(key)) {
   sendKey(key, true); heldKeys.add(key); dpadHeldKeys.add(key);
  }
 }
 updateDpadTilt();
}
const dpadElement = document.querySelector('.dpad');
updateDpadTilt();
dpadElement.addEventListener('pointerdown', event => {
 if (event.pointerType === 'mouse' && event.button !== 0) return;
 event.preventDefault();
 activeDpadPointers.set(event.pointerId, getDpadDirectionKeys(event));
 dpadElement.setPointerCapture?.(event.pointerId);
 refreshDpadInput();
});
dpadElement.addEventListener('pointermove', event => {
 if (!activeDpadPointers.has(event.pointerId)) return;
 event.preventDefault();
 activeDpadPointers.set(event.pointerId, getDpadDirectionKeys(event));
 refreshDpadInput();
});
function endDpadPointer(event) {
 if (!activeDpadPointers.delete(event.pointerId)) return;
 refreshDpadInput();
}
dpadElement.addEventListener('pointerup', endDpadPointer);
dpadElement.addEventListener('pointercancel', endDpadPointer);
dpadElement.addEventListener('lostpointercapture', endDpadPointer);
const activeActionPointers = new Map();
const actionKeyCounts = new Map();
const actionKeyDownTimes = new Map();
const actionKeyReleaseTimers = new Map();
const ACTION_MIN_PRESS_MS = 60;
const actionButtons = [...document.querySelectorAll('.action-buttons .control[data-key]')];
const actionButtonsElement = document.querySelector('.action-buttons');
// 同時押しの判定（専用HTMLのテンプレート側も同じ値）。
// 2つのボタンの「間」を押している時だけ同時押しにして、ふつうに押した時に同時押しにならないようにする。
//   ACTION_PAIR_MAX_RATIO：2つ目のボタンまでの距離が、1つ目までの距離の何倍以内なら同時押しにするか（1 に近いほど、ちょうど真ん中でないと同時押しにならない）
//   ACTION_PAIR_MAX_DISTANCE：2つ目のボタンの中心からの距離の上限（ボタンの大きさの何倍か）
//   ACTION_PAIR_MIN_OFFCENTER：1つ目のボタンの中心からこれ以上離れている時だけ同時押しにする（ボタンの大きさの何倍か。ボタンの真ん中付近を押した時は単押し）
const ACTION_PAIR_MAX_RATIO = 1.3;
const ACTION_PAIR_MAX_DISTANCE = 0.9;
const ACTION_PAIR_MIN_OFFCENTER = 0.42;
function getActionButtonsAtPoint(event, allowedButtons = actionButtons) {
 const candidates = allowedButtons.map(button => {
  const rect = button.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  return {button, distance: Math.hypot(event.clientX - cx, event.clientY - cy), radius: Math.min(rect.width, rect.height) * 0.78, size: Math.min(rect.width, rect.height)};
 }).sort((a, b) => a.distance - b.distance);
 if (!candidates.length) return [];
 const [first, second, third] = candidates;
 const isPair = Boolean(second
  && first.distance >= first.size * ACTION_PAIR_MIN_OFFCENTER
  && second.distance <= second.size * ACTION_PAIR_MAX_DISTANCE
  && second.distance <= first.distance * ACTION_PAIR_MAX_RATIO
  // ひし形の真ん中のように3つ以上が同じくらい近い時は同時押しにしない
  && !(third && third.distance < second.distance * 1.15));
 if (first.distance > (isPair ? first.size * ACTION_PAIR_MAX_DISTANCE : first.radius)) return [];
 return isPair ? [first.button, second.button] : [first.button];
}
function pressActionButton(button) {
 const key = button.dataset.key;
 const count = actionKeyCounts.get(key) || 0;
 actionKeyCounts.set(key, count + 1);
 if (count === 0) {
  const releaseTimer = actionKeyReleaseTimers.get(key);
  if (releaseTimer) { clearTimeout(releaseTimer); actionKeyReleaseTimers.delete(key); }
  if (!heldKeys.has(key)) {
   heldKeys.add(key);
   actionKeyDownTimes.set(key, performance.now());
   sendKey(key, true);
  }
 }
 button.classList.add('pressed');
}
function releaseActionButton(button) {
 const key = button.dataset.key;
 const count = (actionKeyCounts.get(key) || 1) - 1;
 if (count <= 0) {
  actionKeyCounts.delete(key);
  button.classList.remove('pressed');
  const downTime = actionKeyDownTimes.get(key) ?? performance.now();
  const remaining = Math.max(0, ACTION_MIN_PRESS_MS - (performance.now() - downTime));
  const releaseTimer = setTimeout(() => {
   actionKeyReleaseTimers.delete(key);
   if ((actionKeyCounts.get(key) || 0) === 0 && heldKeys.has(key)) {
    heldKeys.delete(key);
    actionKeyDownTimes.delete(key);
    sendKey(key, false);
   }
  }, remaining);
  actionKeyReleaseTimers.set(key, releaseTimer);
 } else actionKeyCounts.set(key, count);
}
function pressActionPointer(event) {
 if (event.pointerType === 'mouse' && event.button !== 0) return;
 event.preventDefault();
 if (activeActionPointers.has(event.pointerId)) return;
 const buttons = getActionButtonsAtPoint(event);
 if (!buttons.length) return;
 actionButtonsElement.setPointerCapture?.(event.pointerId);
 activeActionPointers.set(event.pointerId, {buttons, startX: event.clientX, startY: event.clientY});
 buttons.forEach(pressActionButton);
}
// 押したまま指を動かした時：指が離れたボタンは離し、新しく指が乗ったボタンを押す
// （これがないと、最初に押したボタンが指を離すまで押されたままになる。専用HTMLのテンプレート側も同じ処理）
// 押したまま真っすぐ滑らせている時は、その線の上にあるボタンだけを受け付ける。
// 例：Y→A（横）の時はXとBを、X→B（縦）の時はYとAを押さない（斜めのY→Xなども同じ考え方）。
//   ACTION_SLIDE_MIN_MOVE：押し始めた所からこれ以上動いたら方向で絞る（ボタンの大きさの何倍か）
//   ACTION_SLIDE_LINE_WIDTH：滑らせている線からボタンの中心までの距離がこれ以内なら受け付ける（ボタンの大きさの何倍か。小さいほど厳しい）
const ACTION_SLIDE_MIN_MOVE = 0.35;
const ACTION_SLIDE_LINE_WIDTH = 0.55;
function getButtonsAlongSlide(active, event) {
 const dx = event.clientX - active.startX;
 const dy = event.clientY - active.startY;
 const moved = Math.hypot(dx, dy);
 const rect = actionButtons[0]?.getBoundingClientRect();
 const size = rect ? Math.min(rect.width, rect.height) : 0;
 if (!size || moved < size * ACTION_SLIDE_MIN_MOVE) return actionButtons;
 const ux = dx / moved;
 const uy = dy / moved;
 return actionButtons.filter(button => {
  const r = button.getBoundingClientRect();
  const bx = r.left + r.width / 2 - active.startX;
  const by = r.top + r.height / 2 - active.startY;
  const along = bx * ux + by * uy;
  const across = Math.abs(bx * uy - by * ux);
  return across <= size * ACTION_SLIDE_LINE_WIDTH && along >= -size * 0.5;
 });
}
function moveActionPointer(event) {
 const active = activeActionPointers.get(event.pointerId);
 if (!active) return;
 const next = getActionButtonsAtPoint(event, getButtonsAlongSlide(active, event));
 for (const button of active.buttons) if (!next.includes(button)) releaseActionButton(button);
 for (const button of next) if (!active.buttons.includes(button)) pressActionButton(button);
 active.buttons = next;
}
function releaseActionPointer(event) {
 const active = activeActionPointers.get(event.pointerId);
 if (!active) return;
 activeActionPointers.delete(event.pointerId);
 active.buttons.forEach(releaseActionButton);
}
actionButtonsElement.addEventListener('pointerdown', pressActionPointer);
actionButtonsElement.addEventListener('pointermove', moveActionPointer);
actionButtonsElement.addEventListener('pointerup', releaseActionPointer);
actionButtonsElement.addEventListener('pointercancel', releaseActionPointer);
actionButtonsElement.addEventListener('lostpointercapture', releaseActionPointer);
actionButtonsElement.addEventListener('contextmenu', event => event.preventDefault());
// iPhone対策：ボタンを触っている間、iPhoneが長押し・スクロールの判定をしてゲームの処理を止めてしまうため、
// 十字キー・ABXYのタッチ操作を既定の動作から切り離す（入力そのものは pointer イベントで処理）
for (const element of [dpadElement, actionButtonsElement]) {
 if (!element) continue;
 element.addEventListener('touchstart', event => event.preventDefault(), { passive: false });
 element.addEventListener('touchmove', event => event.preventDefault(), { passive: false });
}
function releaseAll() {
 activeDpadPointers.clear();
 for (const timer of dpadReleaseTimers.values()) clearTimeout(timer);
 dpadReleaseTimers.clear();
 activeActionPointers.clear();
 actionKeyCounts.clear();
 for (const timer of actionKeyReleaseTimers.values()) clearTimeout(timer);
 actionKeyReleaseTimers.clear();
 actionKeyDownTimes.clear();
 for (const key of heldKeys) sendKey(key, false);
 heldKeys.clear();
 dpadHeldKeys.clear();
 document.querySelectorAll('.control.pressed').forEach(b => b.classList.remove('pressed'));
 updateDpadTilt();
}
document.querySelectorAll('.system-button').forEach(button => { const release = () => button.classList.remove('pressed'); button.addEventListener('pointerdown', () => button.classList.add('pressed')); ['pointerup', 'pointercancel', 'pointerleave'].forEach(type => button.addEventListener(type, release)); });
// START を押すまでゲームを動かさない（本体のプレイヤーと同じ。scaffolding.start() は旗も押すので、読み込み後は vm.start() だけにする）
let isGameStarted = false;
document.getElementById('green-flag').addEventListener('click', () => { if (!scaffolding) return; isGameStarted = true; scaffolding.greenFlag(); });
document.getElementById('stop-button').addEventListener('click', () => { releaseAll(); scaffolding?.stopAll(); isGameStarted = false; });
window.addEventListener('blur', releaseAll); document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
(async () => {
 try {
  if (!window.Scaffolding) throw new Error('ゲーム実行エンジンを読み込めませんでした。');
  scaffolding = new window.Scaffolding.Scaffolding(); scaffolding.width = 480; scaffolding.height = 360; scaffolding.resizeMode = 'preserve-ratio'; scaffolding.setup();
  const storage = scaffolding.storage;
  storage.addWebStore([storage.AssetType.ImageVector, storage.AssetType.ImageBitmap, storage.AssetType.Sound], asset => 'https://assets.scratch.mit.edu/internalapi/asset/' + asset.assetId + '.' + asset.dataFormat + '/get/');
  scaffolding.appendTo(projectElement);
  const runtime = scaffolding.vm.runtime; const startHats = runtime.startHats.bind(runtime);
  runtime.startHats = (...args) => (isGameStarted ? startHats(...args) : []);
  const binary = atob(PROJECT_B64); const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  await scaffolding.loadProject(bytes); scaffolding.vm.start(); placeholder.hidden = true; document.title = GAME_TITLE;
 } catch (error) { status(error.message || 'ゲームの読み込みに失敗しました。'); console.error(error); }
})();
})();
<\/script></body></html>`;
  }

  sb3FileInput.addEventListener('change', () => {
    selectedSb3File = sb3FileInput.files?.[0] || null;
    exportHtmlButton.disabled = !selectedSb3File;
    previewSb3Button.disabled = !selectedSb3File;
    if (selectedSb3File && !gameTitleInput.value.trim()) {
      gameTitleInput.value = selectedSb3File.name.replace(/\.sb3$/i, '');
    }
    statusElement.textContent = selectedSb3File ? `選択中：${selectedSb3File.name}` : 'SB3ファイルの選択を解除しました。';
  });

  previewSb3Button.addEventListener('click', async () => {
    if (!selectedSb3File) return;
    try {
      previewSb3Button.disabled = true;
      setStatus('SB3をプレイヤーに読み込んでいます…');
      const data = await selectedSb3File.arrayBuffer();
      releaseAllKeys();
      if (!scaffolding) createPlayer();
      else scaffolding.stopAll();
      clearProjectMonitors();
      await scaffolding.loadProject(data);
      showProjectWithoutStarting();
      loadedProjectId = null;
      hasLoadedProject = true;
      ratingSection.hidden = true;
      projectInfoSection.hidden = true;
      if (projectCreditsSection) projectCreditsSection.hidden = true;
      scratchProjectLink.removeAttribute('href');
      placeholder.hidden = true;
      applyKeyMapForProject(`sb3:${selectedSb3File.name}`);
      showUnsupportedKeyWarning();
      setStatus(`SB3プレビュー準備完了：${selectedSb3File.name}`, false);
      closeSettings();
    } catch (error) {
      setStatus(error.message || 'SB3の読み込みに失敗しました。');
      openSettings();
      console.error(error);
    } finally {
      previewSb3Button.disabled = !selectedSb3File;
    }
  });

  exportHtmlButton.addEventListener('click', async () => {
    if (!selectedSb3File) return;
    try {
      exportHtmlButton.disabled = true;
      statusElement.textContent = '専用HTMLを生成しています…';
      const html = await createStandaloneHtml(selectedSb3File, gameTitleInput.value.trim(), gameDescriptionInput.value.trim());
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      const safeName = (gameTitleInput.value.trim() || 'scratch-game').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
      anchor.href = url; anchor.download = `${safeName}.html`;
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      statusElement.textContent = `HTMLを生成しました（SB3 ${(selectedSb3File.size / 1024 / 1024).toFixed(2)} MB）。Web公開してURLをQR化してください。`;
    } catch (error) {
      statusElement.textContent = error.message || 'HTMLの生成に失敗しました。';
      console.error(error);
    } finally {
      exportHtmlButton.disabled = !selectedSb3File;
    }
  });

  // QRCodeライブラリが初期読み込みに失敗していても、ボタン操作時に再読み込みする。
  function ensureQRCodeLibrary() {
    if (window.QRCode) return Promise.resolve(window.QRCode);

    const sources = [
      'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js',
      'https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js'
    ];

    return sources.reduce((promise, src) => promise.catch(() => new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = () => window.QRCode ? resolve(window.QRCode) : reject(new Error('QRコードライブラリを確認できません。'));
      script.onerror = () => reject(new Error('QRコードライブラリを読み込めません。'));
      document.head.appendChild(script);
    })), Promise.reject(new Error('QRコードライブラリを読み込めません。')));
  }

  // QRコードの案内・エラーは、QRコードの下の文字欄に表示する
  function showQrMessage(message) {
    qrUrlOutput.textContent = message;
    qrUrlOutput.hidden = false;
  }

  // 共有用のアドレス（QRコードとリンクのコピーで共通）。作れない時は理由を返す
  function buildShareUrl() {
    if (!loadedProjectId) return { error: 'Scratchゲームを読み込んでから共有してください。' };
    if (!['http:', 'https:'].includes(window.location.protocol)) {
      return { error: 'Web公開されたプレイヤー上で共有してください。' };
    }
    const playerUrl = new URL(window.location.href);
    playerUrl.hash = '';
    playerUrl.searchParams.set('project', loadedProjectId);
    // キー割り当てを初期から変えている時だけ、アドレスに入れる
    // （「:」「,」を %3A などに変換すると長くなるので、変換せずに付け足す。値は英数字と「:」「,」だけ）
    playerUrl.searchParams.delete('keys');
    // 開発者モードの合図（?dev=1）は配布するリンクに入れない
    playerUrl.searchParams.delete('dev');
    const keysValue = keyMapToUrlValue(keyMap);
    return { url: playerUrl.href + (keysValue ? `&keys=${keysValue}` : '') };
  }

  document.getElementById('make-qr').addEventListener('click', async () => {
    qrOutput.replaceChildren();
    generatedQrCanvas = null;
    downloadQrButton.hidden = true;
    qrUrlOutput.hidden = true;
    qrUrlOutput.textContent = '';

    const share = buildShareUrl();
    if (share.error) {
      showQrMessage(share.error);
      return;
    }

    statusElement.textContent = 'QRコードを生成しています…';
    try {
      const QRCodeLibrary = await ensureQRCodeLibrary();
      const qrUrl = share.url;

      new QRCodeLibrary(qrOutput, {
        text: qrUrl,
        width: 220,
        height: 220,
        colorDark: '#111318',
        colorLight: '#ffffff',
        correctLevel: QRCodeLibrary.CorrectLevel.H
      });

      qrUrlOutput.textContent = qrUrl;
      qrUrlOutput.hidden = false;
      window.setTimeout(() => {
        generatedQrCanvas = qrOutput.querySelector('canvas') || null;
        const generatedImage = qrOutput.querySelector('img');
        if (!generatedQrCanvas && generatedImage && generatedImage.complete) {
          const canvas = document.createElement('canvas');
          canvas.width = 220;
          canvas.height = 220;
          const context = canvas.getContext('2d');
          if (context) {
            context.drawImage(generatedImage, 0, 0, 220, 220);
            generatedQrCanvas = canvas;
          }
        }
        downloadQrButton.hidden = !generatedQrCanvas;
        if (!qrOutput.childElementCount) showQrMessage('QRコードを生成できませんでした。');
      }, 250);
    } catch (error) {
      console.error('QRコード生成エラー:', error);
      showQrMessage(`${error.message || 'QRコードの生成に失敗しました。'} ネット接続を確認してください。`);
    }
  });

  downloadQrButton.addEventListener('click', () => {
    if (!generatedQrCanvas) return;
    const anchor = document.createElement('a'); anchor.href = generatedQrCanvas.toDataURL('image/png'); anchor.download = 'game-qr.png'; anchor.click();
  });

  // ---- リンクのコピー：QRコードと同じアドレスをクリップボードへ ----
  const copyLinkButton = document.getElementById('copy-link');
  const COPY_LINK_LABEL = copyLinkButton.textContent;
  let copyLinkTimer = 0;

  // クリップボードAPIは https か localhost でしか使えないので、使えない時は昔の方法でコピーする
  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try { await navigator.clipboard.writeText(text); return true; } catch (error) { /* 下の方法を試す */ }
    }
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length);
    let copied = false;
    try { copied = document.execCommand('copy'); } catch (error) { copied = false; }
    area.remove();
    return copied;
  }

  copyLinkButton.addEventListener('click', async () => {
    const share = buildShareUrl();
    if (share.error) {
      showQrMessage(share.error);
      return;
    }
    const copied = await copyText(share.url);
    if (!copied) {
      // コピーできなかった時は、アドレスを表示して手で選べるようにする
      showQrMessage(`コピーできませんでした。次のリンクを長押ししてコピーしてください：${share.url}`);
      return;
    }
    // ボタンの文字を少しの間「コピーしました」に変える
    copyLinkButton.textContent = '✓ リンクをコピーしました';
    copyLinkButton.classList.add('is-copied');
    window.clearTimeout(copyLinkTimer);
    copyLinkTimer = window.setTimeout(() => {
      copyLinkButton.textContent = COPY_LINK_LABEL;
      copyLinkButton.classList.remove('is-copied');
    }, 2000);
  });

  function keyboardDevice() {
    return scaffolding?.vm?.runtime?.ioDevices?.keyboard || null;
  }

  // key は画面のボタンの名前（'ArrowUp'、'a' など）。キー割り当てに従って、実際にゲームへ送るキーに置き換える。
  // 2つのボタンに同じキーを割り当てた時、片方を離しただけでキーが離されないよう、押している数を数える
  const outputKeyCounts = new Map();
  function sendKey(key, isDown) {
    const device = keyboardDevice();
    if (!device) return;
    const outputKey = scratchKeyToEventKey(keyMap[key] || key);
    const count = outputKeyCounts.get(outputKey) || 0;
    if (isDown) {
      outputKeyCounts.set(outputKey, count + 1);
      if (count === 0) device.postData({ key: outputKey, isDown: true });
    } else {
      if (count <= 1) {
        outputKeyCounts.delete(outputKey);
        device.postData({ key: outputKey, isDown: false });
      } else outputKeyCounts.set(outputKey, count - 1);
    }
  }


  const dpadElement = document.querySelector('.dpad');
  const dpadHeldKeys = new Set();
  const activeDpadPointers = new Map();
  const dpadReleaseTimers = new Map();
  function updateDpadTilt() {
    if (!dpadElement) return;
    const up = dpadHeldKeys.has('ArrowUp') && !dpadHeldKeys.has('ArrowDown');
    const down = dpadHeldKeys.has('ArrowDown') && !dpadHeldKeys.has('ArrowUp');
    const left = dpadHeldKeys.has('ArrowLeft') && !dpadHeldKeys.has('ArrowRight');
    const right = dpadHeldKeys.has('ArrowRight') && !dpadHeldKeys.has('ArrowLeft');
    const directions = [];
    if (up) directions.push('up');
    if (down) directions.push('down');
    if (left) directions.push('left');
    if (right) directions.push('right');
    const state = directions.length ? directions.join('-') : 'neutral';
    dpadElement.classList.remove(...Array.from(dpadElement.classList).filter(name => name.startsWith('state-')));
    dpadElement.classList.add('state-' + state);
  }
  function getDpadDirectionKeys(event) {
    const rect = dpadElement.getBoundingClientRect();
    const dx = (event.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
    const dy = (event.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
    const keys = new Set();
    if (Math.hypot(dx, dy) < 0.10) return keys;
    if (Math.abs(dx) > Math.abs(dy) * 0.42) keys.add(dx < 0 ? 'ArrowLeft' : 'ArrowRight');
    if (Math.abs(dy) > Math.abs(dx) * 0.42) keys.add(dy < 0 ? 'ArrowUp' : 'ArrowDown');
    return keys;
  }
  function refreshDpadInput() {
    const nextKeys = new Set();
    for (const keys of activeDpadPointers.values()) for (const key of keys) nextKeys.add(key);
    for (const key of dpadHeldKeys) {
      if (!nextKeys.has(key) && !dpadReleaseTimers.has(key)) {
        const timer = setTimeout(() => {
          dpadReleaseTimers.delete(key);
          const stillHeld = [...activeDpadPointers.values()].some(keys => keys.has(key));
          if (!stillHeld && dpadHeldKeys.has(key)) {
            sendKey(key, false); heldKeys.delete(key); dpadHeldKeys.delete(key); updateDpadTilt();
          }
        }, 45);
        dpadReleaseTimers.set(key, timer);
      }
    }
    for (const key of nextKeys) {
      const timer = dpadReleaseTimers.get(key);
      if (timer) { clearTimeout(timer); dpadReleaseTimers.delete(key); }
      if (!dpadHeldKeys.has(key)) {
        sendKey(key, true); heldKeys.add(key); dpadHeldKeys.add(key);
      }
    }
    updateDpadTilt();
  }
  if (dpadElement) {
    dpadElement.addEventListener('pointerdown', event => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      activeDpadPointers.set(event.pointerId, getDpadDirectionKeys(event));
      dpadElement.setPointerCapture?.(event.pointerId);
      refreshDpadInput();
    });
    dpadElement.addEventListener('pointermove', event => {
      if (!activeDpadPointers.has(event.pointerId)) return;
      event.preventDefault();
      activeDpadPointers.set(event.pointerId, getDpadDirectionKeys(event));
      refreshDpadInput();
    });
    const endDpadPointer = event => {
      if (!activeDpadPointers.delete(event.pointerId)) return;
      refreshDpadInput();
    };
    dpadElement.addEventListener('pointerup', endDpadPointer);
    dpadElement.addEventListener('pointercancel', endDpadPointer);
    dpadElement.addEventListener('lostpointercapture', endDpadPointer);
    dpadElement.addEventListener('contextmenu', event => event.preventDefault());
  }

  const activeActionPointers = new Map();
  const actionKeyCounts = new Map();
  const actionKeyDownTimes = new Map();
  const actionKeyReleaseTimers = new Map();
  const ACTION_MIN_PRESS_MS = 60;
  const actionButtons = [...document.querySelectorAll('.action-buttons .control[data-key]')];
  const actionButtonsElement = document.querySelector('.action-buttons');
  // 同時押しの判定（専用HTMLのテンプレート側も同じ値）。
  // 2つのボタンの「間」を押している時だけ同時押しにして、ふつうに押した時に同時押しにならないようにする。
  //   ACTION_PAIR_MAX_RATIO：2つ目のボタンまでの距離が、1つ目までの距離の何倍以内なら同時押しにするか（1 に近いほど、ちょうど真ん中でないと同時押しにならない）
  //   ACTION_PAIR_MAX_DISTANCE：2つ目のボタンの中心からの距離の上限（ボタンの大きさの何倍か）
  //   ACTION_PAIR_MIN_OFFCENTER：1つ目のボタンの中心からこれ以上離れている時だけ同時押しにする（ボタンの大きさの何倍か。ボタンの真ん中付近を押した時は単押し）
  const ACTION_PAIR_MAX_RATIO = 1.3;
  const ACTION_PAIR_MAX_DISTANCE = 0.9;
  const ACTION_PAIR_MIN_OFFCENTER = 0.42;
  function getActionButtonsAtPoint(event, allowedButtons = actionButtons) {
    const candidates = allowedButtons.map(button => {
      const rect = button.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      return {button, distance: Math.hypot(event.clientX - cx, event.clientY - cy), radius: Math.min(rect.width, rect.height) * 0.78, size: Math.min(rect.width, rect.height)};
    }).sort((a, b) => a.distance - b.distance);
    if (!candidates.length) return [];
    const [first, second, third] = candidates;
    const isPair = Boolean(second
      && first.distance >= first.size * ACTION_PAIR_MIN_OFFCENTER
      && second.distance <= second.size * ACTION_PAIR_MAX_DISTANCE
      && second.distance <= first.distance * ACTION_PAIR_MAX_RATIO
      // ひし形の真ん中のように3つ以上が同じくらい近い時は同時押しにしない
      && !(third && third.distance < second.distance * 1.15));
    if (first.distance > (isPair ? first.size * ACTION_PAIR_MAX_DISTANCE : first.radius)) return [];
    return isPair ? [first.button, second.button] : [first.button];
  }
  function pressActionButton(button) {
    const key = button.dataset.key;
    const count = actionKeyCounts.get(key) || 0;
    actionKeyCounts.set(key, count + 1);
    if (count === 0) {
      const releaseTimer = actionKeyReleaseTimers.get(key);
      if (releaseTimer) { clearTimeout(releaseTimer); actionKeyReleaseTimers.delete(key); }
      if (!heldKeys.has(key)) {
        heldKeys.add(key);
        actionKeyDownTimes.set(key, performance.now());
        sendKey(key, true);
      }
    }
    button.classList.add('pressed');
  }
  function releaseActionButton(button) {
    const key = button.dataset.key;
    const count = (actionKeyCounts.get(key) || 1) - 1;
    if (count <= 0) {
      actionKeyCounts.delete(key);
      button.classList.remove('pressed');
      const downTime = actionKeyDownTimes.get(key) ?? performance.now();
      const remaining = Math.max(0, ACTION_MIN_PRESS_MS - (performance.now() - downTime));
      const releaseTimer = setTimeout(() => {
        actionKeyReleaseTimers.delete(key);
        if ((actionKeyCounts.get(key) || 0) === 0 && heldKeys.has(key)) {
          heldKeys.delete(key);
          actionKeyDownTimes.delete(key);
          sendKey(key, false);
        }
      }, remaining);
      actionKeyReleaseTimers.set(key, releaseTimer);
    } else actionKeyCounts.set(key, count);
  }
  function pressActionPointer(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    if (activeActionPointers.has(event.pointerId)) return;
    const buttons = getActionButtonsAtPoint(event);
    if (!buttons.length) return;
    actionButtonsElement.setPointerCapture?.(event.pointerId);
    activeActionPointers.set(event.pointerId, {buttons, startX: event.clientX, startY: event.clientY});
    buttons.forEach(pressActionButton);
  }
  // 押したまま指を動かした時：指が離れたボタンは離し、新しく指が乗ったボタンを押す
  // （これがないと、最初に押したボタンが指を離すまで押されたままになる。専用HTMLのテンプレート側も同じ処理）
  // 押したまま真っすぐ滑らせている時は、その線の上にあるボタンだけを受け付ける。
  // 例：Y→A（横）の時はXとBを、X→B（縦）の時はYとAを押さない（斜めのY→Xなども同じ考え方）。
  //   ACTION_SLIDE_MIN_MOVE：押し始めた所からこれ以上動いたら方向で絞る（ボタンの大きさの何倍か）
  //   ACTION_SLIDE_LINE_WIDTH：滑らせている線からボタンの中心までの距離がこれ以内なら受け付ける（ボタンの大きさの何倍か。小さいほど厳しい）
  const ACTION_SLIDE_MIN_MOVE = 0.35;
  const ACTION_SLIDE_LINE_WIDTH = 0.55;
  function getButtonsAlongSlide(active, event) {
    const dx = event.clientX - active.startX;
    const dy = event.clientY - active.startY;
    const moved = Math.hypot(dx, dy);
    const rect = actionButtons[0]?.getBoundingClientRect();
    const size = rect ? Math.min(rect.width, rect.height) : 0;
    if (!size || moved < size * ACTION_SLIDE_MIN_MOVE) return actionButtons;
    const ux = dx / moved;
    const uy = dy / moved;
    return actionButtons.filter(button => {
      const r = button.getBoundingClientRect();
      const bx = r.left + r.width / 2 - active.startX;
      const by = r.top + r.height / 2 - active.startY;
      const along = bx * ux + by * uy;
      const across = Math.abs(bx * uy - by * ux);
      return across <= size * ACTION_SLIDE_LINE_WIDTH && along >= -size * 0.5;
    });
  }
  function moveActionPointer(event) {
    const active = activeActionPointers.get(event.pointerId);
    if (!active) return;
    const next = getActionButtonsAtPoint(event, getButtonsAlongSlide(active, event));
    for (const button of active.buttons) if (!next.includes(button)) releaseActionButton(button);
    for (const button of next) if (!active.buttons.includes(button)) pressActionButton(button);
    active.buttons = next;
  }
  function releaseActionPointer(event) {
    const active = activeActionPointers.get(event.pointerId);
    if (!active) return;
    activeActionPointers.delete(event.pointerId);
    active.buttons.forEach(releaseActionButton);
  }
  actionButtonsElement.addEventListener('pointerdown', pressActionPointer);
  actionButtonsElement.addEventListener('pointermove', moveActionPointer);
  actionButtonsElement.addEventListener('pointerup', releaseActionPointer);
  actionButtonsElement.addEventListener('pointercancel', releaseActionPointer);
  actionButtonsElement.addEventListener('lostpointercapture', releaseActionPointer);
  actionButtonsElement.addEventListener('contextmenu', event => event.preventDefault());

  // iPhone対策：ボタンを触っている間、iPhoneが長押し・スクロールの判定をしてゲームの処理を止めてしまうため、
  // 十字キー・ABXYのタッチ操作を既定の動作から切り離す（入力そのものは pointer イベントで処理）。
  // 専用HTMLのテンプレート側にも同じ処理がある
  for (const element of [dpadElement, actionButtonsElement]) {
    if (!element) continue;
    element.addEventListener('touchstart', event => event.preventDefault(), { passive: false });
    element.addEventListener('touchmove', event => event.preventDefault(), { passive: false });
  }

  function releaseAllKeys() {
    activeDpadPointers.clear();
    for (const timer of dpadReleaseTimers.values()) clearTimeout(timer);
    dpadReleaseTimers.clear();
    activeActionPointers.clear();
    actionKeyCounts.clear();
    for (const timer of actionKeyReleaseTimers.values()) clearTimeout(timer);
    actionKeyReleaseTimers.clear();
    actionKeyDownTimes.clear();
    for (const key of heldKeys) sendKey(key, false);
    // 念のため、まだ押されたままのキーもすべて離す
    const device = keyboardDevice();
    for (const outputKey of outputKeyCounts.keys()) device?.postData({ key: outputKey, isDown: false });
    outputKeyCounts.clear();
    heldKeys.clear();
    dpadHeldKeys.clear();
    document.querySelectorAll('.control.pressed').forEach(button => button.classList.remove('pressed'));
    updateDpadTilt();
  }

  document.getElementById('load-form').addEventListener('submit', event => {
    event.preventDefault();
    loadProject(urlInput.value);
  });

  settingsToggle.addEventListener('click', () => {
    if (settingsPanel.hidden) openSettings();
    else closeSettings();
  });
  infoToggle.addEventListener('click', () => {
    if (infoPanel.hidden) openInfo();
    else closeInfo();
  });

  document.getElementById('settings-close').addEventListener('click', closeSettings);
  document.getElementById('info-close').addEventListener('click', closeInfo);

  document.addEventListener('pointerdown', event => {
    if (!settingsPanel.hidden && !settingsPanel.contains(event.target) && !settingsToggle.contains(event.target)) closeSettings();
    if (!infoPanel.hidden && !infoPanel.contains(event.target) && !infoToggle.contains(event.target)) closeInfo();
  });

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      closeSettings();
      closeInfo();
    }
  });
  wallpaperSelect.addEventListener('change', async () => {
    const selected = wallpaperSelect.value;
    if (selected === 'custom') {
      customWallpaperRow.hidden = false;
      if (customSkinObjectUrl) applyWallpaper('custom');
      else statusElement.textContent = 'プレイヤーに使う画像ファイルを選択してください。';
      return;
    }
    applyWallpaper(selected);
    statusElement.textContent = 'プレイヤーの外観を変更しました。';
  });

  wallpaperFileInput.addEventListener('change', async () => {
    const file = wallpaperFileInput.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      statusElement.textContent = '画像ファイルを選択してください。';
      wallpaperFileInput.value = '';
      return;
    }
    try {
      await saveCustomSkin(file);
      setCustomSkin(file);
      applyWallpaper('custom');
      statusElement.textContent = `プレイヤー画像を設定しました：${file.name}`;
    } catch (error) {
      statusElement.textContent = '画像を保存できませんでした。別の画像を選択してください。';
      console.error(error);
    }
  });

  clearWallpaperButton.addEventListener('click', async () => {
    try {
      await deleteCustomSkin();
      setCustomSkin(null);
      wallpaperFileInput.value = '';
      applyWallpaper('classic');
      statusElement.textContent = 'オリジナル画像を解除しました。';
    } catch (error) {
      statusElement.textContent = '画像を解除できませんでした。';
      console.error(error);
    }
  });

  // START / STOP を押している間は .pressed を付けて、押し込んだ見た目にする
  // （iPhoneのSafariは :active が効きにくいので、指が触れている間を自分で判定する）
  document.querySelectorAll('.system-button').forEach(button => {
    const release = () => button.classList.remove('pressed');
    button.addEventListener('pointerdown', () => button.classList.add('pressed'));
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(type => button.addEventListener(type, release));
  });

  // START / STOP は設定メニューではなく、本体レイアウト上の物理ボタン風UIで操作する。
  document.getElementById('green-flag').addEventListener('click', () => {
    if (scaffolding && hasLoadedProject) startGame();
  });

  document.getElementById('stop-button').addEventListener('click', () => {
    releaseAllKeys();
    scaffolding?.stopAll();
    isGameStarted = false;
  });

  // フルスクリーン。iPhoneのSafariはページのフルスクリーンに対応していないので、
  // 代わりに「ホーム画面に追加」で開く方法を案内する（ホーム画面から開くと、ブラウザーのバーが消えて画面いっぱいになる）
  const fullscreenHint = document.getElementById('fullscreen-hint');
  function showFullscreenHint(message) {
    if (!fullscreenHint) return;
    fullscreenHint.textContent = message;
    fullscreenHint.hidden = false;
  }
  document.getElementById('fullscreen-button').addEventListener('click', async () => {
    const root = document.documentElement;
    const request = root.requestFullscreen || root.webkitRequestFullscreen;
    const currentElement = document.fullscreenElement || document.webkitFullscreenElement;
    const isStandalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
    if (isStandalone) {
      showFullscreenHint('ホーム画面から開いているので、すでに画面いっぱいで表示しています。');
      return;
    }
    if (!request) {
      showFullscreenHint('iPhoneのSafariではフルスクリーンを使えません。下の共有ボタン（□に↑）→「ホーム画面に追加」で追加し、ホーム画面のアイコンから開くと、画面いっぱいで遊べます。');
      return;
    }
    try {
      if (!currentElement) await request.call(root);
      else await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    } catch (error) {
      console.warn('Fullscreen is unavailable:', error);
      showFullscreenHint('このブラウザーではフルスクリーンを利用できません。');
    }
  });

  window.addEventListener('blur', releaseAllKeys);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) releaseAllKeys();
  });
  window.addEventListener('pagehide', releaseAllKeys);

  // iPhoneの縦画面では、操作方法・設定ボタンを本体の右上の角に置く。
  // 本体の位置は画面の大きさやSafariのバーで変わるので、そのたびに本体の上の端・右の端を測って
  // CSSの --ios-shell-top / --ios-shell-right に入れる（css/style.css の「iPhone（iOS）の縦画面」）
  const playerLayoutElement = document.querySelector('.player-layout');
  function updateShellEdgeVariables() {
    if (!playerLayoutElement) return;
    const rect = playerLayoutElement.getBoundingClientRect();
    document.body.style.setProperty('--ios-shell-top', `${rect.top}px`);
    document.body.style.setProperty('--ios-shell-right', `${document.documentElement.clientWidth - rect.right}px`);
  }
  if (window.ResizeObserver && playerLayoutElement) new ResizeObserver(updateShellEdgeVariables).observe(playerLayoutElement);

  // iPhoneの縦画面で「縦に長い」（Safariのタブが「コンパクト」の時など）かを判定し、<html> に is-ios-tall を付ける。
  // 上下にボタン用の黒帯（時計などの表示＋48px、最低52px）を作っても、
  // 本体（細くした横幅 × --ios-tall-shell-aspect）が収まる高さがあれば「縦に長い」とする
  const safeAreaProbe = document.createElement('div');
  safeAreaProbe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:env(safe-area-inset-top);visibility:hidden;pointer-events:none;';
  document.body.appendChild(safeAreaProbe);
  function updateIosTallLayout() {
    const root = document.documentElement;
    if (!root.classList.contains('is-ios')) return;
    const width = root.clientWidth;
    const height = window.visualViewport?.height || window.innerHeight;
    const styles = getComputedStyle(root);
    const sideMargin = parseFloat(getComputedStyle(document.body).getPropertyValue('--ios-shell-side-margin')) || 0;
    const aspect = parseFloat(styles.getPropertyValue('--ios-tall-shell-aspect')) || 1.5;
    const safeTop = safeAreaProbe.getBoundingClientRect().height;
    const letterbox = Math.max(52, safeTop + 48);
    const needed = (width - 2 * sideMargin) * aspect + 2 * letterbox;
    root.classList.toggle('is-ios-tall', height > width && height >= needed);
    lastLayoutDebug = { width, height, innerHeight: window.innerHeight, clientHeight: root.clientHeight, safeTop, letterbox, needed: Math.round(needed) };
  }
  // アドレスに ?debug=1 を付けた時だけ、画面の左下にレイアウトの判定に使った数値を表示する（実機の確認用）
  let lastLayoutDebug = null;
  const layoutDebugElement = new URLSearchParams(window.location.search).get('debug') === '1'
    ? Object.assign(document.createElement('pre'), { style: 'position:fixed;left:4px;bottom:4px;z-index:99;margin:0;padding:4px 6px;background:#000c;color:#7f7;font:10px/1.35 monospace;pointer-events:none;white-space:pre;' })
    : null;
  if (layoutDebugElement) document.body.appendChild(layoutDebugElement);
  function showLayoutDebug() {
    if (!layoutDebugElement) return;
    const root = document.documentElement;
    const rect = playerLayoutElement?.getBoundingClientRect();
    const info = {
      ios: root.classList.contains('is-ios'),
      tall: root.classList.contains('is-ios-tall'),
      ...(lastLayoutDebug || {}),
      shellTop: rect ? Math.round(rect.top) : null,
      shellBottom: rect ? Math.round(rect.bottom) : null,
      css: document.querySelector('link[rel="stylesheet"][href*="style.css"]')?.getAttribute('href'),
      js: document.querySelector('script[src*="app.js"]')?.getAttribute('src')
    };
    layoutDebugElement.textContent = Object.entries(info).map(([key, value]) => `${key}: ${value}`).join('\n');
  }
  function updatePortraitLayout() {
    updateIosTallLayout();
    updateShellEdgeVariables();
    showLayoutDebug();
  }
  window.addEventListener('resize', updatePortraitLayout);
  window.addEventListener('orientationchange', updatePortraitLayout);
  window.visualViewport?.addEventListener('resize', updatePortraitLayout);
  updatePortraitLayout();

  restoreWallpaper();
  renderKeyMapControls();
  // 開発者モードは普段は隠す。表示するのは次の時だけ：
  //  ・自分のPCのローカルサーバー（localhost / 127.0.0.1 / 192.168.〜）で開いた時
  //  ・アドレスに ?dev=1 を付けて開いた時（その端末のブラウザーに記憶。?dev=0 で解除）
  // ※ 画面から隠すだけで、ページのファイル自体は誰でも見られる点に注意
  (() => {
    const DEV_STORAGE_KEY = 'sgp-dev';
    const devParam = new URLSearchParams(window.location.search).get('dev');
    try {
      if (devParam === '1') localStorage.setItem(DEV_STORAGE_KEY, '1');
      if (devParam === '0') localStorage.removeItem(DEV_STORAGE_KEY);
    } catch (error) { /* 保存できない環境では、その回だけの判定にする */ }
    let remembered = false;
    try { remembered = localStorage.getItem(DEV_STORAGE_KEY) === '1'; } catch (error) { remembered = false; }
    const isLocalHost = /^(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+)$/.test(window.location.hostname)
      || window.location.protocol === 'file:';
    const developerTools = document.getElementById('developer-tools');
    if (developerTools) developerTools.hidden = !(isLocalHost || devParam === '1' || remembered);
  })();
  // QRコード経由で開かれた場合はURLのprojectパラメータを優先する。
  // 数字の作品IDとして妥当な値だけを採用し、それ以外は default-project.txt の作品を読み込む。
  const startupParams = new URLSearchParams(window.location.search);
  const requestedProjectId = startupParams.get('project');
  if (requestedProjectId && /^\d+$/.test(requestedProjectId)) loadProject(requestedProjectId);
  else loadDefaultProject();

  // default-project.txt から最初に開く作品のIDを読む。# で始まる行と空行は読み飛ばす。
  async function readDefaultProjectId() {
    try {
      // no-store：ファイルを書きかえたら、次に開いた時にすぐ反映されるようにする
      const response = await fetch(DEFAULT_PROJECT_FILE, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const line = (await response.text()).split(/\r?\n/).map(text => text.trim()).find(text => text && !text.startsWith('#'));
      return extractProjectId(line || '');
    } catch (error) {
      console.warn(`${DEFAULT_PROJECT_FILE} を読めないため、予備の作品を開きます:`, error);
      return FALLBACK_PROJECT_ID;
    }
  }

  async function loadDefaultProject() {
    const initialInput = urlInput.value;
    const sequenceBefore = loadSequence;
    const projectId = await readDefaultProjectId();
    // 待っている間に別のゲームの読み込みが始まっていたら、そちらを優先する
    if (loadSequence !== sequenceBefore) return;
    if (urlInput.value === initialInput) urlInput.value = `https://scratch.mit.edu/projects/${projectId}/`;
    loadProject(projectId);
  }
})();
