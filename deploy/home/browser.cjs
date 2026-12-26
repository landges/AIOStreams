// Loopback origin enables the AIOStreams WebGPU player on a LAN without TLS.
// Keep the app and redirects to its video endpoints on the same origin.
const http = require('node:http');
const net = require('node:net');
const { LAN_IP, HTTP_PORT = '3000' } = process.env;
if (!net.isIPv4(LAN_IP) || !/^\d{1,5}$/.test(HTTP_PORT))
  throw new Error('Set LAN_IP and HTTP_PORT for the local proxy');
const upstream = new URL('http://' + LAN_IP + ':' + HTTP_PORT);
const local = new URL('http://127.0.0.1:13000');

function allowed(req) {
  return req.headers.host === local.host &&
    (!req.headers.origin || req.headers.origin === local.origin) &&
    (!req.headers['sec-fetch-site'] || ['same-origin', 'none'].includes(req.headers['sec-fetch-site']) ||
      req.headers['sec-fetch-mode'] === 'navigate') &&
    req.url.startsWith('/') && !req.url.startsWith('//');
}

function headers(req) {
  const h = { ...req.headers, host: upstream.host };
  if (h.origin) h.origin = upstream.origin;
  delete h['proxy-authorization'];
  delete h['x-forwarded-for'];
  return h;
}

const server = http.createServer((req, res) => {
  if (!allowed(req)) return res.writeHead(403).end();
  const request = http.request({
    hostname: upstream.hostname, port: upstream.port,
    path: req.url, method: req.method, headers: headers(req),
  }, response => {
    const h = response.headers;
    if (h.location?.startsWith(upstream.origin + '/')) {
      h.location = local.origin + h.location.slice(upstream.origin.length);
    }
    res.writeHead(response.statusCode, h);
    response.on('error', () => res.destroy());
    response.pipe(res);
  });
  request.on('error', () => {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  });
  res.on('close', () => request.destroy());
  req.pipe(request);
});

server.on('upgrade', (req, socket, head) => {
  if (!allowed(req) || req.headers.upgrade?.toLowerCase() !== 'websocket')
    return socket.destroy();
  const remote = net.connect(Number(upstream.port), upstream.hostname, () => {
    const lines = Object.entries(headers(req)).map(([k, v]) => k + ': ' + v);
    remote.write(['GET ' + req.url + ' HTTP/1.1', ...lines, '', ''].join('\r\n'));
    remote.write(head);
    socket.pipe(remote).pipe(socket);
  });
  socket.on('error', () => remote.destroy());
  socket.on('close', () => remote.destroy());
  remote.on('error', () => socket.destroy());
  remote.on('close', () => socket.destroy());
});

server.listen(Number(local.port), local.hostname, () =>
  console.log(local.origin + '/jellyfin/web/'));
