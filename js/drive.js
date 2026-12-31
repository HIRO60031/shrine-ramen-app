/**
 * Google Drive 専用ストレージモジュール（Google Identity Services + Drive API v3）
 * 保存先: マイドライブ/ShrineRamenLog_Data/records.json
 *
 * セキュリティ方針:
 * - 訪問記録データはブラウザの localStorage / IndexedDB 等に一切保存せず、
 *   Google Drive 上の専用ファイルのみに読み書きします。
 * - アクセストークンとユーザー情報もメモリ上のみで保持します。
 */
window.ShrineRamenDrive = (function () {
  'use strict';

  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const ROOT_FOLDER_NAME = 'ShrineRamenLog_Data';
  const DATA_FILE_NAME = 'records.json';

  let tokenClient = null;
  let accessToken = null;
  let tokenExpiresAt = 0;
  let userEmail = '';
  let rootFolderId = null;
  let dataFileId = null;
  let saveQueue = Promise.resolve();

  function isConnected() {
    return Boolean(accessToken && Date.now() < tokenExpiresAt - 15000);
  }

  function getUserEmail() {
    return isConnected() ? userEmail : '';
  }

  function clearSessionState() {
    accessToken = null;
    tokenExpiresAt = 0;
    userEmail = '';
    rootFolderId = null;
    dataFileId = null;
  }

  function disconnect() {
    const tokenToRevoke = accessToken;
    clearSessionState();
    if (tokenToRevoke && window.google && window.google.accounts && window.google.accounts.oauth2) {
      try {
        window.google.accounts.oauth2.revoke(tokenToRevoke);
      } catch (_) {
        // revoke 失敗は無視
      }
    }
  }

  function connect(clientId, promptMode = '') {
    return new Promise((resolve, reject) => {
      const id = (clientId || '').trim();
      if (!id) {
        reject(new Error('Google OAuth クライアントIDを入力して保存してください。'));
        return;
      }
      if (!window.google || !window.google.accounts || !window.google.accounts.oauth2) {
        reject(new Error('Google認証ライブラリを読み込めませんでした。通信環境を確認して再読み込みしてください。'));
        return;
      }

      try {
        tokenClient = window.google.accounts.oauth2.initTokenClient({
          client_id: id,
          scope: SCOPE,
          callback: async (resp) => {
            if (!resp || resp.error) {
              const errCode = (resp && resp.error) || 'unknown_error';
              reject(new Error(`Googleログインに失敗しました（${errCode}）`));
              return;
            }
            accessToken = resp.access_token;
            tokenExpiresAt = Date.now() + (Number(resp.expires_in) || 3500) * 1000;
            rootFolderId = null;
            dataFileId = null;
            userEmail = '';

            try {
              const about = await driveFetchJson(
                'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)'
              );
              userEmail = (about && about.user && about.user.emailAddress) || '';
            } catch (_) {
              userEmail = '';
            }

            resolve({ email: userEmail });
          },
          error_callback: (err) => {
            const type = (err && err.type) || 'popup_error';
            if (type === 'popup_closed') {
              reject(new Error('Googleログイン画面が閉じられました。'));
            } else if (type === 'popup_failed_to_open') {
              reject(new Error('ログイン画面を開けませんでした。ポップアップブロックを解除してください。'));
            } else {
              reject(new Error(`Google認証エラー（${type}）`));
            }
          }
        });

        tokenClient.requestAccessToken({ prompt: promptMode });
      } catch (err) {
        reject(err);
      }
    });
  }

  async function driveFetch(url, options = {}) {
    if (!isConnected()) {
      throw new Error('Google Drive に接続されていません。先に接続してください。');
    }
    const headers = Object.assign({}, options.headers || {}, {
      Authorization: `Bearer ${accessToken}`
    });
    const res = await fetch(url, Object.assign({}, options, { headers }));
    if (res.status === 401) {
      clearSessionState();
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
    getUserEmail,
    connect,
    disconnect,
    loadRecords,
    saveRecords
  };
})();
