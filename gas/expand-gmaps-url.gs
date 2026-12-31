function doGet(e) {
var u = (e && e.parameter && e.parameter.url) ? String(e.parameter.url).trim() : '';
if (!u) return out({ ok: false, error: 'no url' });
if (!/^https:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|www\.google\.com\/maps|maps\.google\.com|google\.com\/maps)\b/i.test(u)) {
return out({ ok: false, error: 'invalid url' });
}
try {
var cur = u;
for (var i = 0; i < 6; i++) {
var r = UrlFetchApp.fetch(cur, { followRedirects: false, muteHttpExceptions: true, headers: { 'Accept-Language': 'ja,ja-JP;q=0.9' } });
var c = r.getResponseCode();
var h = r.getAllHeaders();
var loc = h['Location'] || h['location'] || '';
if (c >= 300 && c < 400 && loc) {
if (Array.isArray(loc)) loc = loc[0];
if (loc.indexOf('/') === 0) loc = 'https://www.google.com' + loc;
cur = loc;
continue;
}
break;
}
var p = parseUrl(cur);
if (!p.name || !p.address || p.lat === null) {
try {
var hr = UrlFetchApp.fetch(cur, { followRedirects: true, muteHttpExceptions: true, headers: { 'Accept-Language': 'ja,ja-JP;q=0.9' } });
var m = parseHtml(hr.getContentText('UTF-8') || '');
if (!p.name && m.name) p.name = m.name;
if (!p.address && m.address) p.address = m.address;
if (p.lat === null && m.lat !== null) { p.lat = m.lat; p.lng = m.lng; }
} catch (ex) {}
}
return out({ ok: true, expandedUrl: cur, name: p.name, address: p.address, lat: p.lat, lng: p.lng });
} catch (err) {
return out({ ok: false, error: String(err) });
}
}
function parseUrl(url) {
var lat = null, lng = null, name = '', address = '';
var m1 = url.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
if (m1) { lat = parseFloat(m1[1]); lng = parseFloat(m1[2]); }
if (lat === null) {
var m2 = url.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
if (m2) { lat = parseFloat(m2[1]); lng = parseFloat(m2[2]); }
}
if (lat === null) {
var m3 = url.match(/[?&](?:q|query|ll|center)=(-?\d+\.\d+)(?:%2C|,)\s*(-?\d+\.\d+)/i);
if (m3) { lat = parseFloat(m3[1]); lng = parseFloat(m3[2]); }
}
var mp = url.match(/\/maps\/place\/([^/@?#]+)/i);
if (mp) { try { name = decodeURIComponent(mp[1].replace(/\+/g, ' ')).trim(); } catch (e) { name = mp[1]; } }
if (!name) {
var mq = url.match(/[?&](?:q|query)=([^&]+)/i);
if (mq) { try { var d = decodeURIComponent(mq[1].replace(/\+/g, ' ')).trim(); if (!/^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/.test(d)) name = d; } catch (e) {} }
}
return { name: name, address: address, lat: lat, lng: lng };
}
function parseHtml(html) {
var name = '', address = '', lat = null, lng = null;
var dec = function(s) { return String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'"); };
var mt = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i) || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+itemprop=["']name["']/i);
if (mt) {
var t = dec(mt[1]).replace(/\s*-\s*Google\s*マップ.*$/i, '').trim();
if (t && !/^Google\s*マップ$/i.test(t)) {
var parts = t.split(/\s*[·・]\s*/);
if (parts.length >= 2) { name = parts[0].trim(); address = parts.slice(1).join(' ').trim(); } else { name = t; }
}
}
var mi = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
if (mi) {
var mc = dec(mi[1]).match(/center=(-?\d+\.\d+)(?:%2C|,)(-?\d+\.\d+)/i);
if (mc) { lat = parseFloat(mc[1]); lng = parseFloat(mc[2]); }
}
return { name: name, address: address, lat: lat, lng: lng };
}
function out(obj) {
return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
