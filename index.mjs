import makeWASocket, {
    DisconnectReason,
    useMultiFileAuthState,
    fetchLatestBaileysVersion
} from '@whiskeysockets/baileys';
import pino from 'pino';
import { Boom } from '@hapi/boom';
import fs from 'fs';
import path from 'path';

const SESSION_DIR = path.join(process.cwd(), 'session');
const CONNECT_HOUR = 6;        // Jam 06:00
const DISCONNECT_AFTER_MIN = 10; // Disconnect 10 menit setelah connect

let sock = null;
let connected = false;
let manualMode = false; // kalau true, jangan auto-disconnect

// === Send message via API ===
export async function sendMessage(phone, message) {
    if (!sock || !connected) {
        console.log('[WA] Not connected, cannot send');
        return { success: false, error: 'Not connected' };
    }

    try {
        const jid = phone.replace(/[^0-9]/g, '') + '@s.whatsapp.net';
        await sock.sendMessage(jid, { text: message });
        console.log(`[WA] Sent to ${phone}`);
        return { success: true };
    } catch (err) {
        console.error('[WA] Send error:', err.message);
        return { success: false, error: err.message };
    }
}

// === Connect ===
export async function connect() {
    if (connected) return;

    const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);
    const { version } = await fetchLatestBaileysVersion();

    sock = makeWASocket({
        version,
        auth: state,
        printQRInTerminal: true,
        logger: pino({ level: 'silent' }),
        browser: ['SNR-WA-Bot', 'Chrome', '1.0']
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
            console.log('[WA] SCAN_QR_START');
            console.log(qr);
            console.log('[WA] SCAN_QR_END');
            // Save QR ke file untuk di-render
            try {
                fs.writeFileSync(path.join(process.cwd(), 'qr-latest.txt'), qr);
            } catch (e) { console.error('[WA] QR save error:', e.message); }
        }

        if (connection === 'close') {
            const statusCode = new Boom(lastDisconnect?.error)?.output?.statusCode;
            if (statusCode !== DisconnectReason.loggedOut) {
                console.log('[WA] Connection closed, reconnecting...');
                setTimeout(connect, 5000);
            } else {
                console.log('[WA] Logged out');
                connected = false;
            }
        }

        if (connection === 'open') {
            console.log('[WA] Connected!');
            connected = true;
            console.log('[WA] QR scan complete - session saved');
        }
    });
}

// === Disconnect ===
export function disconnect() {
    if (sock) {
        sock.end();
        sock = null;
    }
    connected = false;
    console.log('[WA] Disconnected');
}

export function isConnected() {
    return connected;
}

// === Schedule ===
function scheduleAutoConnect() {
    const now = new Date();
    const target = new Date(now);
    target.setHours(CONNECT_HOUR, 0, 0, 0);
    if (target <= now) target.setDate(target.getDate() + 1);

    const delay = target - now;
    console.log(`[WA] Auto-connect in ${Math.round(delay / 60000)} minutes (${target.toLocaleString()})`);

    setTimeout(async () => {
        console.log('[WA] Auto-connecting...');
        await connect();

        // Auto disconnect setelah N menit (kecuali manual mode)
        setTimeout(() => {
            if (!manualMode) {
                console.log('[WA] Auto-disconnecting...');
                disconnect();
            }
            scheduleAutoConnect();
        }, DISCONNECT_AFTER_MIN * 60 * 1000);
    }, delay);
}

// === Start ===
console.log('[WA] Baileys WhatsApp Bot started');
console.log(`[WA] Mode: Auto-connect at ${CONNECT_HOUR}:00, disconnect after ${DISCONNECT_AFTER_MIN} min`);

if (!fs.existsSync(SESSION_DIR)) {
    fs.mkdirSync(SESSION_DIR, { recursive: true });
}

scheduleAutoConnect();
