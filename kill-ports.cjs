/**
 * kill-ports.cjs
 * Kills processes listening on Sage X3 Desk ports before startup/restart.
 * Pass --complete to also stop Ollama AI (11434) for a full clean restart.
 */
const { execSync } = require('child_process');

const isComplete = process.argv.includes('--complete') || process.argv.includes('--all');
const PORTS = isComplete ? [5000, 5001, 5174, 5175, 3000, 11434] : [5000, 5001, 5174, 5175, 3000];
const isWin = process.platform === 'win32';

function killPort(port) {
  try {
    if (isWin) {
      const out = execSync(
        `netstat -ano | findstr ":${port} " | findstr "LISTENING"`,
        { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }
      );
      const pids = new Set();
      for (const line of out.split('\n')) {
        const m = line.trim().match(/(\d+)\s*$/);
        if (m && m[1] !== '0') pids.add(m[1]);
      }
      for (const pid of pids) {
        try {
          execSync(`taskkill /PID ${pid} /F /T`, { stdio: 'ignore', windowsHide: true });
          console.log(`  ✓ Stopped PID ${pid} on port ${port}`);
        } catch { /* already gone */ }
      }
    } else {
      const out = execSync(
        `lsof -ti tcp:${port}`,
        { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }
      );
      for (const pid of out.split('\n').map(s => s.trim()).filter(Boolean)) {
        try {
          execSync(`kill -9 ${pid}`, { stdio: 'ignore' });
          console.log(`  ✓ Stopped PID ${pid} on port ${port}`);
        } catch { /* already gone */ }
      }
    }
  } catch {
    // port not listening
  }
}

console.log(`\n🔄  ${isComplete ? 'Clean complete stop of all services' : 'Clearing server ports'}...`);
for (const port of PORTS) killPort(port);

if (isComplete && isWin) {
  for (const proc of ['ollama.exe', 'ollama app.exe']) {
    try {
      execSync(`taskkill /IM "${proc}" /F`, { stdio: 'ignore', windowsHide: true });
      console.log(`  ✓ Stopped ${proc}`);
    } catch { /* not running */ }
  }
}

// Wait 1.2s for OS to release TCP sockets cleanly
const start = Date.now();
while (Date.now() - start < 1200) { /* spin */ }

console.log('✅  All target services stopped cleanly.\n');
