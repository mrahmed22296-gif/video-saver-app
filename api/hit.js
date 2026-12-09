// Anonymous usage counter. Stores no IP, no name, no device ID.
const EVENTS = ['open', 'install_page_view', 'download_click', 'share_received', 'gps_allowed', 'gps_declined'];
function redis() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return { url, token };
}
const clean = (s, n) => String(s || '').replace(/[^\p{L}\p{N} ._\-+]/gu, '').slice(0, n);
module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  const q = req.query || {};
  const ev = String(q.e || '');
  if (!EVENTS.includes(ev)) return res.status(204).end();
  const ua = String(req.headers['user-agent'] || '');
  if (/bot|crawl|spider|vercel|curl|python|node/i.test(ua)) return res.status(204).end();
  const { url, token } = redis();
  if (!url || !token) return res.status(204).end();
  let country = clean(req.headers['x-vercel-ip-country'], 4) || '?';
  let city = '?';
  try { city = clean(decodeURIComponent(req.headers['x-vercel-ip-city'] || ''), 40) || '?'; } catch (e) {}
  const native = /SaveVidApp|; wv\)/.test(ua) ? 'app' : 'web';
  const m = ua.match(/Android ([\d.]+)/);
  let android = m ? m[1].split('.')[0] : (/iPhone|iPad/.test(ua) ? 'iOS' : (/Windows|Mac OS|Linux/.test(ua) && !m ? 'desktop' : '?'));
  const pv = clean(q.pv, 10).split('.')[0];
  if (pv && /^\d+$/.test(pv) && android === '?' || (pv && /^\d+$/.test(pv) && m && m[1] === '10')) android = pv;
  let model = clean(q.m, 40);
  if (!model || model === 'K') { const mm = ua.match(/;\s*([^;)]+)\sBuild/); model = mm ? clean(mm[1], 40) : (m ? 'Android' : '?'); }
  const id = clean(q.id, 24);
  const day = new Date().toISOString().slice(0, 10);
  const cmds = [
    ['HINCRBY', 'sv:events', ev, 1],
    ['HINCRBY', 'sv:day:' + day, ev, 1],
    ['HINCRBY', 'sv:country', country, 1],
    ['HINCRBY', 'sv:city', country + ' / ' + city, 1],
    ['HINCRBY', 'sv:device', model, 1],
    ['HINCRBY', 'sv:android', 'Android ' + android, 1],
    ['HINCRBY', 'sv:channel', native, 1],
  ];
  if (id) cmds.push(['SADD', 'sv:ids', id]);
  let lat = null, lon = null;
  if (ev === 'gps_allowed') {
    lat = Math.round(parseFloat(q.lat) * 100) / 100; // about 1 km, coarse on purpose
    lon = Math.round(parseFloat(q.lon) * 100) / 100;
    if (isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      cmds.push(['LPUSH', 'sv:gps', JSON.stringify({ t: Date.now(), lat, lon, city, country })]);
      cmds.push(['LTRIM', 'sv:gps', 0, 199]);
    }
  }
  cmds.push(['LPUSH', 'sv:recent', JSON.stringify({ t: Date.now(), e: ev, country, city, model, android, ch: native })]);
  cmds.push(['LTRIM', 'sv:recent', 0, 99]);
  try {
    await fetch(url + '/pipeline', { method: 'POST', headers: { authorization: 'Bearer ' + token }, body: JSON.stringify(cmds) });
  } catch (e) {}
  res.status(204).end();
};
