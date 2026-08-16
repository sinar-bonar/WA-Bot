import { sendMessage, connect, disconnect, isConnected } from './index.mjs';
import http from 'http';
import fs from 'fs';
import path from 'path';
import QRCode from 'qrcode';

const PORT = 3456;
const QR_FILE = path.join(process.cwd(), 'qr-latest.txt');

function renderQR(req, res) {
    try {
        if (!fs.existsSync(QR_FILE)) {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            return res.end('No QR available. Trigger /connect first.');
        }
        const qr = fs.readFileSync(QR_FILE, 'utf8').trim();
        QRCode.toBuffer(qr, { width: 300, margin: 2 }, (err, buf) => {
            if (err) {
                res.writeHead(500, { 'Content-Type': 'text/plain' });
                return res.end('QR render error: ' + err.message);
            }
            res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
            return res.end(buf);
        });
    } catch (e) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('QR error: ' + e.message);
    }
}

const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${PORT}`);

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        return res.end();
    }

    // QR page (auto-refresh)
    if (url.pathname === '/qr') {
        res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
        return res.end(`<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Scan QR — WA Bot</title>
<style>
  body { background:#0f0f11; color:#e4e4e7; font-family:-apple-system,'Segoe UI',sans-serif; display:flex; align-items:center; justify-content:center; min-height:100vh; margin:0; }
  .box { text-align:center; }
  h2 { margin-bottom:4px; } p { color:#909296; font-size:14px; margin-bottom:16px; }
  img { width:300px; height:300px; border-radius:12px; border:1px solid #373a40; background:#fff; padding:8px; }
</style>
</head>
<body>
<div class="box">
  <h2>WhatsApp <span style="color:#007AFF">Link Device</span></h2>
  <p>Buka WhatsApp → Settings → Linked Devices → Link a Device</p>
  <img src="/qr.png" id="qrcode">
  <p id="status">...</p>
</div>
<script>
setInterval(function(){ document.getElementById('qrcode').src = '/qr.png?t=' + Date.now(); }, 5000);
setInterval(function(){
  fetch('/status').then(r=>r.json()).then(d=>{
    document.getElementById('status').textContent = d.connected ? '✅ Terhubung!' : 'Menunggu scan...';
    if (d.connected) document.getElementById('qrcode').style.display = 'none';
  }).catch(()=>{});
}, 3000);
</script>
</body>
</html>`);
    }

    // QR image
    if (url.pathname === '/qr.png') {
        return renderQR(req, res);
    }

    // Health check
    if (url.pathname === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ status: 'ok', connected: isConnected() }));
    }

    // Status
    if (url.pathname === '/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ connected: isConnected() }));
    }

    // Send message: POST /send { "phone": "62xxx", "message": "text" }
    if (url.pathname === '/send' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const { phone, message } = JSON.parse(body);
                if (!phone || !message) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    return res.end(JSON.stringify({ error: 'phone and message required' }));
                }
                const result = await sendMessage(phone, message);
                res.writeHead(result.success ? 200 : 500, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify(result));
            } catch (err) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ error: err.message }));
            }
        });
        return;
    }

    // Manual connect
    if (url.pathname === '/connect' && req.method === 'POST') {
        await connect();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ connected: isConnected() }));
    }

    // Manual disconnect
    if (url.pathname === '/disconnect' && req.method === 'POST') {
        disconnect();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ connected: isConnected() }));
    }

    res.writeHead(404);
    res.end('Not Found');
});

server.listen(PORT, () => {
    console.log(`[API] Server running on http://localhost:${PORT}`);
    console.log(`[API] Endpoints:`);
    console.log(`  GET  /health    - Health check`);
    console.log(`  GET  /status    - Connection status`);
    console.log(`  POST /send      - Send message {phone, message}`);
    console.log(`  POST /connect   - Manual connect`);
    console.log(`  POST /disconnect - Manual disconnect`);
});
