/**
 * Google Drive 専用ストレージモジュール（Google Identity Services + Drive API v3）
 * 保存先: マイドライブ/ShrineRamenLog_Data/records.json
 *
 * セキュリティ方針:
 * - 訪問記録データ（神社・ラーメンの情報）は localStorage / IndexedDB 等に一切保存せず、
 *   Google Drive 上の専用ファイルのみに読み書きします。
 * - 毎回の再ログイン手間を減らすため、有効期限付きの一時アクセストークン（最大約1時間）と
 *   サイレント再接続用のログインヒントのみをセッション情報として保持し、連携解除時に即消去します。
 */
window.ShrineRamenDrive = (function () {
  'use strict';

  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const ROOT_FOLDER_NAME = 'ShrineRamenLog_Data';
  const DATA_FILE_NAME = 'records.json';
  const AUTH_SESSION_KEY = 'shrine_ramen_drive_auth_v1';

  let tokenClient = null;
  let accessToken = null;
  let tokenExpiresAt = 0;
  let userEmail = '';
  let rootFolderId = null;
  let dataFileId = null;
  let saveQueue = Promise.resolve();

  function readAuthSession() {
    try {
      const raw = localStorage.getItem(AUTH_SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function writeAuthSession(data) {
    try {
      localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(data));
    } catch (_) {
      // ignore
    }
  }

  function clearAuthSessionStorage(keepHint = false) {
    try {
      if (keepHint) {
        const prev = readAuthSession();
        if (prev && prev.loginHint) {
          writeAuthSession({
            loginHint: prev.loginHint,
            hadConnected: true
          });
          return;
        }
      }
      localStorage.removeItem(AUTH_SESSION_KEY);
    } catch (_) {
      // ignore
    }
  }

  function restoreCachedSession() {
    if (isConnected()) return true;
    const saved = readAuthSession();
    if (!saved || !saved.accessToken || !saved.tokenExpiresAt) return false;
    if (Date.now() >= Number(saved.tokenExpiresAt) - 30000) {
      return false;
    }
    accessToken = String(saved.accessToken);
    tokenExpiresAt = Number(saved.tokenExpiresAt);
    userEmail = typeof saved.loginHint === 'string' ? saved.loginHint : '';
    return true;
  }

  function hasPreviousConnection() {
    const saved = readAuthSession();
    return Boolean(saved && (saved.hadConnected || saved.loginHint || saved.accessToken));
  }

  function isConnected() {
    return Boolean(accessToken && Date.now() < tokenExpiresAt - 15000);
  }

  function getUserEmail() {
    return isConnected() ? userEmail : '';
  }

  function clearMemorySession() {
    accessToken = null;
    tokenExpiresAt = 0;
    userEmail = '';
    rootFolderId = null;
    dataFileId = null;
  }

  function disconnect() {
    const tokenToRevoke = accessToken;
    clearMemorySession();
    clearAuthSessionStorage(false);
    if (tokenToRevoke && window.google && window.google.accounts && window.google.accounts.oauth2) {
      try {
        window.google.accounts.oauth2.revoke(tokenToRevoke);
      } catch (_) {
        // revoke 失敗は無視
      }
    }
  }

  function waitForGsi(timeoutMs = 6000) {
    return new Promise((resolve) => {
      if (window.google && window.google.accounts && window.google.accounts.oauth2) {
        resolve(true);
        return;
      }
      const start = Date.now();
      const timer = setInterval(() => {
        if (window.google && window.google.accounts && window.google.accounts.oauth2) {
          clearInterval(timer);
          resolve(true);
        } else if (Date.now() - start >= timeoutMs) {
          clearInterval(timer);
          resolve(false);
        }
      }, 120);
    });
  }

  async function requestTokenInternal(clientId, promptMode, useHint) {
    const id = (clientId || '').trim();
    if (!id) {
      throw new Error('Google OAuth クライアントIDを入力して保存してください。');
    }
    const gsiReady = await waitForGsi(promptMode === 'none' ? 5000 : 3000);
    if (!gsiReady) {
      throw new Error('Google認証ライブラリを読み込めませんでした。通信環境を確認して再読み込みしてください。');
    }

    const saved = readAuthSession();
    const hint = useHint && saved && saved.loginHint ? String(saved.loginHint) : '';

    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (fn, val) => {
        if (settled) return;
        settled = true;
        fn(val);
      };

      // サイレント接続が応答しない場合の安全タイムアウト
      const timeoutId =
        promptMode === 'none'
          ? setTimeout(() => finish(reject, new Error('silent_timeout')), 7000)
          : null;

      try {
        const clientConfig = {
          client_id: id,
          scope: SCOPE,
          callback: async (resp) => {
            if (timeoutId) clearTimeout(timeoutId);
            if (!resp || resp.error) {
              const errCode = (resp && resp.error) || 'unknown_error';
              finish(reject, new Error(`Googleログインに失敗しました（${errCode}）`));
              return;
            }
            accessToken = resp.access_token;
            tokenExpiresAt = Date.now() + (Number(resp.expires_in) || 3500) * 1000;
            rootFolderId = null;
            dataFileId = null;
            userEmail = hint || '';

            try {
              const about = await driveFetchJson(
                'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)'
              );
              if (about && about.user && about.user.emailAddress) {
                userEmail = about.user.emailAddress;
              }
            } catch (_) {
              // メール取得失敗は継続
            }

            writeAuthSession({
              accessToken,
              tokenExpiresAt,
              loginHint: userEmail,
              hadConnected: true
            });

            finish(resolve, { email: userEmail });
          },
          error_callback: (err) => {
            if (timeoutId) clearTimeout(timeoutId);
            const type = (err && err.type) || 'popup_error';
            if (type === 'popup_closed') {
              finish(reject, new Error('Googleログイン画面が閉じられました。'));
            } else if (type === 'popup_failed_to_open') {
              finish(reject, new Error('ログイン画面を開けませんでした。ポップアップブロックを解除してください。'));
            } else {
              finish(reject, new Error(`Google認証エラー（${type}）`));
            }
          }
        };

        if (hint) {
          clientConfig.hint = hint;
        }

        tokenClient = window.google.accounts.oauth2.initTokenClient(clientConfig);
        tokenClient.requestAccessToken({ prompt: promptMode });
      } catch (err) {
        if (timeoutId) clearTimeout(timeoutId);
        finish(reject, err);
      }
    });
  }

  function connect(clientId, promptMode = '') {
    const useHint = promptMode !== 'select_account';
    return requestTokenInternal(clientId, promptMode, useHint);
  }

  async function trySilentReconnect(clientId) {
    if (restoreCachedSession()) {
      return { ok: true, fromCache: true, email: userEmail };
    }
    if (!clientId || !hasPreviousConnection()) {
      return { ok: false };
    }
    try {
      const res = await requestTokenInternal(clientId, 'none', true);
      return { ok: true, fromCache: false, email: res.email || '' };
    } catch (_) {
      return { ok: false };
    }
  }

  async function driveFetch(url, options = {}) {
    if (!isConnected()) {
      restoreCachedSession();
    }
    if (!isConnected()) {
      throw new Error('Google Drive に接続されていません。先に接続してください。');
    }
    const headers = Object.assign({}, options.headers || {}, {
      Authorization: `Bearer ${accessToken}`
    });
    const res = await fetch(url, Object.assign({}, options, { headers }));
    if (res.status === 401) {
      clearMemorySession();
      clearAuthSessionStorage(true);
      throw new Error('Google Drive の認証期限が切れました。再度接続してください。');
    }
    if (!res.ok) {
      let msg = `Google Drive API エラー (HTTP ${res.status})`;
      try {
        const j = await res.json();
        if (j && j.error && j.error.message) {
          msg = j.error.message;
        }
      } catch (_) {}
      throw new Error(msg);
    }
    return res;
  }

  async function driveFetchJson(url, options = {}) {
    const res = await driveFetch(url, options);
    return res.json();
  }

  async function findFiles(query) {
    const url =
      'https://www.googleapis.com/drive/v3/files?q=' +
      encodeURIComponent(query) +
      '&fields=files(id,name,modifiedTime)&orderBy=modifiedTime%20desc&pageSize=20';
    const data = await driveFetchJson(url);
    return Array.isArray(data.files) ? data.files : [];
  }

  async function ensureRootFolder(createIfMissing = true) {
    if (rootFolderId) return rootFolderId;

    const q = `name='${ROOT_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
    const found = await findFiles(q);
    if (found.length > 0) {
      rootFolderId = found[0].id;
      return rootFolderId;
    }

    if (!createIfMissing) return null;

    const created = await driveFetchJson('https://www.googleapis.com/drive/v3/files?fields=id', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({
        name: ROOT_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder'
      })
    });
    rootFolderId = created.id;
    return rootFolderId;
  }

  async function findDataFile(folderId) {
    const q = `name='${DATA_FILE_NAME}' and '${folderId}' in parents and trashed=false`;
    const found = await findFiles(q);
    return found.length > 0 ? found[0] : null;
  }

  async function loadRecords() {
    const folderId = await ensureRootFolder(false);
    if (!folderId) {
      dataFileId = null;
      return { records: [], meta: {}, updatedAt: null, exists: false };
    }

    const file = await findDataFile(folderId);
    if (!file) {
      dataFileId = null;
      return { records: [], meta: {}, updatedAt: null, exists: false };
    }

    dataFileId = file.id;
    const res = await driveFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`);
    const text = await res.text();
    if (!text.trim()) {
      return { records: [], meta: {}, updatedAt: file.modifiedTime || null, exists: true };
    }

    const parsed = JSON.parse(text);
    const records = Array.isArray(parsed) ? parsed : Array.isArray(parsed.records) ? parsed.records : [];
    const meta = (parsed && !Array.isArray(parsed) && parsed.meta && typeof parsed.meta === 'object') ? parsed.meta : {};
    const updatedAt = (parsed && parsed.updatedAt) || file.modifiedTime || null;
    return { records, meta, updatedAt, exists: true };
  }

  async function uploadJsonMultipart(fileId, metadata, jsonText) {
    const boundary = '-------ShrineRamenBoundary' + Date.now().toString(36);
    const body =
      `--${boundary}\r\n` +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      `${jsonText}\r\n` +
      `--${boundary}--`;

    const url = fileId
      ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=multipart&fields=id,modifiedTime`
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime';

    return driveFetchJson(url, {
      method: fileId ? 'PATCH' : 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`
      },
      body
    });
  }

  async function saveRecordsInternal(records, meta) {
    const folderId = await ensureRootFolder(true);
    if (!dataFileId) {
      const existing = await findDataFile(folderId);
      if (existing) dataFileId = existing.id;
    }

    const updatedAt = new Date().toISOString();
    const payload = {
      app: 'shrine-ramen-log',
      version: 1,
      updatedAt,
      records
    };
    if (meta && typeof meta === 'object') {
      payload.meta = meta;
    }
    const jsonText = JSON.stringify(payload, null, 2);

    const metadata = dataFileId
      ? { name: DATA_FILE_NAME }
      : { name: DATA_FILE_NAME, parents: [folderId] };

    const result = await uploadJsonMultipart(dataFileId, metadata, jsonText);
    dataFileId = result.id || dataFileId;
    return {
      fileId: dataFileId,
      updatedAt: result.modifiedTime || updatedAt
    };
  }

  function saveRecords(records, meta = null) {
    const snapshot = JSON.parse(JSON.stringify(records));
    const metaSnap = meta ? JSON.parse(JSON.stringify(meta)) : null;
    const task = saveQueue.then(() => saveRecordsInternal(snapshot, metaSnap));
    saveQueue = task.catch(() => {});
    return task;
  }

  return {
    ROOT_FOLDER_NAME,
    DATA_FILE_NAME,
    isConnected,
    hasPreviousConnection,
    getUserEmail,
    connect,
    trySilentReconnect,
    disconnect,
    loadRecords,
    saveRecords
  };
})();
