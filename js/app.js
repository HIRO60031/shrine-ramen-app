(() => {
  'use strict';

  const LEGACY_STORAGE_KEY = 'shrine_ramen_log_v1';
  const DRIVE_CONFIG_KEY = 'shrine_ramen_drive_config_v1';
  const DEFAULT_CENTER = [35.681236, 139.767125]; // 東京駅
  const DEFAULT_ZOOM = 12;

  const MAP_LAYERS = [
    {
      id: 'osm',
      label: '標準',
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      options: {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors'
      }
    },
    {
      id: 'gsi-std',
      label: '地理院',
      url: 'https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png',
      options: {
        maxZoom: 18,
        attribution: '&copy; 国土地理院'
      }
    },
    {
      id: 'gsi-photo',
      label: '写真',
      url: 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg',
      options: {
        maxZoom: 18,
        attribution: '&copy; 国土地理院'
      }
    }
  ];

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
      memo: '昭和レトロな街並みでミニラーメンを食べ比べ。味噌と豚骨の2杯を堪能。',
      lat: 35.509794,
      lng: 139.61466,
      address: '神奈川県横浜市港北区新横浜2-14-21'
    }
  ];

  const state = {
    records: [], // メモリ上のみで保持（携帯端末には一切保存しない）
    activeView: 'view-map',
    mapFilter: 'all', // 'all' | 'shrine' | 'ramen'
    selectedRecordId: null,
    currentLayerIdx: 0,
    isPickingLocation: false,
    pendingFormDraft: null,
    mapReady: false,
    driveBusy: false,
    lastSyncAt: null,
    googleClientId: ''
  };

  let map = null;
  let activeTileLayer = null;
  let markerMap = new Map();
  let tempMarker = null;
  let userLocationMarker = null;
  let toastTimer = null;

  // ================= DOM References =================
  const el = {
    views: document.querySelectorAll('.view'),
    navItems: document.querySelectorAll('.nav-item'),
    navBadgeShrine: document.getElementById('nav-badge-shrine'),
    navBadgeRamen: document.getElementById('nav-badge-ramen'),

    // Map UI
    mapTopOverlay: document.getElementById('map-top-overlay'),
    mapPickBanner: document.getElementById('map-pick-banner'),
    btnCancelPick: document.getElementById('btn-cancel-pick'),
    mapSearchForm: document.getElementById('map-search-form'),
    mapSearchInput: document.getElementById('map-search-input'),
    mapSearchClear: document.getElementById('map-search-clear'),
    mapSearchResults: document.getElementById('map-search-results'),
    filterChips: document.querySelectorAll('.filter-chip'),
    mapCountAll: document.getElementById('map-count-all'),
    mapCountShrine: document.getElementById('map-count-shrine'),
    mapCountRamen: document.getElementById('map-count-ramen'),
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
    ramenRatingFilter: document.getElementById('ramen-rating-filter'),
    ramenListContainer: document.getElementById('ramen-list-container'),

    // Manage UI & Google Drive UI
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
    statShrineCount: document.getElementById('stat-shrine-count'),
    statShrineAvg: document.getElementById('stat-shrine-avg'),
    statRamenCount: document.getElementById('stat-ramen-count'),
    statRamenAvg: document.getElementById('stat-ramen-avg'),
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
    fieldId: document.getElementById('field-id'),
    fieldName: document.getElementById('field-name'),
    fieldDate: document.getElementById('field-date'),
    fieldRating: document.getElementById('field-rating'),
    starPicker: document.getElementById('star-picker'),
    starButtons: document.querySelectorAll('.star-btn'),
    starScoreText: document.getElementById('star-score-text'),
    fieldAddress: document.getElementById('field-address'),
    fieldLat: document.getElementById('field-lat'),
    fieldLng: document.getElementById('field-lng'),
    fieldMemo: document.getElementById('field-memo'),
    locationStatusBadge: document.getElementById('location-status-badge'),
    btnGeocodeName: document.getElementById('btn-geocode-name'),
    formGeocodeResults: document.getElementById('form-geocode-results'),
    btnPickOnMap: document.getElementById('btn-pick-on-map'),
    btnUseCurrentLoc: document.getElementById('btn-use-current-loc'),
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
    if (!isoDate) return '日付未設定';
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
    return { emoji: '⛩️', label: '神社', cls: 'shrine' };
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

  function loadDriveClientId() {
    try {
      const raw = localStorage.getItem(DRIVE_CONFIG_KEY);
      if (!raw) return '';
      const parsed = JSON.parse(raw);
      return typeof parsed?.googleClientId === 'string' ? parsed.googleClientId.trim() : '';
    } catch (_) {
      return '';
    }
  }

  function saveDriveClientId(clientId) {
    const trimmed = (clientId || '').trim();
    state.googleClientId = trimmed;
    try {
      if (trimmed) {
        localStorage.setItem(DRIVE_CONFIG_KEY, JSON.stringify({ googleClientId: trimmed }));
      } else {
        localStorage.removeItem(DRIVE_CONFIG_KEY);
      }
    } catch (_) {
      // ignore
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
      const saved = await window.ShrineRamenDrive.saveRecords(nextRecords);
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
      (r.category === 'shrine' || r.category === 'ramen') &&
      typeof r.name === 'string' &&
      Number.isFinite(Number(r.lat)) &&
      Number.isFinite(Number(r.lng))
    );
  }

  // ================= Geocoding (Nominatim) =================
  async function searchPlace(query) {
    const q = query.trim();
    if (!q) return [];
    const url =
      'https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&accept-language=ja&countrycodes=jp&limit=6&q=' +
      encodeURIComponent(q);
    const res = await fetch(url, {
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) throw new Error('検索に失敗しました');
    return await res.json();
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
  function initMap() {
    if (typeof window.L === 'undefined') {
      document.getElementById('map').innerHTML =
        '<div style="padding:120px 24px;text-align:center;color:#666;">地図ライブラリの読み込みに失敗しました。インターネット接続を確認して再読み込みしてください。（リスト機能はオフラインでも利用できます）</div>';
      return;
    }

    map = L.map('map', {
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      zoomControl: false
    });

    L.control.zoom({ position: 'bottomleft' }).addTo(map);
    applyMapLayer(0);

    map.on('click', handleMapClick);
    state.mapReady = true;

    renderMapMarkers();
    if (state.records.length > 0) {
      fitAllMarkers(false);
    }
  }

  function applyMapLayer(idx) {
    if (!map) return;
    const layerDef = MAP_LAYERS[idx % MAP_LAYERS.length];
    state.currentLayerIdx = idx % MAP_LAYERS.length;

    if (activeTileLayer) {
      map.removeLayer(activeTileLayer);
    }
    activeTileLayer = L.tileLayer(layerDef.url, layerDef.options).addTo(map);
    el.mapLayerLabel.textContent = layerDef.label;
  }

  function createPinIcon(record, isSelected) {
    const meta = categoryMeta(record.category);
    const html = `
      <div class="map-pin pin-${meta.cls} ${isSelected ? 'pin-selected' : ''}">
        <span class="map-pin-emoji">${meta.emoji}</span>
        <span class="pin-rating-tag">★${record.rating}</span>
      </div>
    `;
    return L.divIcon({
      className: 'custom-pin-wrapper',
      html,
      iconSize: [38, 38],
      iconAnchor: [19, 38],
      popupAnchor: [0, -36]
    });
  }

  function getFilteredMapRecords() {
    if (state.mapFilter === 'all') return state.records;
    return state.records.filter((r) => r.category === state.mapFilter);
  }

  function renderMapMarkers() {
    if (!state.mapReady || !map) return;

    markerMap.forEach((m) => map.removeLayer(m));
    markerMap.clear();

    const visible = getFilteredMapRecords();
    visible.forEach((rec) => {
      const isSelected = rec.id === state.selectedRecordId;
      const marker = L.marker([Number(rec.lat), Number(rec.lng)], {
        icon: createPinIcon(rec, isSelected),
        zIndexOffset: isSelected ? 1000 : 0
      }).addTo(map);

      marker.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        if (state.isPickingLocation) {
          completeLocationPick(rec.lat, rec.lng, rec.address);
          return;
        }
        selectMapRecord(rec.id, false);
      });

      markerMap.set(rec.id, marker);
    });

    if (state.selectedRecordId && !visible.some((r) => r.id === state.selectedRecordId)) {
      closeMapPreview();
    }
  }

  function fitAllMarkers(animate = true) {
    if (!state.mapReady || !map) return;
    const visible = getFilteredMapRecords();
    if (visible.length === 0) {
      map.setView(DEFAULT_CENTER, DEFAULT_ZOOM, { animate });
      showToast('表示できるスポットがまだありません');
      return;
    }
    if (visible.length === 1) {
      map.setView([visible[0].lat, visible[0].lng], 15, { animate });
      return;
    }
    const bounds = L.latLngBounds(visible.map((r) => [Number(r.lat), Number(r.lng)]));
    map.fitBounds(bounds, {
      paddingTopLeft: [36, 130],
      paddingBottomRight: [36, 90],
      maxZoom: 16,
      animate
    });
  }

  async function handleMapClick(e) {
    hideMapSearchResults();
    const { lat, lng } = e.latlng;

    if (state.isPickingLocation) {
      completeLocationPick(lat, lng);
      return;
    }

    closeMapPreview();
    showTempPinPopup(lat, lng, '');
  }

  async function showTempPinPopup(lat, lng, presetName = '', presetAddress = '') {
    if (!state.mapReady || !map) return;
    clearTempMarker();

    tempMarker = L.marker([lat, lng]).addTo(map);
    const latFixed = Number(lat).toFixed(6);
    const lngFixed = Number(lng).toFixed(6);

    const renderPopupHtml = (addrText) => `
      <div class="tap-popup">
        <div class="tap-popup-title">${presetName ? escapeHtml(presetName) : '📍 この場所を記録しますか？'}</div>
        <div class="tap-popup-addr">${escapeHtml(addrText || `${latFixed}, ${lngFixed}`)}</div>
        <div class="tap-popup-btns">
          <button type="button" class="tap-popup-btn shrine" data-temp-add="shrine">⛩️ 神社として記録</button>
          <button type="button" class="tap-popup-btn ramen" data-temp-add="ramen">🍜 ラーメンとして記録</button>
        </div>
      </div>
    `;

    let resolvedAddress = presetAddress;
    tempMarker.bindPopup(renderPopupHtml(resolvedAddress || '住所を取得中...')).openPopup();

    const bindButtons = () => {
      const popupEl = tempMarker?.getPopup()?.getElement();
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

    bindButtons();

    if (!resolvedAddress) {
      const addr = await reverseGeocode(lat, lng);
      if (tempMarker) {
        resolvedAddress = addr;
        tempMarker.setPopupContent(renderPopupHtml(resolvedAddress || `${latFixed}, ${lngFixed}`));
        bindButtons();
      }
    }
  }

  function clearTempMarker() {
    if (tempMarker && map) {
      map.removeLayer(tempMarker);
      tempMarker = null;
    }
  }

  function selectMapRecord(id, panToMarker = true) {
    const rec = state.records.find((r) => r.id === id);
    if (!rec) return;

    clearTempMarker();
    state.selectedRecordId = id;
    renderMapMarkers();

    if (panToMarker && state.mapReady && map) {
      map.setView([Number(rec.lat), Number(rec.lng)], Math.max(map.getZoom(), 15), {
        animate: true
      });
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
    if (state.mapReady) {
      markerMap.forEach((marker, recId) => {
        const rec = state.records.find((r) => r.id === recId);
        if (rec) {
          marker.setIcon(createPinIcon(rec, false));
          marker.setZIndexOffset(0);
        }
      });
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
      if (map) map.invalidateSize();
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

    if (map) {
      setTimeout(() => map.invalidateSize(), 60);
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

    if (viewId === 'view-map' && map) {
      setTimeout(() => map.invalidateSize(), 60);
    }
    if (viewId === 'view-manage') {
      renderManageView();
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
  function filterAndSortRecords(category, query, sortBy, minRating) {
    const q = query.trim().toLowerCase();
    const minR = Number(minRating) || 0;

    const list = state.records.filter((r) => {
      if (r.category !== category) return false;
      if (minR > 0 && Number(r.rating) < minR) return false;
      if (q) {
        const haystack = `${r.name} ${r.address || ''} ${r.memo || ''}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      switch (sortBy) {
        case 'date-asc':
          return (a.visitDate || '').localeCompare(b.visitDate || '');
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
    const container = isShrine ? el.shrineListContainer : el.ramenListContainer;
    const summaryEl = isShrine ? el.shrineSummary : el.ramenSummary;
    const searchVal = isShrine ? el.shrineSearch.value : el.ramenSearch.value;
    const sortVal = isShrine ? el.shrineSort.value : el.ramenSort.value;
    const ratingVal = isShrine ? el.shrineRatingFilter.value : el.ramenRatingFilter.value;

    const allInCategory = state.records.filter((r) => r.category === category);
    const avg =
      allInCategory.length > 0
        ? (allInCategory.reduce((s, r) => s + Number(r.rating), 0) / allInCategory.length).toFixed(1)
        : '-';
    summaryEl.textContent = isShrine
      ? `${allInCategory.length}件の参拝記録 ・ 平均 ★${avg}`
      : `${allInCategory.length}件の実食記録 ・ 平均 ★${avg}`;

    const items = filterAndSortRecords(category, searchVal, sortVal, ratingVal);

    if (items.length === 0) {
      const hasAny = allInCategory.length > 0;
      const connected = isDriveConnected();
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-emoji">${!connected && !hasAny ? '☁️' : isShrine ? '⛩️' : '🍜'}</div>
          <h3>${
            !connected && !hasAny
              ? 'Google Drive に接続してください'
              : hasAny
                ? '条件に一致する記録がありません'
                : isShrine
                  ? 'まだ神社の記録がありません'
                  : 'まだラーメンの記録がありません'
          }</h3>
          <p>${
            !connected && !hasAny
              ? '記録は携帯端末に保存せず、すべて Google Drive で保管します。接続すると保存済みのリストが表示されます。'
              : hasAny
                ? '検索ワードや☆の絞り込み条件を変更してみてください。'
                : isShrine
                  ? '参拝した神社を地図と一緒に記録して、自分だけの御朱印・参拝リストを作りましょう。'
                  : '食べに行ったラーメン屋を☆評価やメモと一緒に記録して、推し麺リストを作りましょう。'
          }</p>
          ${
            !connected && !hasAny
              ? '<button type="button" class="btn-primary btn-drive-connect" data-empty-connect="true">☁️ Google Drive に接続する</button>'
              : hasAny
                ? ''
                : `<button type="button" class="btn-primary ${isShrine ? 'shrine' : 'ramen'}" data-empty-add="${category}">＋ 最初の${isShrine ? '神社' : 'ラーメン'}を記録</button>`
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
    const fiveStarCount = state.records.filter((r) => Number(r.rating) === 5).length;

    const shrineAvg =
      shrines.length > 0
        ? (shrines.reduce((s, r) => s + Number(r.rating), 0) / shrines.length).toFixed(1)
        : '-';
    const ramenAvg =
      ramens.length > 0
        ? (ramens.reduce((s, r) => s + Number(r.rating), 0) / ramens.length).toFixed(1)
        : '-';

    el.statShrineCount.textContent = String(shrines.length);
    el.statShrineAvg.textContent = `平均 ★ ${shrineAvg}`;
    el.statRamenCount.textContent = String(ramens.length);
    el.statRamenAvg.textContent = `平均 ★ ${ramenAvg}`;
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
    const total = state.records.length;

    el.mapCountAll.textContent = String(total);
    el.mapCountShrine.textContent = String(shrineCount);
    el.mapCountRamen.textContent = String(ramenCount);
    el.navBadgeShrine.textContent = String(shrineCount);
    el.navBadgeRamen.textContent = String(ramenCount);
  }

  function renderAll() {
    updateCounters();
    renderMapMarkers();
    renderCategoryList('shrine');
    renderCategoryList('ramen');
    renderManageView();
    updateDriveUi();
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

  function readFormDraft() {
    const checkedCat = el.recordForm.querySelector('input[name="category"]:checked');
    return {
      id: el.fieldId.value || '',
      category: checkedCat ? checkedCat.value : 'shrine',
      name: el.fieldName.value,
      visitDate: el.fieldDate.value,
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
        : state.activeView === 'view-shrine'
          ? 'shrine'
          : state.mapFilter === 'ramen'
            ? 'ramen'
            : 'shrine');

    el.recordModalTitle.textContent = isEdit ? '記録を編集' : '新しい記録を追加';
    el.fieldId.value = isEdit && initial.id ? initial.id : '';

    const radio = el.recordForm.querySelector(`input[name="category"][value="${defaultCat}"]`);
    if (radio) radio.checked = true;

    el.fieldName.value = initial.name || '';
    el.fieldDate.value = initial.visitDate || todayString();
    setStarRating(initial.rating || 5);
    el.fieldAddress.value = initial.address || '';
    el.fieldLat.value = initial.lat !== undefined && initial.lat !== '' ? initial.lat : '';
    el.fieldLng.value = initial.lng !== undefined && initial.lng !== '' ? initial.lng : '';
    el.fieldMemo.value = initial.memo || '';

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

    if (draft.id) {
      const idx = nextRecords.findIndex((r) => r.id === draft.id);
      if (idx !== -1) {
        nextRecords[idx] = {
          ...nextRecords[idx],
          category: draft.category,
          name,
          visitDate: draft.visitDate || todayString(),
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
        name,
        visitDate: draft.visitDate || todayString(),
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

  async function handleMapSearch(e) {
    e.preventDefault();
    const q = el.mapSearchInput.value.trim();
    if (!q) return;

    el.mapSearchResults.innerHTML = '<div class="search-result-item"><span class="search-result-sub">検索中...</span></div>';
    el.mapSearchResults.classList.remove('hidden');

    try {
      const results = await searchPlace(q);
      if (results.length === 0) {
        el.mapSearchResults.innerHTML =
          '<div class="search-result-item"><span class="search-result-sub">該当する場所が見つかりませんでした。地名や駅名も合わせて試してください。</span></div>';
        return;
      }

      el.mapSearchResults.innerHTML = results
        .map(
          (item, i) => `
          <button type="button" class="search-result-item" data-search-idx="${i}">
            <span class="search-result-title">${escapeHtml(item.name || item.display_name.split(',')[0])}</span>
            <span class="search-result-sub">${escapeHtml(item.display_name)}</span>
          </button>
        `
        )
        .join('');

      el.mapSearchResults.querySelectorAll('[data-search-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = results[Number(btn.getAttribute('data-search-idx'))];
          const lat = parseFloat(item.lat);
          const lng = parseFloat(item.lon);
          const title = item.name || item.display_name.split(',')[0];
          hideMapSearchResults();
          if (state.mapReady && map) {
            map.setView([lat, lng], 16, { animate: true });
            showTempPinPopup(lat, lng, title, item.display_name);
          }
        });
      });
    } catch {
      el.mapSearchResults.innerHTML =
        '<div class="search-result-item"><span class="search-result-sub">検索に失敗しました。通信環境をご確認ください。</span></div>';
    }
  }

  async function handleFormGeocodeSearch() {
    const query = (el.fieldName.value.trim() || el.fieldAddress.value.trim());
    if (!query) {
      showToast('先に神社名・店名または住所を入力してください');
      el.fieldName.focus();
      return;
    }

    el.formGeocodeResults.innerHTML = '<div class="search-result-item"><span class="search-result-sub">場所を検索中...</span></div>';
    el.formGeocodeResults.classList.remove('hidden');

    try {
      const results = await searchPlace(query);
      if (results.length === 0) {
        el.formGeocodeResults.innerHTML =
          '<div class="search-result-item"><span class="search-result-sub">見つかりませんでした。「地図でタップ指定」もご利用いただけます。</span></div>';
        return;
      }

      el.formGeocodeResults.innerHTML = results
        .map(
          (item, i) => `
          <button type="button" class="search-result-item" data-form-geo-idx="${i}">
            <span class="search-result-title">${escapeHtml(item.name || item.display_name.split(',')[0])}</span>
            <span class="search-result-sub">${escapeHtml(item.display_name)}</span>
          </button>
        `
        )
        .join('');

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
      el.formGeocodeResults.innerHTML =
        '<div class="search-result-item"><span class="search-result-sub">検索に失敗しました。通信環境をご確認ください。</span></div>';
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
        if (state.mapReady && map) {
          if (userLocationMarker) map.removeLayer(userLocationMarker);
          userLocationMarker = L.circleMarker([latitude, longitude], {
            radius: 9,
            color: '#ffffff',
            weight: 3,
            fillColor: '#2563eb',
            fillOpacity: 0.95
          })
            .addTo(map)
            .bindPopup('現在地');
          map.setView([latitude, longitude], 15, { animate: true });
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
            visitDate: rec.visitDate || todayString()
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
      if (map) map.invalidateSize();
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
      applyMapLayer(state.currentLayerIdx + 1);
      showToast(`地図を「${MAP_LAYERS[state.currentLayerIdx].label}」に切り替えました`);
    });
    el.btnMapFit.addEventListener('click', () => fitAllMarkers(true));
    el.btnMapLocate.addEventListener('click', locateOnMap);
    el.btnFabAdd.addEventListener('click', () => openRecordModal());
    el.btnClosePreview.addEventListener('click', closeMapPreview);
    el.btnCancelPick.addEventListener('click', cancelLocationPick);

    // Map Search
    el.mapSearchForm.addEventListener('submit', handleMapSearch);
    el.mapSearchInput.addEventListener('input', () => {
      el.mapSearchClear.classList.toggle('hidden', !el.mapSearchInput.value);
      if (!el.mapSearchInput.value) hideMapSearchResults();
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
    [el.ramenSearch, el.ramenSort, el.ramenRatingFilter].forEach((ctrl) => {
      ctrl.addEventListener('input', () => renderCategoryList('ramen'));
      ctrl.addEventListener('change', () => renderCategoryList('ramen'));
    });

    // Record Form Modal
    el.btnCloseRecordModal.addEventListener('click', () => closeRecordModal(true));
    el.recordModal.addEventListener('click', (e) => {
      if (e.target === el.recordModal) closeRecordModal(true);
    });
    el.recordForm.addEventListener('submit', handleRecordSubmit);

    el.starButtons.forEach((btn) => {
      btn.addEventListener('click', () => setStarRating(Number(btn.getAttribute('data-star'))));
    });

    el.fieldLat.addEventListener('input', updateLocationBadge);
    el.fieldLng.addEventListener('input', updateLocationBadge);
    el.btnGeocodeName.addEventListener('click', handleFormGeocodeSearch);
    el.btnPickOnMap.addEventListener('click', startLocationPickFromForm);
    el.btnUseCurrentLoc.addEventListener('click', setFormCurrentLocation);
    el.btnDeleteInForm.addEventListener('click', () => {
      if (el.fieldId.value) deleteRecord(el.fieldId.value);
    });

    // Detail Modal
    el.btnCloseDetailModal.addEventListener('click', closeDetailModal);
    el.detailModal.addEventListener('click', (e) => {
      if (e.target === el.detailModal) closeDetailModal();
    });

    // Manage View & Google Drive Actions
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
  }

  // ================= Service Worker =================
  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'http:' || location.protocol === 'https:')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  // ================= Bootstrap =================
  function init() {
    // 携帯端末内に過去の記録データが残っていれば即座に消去
    purgeLocalRecordData();
    state.records = [];
    state.googleClientId = loadDriveClientId();
    if (el.inputGoogleClientId) {
      el.inputGoogleClientId.value = state.googleClientId;
    }

    bindEvents();
    initMap();
    renderAll();
    registerServiceWorker();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
