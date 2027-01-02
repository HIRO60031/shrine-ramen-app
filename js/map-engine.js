/**
 * 地図エンジン抽象化モジュール（Google Maps JavaScript API / Leaflet 自動切替）
 *
 * 安全設計:
 * - Google API は Maps JavaScript API（Dynamic Maps: 無料枠 10,000 回/月）のみを使用。
 * - Places API / Geocoding API は一切呼び出さない。
 * - 1 日 50 回（変更不可）・月間 1,550 回の固定上限を超えた場合、または API キー未設定・エラー時は
 *   Google Maps スクリプトを読み込まず無料地図（Leaflet）へ自動フォールバックする。
 */
window.ShrineRamenMap = (function () {
  'use strict';

  const DEFAULT_CENTER = [35.681236, 139.767125]; // 東京駅
  const DEFAULT_ZOOM = 12;

  const LEAFLET_LAYERS = [
    {
      id: 'osm',
      label: '標準',
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      options: { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }
    },
    {
      id: 'gsi-std',
      label: '地理院',
      url: 'https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png',
      options: { maxZoom: 18, attribution: '&copy; 国土地理院' }
    },
    {
      id: 'gsi-photo',
      label: '写真',
      url: 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg',
      options: { maxZoom: 18, attribution: '&copy; 国土地理院' }
    }
  ];

  const GOOGLE_LAYERS = [
    { id: 'roadmap', label: '標準' },
    { id: 'hybrid', label: '写真' },
    { id: 'terrain', label: '地形' }
  ];

  let provider = 'none'; // 'google' | 'leaflet' | 'none'
  let containerId = 'map';
  let currentLayerIdx = 0;

  // Callbacks from app.js
  let callbacks = {
    onMapClick: () => {},
    onMarkerClick: () => {},
    onAuthFailure: () => {}
  };

  // Leaflet state
  let lMap = null;
  let lTileLayer = null;
  let lMarkers = new Map();
  let lTempMarker = null;
  let lUserMarker = null;

  // Google Maps state
  let gMap = null;
  let gMarkers = new Map();
  let gTempMarker = null;
  let gInfoWindow = null;
  let gUserMarker = null;
  let loadedGoogleKey = '';
  let googleLoadPromise = null;

  function escapeXml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function buildGooglePinIcon(record, isSelected) {
    const isRamen = record.category === 'ramen';
    const isStarbucks = record.category === 'starbucks';
    const fill = isRamen ? '#D97706' : isStarbucks ? '#00704A' : '#C83228';
    const stroke = isSelected ? '#1F2421' : '#FFFFFF';
    const strokeWidth = isSelected ? 3.5 : 2.5;
    const scale = isSelected ? 1.18 : 1;
    const w = Math.round(44 * scale);
    const h = Math.round(52 * scale);
    const glyph = isRamen ? '🍜' : isStarbucks ? '☕' : '⛩️';
    const rating = escapeXml(Math.max(1, Math.min(5, Number(record.rating) || 1)));

    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 44 52">
        <defs>
          <filter id="s" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="#000" flood-opacity="0.28"/>
          </filter>
        </defs>
        <path d="M22 4C11.5 4 4 11.4 4 21.4C4 33.4 22 49 22 49C22 49 40 33.4 40 21.4C40 11.4 32.5 4 22 4Z"
              fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" filter="url(#s)"/>
        <text x="22" y="27" text-anchor="middle" font-size="18">${glyph}</text>
        <rect x="21" y="1" width="22" height="14" rx="7" fill="#1F2421" stroke="#FFFFFF" stroke-width="1.2"/>
        <text x="32" y="11" text-anchor="middle" font-size="9" font-weight="700" fill="#FBBF24" font-family="sans-serif">★${rating}</text>
      </svg>
    `.trim();

    return {
      url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg),
      scaledSize: new window.google.maps.Size(w, h),
      anchor: new window.google.maps.Point(Math.round(w / 2), h - 2)
    };
  }

  function createLeafletPinIcon(record, isSelected) {
    const isRamen = record.category === 'ramen';
    const isStarbucks = record.category === 'starbucks';
    const cls = isRamen ? 'ramen' : isStarbucks ? 'starbucks' : 'shrine';
    const emoji = isRamen ? '🍜' : isStarbucks ? '☕' : '⛩️';
    const html = `
      <div class="map-pin pin-${cls} ${isSelected ? 'pin-selected' : ''}">
        <span class="map-pin-emoji">${emoji}</span>
        <span class="pin-rating-tag">★${Number(record.rating) || 1}</span>
      </div>
    `;
    return window.L.divIcon({
      className: 'custom-pin-wrapper',
      html,
      iconSize: [38, 38],
      iconAnchor: [19, 38],
      popupAnchor: [0, -36]
    });
  }

  function destroyCurrentMap() {
    clearTempMarker();
    if (lMap) {
      try {
        lMarkers.forEach((m) => lMap.removeLayer(m));
        lMarkers.clear();
        if (lUserMarker) lMap.removeLayer(lUserMarker);
        lMap.remove();
      } catch (_) {}
      lMap = null;
      lTileLayer = null;
      lUserMarker = null;
    }
    if (gMap) {
      try {
        gMarkers.forEach((m) => m.setMap(null));
        gMarkers.clear();
        if (gUserMarker) gUserMarker.setMap(null);
        if (gInfoWindow) gInfoWindow.close();
      } catch (_) {}
      gMap = null;
      gInfoWindow = null;
      gUserMarker = null;
    }
    const container = document.getElementById(containerId);
    if (container) {
      container.innerHTML = '';
    }
    provider = 'none';
  }

  function loadGoogleMapsScript(apiKey) {
    const trimmed = (apiKey || '').trim();
    if (!trimmed) {
      return Promise.reject(new Error('Google Maps API キーが未設定です'));
    }

    if (window.google && window.google.maps && loadedGoogleKey === trimmed) {
      return Promise.resolve();
    }

    // すでに別のキーで読み込み済みの場合、同じページ内での二重読み込みを避ける
    if (window.google && window.google.maps && loadedGoogleKey && loadedGoogleKey !== trimmed) {
      return Promise.reject(new Error('APIキーの変更を反映するため、ページを再読み込みしてください'));
    }

    if (googleLoadPromise && loadedGoogleKey === trimmed) {
      return googleLoadPromise;
    }

    loadedGoogleKey = trimmed;
    googleLoadPromise = new Promise((resolve, reject) => {
      const callbackName = '__shrineRamenGmapsInit_' + Date.now();
      let settled = false;

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        delete window[callbackName];
        googleLoadPromise = null;
        reject(new Error('Google マップの読み込みがタイムアウトしました'));
      }, 12000);

      window.gm_authFailure = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          googleLoadPromise = null;
          reject(new Error('Google Maps API キーの認証に失敗しました（キーやリファラー制限を確認してください）'));
        }
        callbacks.onAuthFailure();
      };

      window[callbackName] = async () => {
        if (settled) return;
        try {
          if (window.google && window.google.maps && typeof window.google.maps.importLibrary === 'function') {
            await window.google.maps.importLibrary('maps');
          }
          settled = true;
          clearTimeout(timer);
          delete window[callbackName];
          resolve();
        } catch (err) {
          settled = true;
          clearTimeout(timer);
          delete window[callbackName];
          googleLoadPromise = null;
          reject(err);
        }
      };

      const script = document.createElement('script');
      script.async = true;
      script.defer = true;
      script.src =
        'https://maps.googleapis.com/maps/api/js?key=' +
        encodeURIComponent(trimmed) +
        '&language=ja&region=JP&loading=async&callback=' +
        callbackName;
      script.onerror = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        delete window[callbackName];
        googleLoadPromise = null;
        reject(new Error('Google マップライブラリの読み込みに失敗しました'));
      };
      document.head.appendChild(script);
    });

    return googleLoadPromise;
  }

  function initLeaflet(options = {}) {
    destroyCurrentMap();
    const container = document.getElementById(containerId);
    if (!container) return { ok: false, provider: 'none' };

    if (typeof window.L === 'undefined') {
      container.innerHTML =
        '<div style="padding:120px 24px;text-align:center;color:#666;">地図ライブラリの読み込みに失敗しました。インターネット接続を確認して再読み込みしてください。（リスト機能は利用できます）</div>';
      return { ok: false, provider: 'none' };
    }

    const center = options.center || DEFAULT_CENTER;
    const zoom = options.zoom || DEFAULT_ZOOM;

    lMap = window.L.map(containerId, {
      center,
      zoom,
      zoomControl: false
    });
    window.L.control.zoom({ position: 'bottomleft' }).addTo(lMap);

    provider = 'leaflet';
    currentLayerIdx = 0;
    applyLayer(0);

    lMap.on('click', (e) => {
      callbacks.onMapClick(e.latlng.lat, e.latlng.lng);
    });

    return { ok: true, provider: 'leaflet', layerLabel: getCurrentLayerLabel() };
  }

  async function initGoogle(apiKey, options = {}) {
    await loadGoogleMapsScript(apiKey);
    destroyCurrentMap();

    const container = document.getElementById(containerId);
    if (!container || !window.google || !window.google.maps) {
      throw new Error('Google マップを初期化できませんでした');
    }

    const center = options.center || DEFAULT_CENTER;
    const zoom = options.zoom || DEFAULT_ZOOM;

    gMap = new window.google.maps.Map(container, {
      center: { lat: Number(center[0]), lng: Number(center[1]) },
      zoom,
      mapTypeId: GOOGLE_LAYERS[0].id,
      disableDefaultUI: true,
      zoomControl: true,
      zoomControlOptions: {
        position: window.google.maps.ControlPosition.LEFT_BOTTOM
      },
      gestureHandling: 'greedy',
      clickableIcons: false
    });

    gInfoWindow = new window.google.maps.InfoWindow();
    provider = 'google';
    currentLayerIdx = 0;

    gMap.addListener('click', (e) => {
      if (!e || !e.latLng) return;
      callbacks.onMapClick(e.latLng.lat(), e.latLng.lng());
    });

    return { ok: true, provider: 'google', layerLabel: getCurrentLayerLabel() };
  }

  function setCallbacks(cbs) {
    callbacks = Object.assign({}, callbacks, cbs || {});
  }

  function setContainerId(id) {
    containerId = id || 'map';
  }

  function getProvider() {
    return provider;
  }

  function isReady() {
    return (provider === 'google' && Boolean(gMap)) || (provider === 'leaflet' && Boolean(lMap));
  }

  function getCurrentLayerLabel() {
    if (provider === 'google') {
      return GOOGLE_LAYERS[currentLayerIdx % GOOGLE_LAYERS.length].label;
    }
    return LEAFLET_LAYERS[currentLayerIdx % LEAFLET_LAYERS.length].label;
  }

  function applyLayer(idx) {
    if (provider === 'google' && gMap) {
      const def = GOOGLE_LAYERS[idx % GOOGLE_LAYERS.length];
      currentLayerIdx = idx % GOOGLE_LAYERS.length;
      gMap.setMapTypeId(def.id);
      return def.label;
    }
    if (provider === 'leaflet' && lMap) {
      const def = LEAFLET_LAYERS[idx % LEAFLET_LAYERS.length];
      currentLayerIdx = idx % LEAFLET_LAYERS.length;
      if (lTileLayer) lMap.removeLayer(lTileLayer);
      lTileLayer = window.L.tileLayer(def.url, def.options).addTo(lMap);
      return def.label;
    }
    return '標準';
  }

  function cycleLayer() {
    return applyLayer(currentLayerIdx + 1);
  }

  function renderMarkers(records, selectedRecordId) {
    if (!isReady()) return;

    if (provider === 'google' && gMap) {
      gMarkers.forEach((m) => m.setMap(null));
      gMarkers.clear();

      records.forEach((rec) => {
        const isSelected = rec.id === selectedRecordId;
        const marker = new window.google.maps.Marker({
          position: { lat: Number(rec.lat), lng: Number(rec.lng) },
          map: gMap,
          title: rec.name,
          icon: buildGooglePinIcon(rec, isSelected),
          zIndex: isSelected ? 1000 : 10
        });
        marker.addListener('click', () => {
          callbacks.onMarkerClick(rec);
        });
        gMarkers.set(rec.id, marker);
      });
      return;
    }

    if (provider === 'leaflet' && lMap) {
      lMarkers.forEach((m) => lMap.removeLayer(m));
      lMarkers.clear();

      records.forEach((rec) => {
        const isSelected = rec.id === selectedRecordId;
        const marker = window.L.marker([Number(rec.lat), Number(rec.lng)], {
          icon: createLeafletPinIcon(rec, isSelected),
          zIndexOffset: isSelected ? 1000 : 0
        }).addTo(lMap);

        marker.on('click', (ev) => {
          window.L.DomEvent.stopPropagation(ev);
          callbacks.onMarkerClick(rec);
        });
        lMarkers.set(rec.id, marker);
      });
    }
  }

  function clearSelectionHighlight(records) {
    if (!isReady()) return;
    renderMarkers(records, null);
  }

  function setView(lat, lng, zoom = 15, animate = true) {
    if (!isReady()) return;
    if (provider === 'google' && gMap) {
      const target = { lat: Number(lat), lng: Number(lng) };
      if (animate) {
        gMap.panTo(target);
      } else {
        gMap.setCenter(target);
      }
      if (typeof zoom === 'number') {
        gMap.setZoom(zoom);
      }
      return;
    }
    if (provider === 'leaflet' && lMap) {
      lMap.setView([Number(lat), Number(lng)], zoom, { animate });
    }
  }

  function getZoom() {
    if (provider === 'google' && gMap) return gMap.getZoom() || DEFAULT_ZOOM;
    if (provider === 'leaflet' && lMap) return lMap.getZoom() || DEFAULT_ZOOM;
    return DEFAULT_ZOOM;
  }

  function fitRecords(records, animate = true) {
    if (!isReady()) return false;
    if (!records || records.length === 0) {
      setView(DEFAULT_CENTER[0], DEFAULT_CENTER[1], DEFAULT_ZOOM, animate);
      return false;
    }
    if (records.length === 1) {
      setView(records[0].lat, records[0].lng, 15, animate);
      return true;
    }

    if (provider === 'google' && gMap) {
      const bounds = new window.google.maps.LatLngBounds();
      records.forEach((r) => bounds.extend({ lat: Number(r.lat), lng: Number(r.lng) }));
      gMap.fitBounds(bounds, { top: 130, right: 36, bottom: 90, left: 36 });
      const listener = window.google.maps.event.addListenerOnce(gMap, 'bounds_changed', () => {
        if (gMap.getZoom() > 16) gMap.setZoom(16);
      });
      setTimeout(() => {
        if (listener) window.google.maps.event.removeListener(listener);
      }, 1500);
      return true;
    }

    if (provider === 'leaflet' && lMap) {
      const bounds = window.L.latLngBounds(records.map((r) => [Number(r.lat), Number(r.lng)]));
      lMap.fitBounds(bounds, {
        paddingTopLeft: [36, 130],
        paddingBottomRight: [36, 90],
        maxZoom: 16,
        animate
      });
      return true;
    }

    return false;
  }

  function showTempPopup(lat, lng, htmlContent, onBindDom) {
    if (!isReady()) return;
    clearTempMarker();

    if (provider === 'google' && gMap) {
      gTempMarker = new window.google.maps.Marker({
        position: { lat: Number(lat), lng: Number(lng) },
        map: gMap,
        zIndex: 900
      });
      const wrapper = document.createElement('div');
      wrapper.innerHTML = htmlContent;
      if (typeof onBindDom === 'function') onBindDom(wrapper);

      if (!gInfoWindow) gInfoWindow = new window.google.maps.InfoWindow();
      gInfoWindow.setContent(wrapper);
      gInfoWindow.open({ anchor: gTempMarker, map: gMap });
      return;
    }

    if (provider === 'leaflet' && lMap) {
      lTempMarker = window.L.marker([Number(lat), Number(lng)]).addTo(lMap);
      lTempMarker.bindPopup(htmlContent).openPopup();
      const popupEl = lTempMarker.getPopup() && lTempMarker.getPopup().getElement();
      if (popupEl && typeof onBindDom === 'function') onBindDom(popupEl);
    }
  }

  function updateTempPopup(htmlContent, onBindDom) {
    if (provider === 'google' && gTempMarker && gInfoWindow) {
      const wrapper = document.createElement('div');
      wrapper.innerHTML = htmlContent;
      if (typeof onBindDom === 'function') onBindDom(wrapper);
      gInfoWindow.setContent(wrapper);
      return;
    }
    if (provider === 'leaflet' && lTempMarker) {
      lTempMarker.setPopupContent(htmlContent);
      const popupEl = lTempMarker.getPopup() && lTempMarker.getPopup().getElement();
      if (popupEl && typeof onBindDom === 'function') onBindDom(popupEl);
    }
  }

  function hasTempMarker() {
    return Boolean(gTempMarker || lTempMarker);
  }

  function clearTempMarker() {
    if (gInfoWindow) {
      try {
        gInfoWindow.close();
      } catch (_) {}
    }
    if (gTempMarker) {
      try {
        gTempMarker.setMap(null);
      } catch (_) {}
      gTempMarker = null;
    }
    if (lTempMarker && lMap) {
      try {
        lMap.removeLayer(lTempMarker);
      } catch (_) {}
      lTempMarker = null;
    }
  }

  function setUserLocation(lat, lng) {
    if (!isReady()) return;

    if (provider === 'google' && gMap) {
      if (gUserMarker) gUserMarker.setMap(null);
      gUserMarker = new window.google.maps.Marker({
        position: { lat: Number(lat), lng: Number(lng) },
        map: gMap,
        title: '現在地',
        icon: {
          path: window.google.maps.SymbolPath.CIRCLE,
          scale: 9,
          fillColor: '#2563EB',
          fillOpacity: 0.95,
          strokeColor: '#FFFFFF',
          strokeWeight: 3
        },
        zIndex: 800
      });
      setView(lat, lng, 15, true);
      return;
    }

    if (provider === 'leaflet' && lMap) {
      if (lUserMarker) lMap.removeLayer(lUserMarker);
      lUserMarker = window.L.circleMarker([Number(lat), Number(lng)], {
        radius: 9,
        color: '#ffffff',
        weight: 3,
        fillColor: '#2563eb',
        fillOpacity: 0.95
      })
        .addTo(lMap)
        .bindPopup('現在地');
      setView(lat, lng, 15, true);
    }
  }

  function invalidateSize() {
    if (provider === 'leaflet' && lMap) {
      lMap.invalidateSize();
    } else if (provider === 'google' && gMap && window.google && window.google.maps) {
      window.google.maps.event.trigger(gMap, 'resize');
    }
  }

  return {
    DEFAULT_CENTER,
    DEFAULT_ZOOM,
    setContainerId,
    setCallbacks,
    initGoogle,
    initLeaflet,
    getProvider,
    isReady,
    getCurrentLayerLabel,
    cycleLayer,
    renderMarkers,
    clearSelectionHighlight,
    setView,
    getZoom,
    fitRecords,
    showTempPopup,
    updateTempPopup,
    hasTempMarker,
    clearTempMarker,
    setUserLocation,
    invalidateSize
  };
})();
