/** Stop only processes that Sage X3 Desk explicitly started and recorded. */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const manifest = path.join(__dirname, 'logs', 'managed-processes.json');
let entries = [];
try { entries = JSON.parse(fs.readFileSync(manifest, 'utf8')); } catch {}

for (const entry of entries) {
  if (entry.serviceName) {
    if (process.platform === 'win32') {
      try {
        execFileSync('net.exe', ['stop', entry.serviceName], { stdio: 'ignore', windowsHide: true });
        console.log(`Stopped owned Windows service ${entry.serviceName}`);
      } catch {
        console.warn(`Could not stop Windows service ${entry.serviceName}; it may require elevated permissions.`);
      }
    }
    continue;
  }
  const pid = Number(entry.pid);
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) continue;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    } else {
      process.kill(pid, 'SIGTERM');
    }
    console.log(`Stopped owned process ${entry.name || ''} (PID ${pid})`);
  } catch {
    // The process may already have exited.
  }
}

try { fs.unlinkSync(manifest); } catch {}
