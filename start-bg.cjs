/**
 * start-bg.cjs
 * Universal, self-healing silent launcher for Sage X3 Desk on ANY Windows/Unix PC.
 * Automatically bootstraps missing node_modules, backend/.env, MongoDB (service or user-mode mongod),
 * Tailscale Funnel, Ollama AI, and the Backend API + Gateways (port 5001).
 */

const { spawn, execSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');

const rootDir = __dirname;
const logsDir = path.join(rootDir, 'logs');
if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir, { recursive: true });
const managedProcessesFile = path.join(logsDir, 'managed-processes.json');

function registerManagedProcess(name, pid) {
  if (!pid) return;
  let processes = [];
  try { processes = JSON.parse(fs.readFileSync(managedProcessesFile, 'utf8')); } catch {}
  processes = processes.filter((entry) => entry.pid !== pid);
  processes.push({ name, pid, startedAt: new Date().toISOString() });
  fs.writeFileSync(managedProcessesFile, JSON.stringify(processes, null, 2));
}

function registerManagedService(name) {
  let processes = [];
  try { processes = JSON.parse(fs.readFileSync(managedProcessesFile, 'utf8')); } catch {}
  if (processes.some((entry) => entry.serviceName === name)) return;
  processes.push({ name: `${name} Windows service`, serviceName: name, startedAt: new Date().toISOString() });
  fs.writeFileSync(managedProcessesFile, JSON.stringify(processes, null, 2));
}

function adoptLegacyBackendIfOwned() {
  if (process.platform !== 'win32') return false;
  try {
    const rows = execSync('netstat -ano -p tcp', { encoding: 'utf8', windowsHide: true }).split(/\r?\n/);
    const listener = rows.find((line) => /:\s*5001\s+.*LISTENING/i.test(line));
    const pid = listener?.trim().match(/(\d+)\s*$/)?.[1];
    if (!pid) return false;
    const startupLog = fs.readFileSync(path.join(logsDir, 'startup.log'), 'utf8');
    const legacyLaunch = new RegExp(`Backend API \\+ Gateways \\(5001\\).*PID ${pid}\\)`);
    if (!legacyLaunch.test(startupLog)) return false;
    registerManagedProcess('Legacy Sage X3 Desk backend (5001)', Number(pid));
    console.log(`Recognized legacy Sage X3 Desk backend PID ${pid}; it is now managed by this tray app`);
    return true;
  } catch {
    return false;
  }
}

function isPortOpen(port, host = '127.0.0.1', timeoutMs = 800) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch {}
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(port, host);
  });
}

async function waitForPort(port, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isPortOpen(port)) return true;
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

function spawnBackground(name, command, args, cwd, logFile) {
  const outFd = fs.openSync(path.join(logsDir, logFile), 'a');
  const child = spawn(command, args, {
    cwd,
    detached: true,
    windowsHide: true,
    shell: false,
    stdio: ['ignore', outFd, outFd],
  });
  child.unref();
  registerManagedProcess(name, child.pid);
  console.log(`  ✓ ${name} running in background (PID ${child.pid}) -> logs/${logFile}`);
}

function hasPackage(pkgName, subDir) {
  return (
    fs.existsSync(path.join(rootDir, 'node_modules', pkgName)) ||
    fs.existsSync(path.join(subDir, 'node_modules', pkgName))
  );
}

function ensureDependencies() {
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const rootOk =
    fs.existsSync(path.join(rootDir, 'node_modules', 'dotenv')) &&
    fs.existsSync(path.join(rootDir, 'node_modules', 'mongoose')) &&
    fs.existsSync(path.join(rootDir, 'node_modules', 'express'));

  if (!rootOk) {
    console.log('  ⏳ Installing workspace dependencies from root...');
    try {
      execSync(`${npmCmd} install --no-audit --no-fund`, {
        cwd: rootDir,
        stdio: 'inherit',
        windowsHide: true,
      });
      console.log('  ✓ Workspace dependencies installed');
    } catch (err) {
      console.warn(`  ⚠ Failed installing workspace dependencies: ${err.message}`);
    }
  }

  const targets = [
    { name: 'backend', dir: path.join(rootDir, 'backend'), pkg: 'dotenv' },
    { name: 'db', dir: path.join(rootDir, 'db'), pkg: 'mongoose' },
    { name: 'ai', dir: path.join(rootDir, 'ai'), pkg: 'tesseract.js' },
  ];

  for (const t of targets) {
    if (fs.existsSync(path.join(t.dir, 'package.json')) && !hasPackage(t.pkg, t.dir)) {
      console.log(`  ⏳ Installing missing ${t.name} dependencies...`);
      try {
        execSync(`${npmCmd} install --no-audit --no-fund`, {
          cwd: t.dir,
          stdio: 'inherit',
          windowsHide: true,
        });
        console.log(`  ✓ ${t.name} dependencies installed`);
      } catch (err) {
        console.warn(`  ⚠ Failed installing ${t.name} dependencies: ${err.message}`);
      }
    }
  }
}

