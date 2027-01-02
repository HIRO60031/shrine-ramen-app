(() => {
  'use strict';

  const LEGACY_STORAGE_KEY = 'shrine_ramen_log_v1';
  const DRIVE_CONFIG_KEY = 'shrine_ramen_drive_config_v1';
  const GMAPS_QUOTA_KEY = 'shrine_ramen_gmaps_quota_v1';

  // Google Maps 1日50回制限（変更不可・月間無料枠10,000回を絶対に超えないハードロック）
  const GMAPS_LIMITS = Object.freeze({
    DAILY_MAX: 50,
    MONTHLY_MAX: 1550
  });

  const RAMEN_STYLES = Object.freeze([
    '醤油',
    '塩',
    '味噌',
    '豚骨',
    '家系',
    '二郎系',
    'つけ麺',
    '鶏白湯',
    '台湾ラーメン',
    '担々麺',
    'まぜそば'
  ]);

  const MAX_RAMEN_MENUS = 5;

  const SAMPLE_RECORDS = [
    {
      id: 'sample-shrine-1',
      category: 'shrine',
      name: '明治神宮',
      visitDate: '2026-11-03',
      rating: 5,
      memo: '早朝の参道がとても静かで清々しかった。大鳥居が圧巻で、御朱印も無事に拝受。',
      lat: 35.676398,
      lng: 139.699326,
      address: '東京都渋谷区代々木神園町1-1'
    },
    {
      id: 'sample-shrine-2',
      category: 'shrine',
      name: '神田明神',
      visitDate: '2026-11-18',
      rating: 4,
      memo: '朱色の随神門が鮮やか。仕事運のお守りを購入。境内もきれいで参拝しやすい。',
      lat: 35.701988,
      lng: 139.767921,
      address: '東京都千代田区外神田2-16-2'
    },
    {
      id: 'sample-shrine-3',
      category: 'shrine',
      name: '伏見稲荷大社',
      visitDate: '2026-10-12',
      rating: 5,
      memo: '千本鳥居の景色が幻想的。山頂まで歩くと結構運動になるが達成感あり！',
      lat: 34.96714,
      lng: 135.772672,
      address: '京都府京都市伏見区深草薮之内町68'
    },
    {
      id: 'sample-ramen-1',
      category: 'ramen',
      name: '東京ラーメンストリート（六厘舎）',
      visitDate: '2026-11-22',
      rating: 5,
      ramenStyles: ['豚骨', 'つけ麺'],
      menus: ['特製つけ麺（並）'],
      memo: '濃厚魚介豚骨のつけ麺。極太麺のコシが強く、スープ割りの柚子の香りまで最高だった。',
      lat: 35.680684,
      lng: 139.768186,
      address: '東京都千代田区丸の内1-9-1 東京駅一番街'
    },
    {
      id: 'sample-ramen-2',
      category: 'ramen',
      name: 'ラーメン二郎 三田本店',
      visitDate: '2026-12-05',
      rating: 4,
      ramenStyles: ['醤油', '豚骨', '二郎系'],
      menus: ['小ラーメン（ヤサイ・ニンニク）'],
      memo: '小ラーメン・ヤサイニンニク。豚がホロホロでボリューム満点。早めに行って正解だった。',
      lat: 35.648096,
      lng: 139.741597,
      address: '東京都港区三田2-16-4'
    },
    {
      id: 'sample-ramen-3',
      category: 'ramen',
      name: '新横浜ラーメン博物館',
      visitDate: '2026-12-14',
      rating: 4,
      ramenStyles: ['味噌', '豚骨'],
      menus: ['ミニ味噌ラーメン', 'ミニ豚骨ラーメン'],
      memo: '昭和レトロな街並みでミニラーメンを食べ比べ。味噌と豚骨の2杯を堪能。',
      lat: 35.509794,
      lng: 139.61466,
      address: '神奈川県横浜市港北区新横浜2-14-21'
    },
    {
      id: 'sample-starbucks-1',
      category: 'starbucks',
      name: 'スターバックス リザーブ ロースタリー 東京',
      visitDate: '2026-12-20',
      rating: 5,
      memo: '中目黒のロースタリー。大きな焙煎機と開放的な吹き抜け空間が圧巻だった。',
      lat: 35.649279,
      lng: 139.692678,
      address: '東京都目黒区青葉台2-19-23'
    }
  ];

  const state = {
    records: [], // メモリ上のみで保持（携帯端末には一切保存しない）
    activeView: 'view-map',
    mapFilter: 'all', // 'all' | 'shrine' | 'ramen' | 'starbucks'
    selectedRecordId: null,
    isPickingLocation: false,
    pendingFormDraft: null,
    mapReady: false,
    mapProvider: 'none', // 'google' | 'leaflet' | 'none'
    driveBusy: false,
    lastSyncAt: null,
    googleClientId: '',
    googleMapsApiKey: '',
    gasExpandUrl: '',
    gmapsLimitReached: false
  };

  let toastTimer = null;
  let deferredInstallPrompt = null;
  let mapSearchInFlight = false;

  // ================= DOM References =================
  const el = {
    views: document.querySelectorAll('.view'),
    navItems: document.querySelectorAll('.nav-item'),
    navBadgeShrine: document.getElementById('nav-badge-shrine'),
    navBadgeRamen: document.getElementById('nav-badge-ramen'),
    navBadgeStarbucks: document.getElementById('nav-badge-starbucks'),

    // Map UI
    mapTopOverlay: document.getElementById('map-top-overlay'),
    mapPickBanner: document.getElementById('map-pick-banner'),
    btnCancelPick: document.getElementById('btn-cancel-pick'),
    mapSearchForm: document.getElementById('map-search-form'),
    mapSearchInput: document.getElementById('map-search-input'),
    mapSearchClear: document.getElementById('map-search-clear'),
    btnMapClipboard: document.getElementById('btn-map-clipboard'),
    btnMapSearchSubmit: document.getElementById('btn-map-search-submit'),
    mapSearchResults: document.getElementById('map-search-results'),
    filterChips: document.querySelectorAll('.filter-chip'),
    mapCountAll: document.getElementById('map-count-all'),
    mapCountShrine: document.getElementById('map-count-shrine'),
    mapCountRamen: document.getElementById('map-count-ramen'),
    mapCountStarbucks: document.getElementById('map-count-starbucks'),
    mapDriveBanner: document.getElementById('map-drive-banner'),
    btnBannerDriveConnect: document.getElementById('btn-banner-drive-connect'),
    btnMapDrive: document.getElementById('btn-map-drive'),
    mapDriveDot: document.getElementById('map-drive-dot'),
    mapDriveLabel: document.getElementById('map-drive-label'),
    btnMapLayer: document.getElementById('btn-map-layer'),
    mapLayerLabel: document.getElementById('map-layer-label'),
    btnMapFit: document.getElementById('btn-map-fit'),
    btnMapLocate: document.getElementById('btn-map-locate'),
    btnFabAdd: document.getElementById('btn-fab-add'),
    mapPreviewCard: document.getElementById('map-preview-card'),
    mapPreviewContent: document.getElementById('map-preview-content'),
    btnClosePreview: document.getElementById('btn-close-preview'),

    // Shrine List UI
    shrineSummary: document.getElementById('shrine-summary'),
    shrineSearch: document.getElementById('shrine-search'),
    shrineSort: document.getElementById('shrine-sort'),
    shrineRatingFilter: document.getElementById('shrine-rating-filter'),
    shrineListContainer: document.getElementById('shrine-list-container'),

    // Ramen List UI
    ramenSummary: document.getElementById('ramen-summary'),
    ramenSearch: document.getElementById('ramen-search'),
    ramenSort: document.getElementById('ramen-sort'),
    ramenStyleFilter: document.getElementById('ramen-style-filter'),
    ramenRatingFilter: document.getElementById('ramen-rating-filter'),
    ramenListContainer: document.getElementById('ramen-list-container'),

    // Starbucks List UI
    starbucksSummary: document.getElementById('starbucks-summary'),
    starbucksSearch: document.getElementById('starbucks-search'),
    starbucksSort: document.getElementById('starbucks-sort'),
    starbucksRatingFilter: document.getElementById('starbucks-rating-filter'),
    starbucksListContainer: document.getElementById('starbucks-list-container'),

    // Manage UI & Google Drive UI
    pwaStatusBadge: document.getElementById('pwa-status-badge'),
    pwaStatusDesc: document.getElementById('pwa-status-desc'),
    btnPwaInstall: document.getElementById('btn-pwa-install'),
    pwaManualHint: document.getElementById('pwa-manual-hint'),
    driveStatusBadge: document.getElementById('drive-status-badge'),
    driveConnectedBox: document.getElementById('drive-connected-box'),
    driveUserEmail: document.getElementById('drive-user-email'),
    driveLastSync: document.getElementById('drive-last-sync'),
    btnDriveReload: document.getElementById('btn-drive-reload'),
    btnDriveDisconnect: document.getElementById('btn-drive-disconnect'),
    inputGoogleClientId: document.getElementById('input-google-client-id'),
    btnSaveClientId: document.getElementById('btn-save-client-id'),
    btnDriveConnect: document.getElementById('btn-drive-connect'),
    btnClearClientId: document.getElementById('btn-clear-client-id'),
    gmapsEngineBadge: document.getElementById('gmaps-engine-badge'),
    gmapsDayCount: document.getElementById('gmaps-day-count'),
    gmapsDayBar: document.getElementById('gmaps-day-bar'),
    gmapsMonthCount: document.getElementById('gmaps-month-count'),
    gmapsQuotaNote: document.getElementById('gmaps-quota-note'),
    inputGmapsApiKey: document.getElementById('input-gmaps-api-key'),
    btnSaveGmapsKey: document.getElementById('btn-save-gmaps-key'),
    toggleShowGmapsKey: document.getElementById('toggle-show-gmaps-key'),
    btnClearGmapsKey: document.getElementById('btn-clear-gmaps-key'),
    gasStatusBadge: document.getElementById('gas-status-badge'),
    inputGasExpandUrl: document.getElementById('input-gas-expand-url'),
    btnSaveGasUrl: document.getElementById('btn-save-gas-url'),
    btnCopyGasCode: document.getElementById('btn-copy-gas-code'),
    btnClearGasUrl: document.getElementById('btn-clear-gas-url'),
    statShrineCount: document.getElementById('stat-shrine-count'),
    statShrineAvg: document.getElementById('stat-shrine-avg'),
    statRamenCount: document.getElementById('stat-ramen-count'),
    statRamenAvg: document.getElementById('stat-ramen-avg'),
    statStarbucksCount: document.getElementById('stat-starbucks-count'),
    statStarbucksAvg: document.getElementById('stat-starbucks-avg'),
    statTotalCount: document.getElementById('stat-total-count'),
    statFiveCount: document.getElementById('stat-five-count'),
    recentRecordsList: document.getElementById('recent-records-list'),
    btnExportJson: document.getElementById('btn-export-json'),
    inputImportJson: document.getElementById('input-import-json'),
    btnLoadSample: document.getElementById('btn-load-sample'),
    btnClearAll: document.getElementById('btn-clear-all'),

    // Record Modal
    recordModal: document.getElementById('record-modal'),
    recordModalTitle: document.getElementById('record-modal-title'),
    btnCloseRecordModal: document.getElementById('btn-close-record-modal'),
    recordForm: document.getElementById('record-form'),
    categoryRadios: document.querySelectorAll('input[name="category"]'),
    ramenStyleGroup: document.getElementById('ramen-style-group'),
    ramenStyleChips: document.querySelectorAll('.ramen-style-chip'),
    ramenMenusContainer: document.getElementById('ramen-menus-container'),
    ramenMenuCount: document.getElementById('ramen-menu-count'),
    fieldId: document.getElementById('field-id'),
    fieldName: document.getElementById('field-name'),
    fieldDate: document.getElementById('field-date'),
    fieldDateUnknown: document.getElementById('field-date-unknown'),
    fieldRating: document.getElementById('field-rating'),
    starPicker: document.getElementById('star-picker'),
    starButtons: document.querySelectorAll('.star-btn'),
    starScoreText: document.getElementById('star-score-text'),
    fieldAddress: document.getElementById('field-address'),
    fieldLat: document.getElementById('field-lat'),
    fieldLng: document.getElementById('field-lng'),
    fieldMemo: document.getElementById('field-memo'),
    locationStatusBadge: document.getElementById('location-status-badge'),
    btnPasteName: document.getElementById('btn-paste-name'),
    btnGeocodeName: document.getElementById('btn-geocode-name'),
    formGeocodeResults: document.getElementById('form-geocode-results'),
    btnPickOnMap: document.getElementById('btn-pick-on-map'),
    btnUseCurrentLoc: document.getElementById('btn-use-current-loc'),
    fieldGmapsPaste: document.getElementById('field-gmaps-paste'),
    btnOpenGmapsSearch: document.getElementById('btn-open-gmaps-search'),
    btnClipboardImport: document.getElementById('btn-clipboard-import'),
    btnParseGmapsPaste: document.getElementById('btn-parse-gmaps-paste'),
    btnDeleteInForm: document.getElementById('btn-delete-in-form'),
    btnSaveRecord: document.getElementById('btn-save-record'),

    // Detail Modal
    detailModal: document.getElementById('detail-modal'),
    detailCategoryBadge: document.getElementById('detail-category-badge'),
    detailModalBody: document.getElementById('detail-modal-body'),
    btnCloseDetailModal: document.getElementById('btn-close-detail-modal'),

    toast: document.getElementById('toast')
  };

  // ================= Utilities =================
  function generateId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return 'rec-' + Date.now() + '-' + Math.random().toString(36).slice(2, 9);
  }

  function todayString() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatDateJa(isoDate) {
    if (!isoDate) return '不明';
    const parts = isoDate.split('-');
    if (parts.length !== 3) return isoDate;
    return `${parts[0]}/${parts[1]}/${parts[2]}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderStarsHtml(rating) {
    const score = Math.max(1, Math.min(5, Number(rating) || 1));
    let html = '<span class="stars-display" aria-label="5点満点中' + score + '点">';
    for (let i = 1; i <= 5; i++) {
      html += i <= score ? '★' : '<span class="star-off">★</span>';
    }
    html += '</span>';
    return html;
  }

  function categoryMeta(category) {
    if (category === 'ramen') {
      return { emoji: '🍜', label: 'ラーメン', cls: 'ramen' };
    }
    if (category === 'starbucks') {
      return { emoji: '☕', label: 'Starbucks', cls: 'starbucks' };
    }
    return { emoji: '⛩️', label: '神社', cls: 'shrine' };
  }

  function normalizeRamenStyles(styles) {
    if (!Array.isArray(styles)) return [];
    const set = new Set(styles.map((s) => String(s || '').trim()).filter(Boolean));
    return RAMEN_STYLES.filter((s) => set.has(s));
  }

  function renderRamenStyleTagsHtml(styles) {
    const list = normalizeRamenStyles(styles);
    if (list.length === 0) return '';
    return `<div class="style-tags-row">${list
      .map((s) => `<span class="style-tag">${escapeHtml(s)}</span>`)
      .join('')}</div>`;
  }

  function normalizeRamenMenus(recordOrMenus, legacyMenu = '') {
    let raw = [];
    if (Array.isArray(recordOrMenus)) {
      raw = recordOrMenus;
    } else if (recordOrMenus && typeof recordOrMenus === 'object') {
      if (Array.isArray(recordOrMenus.menus)) {
        raw = recordOrMenus.menus;
      } else if (typeof recordOrMenus.menu === 'string' && recordOrMenus.menu.trim()) {
        raw = [recordOrMenus.menu];
      }
    } else if (typeof legacyMenu === 'string' && legacyMenu.trim()) {
      raw = [legacyMenu];
    }
    return raw
      .map((m) => String(m || '').trim())
      .filter(Boolean)
      .slice(0, MAX_RAMEN_MENUS);
  }

  function renderRamenMenusPillsHtml(rec) {
    const list = normalizeRamenMenus(rec);
    if (list.length === 0) return '';
    return `<div class="card-menu-list">${list
      .map((m) => `<span class="card-menu-pill">🍽️ ${escapeHtml(m)}</span>`)
      .join('')}</div>`;
  }

  function buildGoogleMapsUrl(record) {
    const q = `${record.lat},${record.lng}`;
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
  }

  function showToast(message) {
    el.toast.textContent = message;
    el.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.classList.add('hidden');
    }, 2600);
  }

  // ================= Google Drive Storage (No Local Record Persistence) =================
  function purgeLocalRecordData() {
    try {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch (_) {
      // ignore
    }
  }

  function loadAppConfig() {
    try {
      const raw = localStorage.getItem(DRIVE_CONFIG_KEY);
      if (!raw) return { googleClientId: '', googleMapsApiKey: '', gasExpandUrl: '' };
      const parsed = JSON.parse(raw);
      return {
        googleClientId: typeof parsed?.googleClientId === 'string' ? parsed.googleClientId.trim() : '',
        googleMapsApiKey: typeof parsed?.googleMapsApiKey === 'string' ? parsed.googleMapsApiKey.trim() : '',
        gasExpandUrl: typeof parsed?.gasExpandUrl === 'string' ? parsed.gasExpandUrl.trim() : ''
      };
    } catch (_) {
      return { googleClientId: '', googleMapsApiKey: '', gasExpandUrl: '' };
    }
  }

  function saveAppConfig(patch) {
    const next = {
      googleClientId:
        patch && 'googleClientId' in patch ? (patch.googleClientId || '').trim() : state.googleClientId,
      googleMapsApiKey:
        patch && 'googleMapsApiKey' in patch ? (patch.googleMapsApiKey || '').trim() : state.googleMapsApiKey,
      gasExpandUrl:
        patch && 'gasExpandUrl' in patch ? (patch.gasExpandUrl || '').trim() : state.gasExpandUrl
    };
    state.googleClientId = next.googleClientId;
    state.googleMapsApiKey = next.googleMapsApiKey;
    state.gasExpandUrl = next.gasExpandUrl;
    try {
      if (next.googleClientId || next.googleMapsApiKey || next.gasExpandUrl) {
        localStorage.setItem(DRIVE_CONFIG_KEY, JSON.stringify(next));
      } else {
        localStorage.removeItem(DRIVE_CONFIG_KEY);
      }
    } catch (_) {
      // ignore
    }
    updateGasUi();
  }

  function updateGasUi() {
    if (!el.gasStatusBadge) return;
    const configured = Boolean(state.gasExpandUrl);
    el.gasStatusBadge.className = 'drive-status-badge ' + (configured ? 'online' : 'offline');
    el.gasStatusBadge.textContent = configured ? '設定済み' : '未設定';
  }

  function saveDriveClientId(clientId) {
    saveAppConfig({ googleClientId: clientId });
  }

  // ================= Google Maps Quota (Fixed 50/day, Immutable) =================
  function currentMonthString() {
    return todayString().slice(0, 7);
  }

  function normalizeGmapsQuota(raw) {
    const today = todayString();
    const month = currentMonthString();
    const obj = raw && typeof raw === 'object' ? raw : {};
    const dayCount = obj.date === today ? Math.max(0, Math.floor(Number(obj.dayCount) || 0)) : 0;
    const monthCount = obj.month === month ? Math.max(0, Math.floor(Number(obj.monthCount) || 0)) : 0;
    return {
      date: today,
      dayCount,
      month,
      monthCount: Math.max(monthCount, dayCount)
    };
  }

  function readGmapsQuota() {
    try {
      const raw = localStorage.getItem(GMAPS_QUOTA_KEY);
      return normalizeGmapsQuota(raw ? JSON.parse(raw) : null);
    } catch (_) {
      return normalizeGmapsQuota(null);
    }
  }

  function writeGmapsQuota(quota) {
    const normalized = normalizeGmapsQuota(quota);
    try {
      localStorage.setItem(GMAPS_QUOTA_KEY, JSON.stringify(normalized));
    } catch (_) {
      // ignore
    }
    return normalized;
  }

  function mergeGmapsQuota(remoteQuota) {
    const local = readGmapsQuota();
    const remote = normalizeGmapsQuota(remoteQuota);
    const merged = {
      date: local.date,
      dayCount: Math.max(local.dayCount, remote.dayCount),
      month: local.month,
      monthCount: Math.max(local.monthCount, remote.monthCount)
    };
    return writeGmapsQuota(merged);
  }

  function canUseGoogleMapsQuota(quota = readGmapsQuota()) {
    return quota.dayCount < GMAPS_LIMITS.DAILY_MAX && quota.monthCount < GMAPS_LIMITS.MONTHLY_MAX;
  }

  function consumeGmapsQuota() {
    const q = readGmapsQuota();
    const next = writeGmapsQuota({
      date: q.date,
      dayCount: q.dayCount + 1,
      month: q.month,
      monthCount: q.monthCount + 1
    });
    updateGmapsUi();
    return next;
  }

  function updateGmapsUi() {
    const quota = readGmapsQuota();
    const hasKey = Boolean(state.googleMapsApiKey);
    const withinQuota = canUseGoogleMapsQuota(quota);
    state.gmapsLimitReached = !withinQuota;

    if (el.gmapsDayCount) {
      el.gmapsDayCount.textContent = `${quota.dayCount} / ${GMAPS_LIMITS.DAILY_MAX} 回`;
    }
    if (el.gmapsMonthCount) {
      el.gmapsMonthCount.textContent = `今月累計: ${quota.monthCount} / ${GMAPS_LIMITS.MONTHLY_MAX.toLocaleString()} 回（無料枠 10,000回/月）`;
    }
    if (el.gmapsDayBar) {
      const pct = Math.min(100, Math.round((quota.dayCount / GMAPS_LIMITS.DAILY_MAX) * 100));
      el.gmapsDayBar.style.width = `${pct}%`;
      el.gmapsDayBar.className =
        'quota-bar-fill' + (pct >= 100 ? ' full' : pct >= 80 ? ' warn' : '');
    }
    if (el.gmapsEngineBadge) {
      if (state.mapProvider === 'google') {
        el.gmapsEngineBadge.className = 'drive-status-badge online';
        el.gmapsEngineBadge.textContent = 'Google マップ稼働中';
      } else if (hasKey && !withinQuota) {
        el.gmapsEngineBadge.className = 'drive-status-badge limit';
        el.gmapsEngineBadge.textContent = '上限到達・無料地図中';
      } else {
        el.gmapsEngineBadge.className = 'drive-status-badge offline';
        el.gmapsEngineBadge.textContent = '無料地図（OSM）';
      }
    }
    if (el.gmapsQuotaNote) {
      if (!withinQuota) {
        el.gmapsQuotaNote.textContent =
          '🔒 本日の上限（50回・変更不可）または今月の安全上限に達したため、Google マップの読み込みを停止し無料地図へ自動切替しました。翌日0時にリセットされます。';
      } else {
        el.gmapsQuotaNote.textContent =
          '※ 地図表示（Maps JavaScript API）のみを使用し、場所検索は無料の OpenStreetMap を使います。上限到達時は自動で無料地図へ切り替わります。';
      }
    }
  }

  function isDriveConnected() {
    return Boolean(window.ShrineRamenDrive && window.ShrineRamenDrive.isConnected());
  }

  function formatSyncTime(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '-';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${y}/${m}/${day} ${hh}:${mm}`;
  }

  function updateDriveUi() {
    const connected = isDriveConnected();
    const busy = state.driveBusy;
    const email = connected ? window.ShrineRamenDrive.getUserEmail() : '';

    if (el.mapDriveBanner) {
      el.mapDriveBanner.classList.toggle('hidden', connected);
    }
    const mapViewEl = document.getElementById('view-map');
    if (mapViewEl) {
      mapViewEl.classList.toggle('drive-banner-visible', !connected);
    }

    if (el.mapDriveDot && el.mapDriveLabel) {
      el.mapDriveDot.className = 'drive-dot ' + (busy ? 'syncing' : connected ? 'online' : 'offline');
      el.mapDriveLabel.textContent = busy ? '同期中' : connected ? 'Drive' : '未接続';
    }

    if (el.driveStatusBadge) {
      el.driveStatusBadge.className = 'drive-status-badge ' + (busy ? 'syncing' : connected ? 'online' : 'offline');
      el.driveStatusBadge.textContent = busy ? '同期中...' : connected ? '接続中' : '未接続';
    }

    if (el.driveConnectedBox) {
      el.driveConnectedBox.classList.toggle('hidden', !connected);
    }

    if (el.driveUserEmail) {
      el.driveUserEmail.textContent = email ? `ログイン中: ${email}` : 'Google Drive 接続中';
    }

    if (el.driveLastSync) {
      el.driveLastSync.textContent = `最終同期: ${formatSyncTime(state.lastSyncAt)}`;
    }

    if (el.btnDriveConnect) {
      el.btnDriveConnect.disabled = busy;
      el.btnDriveConnect.textContent = busy
        ? '⏳ Google Drive と通信中...'
        : connected
          ? '🔄 アカウント切替・再接続'
          : '☁️ Google Drive に接続して読み込む';
    }

    if (el.btnDriveReload) {
      el.btnDriveReload.disabled = busy || !connected;
    }
    if (el.btnDriveDisconnect) {
      el.btnDriveDisconnect.disabled = busy || !connected;
    }
    if (el.btnBannerDriveConnect) {
      el.btnBannerDriveConnect.disabled = busy;
      el.btnBannerDriveConnect.textContent = busy ? '接続中...' : '接続';
    }
  }

  function guideToDriveSetup(message) {
    showToast(message);
    switchView('view-manage');
    if (el.inputGoogleClientId && !el.inputGoogleClientId.value.trim()) {
      setTimeout(() => el.inputGoogleClientId.focus(), 120);
    }
  }

  async function autoReconnectDriveOnStart(fitAfter = true) {
    if (state.driveBusy || isDriveConnected()) return;
    if (!state.googleClientId || !window.ShrineRamenDrive || !window.ShrineRamenDrive.hasPreviousConnection()) {
      return;
    }

    state.driveBusy = true;
    updateDriveUi();
    try {
      const auth = await window.ShrineRamenDrive.trySilentReconnect(state.googleClientId);
      if (!auth || !auth.ok) {
        return;
      }
      const res = await window.ShrineRamenDrive.loadRecords();
      state.records = (res.records || []).filter(isValidRecord);
      state.lastSyncAt = res.updatedAt || new Date().toISOString();
      if (res.meta && res.meta.gmapsQuota) {
        const merged = mergeGmapsQuota(res.meta.gmapsQuota);
        if (!canUseGoogleMapsQuota(merged) && state.mapProvider === 'google') {
          fallbackToLeaflet('本日の Google マップ上限（50回）に達したため無料地図へ切り替えました');
        }
      }
      purgeLocalRecordData();
      renderAll();
      if (fitAfter && state.records.length > 0 && state.activeView === 'view-map') {
        fitAllMarkers(false);
      }
    } catch (_) {
      // 自動再接続失敗時は未接続バナーを表示したまま静かに待機
    } finally {
      state.driveBusy = false;
      updateDriveUi();
    }
  }

  async function reloadFromDrive(fitAfter = false) {
    if (!isDriveConnected()) {
      guideToDriveSetup('先に Google Drive に接続してください');
      return false;
    }
    state.driveBusy = true;
    updateDriveUi();
    try {
      const res = await window.ShrineRamenDrive.loadRecords();
      state.records = (res.records || []).filter(isValidRecord);
      state.lastSyncAt = res.updatedAt || new Date().toISOString();
      if (res.meta && res.meta.gmapsQuota) {
        const merged = mergeGmapsQuota(res.meta.gmapsQuota);
        if (!canUseGoogleMapsQuota(merged) && state.mapProvider === 'google') {
          fallbackToLeaflet('本日の Google マップ上限（50回）に達したため無料地図へ切り替えました');
        }
      }
      purgeLocalRecordData();
      renderAll();
      if (fitAfter && state.records.length > 0 && state.activeView === 'view-map') {
        fitAllMarkers(true);
      }
      return true;
    } catch (err) {
      console.error('Drive load error:', err);
      showToast(err.message || 'Google Drive の読み込みに失敗しました');
      return false;
    } finally {
      state.driveBusy = false;
      updateDriveUi();
    }
  }

  async function connectToDrive(promptMode = '') {
    if (state.driveBusy) return;
    const inputId = el.inputGoogleClientId ? el.inputGoogleClientId.value.trim() : '';
    const clientId = inputId || state.googleClientId;

    if (!clientId) {
      guideToDriveSetup('先に Google OAuth クライアントID を入力してください');
      return;
    }

    saveDriveClientId(clientId);
    if (el.inputGoogleClientId) {
      el.inputGoogleClientId.value = clientId;
    }

    state.driveBusy = true;
    updateDriveUi();
    try {
      await window.ShrineRamenDrive.connect(clientId, promptMode);
      const res = await window.ShrineRamenDrive.loadRecords();
      state.records = (res.records || []).filter(isValidRecord);
      state.lastSyncAt = res.updatedAt || new Date().toISOString();
      if (res.meta && res.meta.gmapsQuota) {
        const merged = mergeGmapsQuota(res.meta.gmapsQuota);
        if (!canUseGoogleMapsQuota(merged) && state.mapProvider === 'google') {
          fallbackToLeaflet('本日の Google マップ上限（50回）に達したため無料地図へ切り替えました');
        }
      }
      purgeLocalRecordData();
      renderAll();
      showToast(
        res.exists
          ? `Google Drive から ${state.records.length} 件の記録を読み込みました`
          : 'Google Drive に接続しました（初回データを作成できます）'
      );
      if (state.records.length > 0 && state.activeView === 'view-map') {
        fitAllMarkers(true);
      }
    } catch (err) {
      console.error('Drive connect error:', err);
      showToast(err.message || 'Google Drive への接続に失敗しました');
    } finally {
      state.driveBusy = false;
      updateDriveUi();
    }
  }

  function disconnectDrive() {
    if (window.ShrineRamenDrive) {
      window.ShrineRamenDrive.disconnect();
    }
    state.records = [];
    state.selectedRecordId = null;
    state.lastSyncAt = null;
    purgeLocalRecordData();
    closeMapPreview();
    closeDetailModal();
    closeRecordModal(true);
    clearTempMarker();
    renderAll();
    updateDriveUi();
    showToast('連携を解除し、端末画面上のデータを消去しました');
  }

  async function persistRecordsToDrive(nextRecords, successMessage) {
    if (!isDriveConnected()) {
      guideToDriveSetup('Google Drive に接続してから保存してください（携帯には保存しません）');
      return false;
    }

    state.driveBusy = true;
    updateDriveUi();
    try {
      const saved = await window.ShrineRamenDrive.saveRecords(nextRecords, {
        gmapsQuota: readGmapsQuota()
      });
      state.records = nextRecords;
      state.lastSyncAt = saved.updatedAt || new Date().toISOString();
      purgeLocalRecordData();
      renderAll();
      if (successMessage) showToast(successMessage);
      return true;
    } catch (err) {
      console.error('Drive save error:', err);
      showToast(err.message || 'Google Drive への保存に失敗しました');
      return false;
    } finally {
      state.driveBusy = false;
      updateDriveUi();
    }
  }

  function isValidRecord(r) {
    return (
      r &&
      typeof r === 'object' &&
      (r.category === 'shrine' || r.category === 'ramen' || r.category === 'starbucks') &&
      typeof r.name === 'string' &&
      Number.isFinite(Number(r.lat)) &&
      Number.isFinite(Number(r.lng))
    );
  }

  // ================= Geocoding & Google Maps Paste Parser (Free) =================
  function buildGoogleMapsSearchUrl(query) {
    const q = (query || '').trim();
    if (!q) return 'https://www.google.com/maps';
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
  }

  function normalizeJaText(str) {
    return String(str || '')
      .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
      .replace(/[Ａ-Ｚａ-ｚ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
      .replace(/[−―‐－]/g, '-')
      .replace(/(\d)ー(\d)/g, '$1-$2')
      .replace(/[　]/g, ' ')
      .trim();
  }

  function isValidLatLng(lat, lng) {
    return (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180 &&
      !(lat === 0 && lng === 0)
    );
  }

  function isInJapanLatLng(lat, lng) {
    return isValidLatLng(lat, lng) && lat >= 20 && lat <= 46 && lng >= 122 && lng <= 154;
  }

  const JP_PREF_REGEX = /(?:東京都|北海道|(?:京都|大阪)府|(?:青森|岩手|宮城|秋田|山形|福島|茨城|栃木|群馬|埼玉|千葉|神奈川|新潟|富山|石川|福井|山梨|長野|岐阜|静岡|愛知|三重|滋賀|兵庫|奈良|和歌山|鳥取|島根|岡山|広島|山口|徳島|香川|愛媛|高知|福岡|佐賀|長崎|熊本|大分|宮崎|鹿児島|沖縄)県)/;

  // 「〒485-0039 愛知県小牧市外堀２丁目２３５ 麺や たけ田」や「麺や たけ田 愛知県小牧市...」から店名と住所を分離
  function splitJapaneseNameAndAddress(rawLine) {
    const line = String(rawLine || '').replace(/https?:\/\/\S+/gi, '').trim();
    if (!line) return { name: '', address: '' };

    const addrStartMatch = line.match(
      new RegExp(`(?:日本[、,\\s]*)?〒\\s*\\d{3}[-−ー]?\\d{4}|(?:日本[、,\\s]*)?${JP_PREF_REGEX.source}`)
    );
    if (!addrStartMatch || typeof addrStartMatch.index !== 'number') {
      return { name: line, address: '' };
    }

    const idx = addrStartMatch.index;
    let name = '';
    let rest = '';

    if (idx > 0) {
      const before = line
        .slice(0, idx)
        .replace(/[、,\s・\-/|]+$/, '')
        .trim();
      if (before && !/^日本$/.test(before)) {
        name = before;
      }
      rest = cleanJapaneseAddress(line.slice(idx));
    } else {
      rest = cleanJapaneseAddress(line);
    }

    // 住所が先頭にある場合、番地部分のあとのスペース以降に店名がくっついていれば分離
    // 例: "愛知県小牧市外堀2丁目235 麺や たけ田" -> address: "愛知県小牧市外堀2丁目235", name: "麺や たけ田"
    if (!name && rest) {
      const trailingNameMatch = rest.match(
        new RegExp(`^(${JP_PREF_REGEX.source}[^\\s]+?(?:\\d+(?:丁目|番地?|号|-))*\\d+(?:番地?|号)?)\\s+(.+)$`)
      );
      if (trailingNameMatch) {
        const candAddr = trailingNameMatch[1].trim();
        const candName = trailingNameMatch[2].trim();
        // 後ろが単なる階数/号室（例: "2F", "101号"）でない場合のみ店名として分離
        if (candName && !/^(?:B?\d+F|\d+階|\d+号室?)$/i.test(candName)) {
          rest = candAddr;
          name = candName;
        }
      }
    }

    return { name, address: rest };
  }

  function cleanJapaneseAddress(raw) {
    let s = normalizeJaText(raw);
    s = s.replace(/^日本[、,\s]*/i, '');
    s = s.replace(/〒?\s*\d{3}-\d{4}\s*/g, '');
    s = s.replace(/https?:\/\/\S+/gi, '');
    return s.replace(/\s+/g, ' ').trim();
  }

  function parseLocationInput(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return { empty: true };

    let lat = null;
    let lng = null;
    let name = '';
    let address = '';
    const shortUrlMatch = text.match(/https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\/\S+/i);
    const shortUrl = shortUrlMatch ? shortUrlMatch[0].replace(/[)\]}、。,.]+$/, '') : '';
    const isShortGmapsUrl = Boolean(shortUrl);

    // 1. Google Maps URL の !3d<lat>!4d<lng>（ピン本体の正確な座標）を最優先
    const pinMatch = text.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
    if (pinMatch) {
      const la = parseFloat(pinMatch[1]);
      const ln = parseFloat(pinMatch[2]);
      if (isValidLatLng(la, ln)) {
        lat = la;
        lng = ln;
      }
    }

    // 2. Google Maps URL の @<lat>,<lng>
    if (lat === null) {
      const atMatch = text.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
      if (atMatch) {
        const la = parseFloat(atMatch[1]);
        const ln = parseFloat(atMatch[2]);
        if (isValidLatLng(la, ln)) {
          lat = la;
          lng = ln;
        }
      }
    }

    // 3. URL クエリ (?q=lat,lng / ?query=lat,lng / ll=lat,lng)
    if (lat === null) {
      const qCoordMatch = text.match(/[?&](?:q|query|ll|center)=(-?\d+\.\d+)(?:%2C|,)\s*(-?\d+\.\d+)/i);
      if (qCoordMatch) {
        const la = parseFloat(qCoordMatch[1]);
        const ln = parseFloat(qCoordMatch[2]);
        if (isValidLatLng(la, ln)) {
          lat = la;
          lng = ln;
        }
      }
    }

    // 4. URL の /place/<name>/ から店名・神社名を抽出
    const placeMatch = text.match(/\/maps\/place\/([^/@?#]+)/i);
    if (placeMatch) {
      try {
        name = decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).trim();
      } catch {
        name = placeMatch[1].replace(/\+/g, ' ').trim();
      }
    }

    // 5. 純粋な緯度・経度テキスト（例: 35.676398, 139.699326）
    if (lat === null) {
      const normalized = normalizeJaText(text);
      const plainCoord = normalized.match(/^(-?\d{1,2}\.\d+)\s*[,、\s]\s*(-?\d{1,3}\.\d+)$/);
      if (plainCoord) {
        const la = parseFloat(plainCoord[1]);
        const ln = parseFloat(plainCoord[2]);
        if (isValidLatLng(la, ln)) {
          lat = la;
          lng = ln;
        }
      }
    }

    // 6. 共有テキスト（複数行 or 住所文字列）から店名・住所を抽出
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !/^https?:\/\//i.test(l));

    for (const line of lines) {
      const withoutUrl = line.replace(/https?:\/\/\S+/gi, '').trim();
      if (!withoutUrl) continue;
      const split = splitJapaneseNameAndAddress(withoutUrl);
      if (!address && split.address) {
        address = split.address;
        if (!name && split.name) {
          name = split.name;
        }
      } else if (!name && split.name) {
        name = split.name;
      }
    }

    const shortUrlOnly = Boolean(isShortGmapsUrl && lat === null && !address && !name);

    return {
      empty: false,
      lat,
      lng,
      name,
      address,
      shortUrl,
      shortUrlOnly,
      rawQuery: address || name || text
    };
  }

  async function expandShortGoogleMapsUrl(shortUrl) {
    const endpoint = (state.gasExpandUrl || '').trim();
    if (!endpoint || !shortUrl) {
      return { ok: false, unconfigured: !endpoint };
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 12000) : null;
    try {
      const sep = endpoint.includes('?') ? '&' : '?';
      const url = `${endpoint}${sep}url=${encodeURIComponent(shortUrl)}`;
      const res = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        signal: controller ? controller.signal : undefined
      });
      if (!res.ok) {
        return { ok: false, error: `短縮URL展開エラー (HTTP ${res.status})` };
      }
      const data = await res.json();
      if (!data || !data.ok) {
        return { ok: false, error: (data && data.error) || '短縮URLの展開に失敗しました' };
      }
      const lat = data.lat !== null && data.lat !== undefined ? Number(data.lat) : null;
      const lng = data.lng !== null && data.lng !== undefined ? Number(data.lng) : null;
      return {
        ok: true,
        name: (data.name || '').trim(),
        address: data.address ? cleanJapaneseAddress(data.address) : '',
        lat: isValidLatLng(lat, lng) ? lat : null,
        lng: isValidLatLng(lat, lng) ? lng : null,
        expandedUrl: data.expandedUrl || ''
      };
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return { ok: false, error: '短縮URLの展開がタイムアウトしました。もう一度お試しください' };
      }
      return { ok: false, error: 'GAS 展開サーバーへの接続に失敗しました（デプロイ設定を確認してください）' };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function searchGsiAddress(query) {
    const q = cleanJapaneseAddress(query);
    if (!q) return [];
    try {
      const url = 'https://msearch.gsi.go.jp/address-search/AddressSearch?q=' + encodeURIComponent(q);
      const res = await fetch(url);
      if (!res.ok) return [];
      const data = await res.json();
      if (!Array.isArray(data)) return [];
      return data
        .filter((item) => item && item.geometry && Array.isArray(item.geometry.coordinates))
        .slice(0, 6)
        .map((item) => ({
          name: item.properties?.title || q,
          display_name: item.properties?.title || q,
          lat: String(item.geometry.coordinates[1]),
          lon: String(item.geometry.coordinates[0]),
          source: 'gsi'
        }));
    } catch {
      return [];
    }
  }

  async function searchNominatim(query) {
    const q = normalizeJaText(query);
    if (!q) return [];
    try {
      const url =
        'https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&accept-language=ja&countrycodes=jp&limit=6&q=' +
        encodeURIComponent(q);
      const res = await fetch(url, {
        headers: { Accept: 'application/json' }
      });
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  async function searchPlace(query) {
    const q = String(query || '').trim();
    if (!q) return [];

    // 国土地理院（日本の住所に非常に強い）と Nominatim（地名・著名スポット）を併用
    const cleaned = cleanJapaneseAddress(q);
    const [gsiRes, nomRes] = await Promise.all([
      searchGsiAddress(cleaned),
      searchNominatim(cleaned || q)
    ]);

    let merged = [...gsiRes, ...nomRes];

    // ビル名・フロア等が付いてヒットしない場合、末尾のスペース以降を削って国土地理院で再試行
    if (merged.length === 0 && cleaned.includes(' ')) {
      const shorter = cleaned.split(' ')[0].trim();
      if (shorter.length >= 4) {
        const retryGsi = await searchGsiAddress(shorter);
        merged = [...retryGsi];
      }
    }

    // 番地末尾が細かすぎてヒットしない場合、最後のハイフン以降を削って再試行
    if (merged.length === 0 && /-\d+$/.test(cleaned)) {
      const shorter = cleaned.replace(/-\d+$/, '');
      if (shorter.length >= 4) {
        const retryGsi = await searchGsiAddress(shorter);
        merged = [...retryGsi];
      }
    }

    // 座標が近すぎる重複候補を軽く間引く
    const unique = [];
    for (const item of merged) {
      const la = parseFloat(item.lat);
      const ln = parseFloat(item.lon);
      if (!isValidLatLng(la, ln)) continue;
      const dup = unique.some(
        (u) => Math.abs(parseFloat(u.lat) - la) < 0.0003 && Math.abs(parseFloat(u.lon) - ln) < 0.0003
      );
      if (!dup) unique.push(item);
      if (unique.length >= 6) break;
    }

    return unique;
  }

  async function resolveLocationFromText(rawText) {
    const parsed = parseLocationInput(rawText);
    if (parsed.empty) {
      return { ok: false, message: 'Googleマップの住所・座標・URLを貼り付けてください' };
    }

    // 短縮 URL が含まれている場合、GAS 展開設定があれば店名・住所・座標を一括取得
    if (parsed.shortUrl && (parsed.lat === null || !parsed.name || !parsed.address)) {
      if (state.gasExpandUrl) {
        const exp = await expandShortGoogleMapsUrl(parsed.shortUrl);
        if (exp.ok) {
          // GAS が返した name に「〒住所 店名」がまとめて入っている場合も綺麗に分離
          const splitExp = splitJapaneseNameAndAddress(exp.name || '');
          const finalName = splitExp.name || parsed.name || '';
          let finalAddress = exp.address || splitExp.address || parsed.address || '';
          let finalLat = exp.lat !== null ? exp.lat : parsed.lat;
          let finalLng = exp.lng !== null ? exp.lng : parsed.lng;

          // 展開後 URL 自体に日本の座標があれば優先採用
          if (exp.expandedUrl) {
            const urlParsed = parseLocationInput(exp.expandedUrl);
            if (urlParsed.lat !== null && isInJapanLatLng(urlParsed.lat, urlParsed.lng)) {
              finalLat = urlParsed.lat;
              finalLng = urlParsed.lng;
            }
          }

          // 日本の住所が取れているのに海外座標（GASの米国サーバー既定座標等）が返った場合は破棄して住所から再検索
          const looksJapanese = Boolean(
            (finalAddress && JP_PREF_REGEX.test(finalAddress)) ||
            (exp.name && (JP_PREF_REGEX.test(exp.name) || /〒\s*\d{3}/.test(exp.name)))
          );
          if (looksJapanese && finalLat !== null && !isInJapanLatLng(finalLat, finalLng)) {
            finalLat = null;
            finalLng = null;
          }

          if (finalLat !== null && finalLng !== null) {
            if (!finalAddress) {
              finalAddress = await reverseGeocode(finalLat, finalLng);
            }
            return {
              ok: true,
              lat: Number(finalLat.toFixed(6)),
              lng: Number(finalLng.toFixed(6)),
              name: finalName,
              address: finalAddress
            };
          }

          if (finalAddress) {
            const gsiResults = await searchPlace(finalAddress);
            if (gsiResults.length > 0) {
              return {
                ok: true,
                lat: Number(parseFloat(gsiResults[0].lat).toFixed(6)),
                lng: Number(parseFloat(gsiResults[0].lon).toFixed(6)),
                name: finalName,
                address: finalAddress
              };
            }
          }

          if (finalName) {
            return {
              ok: false,
              name: finalName,
              address: finalAddress,
              message: `店名「${finalName}」を取得しましたが座標が取れませんでした。地図タップで位置を指定してください`
            };
          }
        } else if (parsed.shortUrlOnly) {
          return {
            ok: false,
            shortUrlOnly: true,
            message: exp.error || '短縮URLの展開に失敗しました'
          };
        }
      } else if (parsed.shortUrlOnly) {
        return {
          ok: false,
          shortUrlOnly: true,
          needsGasSetup: true,
          message: '短縮URLから店名・住所を取るには「管理」タブの🔗共有URL自動展開（無料）を設定してください'
        };
      }
    }

    if (parsed.lat !== null && parsed.lng !== null) {
      let resolvedAddress = parsed.address;
      if (!resolvedAddress) {
        resolvedAddress = await reverseGeocode(parsed.lat, parsed.lng);
      }
      return {
        ok: true,
        lat: Number(parsed.lat.toFixed(6)),
        lng: Number(parsed.lng.toFixed(6)),
        name: parsed.name,
        address: resolvedAddress
      };
    }

    const searchTarget = parsed.address || parsed.rawQuery;
    const results = await searchPlace(searchTarget);
    if (results.length > 0) {
      const top = results[0];
      return {
        ok: true,
        lat: Number(parseFloat(top.lat).toFixed(6)),
        lng: Number(parseFloat(top.lon).toFixed(6)),
        name: parsed.name || (parsed.address ? '' : top.name),
        address: parsed.address || top.display_name
      };
    }

    return {
      ok: false,
      name: parsed.name || '',
      address: parsed.address || '',
      query: searchTarget,
      message: parsed.name
        ? `店名「${parsed.name}」を入力しました。位置は Google マップの「住所をコピー」か「地図でタップ指定」で設定してください`
        : '場所を特定できませんでした。Googleマップで住所または座標をコピーして貼り付けてみてください'
    };
  }

  async function reverseGeocode(lat, lng) {
    try {
      const url =
        `https://nominatim.openstreetmap.org/reverse?format=json&accept-language=ja&zoom=16&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json' }
      });
      if (!res.ok) return '';
      const data = await res.json();
      if (!data || !data.address) return data?.display_name || '';
      const a = data.address;
      const parts = [
        a.province || a.state,
        a.city || a.town || a.village || a.county,
        a.suburb || a.city_district || a.quarter || a.neighbourhood,
        a.road
      ].filter(Boolean);
      return parts.join('') || data.display_name || '';
    } catch {
      return '';
    }
  }

  // ================= Map Initialization & Rendering =================
  function fallbackToLeaflet(toastMessage = '') {
    if (!window.ShrineRamenMap) return;
    const res = window.ShrineRamenMap.initLeaflet();
    state.mapReady = Boolean(res && res.ok);
    state.mapProvider = (res && res.provider) || 'none';
    if (el.mapLayerLabel && res && res.layerLabel) {
      el.mapLayerLabel.textContent = res.layerLabel;
    }
    updateGmapsUi();
    renderMapMarkers();
    if (state.records.length > 0) {
      fitAllMarkers(false);
    }
    if (toastMessage) {
      showToast(toastMessage);
    }
  }

  async function initMap() {
    if (!window.ShrineRamenMap) return;

    window.ShrineRamenMap.setContainerId('map');
    window.ShrineRamenMap.setCallbacks({
      onMapClick: (lat, lng) => handleMapClick(lat, lng),
      onMarkerClick: (rec) => {
        if (state.isPickingLocation) {
          completeLocationPick(rec.lat, rec.lng, rec.address);
          return;
        }
        selectMapRecord(rec.id, false);
      },
      onAuthFailure: () => {
        fallbackToLeaflet('Google Maps API キー認証エラーのため無料地図へ切り替えました');
      }
    });

    const apiKey = state.googleMapsApiKey;
    const quota = readGmapsQuota();

    if (apiKey && canUseGoogleMapsQuota(quota)) {
      // 安全のためロード前にカウントを確定（1日50回・月1,550回固定上限）
      consumeGmapsQuota();
      try {
        const res = await window.ShrineRamenMap.initGoogle(apiKey);
        state.mapReady = Boolean(res && res.ok);
        state.mapProvider = 'google';
        if (el.mapLayerLabel && res && res.layerLabel) {
          el.mapLayerLabel.textContent = res.layerLabel;
        }
        updateGmapsUi();
        renderMapMarkers();
        if (state.records.length > 0) {
          fitAllMarkers(false);
        }
        return;
      } catch (err) {
        console.error('Google Maps init failed:', err);
        fallbackToLeaflet(err.message || 'Google マップの起動に失敗したため無料地図へ切り替えました');
        return;
      }
    }

    if (apiKey && !canUseGoogleMapsQuota(quota)) {
      fallbackToLeaflet('本日の Google マップ上限（50回・変更不可）に達したため無料地図を表示しています');
      return;
    }

    fallbackToLeaflet('');
  }

  function getFilteredMapRecords() {
    if (state.mapFilter === 'all') return state.records;
    return state.records.filter((r) => r.category === state.mapFilter);
  }

  function renderMapMarkers() {
    if (!state.mapReady || !window.ShrineRamenMap) return;
    const visible = getFilteredMapRecords();
    window.ShrineRamenMap.renderMarkers(visible, state.selectedRecordId);

    if (state.selectedRecordId && !visible.some((r) => r.id === state.selectedRecordId)) {
      closeMapPreview();
    }
  }

  function fitAllMarkers(animate = true) {
    if (!state.mapReady || !window.ShrineRamenMap) return;
    const visible = getFilteredMapRecords();
    const fitted = window.ShrineRamenMap.fitRecords(visible, animate);
    if (!fitted) {
      showToast('表示できるスポットがまだありません');
    }
  }

  async function handleMapClick(lat, lng) {
    hideMapSearchResults();

    if (state.isPickingLocation) {
      completeLocationPick(lat, lng);
      return;
    }

    closeMapPreview();
    showTempPinPopup(lat, lng, '');
  }

  async function showTempPinPopup(lat, lng, presetName = '', presetAddress = '') {
    if (!state.mapReady || !window.ShrineRamenMap) return;
    clearTempMarker();

    const latFixed = Number(lat).toFixed(6);
    const lngFixed = Number(lng).toFixed(6);

    const renderPopupHtml = (addrText) => `
      <div class="tap-popup">
        <div class="tap-popup-title">${presetName ? escapeHtml(presetName) : '📍 この場所を記録しますか？'}</div>
        <div class="tap-popup-addr">${escapeHtml(addrText || `${latFixed}, ${lngFixed}`)}</div>
        <div class="tap-popup-btns">
          <button type="button" class="tap-popup-btn shrine" data-temp-add="shrine">⛩️ 神社として記録</button>
          <button type="button" class="tap-popup-btn ramen" data-temp-add="ramen">🍜 ラーメンとして記録</button>
          <button type="button" class="tap-popup-btn starbucks" data-temp-add="starbucks">☕ Starbucksとして記録</button>
        </div>
      </div>
    `;

    let resolvedAddress = presetAddress;
    const bindButtons = (popupEl) => {
      if (!popupEl) return;
      popupEl.querySelectorAll('[data-temp-add]').forEach((btn) => {
        btn.onclick = () => {
          const category = btn.getAttribute('data-temp-add');
          clearTempMarker();
          openRecordModal({
            category,
            name: presetName,
            lat: Number(latFixed),
            lng: Number(lngFixed),
            address: resolvedAddress
          });
        };
      });
    };

    window.ShrineRamenMap.showTempPopup(
      lat,
      lng,
      renderPopupHtml(resolvedAddress || '住所を取得中...'),
      bindButtons
    );

    if (!resolvedAddress) {
      const addr = await reverseGeocode(lat, lng);
      if (window.ShrineRamenMap.hasTempMarker()) {
        resolvedAddress = addr;
        window.ShrineRamenMap.updateTempPopup(
          renderPopupHtml(resolvedAddress || `${latFixed}, ${lngFixed}`),
          bindButtons
        );
      }
    }
  }

  function clearTempMarker() {
    if (window.ShrineRamenMap) {
      window.ShrineRamenMap.clearTempMarker();
    }
  }

  function selectMapRecord(id, panToMarker = true) {
    const rec = state.records.find((r) => r.id === id);
    if (!rec) return;

    clearTempMarker();
    state.selectedRecordId = id;
    renderMapMarkers();

    if (panToMarker && state.mapReady && window.ShrineRamenMap) {
      window.ShrineRamenMap.setView(
        Number(rec.lat),
        Number(rec.lng),
        Math.max(window.ShrineRamenMap.getZoom(), 15),
        true
      );
    }

    const meta = categoryMeta(rec.category);
    el.mapPreviewContent.innerHTML = `
      <div class="preview-top">
        <span class="cat-badge ${meta.cls}">${meta.emoji} ${meta.label}</span>
        <span class="card-date">📅 ${escapeHtml(formatDateJa(rec.visitDate))}</span>
      </div>
      <h3 class="preview-name">${escapeHtml(rec.name)}</h3>
      <div class="preview-meta">
        ${renderStarsHtml(rec.rating)}
        <span class="rating-num">${rec.rating}.0 / 5.0</span>
        ${rec.address ? `<span class="card-address">📍 ${escapeHtml(rec.address)}</span>` : ''}
      </div>
      ${rec.category === 'ramen' ? renderRamenStyleTagsHtml(rec.ramenStyles) : ''}
      ${rec.category === 'ramen' ? renderRamenMenusPillsHtml(rec) : ''}
      ${rec.memo ? `<p class="preview-memo">${escapeHtml(rec.memo)}</p>` : ''}
      <div class="preview-actions">
        <button type="button" class="btn-primary ${meta.cls}" data-preview-detail="${escapeHtml(rec.id)}">詳細・編集</button>
        <a class="btn-secondary" href="${buildGoogleMapsUrl(rec)}" target="_blank" rel="noopener noreferrer">Googleマップ</a>
      </div>
    `;

    el.mapPreviewContent.querySelector('[data-preview-detail]').addEventListener('click', () => {
      openDetailModal(rec.id);
    });

    el.mapPreviewCard.classList.remove('hidden');
    el.btnFabAdd.classList.add('hidden');
  }

  function closeMapPreview() {
    state.selectedRecordId = null;
    el.mapPreviewCard.classList.add('hidden');
    if (!state.isPickingLocation) {
      el.btnFabAdd.classList.remove('hidden');
    }
    if (state.mapReady && window.ShrineRamenMap) {
      window.ShrineRamenMap.clearSelectionHighlight(getFilteredMapRecords());
    }
  }

  function jumpToRecordOnMap(id) {
    const rec = state.records.find((r) => r.id === id);
    if (!rec) return;

    closeDetailModal();

    if (state.mapFilter !== 'all' && state.mapFilter !== rec.category) {
      setMapFilter(rec.category);
    }
    switchView('view-map');
    setTimeout(() => {
      if (window.ShrineRamenMap) window.ShrineRamenMap.invalidateSize();
      selectMapRecord(rec.id, true);
    }, 80);
  }

  // ================= Map Location Picking Mode =================
  function startLocationPickFromForm() {
    state.pendingFormDraft = readFormDraft();
    state.isPickingLocation = true;
    closeRecordModal(false);
    closeMapPreview();
    clearTempMarker();
    switchView('view-map');

    el.mapPickBanner.classList.remove('hidden');
    el.mapTopOverlay.classList.add('hidden');
    el.btnFabAdd.classList.add('hidden');

    if (window.ShrineRamenMap) {
      setTimeout(() => window.ShrineRamenMap.invalidateSize(), 60);
    }
    showToast('地図上の場所をタップしてください');
  }

  async function completeLocationPick(lat, lng, knownAddress = '') {
    const draft = state.pendingFormDraft || {};
    exitLocationPickMode();

    const latNum = Number(Number(lat).toFixed(6));
    const lngNum = Number(Number(lng).toFixed(6));
    draft.lat = latNum;
    draft.lng = lngNum;

    openRecordModal(draft, Boolean(draft.id));
    showToast('地図から位置を設定しました');

    if (knownAddress) {
      el.fieldAddress.value = knownAddress;
    } else if (!draft.address) {
      const addr = await reverseGeocode(latNum, lngNum);
      if (addr && !el.recordModal.classList.contains('hidden')) {
        el.fieldAddress.value = addr;
      }
    }
  }

  function exitLocationPickMode() {
    state.isPickingLocation = false;
    el.mapPickBanner.classList.add('hidden');
    el.mapTopOverlay.classList.remove('hidden');
    el.btnFabAdd.classList.remove('hidden');
  }

  function cancelLocationPick() {
    const draft = state.pendingFormDraft;
    exitLocationPickMode();
    if (draft) {
      openRecordModal(draft, Boolean(draft.id));
    }
  }

  // ================= Views & Navigation =================
  function switchView(viewId) {
    state.activeView = viewId;
    el.views.forEach((v) => v.classList.toggle('active', v.id === viewId));
    el.navItems.forEach((btn) =>
      btn.classList.toggle('active', btn.getAttribute('data-view') === viewId)
    );

    if (viewId === 'view-map' && window.ShrineRamenMap) {
      setTimeout(() => window.ShrineRamenMap.invalidateSize(), 60);
    }
    if (viewId === 'view-manage') {
      renderManageView();
      updateGmapsUi();
    }
  }

  function setMapFilter(filter) {
    state.mapFilter = filter;
    el.filterChips.forEach((chip) => {
      chip.classList.toggle('active', chip.getAttribute('data-filter') === filter);
    });
    renderMapMarkers();
  }

  // ================= List Rendering (Shrine & Ramen) =================
  function filterAndSortRecords(category, query, sortBy, minRating, styleFilter = '') {
    const q = query.trim().toLowerCase();
    const minR = Number(minRating) || 0;
    const style = (styleFilter || '').trim();

    const list = state.records.filter((r) => {
      if (r.category !== category) return false;
      if (minR > 0 && Number(r.rating) < minR) return false;
      if (category === 'ramen' && style) {
        const styles = normalizeRamenStyles(r.ramenStyles);
        if (!styles.includes(style)) return false;
      }
      if (q) {
        const stylesText = category === 'ramen' ? normalizeRamenStyles(r.ramenStyles).join(' ') : '';
        const menuText = category === 'ramen' ? normalizeRamenMenus(r).join(' ') : '';
        const haystack = `${r.name} ${stylesText} ${menuText} ${r.address || ''} ${r.memo || ''}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      switch (sortBy) {
        case 'date-asc': {
          const da = a.visitDate || '';
          const db = b.visitDate || '';
          if (!da && !db) return (b.createdAt || '').localeCompare(a.createdAt || '');
          if (!da) return 1; // 日付不明は末尾
          if (!db) return -1;
          return da.localeCompare(db);
        }
        case 'rating-desc':
          return Number(b.rating) - Number(a.rating) || (b.visitDate || '').localeCompare(a.visitDate || '');
        case 'name-asc':
          return (a.name || '').localeCompare(b.name || '', 'ja');
        case 'date-desc':
        default:
          return (b.visitDate || '').localeCompare(a.visitDate || '') || (b.createdAt || '').localeCompare(a.createdAt || '');
      }
    });

    return list;
  }

  function renderCategoryList(category) {
    const isShrine = category === 'shrine';
    const isRamen = category === 'ramen';
    const isStarbucks = category === 'starbucks';
    const container = isShrine
      ? el.shrineListContainer
      : isRamen
        ? el.ramenListContainer
        : el.starbucksListContainer;
    const summaryEl = isShrine
      ? el.shrineSummary
      : isRamen
        ? el.ramenSummary
        : el.starbucksSummary;
    const searchVal = isShrine
      ? el.shrineSearch.value
      : isRamen
        ? el.ramenSearch.value
        : el.starbucksSearch.value;
    const sortVal = isShrine
      ? el.shrineSort.value
      : isRamen
        ? el.ramenSort.value
        : el.starbucksSort.value;
    const ratingVal = isShrine
      ? el.shrineRatingFilter.value
      : isRamen
        ? el.ramenRatingFilter.value
        : el.starbucksRatingFilter.value;
    const styleVal = isRamen && el.ramenStyleFilter ? el.ramenStyleFilter.value : '';

    if (!container || !summaryEl) return;

    const allInCategory = state.records.filter((r) => r.category === category);
    const avg =
      allInCategory.length > 0
        ? (allInCategory.reduce((s, r) => s + Number(r.rating), 0) / allInCategory.length).toFixed(1)
        : '-';
    summaryEl.textContent = isShrine
      ? `${allInCategory.length}件の参拝記録 ・ 平均 ★${avg}`
      : isRamen
        ? `${allInCategory.length}件の実食記録 ・ 平均 ★${avg}`
        : `${allInCategory.length}件の訪問記録 ・ 平均 ★${avg}`;

    const items = filterAndSortRecords(category, searchVal, sortVal, ratingVal, styleVal);

    if (items.length === 0) {
      const hasAny = allInCategory.length > 0;
      const connected = isDriveConnected();
      const emptyEmoji = !connected && !hasAny ? '☁️' : isShrine ? '⛩️' : isRamen ? '🍜' : '☕';
      const emptyTitle = !connected && !hasAny
        ? 'Google Drive に接続してください'
        : hasAny
          ? '条件に一致する記録がありません'
          : isShrine
            ? 'まだ神社の記録がありません'
            : isRamen
              ? 'まだラーメンの記録がありません'
              : 'まだStarbucksの記録がありません';
      const emptyDesc = !connected && !hasAny
        ? '記録は携帯端末に保存せず、すべて Google Drive で保管します。接続すると保存済みのリストが表示されます。'
        : hasAny
          ? '検索ワードや☆の絞り込み条件を変更してみてください。'
          : isShrine
            ? '参拝した神社を地図と一緒に記録して、自分だけの御朱印・参拝リストを作りましょう。'
            : isRamen
              ? '食べに行ったラーメン屋を☆評価やメモと一緒に記録して、推し麺リストを作りましょう。'
              : '訪れたStarbucksの店舗を地図と一緒に記録して、自分だけのマイストアリストを作りましょう。';
      const catLabel = isShrine ? '神社' : isRamen ? 'ラーメン' : 'Starbucks';
      const btnCls = isShrine ? 'shrine' : isRamen ? 'ramen' : 'starbucks';
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-emoji">${emptyEmoji}</div>
          <h3>${emptyTitle}</h3>
          <p>${emptyDesc}</p>
          ${
            !connected && !hasAny
              ? '<button type="button" class="btn-primary btn-drive-connect" data-empty-connect="true">☁️ Google Drive に接続する</button>'
              : hasAny
                ? ''
                : `<button type="button" class="btn-primary ${btnCls}" data-empty-add="${category}">＋ 最初の${catLabel}を記録</button>`
          }
        </div>
      `;
      const connectBtn = container.querySelector('[data-empty-connect]');
      if (connectBtn) {
        connectBtn.addEventListener('click', () => {
          if (state.googleClientId) {
            connectToDrive('');
          } else {
            guideToDriveSetup('Google OAuth クライアントID を入力して接続してください');
          }
        });
      }
      const addBtn = container.querySelector('[data-empty-add]');
      if (addBtn) {
        addBtn.addEventListener('click', () => openRecordModal({ category }));
      }
      return;
    }

    const cardsHtml = items
      .map(
        (rec) => `
      <article class="record-card card-${category}" data-card-id="${escapeHtml(rec.id)}">
        <div class="card-top-row">
          <h3 class="card-title">${escapeHtml(rec.name)}</h3>
          <span class="card-date">📅 ${escapeHtml(formatDateJa(rec.visitDate))}</span>
        </div>
        <div class="card-rating-row">
          ${renderStarsHtml(rec.rating)}
          <span class="rating-num">${rec.rating}.0</span>
          ${rec.address ? `<span class="card-address">📍 ${escapeHtml(rec.address)}</span>` : ''}
        </div>
        ${category === 'ramen' ? renderRamenStyleTagsHtml(rec.ramenStyles) : ''}
        ${category === 'ramen' ? renderRamenMenusPillsHtml(rec) : ''}
        ${rec.memo ? `<p class="card-memo">${escapeHtml(rec.memo)}</p>` : ''}
        <div class="card-footer">
          <button type="button" class="btn-card-action primary-${category}" data-action-map="${escapeHtml(rec.id)}">🗺️ 地図で見る</button>
          <button type="button" class="btn-card-action" data-action-edit="${escapeHtml(rec.id)}">✏️ 編集</button>
        </div>
      </article>
    `
      )
      .join('');

    container.innerHTML = `<div class="list-inner">${cardsHtml}</div>`;

    container.querySelectorAll('.record-card').forEach((card) => {
      const id = card.getAttribute('data-card-id');
      card.addEventListener('click', () => openDetailModal(id));
    });

    container.querySelectorAll('[data-action-map]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        jumpToRecordOnMap(btn.getAttribute('data-action-map'));
      });
    });

    container.querySelectorAll('[data-action-edit]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const rec = state.records.find((r) => r.id === btn.getAttribute('data-action-edit'));
        if (rec) openRecordModal(rec, true);
      });
    });
  }

  // ================= Manage / Stats Rendering =================
  function renderManageView() {
    const shrines = state.records.filter((r) => r.category === 'shrine');
    const ramens = state.records.filter((r) => r.category === 'ramen');
    const starbucks = state.records.filter((r) => r.category === 'starbucks');
    const fiveStarCount = state.records.filter((r) => Number(r.rating) === 5).length;

    const shrineAvg =
      shrines.length > 0
        ? (shrines.reduce((s, r) => s + Number(r.rating), 0) / shrines.length).toFixed(1)
        : '-';
    const ramenAvg =
      ramens.length > 0
        ? (ramens.reduce((s, r) => s + Number(r.rating), 0) / ramens.length).toFixed(1)
        : '-';
    const starbucksAvg =
      starbucks.length > 0
        ? (starbucks.reduce((s, r) => s + Number(r.rating), 0) / starbucks.length).toFixed(1)
        : '-';

    el.statShrineCount.textContent = String(shrines.length);
    el.statShrineAvg.textContent = `平均 ★ ${shrineAvg}`;
    el.statRamenCount.textContent = String(ramens.length);
    el.statRamenAvg.textContent = `平均 ★ ${ramenAvg}`;
    if (el.statStarbucksCount) el.statStarbucksCount.textContent = String(starbucks.length);
    if (el.statStarbucksAvg) el.statStarbucksAvg.textContent = `平均 ★ ${starbucksAvg}`;
    el.statTotalCount.textContent = String(state.records.length);
    el.statFiveCount.textContent = `★5スポット: ${fiveStarCount}件`;

    const recent = [...state.records]
      .sort((a, b) => (b.visitDate || '').localeCompare(a.visitDate || '') || (b.createdAt || '').localeCompare(a.createdAt || ''))
      .slice(0, 5);

    if (recent.length === 0) {
      el.recentRecordsList.innerHTML = isDriveConnected()
        ? '<p class="panel-desc" style="margin:0;">まだ記録がありません。下のボタンからサンプルデータを試すか、新しい場所を記録してみましょう。</p>'
        : '<p class="panel-desc" style="margin:0;">Google Drive に接続すると、保存済みの記録が表示されます（携帯端末にはデータを保存しません）。</p>';
      return;
    }

    el.recentRecordsList.innerHTML = recent
      .map((rec) => {
        const meta = categoryMeta(rec.category);
        return `
          <button type="button" class="recent-item" data-recent-id="${escapeHtml(rec.id)}">
            <div class="recent-item-left">
              <span class="recent-emoji">${meta.emoji}</span>
              <div style="min-width:0;">
                <div class="recent-name">${escapeHtml(rec.name)}</div>
                <div class="recent-sub">${escapeHtml(formatDateJa(rec.visitDate))} ${rec.address ? '・' + escapeHtml(rec.address) : ''}</div>
              </div>
            </div>
            ${renderStarsHtml(rec.rating)}
          </button>
        `;
      })
      .join('');

    el.recentRecordsList.querySelectorAll('[data-recent-id]').forEach((btn) => {
      btn.addEventListener('click', () => openDetailModal(btn.getAttribute('data-recent-id')));
    });
  }

  function updateCounters() {
    const shrineCount = state.records.filter((r) => r.category === 'shrine').length;
    const ramenCount = state.records.filter((r) => r.category === 'ramen').length;
    const starbucksCount = state.records.filter((r) => r.category === 'starbucks').length;
    const total = state.records.length;

    el.mapCountAll.textContent = String(total);
    el.mapCountShrine.textContent = String(shrineCount);
    el.mapCountRamen.textContent = String(ramenCount);
    if (el.mapCountStarbucks) el.mapCountStarbucks.textContent = String(starbucksCount);
    el.navBadgeShrine.textContent = String(shrineCount);
    el.navBadgeRamen.textContent = String(ramenCount);
    if (el.navBadgeStarbucks) el.navBadgeStarbucks.textContent = String(starbucksCount);
  }

  function renderAll() {
    updateCounters();
    renderMapMarkers();
    renderCategoryList('shrine');
    renderCategoryList('ramen');
    renderCategoryList('starbucks');
    renderManageView();
    updateDriveUi();
    updateGmapsUi();
  }

  // ================= Record Form Modal =================
  function setStarRating(value) {
    const score = Math.max(1, Math.min(5, Number(value) || 5));
    el.fieldRating.value = String(score);
    el.starScoreText.textContent = `${score} / 5`;
    el.starButtons.forEach((btn) => {
      const star = Number(btn.getAttribute('data-star'));
      btn.classList.toggle('active', star <= score);
    });
  }

  function updateLocationBadge() {
    const lat = parseFloat(el.fieldLat.value);
    const lng = parseFloat(el.fieldLng.value);
    const valid = Number.isFinite(lat) && Number.isFinite(lng);
    el.locationStatusBadge.textContent = valid ? '設定済み ✓' : '未設定';
    el.locationStatusBadge.className = 'loc-badge ' + (valid ? 'set' : 'unset');
  }

  function applyDateUnknownState(isUnknown, fallbackDate = '') {
    if (!el.fieldDateUnknown || !el.fieldDate) return;
    el.fieldDateUnknown.checked = Boolean(isUnknown);
    if (isUnknown) {
      el.fieldDate.value = '';
      el.fieldDate.disabled = true;
      el.fieldDate.required = false;
    } else {
      el.fieldDate.disabled = false;
      el.fieldDate.required = true;
      if (!el.fieldDate.value) {
        el.fieldDate.value = fallbackDate || todayString();
      }
    }
  }

  function syncRamenStyleVisibility() {
    if (!el.ramenStyleGroup) return;
    const checkedCat = el.recordForm.querySelector('input[name="category"]:checked');
    const isRamen = checkedCat && checkedCat.value === 'ramen';
    el.ramenStyleGroup.classList.toggle('hidden', !isRamen);
  }

  function setSelectedRamenStyles(styles) {
    const selectedSet = new Set(normalizeRamenStyles(styles));
    el.ramenStyleChips.forEach((chip) => {
      const val = chip.getAttribute('data-ramen-style');
      const active = selectedSet.has(val);
      chip.classList.toggle('selected', active);
      chip.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function getSelectedRamenStyles() {
    const picked = [];
    el.ramenStyleChips.forEach((chip) => {
      if (chip.classList.contains('selected')) {
        picked.push(chip.getAttribute('data-ramen-style'));
      }
    });
    return normalizeRamenStyles(picked);
  }

  // 最大5件の頼んだメニュー入力欄（記入すると次の欄が自動で増える）
  function updateRamenMenuRowsMetadata() {
    if (!el.ramenMenusContainer) return;
    const rows = Array.from(el.ramenMenusContainer.querySelectorAll('.ramen-menu-row'));
    let filledCount = 0;
    rows.forEach((row, idx) => {
      const numEl = row.querySelector('.ramen-menu-num');
      const inputEl = row.querySelector('input');
      const removeBtn = row.querySelector('.btn-remove-menu');
      if (numEl) numEl.textContent = String(idx + 1);
      if (inputEl) {
        inputEl.placeholder =
          idx === 0 ? '例：特製醤油ラーメン' : `メニュー ${idx + 1}（任意）`;
        if (inputEl.value.trim()) filledCount++;
      }
      if (removeBtn) {
        const showRemove = Boolean((inputEl && inputEl.value.trim()) || rows.length > 1);
        removeBtn.classList.toggle('invisible', !showRemove || (rows.length === 1 && !(inputEl && inputEl.value.trim())));
      }
    });
    if (el.ramenMenuCount) {
      el.ramenMenuCount.textContent = `${filledCount} / ${MAX_RAMEN_MENUS}`;
    }
  }

  function appendRamenMenuRow(initialValue = '') {
    if (!el.ramenMenusContainer) return null;
    const currentRows = el.ramenMenusContainer.querySelectorAll('.ramen-menu-row');
    if (currentRows.length >= MAX_RAMEN_MENUS) return null;

    const row = document.createElement('div');
    row.className = 'ramen-menu-row';
    row.innerHTML = `
      <span class="ramen-menu-num">1</span>
      <input type="text" maxlength="100" autocomplete="off" />
      <button type="button" class="btn-remove-menu" aria-label="このメニューを削除">✕</button>
    `;
    const inputEl = row.querySelector('input');
    const removeBtn = row.querySelector('.btn-remove-menu');
    inputEl.value = initialValue;

    inputEl.addEventListener('input', () => {
      const rows = Array.from(el.ramenMenusContainer.querySelectorAll('.ramen-menu-row'));
      const lastRow = rows[rows.length - 1];
      const lastInput = lastRow && lastRow.querySelector('input');
      // 一番下の欄に入力があり、5件未満なら次の記入欄を自動追加
      if (lastInput && lastInput.value.trim() && rows.length < MAX_RAMEN_MENUS) {
        appendRamenMenuRow('');
      }
      updateRamenMenuRowsMetadata();
    });

    inputEl.addEventListener('blur', () => {
      // 末尾に空欄が2つ以上連続している場合、最後の1つだけ残して整理
      const rows = Array.from(el.ramenMenusContainer.querySelectorAll('.ramen-menu-row'));
      while (rows.length > 1) {
        const last = rows[rows.length - 1];
        const prev = rows[rows.length - 2];
        const lastVal = last.querySelector('input').value.trim();
        const prevVal = prev.querySelector('input').value.trim();
        if (!lastVal && !prevVal && document.activeElement !== last.querySelector('input')) {
          last.remove();
          rows.pop();
        } else {
          break;
        }
      }
      updateRamenMenuRowsMetadata();
    });

    removeBtn.addEventListener('click', () => {
      const rows = Array.from(el.ramenMenusContainer.querySelectorAll('.ramen-menu-row'));
      if (rows.length <= 1) {
        inputEl.value = '';
      } else {
        row.remove();
      }
      // 削除後に一番下が埋まっていて5件未満なら空欄を1つ用意
      const after = Array.from(el.ramenMenusContainer.querySelectorAll('.ramen-menu-row'));
      if (after.length === 0) {
        appendRamenMenuRow('');
      } else {
        const lastInput = after[after.length - 1].querySelector('input');
        if (lastInput && lastInput.value.trim() && after.length < MAX_RAMEN_MENUS) {
          appendRamenMenuRow('');
        }
      }
      updateRamenMenuRowsMetadata();
    });

    el.ramenMenusContainer.appendChild(row);
    updateRamenMenuRowsMetadata();
    return row;
  }

  function renderRamenMenuInputs(menus) {
    if (!el.ramenMenusContainer) return;
    el.ramenMenusContainer.innerHTML = '';
    const list = normalizeRamenMenus(menus);
    list.forEach((m) => appendRamenMenuRow(m));
    if (list.length < MAX_RAMEN_MENUS) {
      appendRamenMenuRow('');
    }
    updateRamenMenuRowsMetadata();
  }

  function readRamenMenuInputs() {
    if (!el.ramenMenusContainer) return [];
    const values = Array.from(el.ramenMenusContainer.querySelectorAll('.ramen-menu-row input'))
      .map((inp) => inp.value.trim())
      .filter(Boolean);
    return values.slice(0, MAX_RAMEN_MENUS);
  }

  function readFormDraft() {
    const checkedCat = el.recordForm.querySelector('input[name="category"]:checked');
    const isUnknown = Boolean(el.fieldDateUnknown && el.fieldDateUnknown.checked);
    const category = checkedCat ? checkedCat.value : 'shrine';
    const menus = category === 'ramen' ? readRamenMenuInputs() : [];
    return {
      id: el.fieldId.value || '',
      category,
      ramenStyles: category === 'ramen' ? getSelectedRamenStyles() : [],
      menus,
      menu: menus.join(' / '),
      name: el.fieldName.value,
      visitDate: isUnknown ? '' : el.fieldDate.value,
      dateUnknown: isUnknown,
      rating: Number(el.fieldRating.value) || 5,
      address: el.fieldAddress.value,
      lat: el.fieldLat.value,
      lng: el.fieldLng.value,
      memo: el.fieldMemo.value
    };
  }

  function openRecordModal(initial = {}, isEdit = false) {
    if (!isDriveConnected()) {
      guideToDriveSetup('先に Google Drive に接続してください（携帯にはデータを保存しません）');
      return;
    }

    const defaultCat =
      initial.category ||
      (state.activeView === 'view-ramen'
        ? 'ramen'
        : state.activeView === 'view-starbucks'
          ? 'starbucks'
          : state.activeView === 'view-shrine'
            ? 'shrine'
            : state.mapFilter === 'ramen'
              ? 'ramen'
              : state.mapFilter === 'starbucks'
                ? 'starbucks'
                : 'shrine');

    el.recordModalTitle.textContent = isEdit ? '記録を編集' : '新しい記録を追加';
    el.fieldId.value = isEdit && initial.id ? initial.id : '';

    const radio = el.recordForm.querySelector(`input[name="category"][value="${defaultCat}"]`);
    if (radio) radio.checked = true;
    setSelectedRamenStyles(defaultCat === 'ramen' ? initial.ramenStyles : []);
    renderRamenMenuInputs(defaultCat === 'ramen' ? normalizeRamenMenus(initial) : []);
    syncRamenStyleVisibility();

    el.fieldName.value = initial.name || '';
    const hasExplicitDateProp = 'visitDate' in initial || 'dateUnknown' in initial;
    const isDateUnknown = Boolean(
      initial.dateUnknown || (hasExplicitDateProp && !initial.visitDate)
    );
    if (isDateUnknown) {
      applyDateUnknownState(true);
    } else {
      el.fieldDate.value = initial.visitDate || todayString();
      applyDateUnknownState(false, initial.visitDate || todayString());
    }
    setStarRating(initial.rating || 5);
    el.fieldAddress.value = initial.address || '';
    el.fieldLat.value = initial.lat !== undefined && initial.lat !== '' ? initial.lat : '';
    el.fieldLng.value = initial.lng !== undefined && initial.lng !== '' ? initial.lng : '';
    el.fieldMemo.value = initial.memo || '';
    if (el.fieldGmapsPaste) {
      el.fieldGmapsPaste.value = '';
    }

    el.formGeocodeResults.classList.add('hidden');
    el.formGeocodeResults.innerHTML = '';

    el.btnDeleteInForm.classList.toggle('hidden', !isEdit);
    updateLocationBadge();
    el.recordModal.classList.remove('hidden');
  }

  function closeRecordModal(clearDraft = true) {
    el.recordModal.classList.add('hidden');
    if (clearDraft) {
      state.pendingFormDraft = null;
    }
  }

  async function handleRecordSubmit(e) {
    e.preventDefault();
    if (state.driveBusy) return;

    if (!isDriveConnected()) {
      closeRecordModal(false);
      guideToDriveSetup('Google Drive に接続してから記録を保存してください（携帯には保存しません）');
      return;
    }

    const draft = readFormDraft();
    const name = draft.name.trim();
    const lat = parseFloat(draft.lat);
    const lng = parseFloat(draft.lng);

    if (!name) {
      showToast('神社名または店名を入力してください');
      el.fieldName.focus();
      return;
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      showToast('地図の位置を設定してください（場所検索・地図タップ・現在地）');
      return;
    }

    const now = new Date().toISOString();
    let savedId = draft.id;
    let nextRecords = [...state.records];
    let toastMsg = '';

    const resolvedVisitDate = draft.dateUnknown ? '' : draft.visitDate || todayString();
    const resolvedStyles = draft.category === 'ramen' ? normalizeRamenStyles(draft.ramenStyles) : [];
    const resolvedMenus = draft.category === 'ramen' ? normalizeRamenMenus(draft.menus) : [];
    const resolvedMenuStr = resolvedMenus.join(' / ');

    if (draft.id) {
      const idx = nextRecords.findIndex((r) => r.id === draft.id);
      if (idx !== -1) {
        nextRecords[idx] = {
          ...nextRecords[idx],
          category: draft.category,
          ramenStyles: resolvedStyles,
          menus: resolvedMenus,
          menu: resolvedMenuStr,
          name,
          visitDate: resolvedVisitDate,
          rating: Number(draft.rating) || 5,
          address: draft.address.trim(),
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          memo: draft.memo.trim(),
          updatedAt: now
        };
      }
      toastMsg = 'Google Drive の記録を更新しました';
    } else {
      savedId = generateId();
      nextRecords.push({
        id: savedId,
        category: draft.category,
        ramenStyles: resolvedStyles,
        menus: resolvedMenus,
        menu: resolvedMenuStr,
        name,
        visitDate: resolvedVisitDate,
        rating: Number(draft.rating) || 5,
        address: draft.address.trim(),
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        memo: draft.memo.trim(),
        createdAt: now,
        updatedAt: now
      });
      toastMsg = `${categoryMeta(draft.category).emoji} ${name} を Google Drive に保存しました！`;
    }

    const origBtnText = el.btnSaveRecord.textContent;
    el.btnSaveRecord.disabled = true;
    el.btnSaveRecord.textContent = 'Google Drive に保存中...';

    const ok = await persistRecordsToDrive(nextRecords, toastMsg);

    el.btnSaveRecord.disabled = false;
    el.btnSaveRecord.textContent = origBtnText;

    if (!ok) return;

    closeRecordModal(true);

    if (state.activeView === 'view-map') {
      if (state.mapFilter !== 'all' && state.mapFilter !== draft.category) {
        setMapFilter('all');
      }
      selectMapRecord(savedId, true);
    }
  }

  async function deleteRecord(id) {
    if (state.driveBusy) return;
    const rec = state.records.find((r) => r.id === id);
    if (!rec) return;
    if (!window.confirm(`「${rec.name}」の記録を Google Drive から削除しますか？`)) return;

    const nextRecords = state.records.filter((r) => r.id !== id);
    const ok = await persistRecordsToDrive(nextRecords, 'Google Drive から記録を削除しました');
    if (!ok) return;

    if (state.selectedRecordId === id) {
      closeMapPreview();
    }
    closeRecordModal(true);
    closeDetailModal();
  }

  // ================= Detail Modal =================
  function openDetailModal(id) {
    const rec = state.records.find((r) => r.id === id);
    if (!rec) return;
    const meta = categoryMeta(rec.category);

    el.detailCategoryBadge.innerHTML = `<span class="cat-badge ${meta.cls}">${meta.emoji} ${meta.label}</span>`;
    el.detailModalBody.innerHTML = `
      <h2 id="detail-title" class="detail-title">${escapeHtml(rec.name)}</h2>
      <div class="detail-meta-grid">
        <div class="detail-meta-box">
          <div class="detail-meta-label">行った日</div>
          <div class="detail-meta-value">📅 ${escapeHtml(formatDateJa(rec.visitDate))}</div>
        </div>
        <div class="detail-meta-box">
          <div class="detail-meta-label">評価（☆5満点）</div>
          <div class="detail-meta-value">${renderStarsHtml(rec.rating)} <span class="rating-num">${rec.rating}/5</span></div>
        </div>
      </div>
      ${
        rec.category === 'ramen' && normalizeRamenStyles(rec.ramenStyles).length > 0
          ? `<div class="detail-section">
              <div class="detail-section-label">🍜 ラーメンの系統</div>
              ${renderRamenStyleTagsHtml(rec.ramenStyles)}
            </div>`
          : ''
      }
      ${
        rec.category === 'ramen' && normalizeRamenMenus(rec).length > 0
          ? `<div class="detail-section">
              <div class="detail-section-label">🍽️ 頼んだメニュー（${normalizeRamenMenus(rec).length}件）</div>
              <ol class="detail-menu-ol">${normalizeRamenMenus(rec)
                .map((m) => `<li>${escapeHtml(m)}</li>`)
                .join('')}</ol>
            </div>`
          : ''
      }
      <div class="detail-section">
        <div class="detail-section-label">📍 場所</div>
        <div class="card-address" style="font-size:13.5px;color:var(--text);">
          ${escapeHtml(rec.address || '住所未入力')}（${Number(rec.lat).toFixed(5)}, ${Number(rec.lng).toFixed(5)}）
        </div>
      </div>
      <div class="detail-section">
        <div class="detail-section-label">📝 メモ</div>
        <div class="detail-memo-box">${rec.memo ? escapeHtml(rec.memo) : '<span style="color:var(--text-muted);">メモは未記入です</span>'}</div>
      </div>
      <div class="detail-actions">
        <button type="button" class="btn-primary ${meta.cls}" id="btn-detail-map">🗺️ 地図で見る</button>
        <a class="btn-secondary" href="${buildGoogleMapsUrl(rec)}" target="_blank" rel="noopener noreferrer">↗️ Googleマップ</a>
      </div>
      <div class="detail-actions-sub">
        <button type="button" class="btn-outline" id="btn-detail-edit">✏️ 編集する</button>
        <button type="button" class="btn-danger-outline" id="btn-detail-delete">🗑️ 削除する</button>
      </div>
    `;

    document.getElementById('btn-detail-map').addEventListener('click', () => jumpToRecordOnMap(rec.id));
    document.getElementById('btn-detail-edit').addEventListener('click', () => {
      closeDetailModal();
      openRecordModal(rec, true);
    });
    document.getElementById('btn-detail-delete').addEventListener('click', () => deleteRecord(rec.id));

    el.detailModal.classList.remove('hidden');
  }

  function closeDetailModal() {
    el.detailModal.classList.add('hidden');
  }

  // ================= Search Handlers =================
  function hideMapSearchResults() {
    el.mapSearchResults.classList.add('hidden');
  }

  function renderGmapsFallbackLink(query) {
    const url = buildGoogleMapsSearchUrl(query);
    const label = query ? `「${escapeHtml(query)}」をGoogleマップで探す` : 'Googleマップで店を探す';
    return `
      <a class="search-gmaps-fallback" href="${url}" target="_blank" rel="noopener noreferrer">
        <span>🗺️ ${label}（住所・座標をコピー）</span>
        <span>↗</span>
      </a>
    `;
  }

  async function handleMapSearch(e) {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    if (mapSearchInFlight) return;

    const q = el.mapSearchInput.value.trim();
    if (!q) {
      showToast('住所・地名・GoogleマップURLを入力してください');
      el.mapSearchInput.focus();
      return;
    }

    // スマホのキーボードを閉じて地図＆ポップアップを見やすくする
    if (document.activeElement === el.mapSearchInput) {
      el.mapSearchInput.blur();
    }

    mapSearchInFlight = true;
    const origSubmitText = el.btnMapSearchSubmit ? el.btnMapSearchSubmit.textContent : '検索';
    if (el.btnMapSearchSubmit) {
      el.btnMapSearchSubmit.disabled = true;
      el.btnMapSearchSubmit.textContent = '…';
    }

    try {
      const parsed = parseLocationInput(q);

      // 短縮 URL が含まれる場合、GAS 展開設定済みなら自動で店名・住所・座標を展開してピン表示
      if (parsed.shortUrl) {
        if (!state.gasExpandUrl && parsed.shortUrlOnly) {
          el.mapSearchResults.innerHTML = `
            <div class="search-result-item">
              <span class="search-result-title">短縮URLの自動展開が未設定です</span>
              <span class="search-result-sub">「管理」タブの「🔗 共有URL自動展開（無料）」を設定すると、共有URLから店名・住所・ピン位置を自動で取り込めます。</span>
            </div>
            <button type="button" class="search-result-item" data-open-gas-setup="true">
              <span class="search-result-title">⚙️ 「管理」タブで無料セットアップを開く</span>
              <span class="search-result-sub">初回のみ約2分で設定できます（追加料金ゼロ）</span>
            </button>
          `;
          el.mapSearchResults.classList.remove('hidden');
          const btnSetup = el.mapSearchResults.querySelector('[data-open-gas-setup]');
          if (btnSetup) {
            btnSetup.addEventListener('click', () => {
              hideMapSearchResults();
              switchView('view-manage');
            });
          }
          return;
        }

        if (state.gasExpandUrl) {
          el.mapSearchResults.innerHTML = '<div class="search-result-item"><span class="search-result-sub">🔗 Googleマップ共有URLを展開中...</span></div>';
          el.mapSearchResults.classList.remove('hidden');
          const resolved = await resolveLocationFromText(q);
          hideMapSearchResults();
          if (resolved.ok) {
            if (state.mapReady && window.ShrineRamenMap) {
              window.ShrineRamenMap.setView(resolved.lat, resolved.lng, 16, true);
              showTempPinPopup(resolved.lat, resolved.lng, resolved.name, resolved.address);
            }
            showToast(
              resolved.name
                ? `✨「${resolved.name}」を共有URLから取得しました！`
                : '✨ 共有URLから位置を取得しました！'
            );
            return;
          }
          showToast(resolved.message || '共有URLの展開に失敗しました');
          return;
        }
      }

      if (parsed.lat !== null && parsed.lng !== null) {
        hideMapSearchResults();
        const addr = parsed.address || (await reverseGeocode(parsed.lat, parsed.lng));
        if (state.mapReady && window.ShrineRamenMap) {
          window.ShrineRamenMap.setView(parsed.lat, parsed.lng, 16, true);
          showTempPinPopup(parsed.lat, parsed.lng, parsed.name, addr);
        }
        showToast('Googleマップの座標から位置を表示しました');
        return;
      }

      el.mapSearchResults.innerHTML = '<div class="search-result-item"><span class="search-result-sub">検索中...</span></div>';
      el.mapSearchResults.classList.remove('hidden');

      const searchTarget = parsed.address || q;
      const results = await searchPlace(searchTarget);
      if (results.length === 0) {
        el.mapSearchResults.innerHTML = `
          <div class="search-result-item">
            <span class="search-result-title">無料検索では見つかりませんでした</span>
            <span class="search-result-sub">下のボタンから Google マップで店を開き、「共有」または「住所をコピー」して貼り付けると一発で位置設定できます。</span>
          </div>
          ${renderGmapsFallbackLink(q)}
        `;
        return;
      }

      el.mapSearchResults.innerHTML =
        results
          .map(
            (item, i) => `
          <button type="button" class="search-result-item" data-search-idx="${i}">
            <span class="search-result-title">${escapeHtml(parsed.name || item.name || item.display_name.split(',')[0])}</span>
            <span class="search-result-sub">${escapeHtml(parsed.address || item.display_name)}</span>
          </button>
        `
          )
          .join('') + renderGmapsFallbackLink(q);

      el.mapSearchResults.querySelectorAll('[data-search-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = results[Number(btn.getAttribute('data-search-idx'))];
          const lat = parseFloat(item.lat);
          const lng = parseFloat(item.lon);
          const isAddressOnly = Boolean(parsed.address && !parsed.name) || item.source === 'gsi';
          const title = parsed.name || (isAddressOnly ? '' : item.name || item.display_name.split(',')[0]);
          const addr = parsed.address || item.display_name;
          hideMapSearchResults();
          if (state.mapReady && window.ShrineRamenMap) {
            window.ShrineRamenMap.setView(lat, lng, 16, true);
            showTempPinPopup(lat, lng, title, addr);
          }
        });
      });
    } catch {
      el.mapSearchResults.innerHTML = `
        <div class="search-result-item"><span class="search-result-sub">検索に失敗しました。通信環境をご確認ください。</span></div>
        ${renderGmapsFallbackLink(q)}
      `;
      el.mapSearchResults.classList.remove('hidden');
    } finally {
      mapSearchInFlight = false;
      if (el.btnMapSearchSubmit) {
        el.btnMapSearchSubmit.disabled = false;
        el.btnMapSearchSubmit.textContent = origSubmitText;
      }
    }
  }

  async function applyGmapsPasteToForm(rawText) {
    const text = (rawText || '').trim();
    if (!text) {
      showToast('先にGoogleマップの住所・座標・URLを貼り付けてください');
      if (el.fieldGmapsPaste) el.fieldGmapsPaste.focus();
      return;
    }

    const origText = el.btnParseGmapsPaste ? el.btnParseGmapsPaste.textContent : '';
    if (el.btnParseGmapsPaste) {
      el.btnParseGmapsPaste.disabled = true;
      el.btnParseGmapsPaste.textContent = '解析中...';
    }

    try {
      const resolved = await resolveLocationFromText(text);
      if (!resolved.ok) {
        if (resolved.name && !el.fieldName.value.trim()) {
          el.fieldName.value = resolved.name;
        }
        if (resolved.address && !el.fieldAddress.value.trim()) {
          el.fieldAddress.value = resolved.address;
        }
        showToast(resolved.message);
        return;
      }

      el.fieldLat.value = resolved.lat;
      el.fieldLng.value = resolved.lng;
      if (resolved.address) {
        el.fieldAddress.value = resolved.address;
      }
      if (resolved.name && !el.fieldName.value.trim()) {
        el.fieldName.value = resolved.name;
      }
      updateLocationBadge();
      if (!el.fieldName.value.trim()) {
        showToast('✨ 位置を設定しました！店名・神社名を入力してください');
        setTimeout(() => el.fieldName.focus(), 100);
      } else {
        showToast('✨ 店名と位置を設定しました！');
      }
    } finally {
      if (el.btnParseGmapsPaste) {
        el.btnParseGmapsPaste.disabled = false;
        el.btnParseGmapsPaste.textContent = origText;
      }
    }
  }

  async function handleMapClipboardSearch() {
    if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
      showToast('検索欄を長押しして「貼り付け」→「検索」を押してください');
      el.mapSearchInput.focus();
      return;
    }
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        showToast('クリップボードが空です。先にGoogleマップで住所や座標をコピーしてください');
        return;
      }
      el.mapSearchInput.value = text;
      el.mapSearchClear.classList.remove('hidden');
      await handleMapSearch();
    } catch {
      showToast('貼り付けの許可が必要です。検索欄を長押し→「貼り付け」→「検索」を押してください');
      el.mapSearchInput.focus();
    }
  }

  async function handlePasteNameFromClipboard() {
    if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
      showToast('店名欄を長押しして「貼り付け」を押してください');
      el.fieldName.focus();
      return;
    }
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        showToast('クリップボードが空です');
        return;
      }
      const parsed = parseLocationInput(text);
      if (parsed.shortUrl || parsed.lat !== null || parsed.address) {
        if (el.fieldGmapsPaste) el.fieldGmapsPaste.value = text;
        await applyGmapsPasteToForm(text);
        return;
      }
      const cleanName = (parsed.name || text.split(/\r?\n/)[0]).slice(0, 80).trim();
      el.fieldName.value = cleanName;
      showToast(`「${cleanName}」を店名に入力しました`);
    } catch {
      showToast('貼り付けの許可が必要です。店名欄を長押しして「貼り付け」を押してください');
      el.fieldName.focus();
    }
  }

  async function handleClipboardImport() {
    if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
      showToast('このブラウザでは自動読込非対応のため、上の枠に長押しで貼り付けてください');
      if (el.fieldGmapsPaste) el.fieldGmapsPaste.focus();
      return;
    }
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        showToast('クリップボードが空です。先にGoogleマップで住所や座標をコピーしてください');
        return;
      }
      if (el.fieldGmapsPaste) {
        el.fieldGmapsPaste.value = text;
      }
      await applyGmapsPasteToForm(text);
    } catch {
      showToast('貼り付けの許可が必要です。上の入力枠を長押しして「貼り付け」を押してください');
      if (el.fieldGmapsPaste) el.fieldGmapsPaste.focus();
    }
  }

  async function handleFormGeocodeSearch() {
    const rawName = el.fieldName.value.trim();
    const rawAddr = el.fieldAddress.value.trim();
    const query = rawName || rawAddr;
    if (!query) {
      showToast('先に神社名・店名または住所を入力してください');
      el.fieldName.focus();
      return;
    }

    // 店名欄や住所欄に Google マップ URL / 短縮 URL / 座標が直接貼られている場合は自動で取り込み処理へ回す
    const parsed = parseLocationInput(query);
    if (parsed.shortUrl || parsed.lat !== null) {
      if (el.fieldGmapsPaste) el.fieldGmapsPaste.value = query;
      if (rawName === query && parsed.shortUrlOnly) {
        el.fieldName.value = '';
      }
      await applyGmapsPasteToForm(query);
      return;
    }

    el.formGeocodeResults.innerHTML = '<div class="search-result-item"><span class="search-result-sub">場所を検索中...</span></div>';
    el.formGeocodeResults.classList.remove('hidden');

    try {
      const results = await searchPlace(rawAddr || rawName);
      if (results.length === 0) {
        el.formGeocodeResults.innerHTML = `
          <div class="search-result-item">
            <span class="search-result-title">無料検索では見つかりませんでした</span>
            <span class="search-result-sub">下の「Googleマップで探す」から住所や座標をコピーして貼り付けると確実です。</span>
          </div>
          ${renderGmapsFallbackLink(query)}
        `;
        return;
      }

      el.formGeocodeResults.innerHTML =
        results
          .map(
            (item, i) => `
          <button type="button" class="search-result-item" data-form-geo-idx="${i}">
            <span class="search-result-title">${escapeHtml(item.name || item.display_name.split(',')[0])}</span>
            <span class="search-result-sub">${escapeHtml(item.display_name)}</span>
          </button>
        `
          )
          .join('') + renderGmapsFallbackLink(query);

      el.formGeocodeResults.querySelectorAll('[data-form-geo-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = results[Number(btn.getAttribute('data-form-geo-idx'))];
          el.fieldLat.value = Number(parseFloat(item.lat).toFixed(6));
          el.fieldLng.value = Number(parseFloat(item.lon).toFixed(6));
          el.fieldAddress.value = item.display_name;
          if (!el.fieldName.value.trim() && item.name) {
            el.fieldName.value = item.name;
          }
          el.formGeocodeResults.classList.add('hidden');
          updateLocationBadge();
          showToast('場所を設定しました');
        });
      });
    } catch {
      el.formGeocodeResults.innerHTML = `
        <div class="search-result-item"><span class="search-result-sub">検索に失敗しました。通信環境をご確認ください。</span></div>
        ${renderGmapsFallbackLink(query)}
      `;
    }
  }

  // ================= Geolocation =================
  function locateOnMap() {
    if (!navigator.geolocation) {
      showToast('この端末では位置情報が利用できません');
      return;
    }
    showToast('現在地を取得中...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        if (state.mapReady && window.ShrineRamenMap) {
          window.ShrineRamenMap.setUserLocation(latitude, longitude);
        }
        showToast('現在地へ移動しました');
      },
      () => {
        showToast('現在地を取得できませんでした（位置情報の許可を確認してください）');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  function setFormCurrentLocation() {
    if (!navigator.geolocation) {
      showToast('この端末では位置情報が利用できません');
      return;
    }
    showToast('現在地を取得中...');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        el.fieldLat.value = lat;
        el.fieldLng.value = lng;
        updateLocationBadge();
        showToast('現在地を設定しました');

        const addr = await reverseGeocode(lat, lng);
        if (addr && !el.fieldAddress.value.trim()) {
          el.fieldAddress.value = addr;
        }
      },
      () => {
        showToast('現在地を取得できませんでした');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  // ================= Backup & Sample Data =================
  function exportJson() {
    const data = {
      app: 'shrine-ramen-log',
      version: 1,
      exportedAt: new Date().toISOString(),
      records: state.records
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shrine-ramen-log-${todayString().replace(/-/g, '')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`${state.records.length}件のバックアップを保存しました`);
  }

  function importJson(file) {
    if (!file) return;
    if (!isDriveConnected()) {
      el.inputImportJson.value = '';
      guideToDriveSetup('Google Drive に接続してから JSON を取り込んでください');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const incoming = Array.isArray(parsed) ? parsed : parsed.records;
        if (!Array.isArray(incoming)) {
          showToast('正しいバックアップファイルではありません');
          return;
        }
        const validIncoming = incoming.filter(isValidRecord);
        const nextRecords = [...state.records];
        const existingIds = new Set(nextRecords.map((r) => r.id));
        let added = 0;
        validIncoming.forEach((rec) => {
          const item = {
            ...rec,
            id: rec.id && !existingIds.has(rec.id) ? rec.id : generateId(),
            rating: Math.max(1, Math.min(5, Number(rec.rating) || 3)),
            lat: Number(rec.lat),
            lng: Number(rec.lng),
            ramenStyles: rec.category === 'ramen' ? normalizeRamenStyles(rec.ramenStyles) : [],
            menus: rec.category === 'ramen' ? normalizeRamenMenus(rec) : [],
            menu: rec.category === 'ramen' ? normalizeRamenMenus(rec).join(' / ') : '',
            visitDate: typeof rec.visitDate === 'string' ? rec.visitDate : ''
          };
          existingIds.add(item.id);
          nextRecords.push(item);
          added++;
        });
        await persistRecordsToDrive(nextRecords, `${added}件の記録を Google Drive に取り込みました`);
      } catch {
        showToast('JSONファイルの読み込みに失敗しました');
      } finally {
        el.inputImportJson.value = '';
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  async function loadSampleData() {
    if (state.driveBusy) return;
    if (!isDriveConnected()) {
      guideToDriveSetup('先に Google Drive に接続してからサンプルデータを追加してください');
      return;
    }
    const nextRecords = [...state.records];
    const existingIds = new Set(nextRecords.map((r) => r.id));
    let added = 0;
    const now = new Date().toISOString();
    SAMPLE_RECORDS.forEach((sample) => {
      if (!existingIds.has(sample.id)) {
        nextRecords.push({ ...sample, createdAt: now, updatedAt: now });
        added++;
      }
    });
    if (added === 0) {
      showToast('サンプルデータはすでに追加済みです');
      return;
    }
    const ok = await persistRecordsToDrive(
      nextRecords,
      `サンプルデータ${added}件を Google Drive に保存しました`
    );
    if (!ok) return;
    switchView('view-map');
    setTimeout(() => {
      if (window.ShrineRamenMap) window.ShrineRamenMap.invalidateSize();
      fitAllMarkers(true);
    }, 100);
  }

  async function clearAllData() {
    if (state.driveBusy) return;
    if (!isDriveConnected()) {
      guideToDriveSetup('先に Google Drive に接続してください');
      return;
    }
    if (state.records.length === 0) {
      showToast('削除する記録がありません');
      return;
    }
    if (!window.confirm(`Google Drive のすべての記録（${state.records.length}件）を削除しますか？\nこの操作は元に戻せません。`)) {
      return;
    }
    const ok = await persistRecordsToDrive([], 'Google Drive の記録をすべて削除しました');
    if (!ok) return;
    closeMapPreview();
  }

  // ================= Event Listeners =================
  function bindEvents() {
    // Bottom Navigation
    el.navItems.forEach((item) => {
      item.addEventListener('click', () => {
        if (state.isPickingLocation) {
          cancelLocationPick();
          return;
        }
        switchView(item.getAttribute('data-view'));
      });
    });

    // Map Filters
    el.filterChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        setMapFilter(chip.getAttribute('data-filter'));
      });
    });

    // Map Controls & Google Drive quick buttons
    el.btnMapDrive.addEventListener('click', () => {
      if (!isDriveConnected() && state.googleClientId) {
        connectToDrive('');
      } else {
        switchView('view-manage');
      }
    });
    el.btnBannerDriveConnect.addEventListener('click', () => {
      if (state.googleClientId) {
        connectToDrive('');
      } else {
        guideToDriveSetup('Google OAuth クライアントID を入力して接続してください');
      }
    });
    el.btnMapLayer.addEventListener('click', () => {
      if (!window.ShrineRamenMap || !state.mapReady) return;
      const label = window.ShrineRamenMap.cycleLayer();
      el.mapLayerLabel.textContent = label;
      showToast(`地図を「${label}」に切り替えました`);
    });
    el.btnMapFit.addEventListener('click', () => fitAllMarkers(true));
    el.btnMapLocate.addEventListener('click', locateOnMap);
    el.btnFabAdd.addEventListener('click', () => openRecordModal());
    el.btnClosePreview.addEventListener('click', closeMapPreview);
    el.btnCancelPick.addEventListener('click', cancelLocationPick);

    // Map Search
    el.mapSearchForm.addEventListener('submit', handleMapSearch);
    if (el.btnMapSearchSubmit) {
      el.btnMapSearchSubmit.addEventListener('click', (e) => {
        e.preventDefault();
        handleMapSearch();
      });
    }
    el.btnMapClipboard.addEventListener('click', handleMapClipboardSearch);
    el.mapSearchInput.addEventListener('input', () => {
      el.mapSearchClear.classList.toggle('hidden', !el.mapSearchInput.value);
      if (!el.mapSearchInput.value) hideMapSearchResults();
    });
    el.mapSearchInput.addEventListener('paste', () => {
      setTimeout(() => {
        const v = el.mapSearchInput.value.trim();
        el.mapSearchClear.classList.toggle('hidden', !v);
        // Google マップ URL や座標を手動貼り付けしたらそのまま自動検索
        const parsed = parseLocationInput(v);
        if (v && (parsed.shortUrl || parsed.lat !== null)) {
          handleMapSearch();
        }
      }, 60);
    });
    el.mapSearchClear.addEventListener('click', () => {
      el.mapSearchInput.value = '';
      el.mapSearchClear.classList.add('hidden');
      hideMapSearchResults();
    });

    // Header Add Buttons in List Views
    document.querySelectorAll('[data-add-category]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openRecordModal({ category: btn.getAttribute('data-add-category') });
      });
    });

    // List Filters
    [el.shrineSearch, el.shrineSort, el.shrineRatingFilter].forEach((ctrl) => {
      ctrl.addEventListener('input', () => renderCategoryList('shrine'));
      ctrl.addEventListener('change', () => renderCategoryList('shrine'));
    });
    [el.ramenSearch, el.ramenSort, el.ramenStyleFilter, el.ramenRatingFilter].forEach((ctrl) => {
      if (!ctrl) return;
      ctrl.addEventListener('input', () => renderCategoryList('ramen'));
      ctrl.addEventListener('change', () => renderCategoryList('ramen'));
    });
    [el.starbucksSearch, el.starbucksSort, el.starbucksRatingFilter].forEach((ctrl) => {
      if (!ctrl) return;
      ctrl.addEventListener('input', () => renderCategoryList('starbucks'));
      ctrl.addEventListener('change', () => renderCategoryList('starbucks'));
    });

    // Record Form Modal
    el.categoryRadios.forEach((radio) => {
      radio.addEventListener('change', syncRamenStyleVisibility);
    });
    el.ramenStyleChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        const next = !chip.classList.contains('selected');
        chip.classList.toggle('selected', next);
        chip.setAttribute('aria-pressed', next ? 'true' : 'false');
      });
    });
    el.btnCloseRecordModal.addEventListener('click', () => closeRecordModal(true));
    el.recordModal.addEventListener('click', (e) => {
      if (e.target === el.recordModal) closeRecordModal(true);
    });
    el.recordForm.addEventListener('submit', handleRecordSubmit);
    el.fieldDateUnknown.addEventListener('change', () => {
      applyDateUnknownState(el.fieldDateUnknown.checked);
    });

    el.starButtons.forEach((btn) => {
      btn.addEventListener('click', () => setStarRating(Number(btn.getAttribute('data-star'))));
    });

    el.fieldLat.addEventListener('input', updateLocationBadge);
    el.fieldLng.addEventListener('input', updateLocationBadge);
    el.btnPasteName.addEventListener('click', handlePasteNameFromClipboard);
    el.btnGeocodeName.addEventListener('click', handleFormGeocodeSearch);
    el.btnPickOnMap.addEventListener('click', startLocationPickFromForm);
    el.btnUseCurrentLoc.addEventListener('click', setFormCurrentLocation);
    el.btnOpenGmapsSearch.addEventListener('click', () => {
      const q = el.fieldName.value.trim() || el.fieldAddress.value.trim();
      window.open(buildGoogleMapsSearchUrl(q), '_blank', 'noopener,noreferrer');
    });
    el.btnClipboardImport.addEventListener('click', handleClipboardImport);
    el.btnParseGmapsPaste.addEventListener('click', () => {
      applyGmapsPasteToForm(el.fieldGmapsPaste.value);
    });
    el.btnDeleteInForm.addEventListener('click', () => {
      if (el.fieldId.value) deleteRecord(el.fieldId.value);
    });

    // Detail Modal
    el.btnCloseDetailModal.addEventListener('click', closeDetailModal);
    el.detailModal.addEventListener('click', (e) => {
      if (e.target === el.detailModal) closeDetailModal();
    });

    // Manage View & Google Drive Actions
    el.btnPwaInstall.addEventListener('click', handlePwaInstallClick);
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      updatePwaInstallUi();
    });
    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      showToast('🎉 ホーム画面に「神社ラーメン」アプリを追加しました！');
      updatePwaInstallUi();
    });
    el.btnSaveClientId.addEventListener('click', () => {
      const id = el.inputGoogleClientId.value.trim();
      if (!id) {
        showToast('Google OAuth クライアントID を入力してください');
        el.inputGoogleClientId.focus();
        return;
      }
      saveDriveClientId(id);
      showToast('クライアントIDを保存しました');
    });
    el.btnClearClientId.addEventListener('click', () => {
      saveDriveClientId('');
      el.inputGoogleClientId.value = '';
      showToast('クライアントID設定を端末から消去しました');
    });
    el.toggleShowGmapsKey.addEventListener('change', () => {
      el.inputGmapsApiKey.type = el.toggleShowGmapsKey.checked ? 'text' : 'password';
    });
    el.btnSaveGmapsKey.addEventListener('click', async () => {
      const key = el.inputGmapsApiKey.value.trim();
      if (!key) {
        showToast('Google Maps API キーを入力してください');
        el.inputGmapsApiKey.focus();
        return;
      }
      const prevKey = state.googleMapsApiKey;
      saveAppConfig({ googleMapsApiKey: key });
      if (state.mapProvider === 'google' && prevKey === key) {
        showToast('すでに Google マップで稼働中です');
        return;
      }
      if (!canUseGoogleMapsQuota()) {
        updateGmapsUi();
        showToast('本日の上限（50回・変更不可）に達しているため無料地図を継続します');
        return;
      }
      await initMap();
      if (state.mapProvider === 'google') {
        showToast('Google マップへ切り替えました（1日50回上限で保護中）');
      }
    });
    el.btnClearGmapsKey.addEventListener('click', () => {
      saveAppConfig({ googleMapsApiKey: '' });
      el.inputGmapsApiKey.value = '';
      fallbackToLeaflet('APIキーを消去し、無料地図へ切り替えました');
    });
    el.btnSaveGasUrl.addEventListener('click', () => {
      const url = el.inputGasExpandUrl.value.trim();
      if (!url || !/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/i.test(url)) {
        showToast('https://script.google.com/macros/s/.../exec の形式で入力してください');
        el.inputGasExpandUrl.focus();
        return;
      }
      saveAppConfig({ gasExpandUrl: url });
      showToast('共有URL自動展開（GAS）を設定しました！');
    });
    el.btnClearGasUrl.addEventListener('click', () => {
      saveAppConfig({ gasExpandUrl: '' });
      el.inputGasExpandUrl.value = '';
      showToast('共有URL自動展開の設定を消去しました');
    });
    el.btnCopyGasCode.addEventListener('click', async () => {
      try {
        const res = await fetch('./gas/expand-gmaps-url.gs?v=2.7.0');
        if (!res.ok) throw new Error('fetch failed');
        const code = await res.text();
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(code);
          showToast('📋 GASコードをコピーしました！Apps Scriptに貼り付けてください');
        } else {
          showToast('自動コピー非対応です。GitHubから gas/expand-gmaps-url.gs をコピーしてください');
        }
      } catch {
        showToast('GASコードの読み込みに失敗しました');
      }
    });
    el.btnDriveConnect.addEventListener('click', () => {
      const mode = isDriveConnected() ? 'select_account' : '';
      connectToDrive(mode);
    });
    el.btnDriveReload.addEventListener('click', async () => {
      const ok = await reloadFromDrive(false);
      if (ok) showToast(`Google Drive から最新データ（${state.records.length}件）を読み込みました`);
    });
    el.btnDriveDisconnect.addEventListener('click', () => {
      if (window.confirm('Google Drive の連携を解除して、画面上のデータを消去しますか？')) {
        disconnectDrive();
      }
    });
    el.btnExportJson.addEventListener('click', exportJson);
    el.inputImportJson.addEventListener('change', (e) => importJson(e.target.files[0]));
    el.btnLoadSample.addEventListener('click', loadSampleData);
    el.btnClearAll.addEventListener('click', clearAllData);

    // ページを離れる際も端末ローカルに記録データが残らないことを保証
    window.addEventListener('pagehide', purgeLocalRecordData);
    // バックグラウンドから戻った際に認証が切れていれば自動でサイレント再接続を試行
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !isDriveConnected() && state.googleClientId) {
        autoReconnectDriveOnStart(false);
      }
    });
  }

  // ================= PWA Home Screen Install =================
  function isStandaloneMode() {
    return (
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true
    );
  }

  function updatePwaInstallUi() {
    if (!el.pwaStatusBadge || !el.btnPwaInstall) return;
    if (isStandaloneMode()) {
      el.pwaStatusBadge.className = 'drive-status-badge online';
      el.pwaStatusBadge.textContent = 'アプリ起動中 ✓';
      el.btnPwaInstall.textContent = '✅ ホーム画面からアプリとして起動中';
      el.btnPwaInstall.disabled = true;
      if (el.pwaManualHint) el.pwaManualHint.classList.add('hidden');
      return;
    }

    if (deferredInstallPrompt) {
      el.pwaStatusBadge.className = 'drive-status-badge syncing';
      el.pwaStatusBadge.textContent = 'インストール可能';
      el.btnPwaInstall.textContent = '📲 今すぐホーム画面にインストール';
      el.btnPwaInstall.disabled = false;
    } else {
      el.pwaStatusBadge.className = 'drive-status-badge offline';
      el.pwaStatusBadge.textContent = 'ブラウザ表示';
      el.btnPwaInstall.textContent = '📲 ホーム画面に追加する方法を見る';
      el.btnPwaInstall.disabled = false;
    }
  }

  async function handlePwaInstallClick() {
    if (isStandaloneMode()) {
      showToast('すでにホーム画面アプリとして起動しています');
      return;
    }
    if (deferredInstallPrompt) {
      try {
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice && choice.outcome === 'accepted') {
          showToast('📲 ホーム画面へインストールを開始しました！');
        }
      } catch (_) {}
      deferredInstallPrompt = null;
      updatePwaInstallUi();
      return;
    }

    const ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod/i.test(ua)) {
      showToast('下の共有ボタン（□↑）→「ホーム画面に追加」をタップしてください');
    } else if (/EdgA|Edge/i.test(ua)) {
      showToast('右下の「≡」メニュー →「電話に追加」（または「アプリをインストール」）をタップしてください');
    } else {
      showToast('ブラウザの右上「︙」メニュー →「アプリをインストール」または「ホーム画面に追加」をタップしてください');
    }
  }

  // ================= Service Worker =================
  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'http:' || location.protocol === 'https:')) {
      const hadController = Boolean(navigator.serviceWorker.controller);
      let reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (hadController && !reloading) {
          reloading = true;
          window.location.reload();
        }
      });
      navigator.serviceWorker
        .register('./sw.js')
        .then((reg) => {
          reg.update().catch(() => {});
        })
        .catch(() => {});
    }
  }

  // ================= Incoming Android Web Share Target =================
  async function handleIncomingShareTarget() {
    const params = new URLSearchParams(window.location.search);
    const title = (params.get('share_title') || '').trim();
    const text = (params.get('share_text') || '').trim();
    const url = (params.get('share_url') || '').trim();
    if (!title && !text && !url) return;

    // 共有パラメータを URL から除去して再実行を防止
    try {
      const cleanUrl = window.location.pathname;
      window.history.replaceState({}, document.title, cleanUrl);
    } catch (_) {}

    const combined = [title, text, url].filter(Boolean).join('\n');
    el.mapSearchInput.value = combined;
    el.mapSearchClear.classList.remove('hidden');
    switchView('view-map');
    // 地図初期化完了を少し待ってから展開・表示
    setTimeout(() => {
      handleMapSearch();
    }, 350);
  }

  // ================= Bootstrap =================
  function init() {
    // 携帯端末内に過去の記録データが残っていれば即座に消去
    purgeLocalRecordData();
    state.records = [];
    const cfg = loadAppConfig();
    state.googleClientId = cfg.googleClientId;
    state.googleMapsApiKey = cfg.googleMapsApiKey;
    state.gasExpandUrl = cfg.gasExpandUrl;
    if (el.inputGoogleClientId) {
      el.inputGoogleClientId.value = state.googleClientId;
    }
    if (el.inputGmapsApiKey) {
      el.inputGmapsApiKey.value = state.googleMapsApiKey;
    }
    if (el.inputGasExpandUrl) {
      el.inputGasExpandUrl.value = state.gasExpandUrl;
    }

    bindEvents();
    updateGasUi();
    updatePwaInstallUi();
    initMap();
    renderAll();
    registerServiceWorker();
    autoReconnectDriveOnStart(true);
    handleIncomingShareTarget();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
