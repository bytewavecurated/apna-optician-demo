/*
 * smtp_sink.mjs - a dependency-free local SMTP catch-all for staging/testing.
 * Point SMTP_HOST=127.0.0.1 SMTP_PORT=2526 SMTP_USER=anything SMTP_PASS=anything
 * at it; every message the app sends is captured and readable at
 * http://127.0.0.1:2527/mail?to=<address> (newest first, at timestamps
 * included). Never for production - it stores in memory and answers everyone
 * on loopback. Companion to scripts/mail_probe.mjs and the launch guide.
 */
/* Dependency-free SMTP sink: captures full messages on 127.0.0.1:2526,
   exposed via GET /mail?to=<addr> (newest-first) for flow assertions. */
import net from 'node:net';
import http from 'node:http';
const mail = [];
const SMTP_PORT = Number(process.env.SMTP_SINK_PORT || 2526);
const HTTP_PORT = Number(process.env.SINK_HTTP_PORT || 2527);
net
  .createServer((sock) => {
    let from = '';
    let to = '';
    let data = '';
    let mode = false;
    sock.setEncoding('utf8');
    sock.write('220 sink ESMTP\n');
    sock.on('data', (chunk) => {
      if (mode) {
        data += chunk;
        if (data.includes('\r\n.\r\n')) {
          mail.unshift({ from, to, source: data, at: new Date().toISOString() });
          data = '';
          mode = false;
          sock.write('250 OK queued\n');
        }
        return;
      }
      for (const line of chunk.split('\r\n')) {
        if (!line) continue;
        const cmd = line.toUpperCase();
        if (cmd.startsWith('EHLO') || cmd.startsWith('HELO')) sock.write('250 sink\n');
        else if (cmd.startsWith('MAIL FROM')) {
          from = line;
          sock.write('250 OK\n');
        } else if (cmd.startsWith('RCPT TO')) {
          to = line;
          sock.write('250 OK\n');
        } else if (cmd === 'DATA') {
          mode = true;
          sock.write('354 go\n');
        } else if (cmd === 'QUIT') {
          sock.write('221 bye\n');
          sock.end();
        } else sock.write('250 OK\n');
      }
    });
    sock.on('error', () => {});
  })
  .listen(SMTP_PORT, '127.0.0.1');
http
  .createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    res.setHeader('content-type', 'application/json');
    if (u.pathname === '/mail') {
      const to = (u.searchParams.get('to') || '').toLowerCase();
      const items = mail.filter((m) => !to || m.to.toLowerCase().includes(to));
      res.end(JSON.stringify(items.slice(0, 8).map((m) => ({ to: m.to, source: m.source, at: m.at }))));
      return;
    }
    res.end(JSON.stringify({ count: mail.length }));
  })
  .listen(HTTP_PORT, '127.0.0.1');
