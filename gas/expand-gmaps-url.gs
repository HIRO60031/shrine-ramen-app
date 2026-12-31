/**
 * 神社・ラーメン巡りログ用：Google マップ短縮 URL 展開スクリプト（完全無料）
 *
 * デプロイ手順:
 * 1. https://script.google.com/ で「新しいプロジェクト」を作成
 * 2. このコードをすべて貼り付けて保存
 * 3. 右上の「デプロイ」→「新しいデプロイ」→ 種類「ウェブアプリ」
 *    - 次のユーザーとして実行: 自分
 *    - アクセスできるユーザー: 全員
 * 4. 発行されたウェブアプリ URL（https://script.google.com/macros/s/.../exec）を
 *    アプリの「管理」タブ →「Googleマップ短縮URL展開設定」へ貼り付けて保存
 */

function doGet(e) {
  var targetUrl = (e && e.parameter && e.parameter.url) ? String(e.parameter.url).trim() : '';
  if (!targetUrl) {
    return jsonResponse({ ok: false, error: 'url パラメータが必要です' });
  }

  // 安全のため Google マップ関連ドメインのみ許可
  if (!/^https:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|www\.google\.com\/maps|maps\.google\.com|google\.com\/maps)\b/i.test(targetUrl)) {
    return jsonResponse({ ok: false, error: 'Google マップの URL のみ展開できます' });
  }

  try {
    var currentUrl = targetUrl;
    var lastRes = null;

    // 最大 6 ホップまでリダイレクト先を追跡
    for (var i = 0; i < 6; i++) {
      lastRes = UrlFetchApp.fetch(currentUrl, {
        followRedirects: false,
        muteHttpExceptions: true,
        headers: {
          'Accept-Language': 'ja,ja-JP;q=0.9',
          'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'
        }
      });
      var code = lastRes.getResponseCode();
      var headers = lastRes.getAllHeaders();
      var loc = headers['Location'] || headers['location'] || '';
      if (code >= 300 && code < 400 && loc) {
        if (Array.isArray(loc)) loc = loc[0];
        if (loc.indexOf('/') === 0) {
          loc = 'https://www.google.com' + loc;
        }
        currentUrl = loc;
        continue;
      }
      break;
    }

    var parsed = extractFromUrl(currentUrl);

    // 店名・住所・座標のいずれかが URL から取れなかった場合は HTML のメタ情報から補完
    if (!parsed.name || !parsed.address || parsed.lat === null) {
      try {
        var htmlRes = UrlFetchApp.fetch(currentUrl, {
          followRedirects: true,
          muteHttpExceptions: true,
          headers: {
            'Accept-Language': 'ja,ja-JP;q=0.9',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
          }
        });
        var html = htmlRes.getContentText('UTF-8') || '';
        var meta = extractFromHtml(html);
        if (!parsed.name && meta.name) parsed.name = meta.name;
        if (!parsed.address && meta.address) parsed.address = meta.address;
        if (parsed.lat === null && meta.lat !== null) {
          parsed.lat = meta.lat;
          parsed.lng = meta.lng;
        }
      } catch (htmlErr) {
        // HTML 補完失敗時は URL 抽出結果のみ返す
      }
    }

    return jsonResponse({
      ok: true,
      expandedUrl: currentUrl,
      name: parsed.name || '',
      address: parsed.address || '',
      lat: parsed.lat,
      lng: parsed.lng
    });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: 'URL の展開に失敗しました: ' + (err && err.message ? err.message : String(err))
    });
  }
}

function extractFromUrl(url) {
  var lat = null;
  var lng = null;
  var name = '';
  var address = '';

  // 1. ピン本体の正確な座標 (!3d<lat>!4d<lng>)
  var pinMatch = url.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (pinMatch) {
    lat = parseFloat(pinMatch[1]);
    lng = parseFloat(pinMatch[2]);
  }

  // 2. 地図中心座標 (/@<lat>,<lng>)
  if (lat === null) {
    var atMatch = url.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (atMatch) {
      lat = parseFloat(atMatch[1]);
      lng = parseFloat(atMatch[2]);
    }
  }

  // 3. クエリ座標 (?q=lat,lng / ll=lat,lng)
  if (lat === null) {
    var qCoord = url.match(/[?&](?:q|query|ll|center)=(-?\d+\.\d+)(?:%2C|,)\s*(-?\d+\.\d+)/i);
    if (qCoord) {
      lat = parseFloat(qCoord[1]);
      lng = parseFloat(qCoord[2]);
    }
  }

  // 4. /maps/place/<店名>/
  var placeMatch = url.match(/\/maps\/place\/([^/@?#]+)/i);
  if (placeMatch) {
    try {
      name = decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).trim();
    } catch (e) {
      name = placeMatch[1].replace(/\+/g, ' ').trim();
    }
  }

  // 5. ?q=<店名や住所>
  if (!name) {
    var qMatch = url.match(/[?&](?:q|query)=([^&]+)/i);
    if (qMatch) {
      try {
        var decoded = decodeURIComponent(qMatch[1].replace(/\+/g, ' ')).trim();
        if (!/^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/.test(decoded)) {
          name = decoded;
        }
      } catch (e) {}
    }
  }

  return { name: name, address: address, lat: lat, lng: lng };
}

function extractFromHtml(html) {
  var name = '';
  var address = '';
  var lat = null;
  var lng = null;

  function decodeEntities(s) {
    return String(s || '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&#x([0-9a-fA-F]+);/g, function (_, hex) { return String.fromCharCode(parseInt(hex, 16)); })
      .replace(/&#(\d+);/g, function (_, dec) { return String.fromCharCode(parseInt(dec, 10)); });
  }

  // og:title または itemprop="name"（例: "ラーメン二郎 三田本店 · 〒108-0073 東京都港区三田2-16-4"）
  var ogTitleMatch =
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+itemprop=["']name["']/i);

  if (ogTitleMatch) {
    var rawTitle = decodeEntities(ogTitleMatch[1]).replace(/\s*-\s*Google\s*マップ.*$/i, '').trim();
    if (rawTitle && !/^Google\s*マップ$/i.test(rawTitle)) {
      var parts = rawTitle.split(/\s*[·・]\s*/);
      if (parts.length >= 2) {
        name = parts[0].trim();
        address = parts.slice(1).join(' ').trim();
      } else {
        name = rawTitle;
      }
    }
  }

  // og:image の center=lat%2Clng から座標抽出
  var ogImgMatch =
    html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  if (ogImgMatch) {
    var imgUrl = decodeEntities(ogImgMatch[1]);
    var centerMatch = imgUrl.match(/center=(-?\d+\.\d+)(?:%2C|,)(-?\d+\.\d+)/i);
    if (centerMatch) {
      lat = parseFloat(centerMatch[1]);
      lng = parseFloat(centerMatch[2]);
    }
  }

  return { name: name, address: address, lat: lat, lng: lng };
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