function ensureBackendEnv() {
  const envPath = path.join(rootDir, 'backend', '.env');
  if (fs.existsSync(envPath)) return;
  console.log('  ⏳ Creating default backend/.env...');
  const crypto = require('crypto');
  const jwtSecret = crypto.randomBytes(32).toString('hex');
  const gatewaySecret = crypto.randomBytes(24).toString('hex');
  const defaultEnv = [
    'PORT=5001',
    'NODE_ENV=development',
    'MONGO_URI=mongodb://127.0.0.1:27017/sage_x3_desk',
    `JWT_SECRET=${jwtSecret}`,
    'JWT_EXPIRES_IN=7d',
    'CLIENT_URL=https://sage-x3-desk.vercel.app,http://localhost:5174,http://localhost:5173',
    'SMTP_HOST=',
    'SMTP_PORT=587',
    'SMTP_USER=',
    'SMTP_PASS=',
    'SMTP_FROM="Sage X3 Desk <noreply@sagex3desk.local>"',
    'UPLOAD_DIR=uploads',
    'OLLAMA_BASE_URL=http://localhost:11434',
    'OLLAMA_MODEL=qwen2.5-coder:1.5b',
    'OLLAMA_TIMEOUT_MS=180000',
    `GATEWAY_SECRET=${gatewaySecret}`,
    '',
  ].join('\n');
  fs.writeFileSync(envPath, defaultEnv, 'utf8');
  console.log('  ✓ Default backend/.env created');
}

function findMongodExecutable() {
  if (process.platform !== 'win32') return 'mongod';
  const programFiles = [
    process.env.ProgramFiles || 'C:\\Program Files',
    process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)',
  ];
  for (const pf of programFiles) {
    const base = path.join(pf, 'MongoDB', 'Server');
    if (fs.existsSync(base)) {
      const versions = fs.readdirSync(base).sort().reverse();
      for (const ver of versions) {
        const exe = path.join(base, ver, 'bin', 'mongod.exe');
        if (fs.existsSync(exe)) return exe;
      }
    }
  }
  try {
    const out = execSync('where mongod', { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }).trim();
    if (out) return out.split(/\r?\n/)[0];
  } catch {
    // not in PATH
  }
  return null;
}

function tryStartWindowsService(serviceName) {
  if (process.platform !== 'win32') return false;
  try {
    execSync(`net start ${serviceName}`, { stdio: 'ignore', windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

async function ensureMongoDB() {
  if (await isPortOpen(27017)) {
    console.log('  ✓ MongoDB active on 127.0.0.1:27017');
    return true;
  }

  console.log('  ⏳ MongoDB not listening on 27017 — attempting startup...');
  if (tryStartWindowsService('MongoDB')) registerManagedService('MongoDB');
  if (await waitForPort(27017, 2500)) {
    console.log('  ✓ MongoDB Windows service started (port 27017)');
    return true;
  }

  // Fallback for non-Admin shells or portable MongoDB installations: launch mongod.exe directly
  const mongodExe = findMongodExecutable();
  if (mongodExe) {
    const dataDir = path.join(rootDir, 'db', '.local-data');
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    console.log(`  ⏳ Starting local mongod (${mongodExe}) -> db/.local-data...`);
    spawnBackground(
      'Local MongoDB (27017)',
      mongodExe,
      ['--dbpath', dataDir, '--bind_ip', '127.0.0.1', '--port', '27017'],
      rootDir,
      'mongo.log'
    );
    if (await waitForPort(27017, 8000)) {
      console.log('  ✓ Local MongoDB listening on 127.0.0.1:27017');
      return true;
    }
  }

  console.warn('  ⚠ MongoDB could not be started automatically. Backend will still boot and retry every 5s.');
  return false;
}

async function main() {
  console.log(`🚀  [${new Date().toISOString()}] Starting Sage X3 Desk infrastructure...`);

  // 1. Auto-bootstrap missing dependencies & backend/.env
  ensureDependencies();
  ensureBackendEnv();

  // 2. Ensure MongoDB is listening on 27017 (Windows service or user-mode mongod)
  await ensureMongoDB();

  // 3. Ensure Tailscale service & Funnel
  tryStartWindowsService('TailscaleIPN');
  try {
    execSync(`"${process.execPath}" "${path.join(rootDir, 'tailscale-setup.cjs')}"`, {
      stdio: 'inherit',
      windowsHide: true,
    });
  } catch (err) {
    console.warn(`  ⚠ Tailscale setup skipped: ${err.message}`);
  }

  // Start the backend only when its port is free. Never kill an unrelated
  // process just to make startup appear successful.
  if (await isPortOpen(5001)) {
    adoptLegacyBackendIfOwned();
    console.log('  Backend already listening on port 5001; leaving it running');
  } else {
    spawnBackground('Backend API + Gateways (5001)', process.execPath, ['server.js'], path.join(rootDir, 'backend'), 'backend.log');
  }

  // 5. Warm up Ollama AI asynchronously in background (never block backend startup for 30s)
  try {
    const res = await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(1000) });
    if (res.ok) {
      console.log('  ✓ Local Ollama AI active on port 11434');
    }
  } catch {
    spawnBackground('X3 AI Warmup (11434)', process.execPath, [path.join(rootDir, 'ai', 'start-ai.cjs')], rootDir, 'ai.log');
  }

  if (await waitForPort(5001, 30000)) {
    console.log('  ✓ Backend verified listening on http://127.0.0.1:5001');
  } else {
    console.warn('  Port 5001 did not open within 30s; inspect logs/backend.log and logs/startup-error.log');
  }

  // 6. Optional: start local frontend if requested via argument
  if (process.argv.includes('--with-frontend') || process.argv.includes('--all')) {
    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    spawnBackground('Frontend Vite Dev (5174)', npmCmd, ['run', 'dev', '--', '--port', '5174'], path.join(rootDir, 'frontend'), 'frontend.log');
  }

  console.log('✅  Sage X3 Desk startup sequence finished.\n');
}

main().catch((err) => {
  console.error('Startup error:', err);
});
