/**
 * HTTPS in front of a local HTTP server, WebSockets included: like production (nginx and
 * Amplify serve https / wss), so the apps' Secure session cookies work in every browser. WebKit
 * (the iPhone tests) never sends Secure cookies to plain http://localhost; Chromium and Firefox do.
 *
 *   node scripts/tls-proxy.mjs <listen port> <target port> <cert.pem> <key.pem>
 *   e.g. 4443 → 4173 (frontend) and 3443 → 3000 (API)
 *
 * The certificate is a throwaway self-signed one made per run (CI: e2e.yml); the browsers are
 * told to accept it (ignoreHTTPSErrors). No dependencies. Only for tests.
 */
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:https';
import { connect } from 'node:net';

const [listenPort, targetPort, certFile, keyFile] = process.argv.slice(2);
if (!listenPort || !targetPort || !certFile || !keyFile) {
  console.error(
    'Usage: node scripts/tls-proxy.mjs <listen port> <target port> <cert.pem> <key.pem>',
  );
  process.exit(1);
}
const target = { host: '127.0.0.1', port: Number(targetPort) };

const server = createServer(
  { cert: readFileSync(certFile), key: readFileSync(keyFile) },
  (req, res) => {
    const upstream = request(
      { ...target, method: req.method, path: req.url, headers: req.headers },
      (answer) => {
        res.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(res);
      },
    );
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(upstream);
  },
);

// WebSockets: replay the upgrade request to the target, then pipe both ways.
server.on('upgrade', (req, socket, head) => {
  const upstream = connect(target, () => {
    const headers = Object.entries(req.headers)
      .flatMap(([name, value]) =>
        (Array.isArray(value) ? value : [value]).map((v) => `${name}: ${v}`),
      )
      .join('\r\n');
    upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n${headers}\r\n\r\n`);
    if (head?.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  const close = () => {
    socket.destroy();
    upstream.destroy();
  };
  upstream.on('error', close);
  socket.on('error', close);
});

server.listen(Number(listenPort), () => {
  console.log(`https://localhost:${listenPort} → http://localhost:${targetPort}`);
});
