// MCP Feature Lab — server-side MaxMind GeoIP2 Country lookup (story S3).
// The MaxMind account ID and licence key come only from Vercel environment
// variables. They are never in this repo and never sent to the browser.
//
// Env:   MAXMIND_ACCOUNT_ID, MAXMIND_LICENSE_KEY            (required)
//        MAXMIND_HOST          default geoip.maxmind.com
//        MCP_GEO_TIMEOUT_MS    default 300 (S3 time limit)
// Call:  GET /api/geoip            -> looks up the caller's own public IP
//        GET /api/geoip?ip=x.x.x.x -> looks up the given IP (for test cases)
// Reply: { ip, ipSource, mcpGeoResult, country, countryName, httpStatus,
//          maxmindCode, queriesRemaining, elapsedMs, timeoutMs, cached }

const net = require('net');

const ALLOWED_HOSTS = [/^pgw-feature-lab\.vercel\.app$/, /-ghulamrabbani-3680s-projects\.vercel\.app$/, /^localhost(:\d+)?$/, /^127\.0\.0\.1(:\d+)?$/];
const PER_IP_PER_MIN = 10;        // demo abuse guard (per function instance)
const CACHE_MS = 10 * 60 * 1000;  // demo only: S3 itself has no cross-session cache
const hits = new Map();           // clientIp -> [timestamps]
const cache = new Map();          // lookupIp -> { at, body }

function hostOf(u) { try { return new URL(u).host; } catch (e) { return ''; } }

function allowedOrigin(req) {
  const h = hostOf(req.headers.origin || '') || hostOf(req.headers.referer || '');
  return !!h && ALLOWED_HOSTS.some(r => r.test(h));
}

function clientIp(req) {
  const xr = (req.headers['x-real-ip'] || '').trim();
  if (xr) return xr;
  const xf = (req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xf || (req.socket && req.socket.remoteAddress) || '';
}

function v4ToInt(ip) { return ip.split('.').reduce((a, o) => (a * 256) + Number(o), 0); }
function inV4(ip, base, bits) {
  const mask = bits === 0 ? 0 : (0xFFFFFFFF << (32 - bits)) >>> 0;
  return ((v4ToInt(ip) & mask) >>> 0) === ((v4ToInt(base) & mask) >>> 0);
}
// Private or reserved: not sent to MaxMind (S3 section 2 -> NOT_CALLED)
function isPrivateOrReserved(ip) {
  if (net.isIPv4(ip)) {
    return [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
      ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
      ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]].some(([b, n]) => inV4(ip, b, n));
  }
  if (net.isIPv6(ip)) {
    const x = ip.toLowerCase();
    if (x === '::' || x === '::1') return true;
    const m = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (m) return isPrivateOrReserved(m[1]);
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(x) || x.startsWith('2001:db8');
  }
  return true;
}

function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < 60000);
  arr.push(now); hits.set(ip, arr);
  return arr.length > PER_IP_PER_MIN;
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: 'GET only' });
  if (!allowedOrigin(req)) return send(res, 403, { error: 'Call this from the Feature Lab pages only.' });

  const caller = clientIp(req);
  if (rateLimited(caller)) return send(res, 429, { error: 'Too many lookups. Wait a minute.' });

  const url = new URL(req.url, 'http://x');
  const param = (url.searchParams.get('ip') || '').trim();
  const ip = param || caller;
  const ipSource = param ? 'param' : 'caller';
  const timeoutMs = Number(process.env.MCP_GEO_TIMEOUT_MS) || 300;
  const base = { ip, ipSource, timeoutMs };

  if (param && !net.isIP(param)) return send(res, 400, { ...base, error: 'Not a valid IPv4 or IPv6 address.' });
  if (!ip || isPrivateOrReserved(ip)) return send(res, 200, { ...base, mcpGeoResult: 'NOT_CALLED', country: null, note: 'No IP, or a private/reserved IP: not sent to MaxMind (S3).' });

  const acct = process.env.MAXMIND_ACCOUNT_ID, key = process.env.MAXMIND_LICENSE_KEY;
  if (!acct || !key) return send(res, 500, { ...base, mcpGeoResult: 'ERROR', maxmindCode: 'NOT_CONFIGURED', error: 'MaxMind credentials are not set in Vercel.' });

  const hit = cache.get(ip);
  if (hit && Date.now() - hit.at < CACHE_MS) return send(res, 200, { ...hit.body, ipSource, cached: true });

  const host = process.env.MAXMIND_HOST || 'geoip.maxmind.com';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const t0 = Date.now();
  let out;
  try {
    const r = await fetch(`https://${host}/geoip/v2.1/country/${encodeURIComponent(ip)}`, {
      headers: { Authorization: 'Basic ' + Buffer.from(`${acct}:${key}`).toString('base64'), Accept: 'application/json' },
      signal: ctrl.signal,
    });
    const elapsedMs = Date.now() - t0;
    const isJson = (r.headers.get('content-type') || '').includes('json');
    const j = isJson ? await r.json().catch(() => null) : null;
    if (r.status === 200) {
      const iso = j && j.country && j.country.iso_code;
      out = { ...base, httpStatus: 200, elapsedMs, mcpGeoResult: iso ? 'FOUND' : 'NO_COUNTRY', country: iso || null,
        countryName: (j && j.country && j.country.names && j.country.names.en) || null,
        queriesRemaining: j && j.maxmind ? j.maxmind.queries_remaining : null };
      console.log(`geoip ${ip} ${out.mcpGeoResult} ${out.country || '-'} ${elapsedMs}ms remaining=${out.queriesRemaining}`);
    } else {
      const code = (j && j.code) || null;
      out = { ...base, httpStatus: r.status, elapsedMs, mcpGeoResult: code === 'IP_ADDRESS_NOT_FOUND' ? 'NO_COUNTRY' : 'ERROR',
        country: null, maxmindCode: code, maxmindError: (j && j.error) || null };
      console.warn(`geoip ${ip} ${out.mcpGeoResult} http=${r.status} code=${code || '-'}`);
    }
  } catch (e) {
    const elapsedMs = Date.now() - t0;
    const timedOut = e && e.name === 'AbortError';
    out = { ...base, elapsedMs, mcpGeoResult: timedOut ? 'TIMEOUT' : 'ERROR', country: null, maxmindCode: timedOut ? null : 'CONNECTION_ERROR' };
    console.warn(`geoip ${ip} ${out.mcpGeoResult} ${elapsedMs}ms`);
  } finally {
    clearTimeout(timer);
  }
  if (out.mcpGeoResult === 'FOUND' || out.mcpGeoResult === 'NO_COUNTRY') cache.set(ip, { at: Date.now(), body: out });
  return send(res, 200, { ...out, cached: false });
};
