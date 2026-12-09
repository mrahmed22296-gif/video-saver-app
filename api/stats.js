const crypto = require('crypto');
module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  const secret = process.env.DASH_KEY || '';
  const given = String(req.headers['x-key'] || '');
  const a = crypto.createHash('sha256').update(secret).digest();
  const b = crypto.createHash('sha256').update(given).digest();
  if (!secret || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: 'key' });
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return res.status(500).json({ error: 'storage_not_connected' });
  const days = [];
  for (let i = 0; i < 14; i++) days.push(new Date(Date.now() - i * 864e5).toISOString().slice(0, 10));
  const cmds = [['HGETALL', 'sv:events'], ['HGETALL', 'sv:country'], ['HGETALL', 'sv:city'], ['HGETALL', 'sv:device'],
    ['HGETALL', 'sv:android'], ['HGETALL', 'sv:channel'], ['SCARD', 'sv:ids'], ['LRANGE', 'sv:gps', 0, 49], ['LRANGE', 'sv:recent', 0, 29]]
    .concat(days.map(d => ['HGETALL', 'sv:day:' + d]));
  const r = await fetch(url + '/pipeline', { method: 'POST', headers: { authorization: 'Bearer ' + token }, body: JSON.stringify(cmds) });
  const j = (await r.json()).map(x => x.result);
  const obj = a => { const o = {}; for (let i = 0; i < (a || []).length; i += 2) o[a[i]] = +a[i + 1]; return o; };
  let apk = null;
  try {
    const g = await fetch('https://api.github.com/repos/mrahmed22296-gif/video-saver-app/releases/tags/latest', { headers: { 'user-agent': 'savevid' } });
    const gj = await g.json();
    apk = (gj.assets || []).reduce((s, x) => s + (x.download_count || 0), 0);
  } catch (e) {}
  res.status(200).json({
    events: obj(j[0]), country: obj(j[1]), city: obj(j[2]), device: obj(j[3]), android: obj(j[4]), channel: obj(j[5]),
    uniqueUsers: j[6], gps: (j[7] || []).map(s => JSON.parse(s)), recent: (j[8] || []).map(s => JSON.parse(s)),
    days: days.map((d, i) => ({ d, ...obj(j[9 + i]) })), apkDownloads: apk
  });
};
