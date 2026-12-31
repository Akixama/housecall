// On a hosted copy, strangers choose where the browser goes. Everything it loads passes through here,
// so it can reach public websites and nothing on the machine or network it runs on.
import http from 'node:http';
import { lookup } from 'node:dns/promises';
import { BlockList, connect, isIP } from 'node:net';

const shut = new BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) shut.addSubnet(a, n, 'ipv4');
const real6 = new BlockList();
real6.addSubnet('2000::', 3, 'ipv6');
const tunnel6 = new BlockList(); // IPv6 ranges that can carry a private IPv4 address
tunnel6.addSubnet('2001::', 32, 'ipv6');
tunnel6.addSubnet('2002::', 16, 'ipv6');

export function isPublic(ip) {
  if (isIP(ip) === 4) return !shut.check(ip, 'ipv4');
  return isIP(ip) === 6 && real6.check(ip, 'ipv6') && !tunnel6.check(ip, 'ipv6');
}

// Looks the name up once and hands back the address itself, so it cannot change between the check and the visit.
async function safe(host, port, allow) {
  const ips = (await lookup(host.replace(/^\[|\]$/g, ''), { all: true })).map((a) => a.address);
  if (!ips.length || !ips.every((ip) => allow(ip, port))) throw new Error(`${host}:${port} is not a public website`);
  return ips[0];
}

export async function fence(allow = (ip, port) => isPublic(ip) && [80, 443].includes(port)) {
  const no = (e) => { if (process.env.HOUSECALL_DEBUG) console.warn(e.message); };
  const server = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url);
      if (u.protocol !== 'http:') throw new Error('Not a web address');
      const port = Number(u.port || 80), host = await safe(u.hostname, port, allow);
      const out = http.request({ host, port, method: req.method, path: u.pathname + u.search, headers: { ...req.headers, host: u.host } }, (r) => {
        res.writeHead(r.statusCode, r.headers);
        r.on('error', (e) => { no(e); res.destroy(); }).pipe(res);
      });
      out.on('error', (e) => { no(e); if (res.headersSent) res.destroy(); else res.writeHead(502).end(); });
      req.pipe(out);
    } catch (e) { no(e); res.writeHead(403).end(); }
  });
  server.on('connect', async (req, socket, head) => {
    socket.on('error', no);
    try {
      const [, name, port] = /^(.+):(\d+)$/.exec(req.url);
      const out = connect(Number(port), await safe(name, Number(port), allow), () => {
        socket.write('HTTP/1.1 200 OK\r\n\r\n');
        out.write(head);
        out.pipe(socket).pipe(out);
      });
      out.on('error', (e) => { no(e); socket.destroy(); });
      socket.on('close', () => out.destroy());
    } catch (e) { no(e); socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { port: server.address().port, close: () => { server.close(); server.closeAllConnections(); } };
}
