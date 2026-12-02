#!/usr/bin/env node
/**
 * Starts the YOS core API so phones on the same Wi-Fi can reach it, then prints
 * the address to enter in the app's "Server connection" panel.
 *
 * Usage:  node start_yos_lan.js        (PORT=3002 to use another port)
 */
'use strict';

const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const CORE_DIR = path.join(__dirname, 'yos-core');
const SERVER_ENTRY = path.join(CORE_DIR, 'dist', 'src', 'server.js');
const PORT = Number(process.env.PORT) || 3001;
const API_URL = (ip) => `http://${ip}:${PORT}/api`;

/** Wi-Fi address if the laptop is on one, otherwise a wired LAN address. */
function pickLanAddress() {
  const candidates = [];
  for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
    for (const address of addresses || []) {
      if (address.internal || (address.family !== 'IPv4' && address.family !== 4)) continue;
      if (address.address.startsWith('169.254.')) continue;
      const wireless = /wi-?fi|wlan|wireless/i.test(name);
      const wired = /ethernet|eth|lan/i.test(name);
      candidates.push({ name, address: address.address, score: wireless ? 2 : wired ? 1 : 0 });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0] || null;
}

/** The YOS health payload, or null when nothing healthy answers. */
function health(host) {
  return new Promise((resolve) => {
    const request = http.get(
      { host, port: PORT, path: '/api/health', timeout: 1500 },
      (response) => {
        let body = '';
        response.on('data', (chunk) => { body += chunk; });
        response.on('end', () => {
          try {
            resolve(response.statusCode === 200 ? JSON.parse(body) : null);
          } catch {
            resolve(null);
          }
        });
      }
    );
    request.on('timeout', () => { request.destroy(); resolve(null); });
    request.on('error', () => resolve(null));
  });
}

function isListening(host) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port: PORT, timeout: 1000 });
    const done = (open) => { socket.destroy(); resolve(open); };
    socket.on('connect', () => done(true));
    socket.on('timeout', () => done(false));
    socket.on('error', () => done(false));
  });
}

async function waitForHealth(host, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  do {
    const payload = await health(host);
    if (payload) return payload;
    await new Promise((resolve) => setTimeout(resolve, 500));
  } while (Date.now() < deadline);
  return null;
}

function banner(lan) {
  const line = '='.repeat(64);
  console.log('');
  console.log(line);
  console.log('  YOS is starting for your phone');
  console.log(line);
  console.log(`  Adapter      : ${lan.name}`);
  console.log(`  LAN address  : ${lan.address}`);
  console.log('');
  console.log(`  App address  : ${API_URL(lan.address)}`);
  console.log('');
  console.log('  Phone and laptop must be on the same Wi-Fi network.');
  console.log('  Demo sign-in : admin / Yafra2026!');
  console.log('  Stop the API : Ctrl+C');
  console.log(line);
  console.log('');
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  return result.status === 0;
}

async function main() {
  if (!fs.existsSync(SERVER_ENTRY)) {
    console.log('[YOS] Building the core API (first run)...');
    if (!run('npm', ['run', 'build'], CORE_DIR)) {
      console.error('[YOS] Build failed. Run "npm install && npm run build" in yos-core.');
      process.exit(1);
    }
  }

  const lan = pickLanAddress();
  if (!lan) {
    console.error('[YOS] No LAN address found. Connect the laptop to Wi-Fi and run this again.');
    process.exit(1);
  }
  banner(lan);

  if (await health(lan.address)) {
    console.log('[YOS] An API is already serving on your network. Nothing else to start.');
    return;
  }

  // Anything else holding the port would either block our bind or share the
  // SQLite database with a second server, so stop instead of starting a copy.
  if ((await health('127.0.0.1')) || (await isListening('127.0.0.1'))) {
    console.error(`[YOS] Port ${PORT} is already taken on this machine, but not reachable from the phone.`);
    console.error(`[YOS] Close that program (netstat -ano | findstr :${PORT}) and run this again,`);
    console.error(`[YOS] or use another port:  PORT=${PORT + 1} node start_yos_lan.js`);
    process.exit(1);
  }

  console.log(`[YOS] Starting the core API on all interfaces, port ${PORT} ...`);
  const env = { ...process.env, PORT: String(PORT) };
  // Some launchers preload a Node patch through NODE_OPTIONS that forces
  // servers onto 127.0.0.1, which phones cannot reach.
  delete env.NODE_OPTIONS;

  const api = spawn(process.execPath, [SERVER_ENTRY], {
    cwd: CORE_DIR,
    env,
    stdio: 'inherit',
  });

  let stopping = false;
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      stopping = true;
      api.kill();
    });
  }

  api.on('error', (error) => {
    console.error('[YOS] Could not start the core API:', error.message);
    process.exit(1);
  });

  api.on('exit', (code, signal) => {
    if (stopping) process.exit(0);
    console.error(signal
      ? `[YOS] The core API was stopped (${signal}).`
      : `[YOS] The core API stopped with exit code ${code}.`);
    process.exit(code ?? 1);
  });

  if (!(await waitForHealth('127.0.0.1', 25000))) {
    console.error('[YOS] The API did not answer within 25 seconds. Check the output above.');
    api.kill();
    process.exit(1);
  }

  console.log('');
  if (await waitForHealth(lan.address, 8000)) {
    console.log(`[YOS] API is reachable from your phone: ${API_URL(lan.address)}`);
    console.log('[YOS] Leave this window open while you test.');
  } else {
    console.log(`[YOS] Warning: ${API_URL(lan.address)} did not answer.`);
    console.log('[YOS] Allow node.exe through Windows Firewall, or use the Mobile Hotspot fallback.');
  }
}

main().catch((error) => {
  console.error('[YOS] Startup failed:', error);
  process.exit(1);
});
