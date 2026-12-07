import { spawn } from 'node:child_process';
import http from 'node:http';

const rootDir = process.cwd();
const isWindows = process.platform === 'win32';
const npxCmd = isWindows ? 'npx.cmd' : 'npx';
const DEV_URL = 'http://localhost:5173';

function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timed out waiting for ${url}`));
        } else {
          setTimeout(attempt, 250);
        }
      });
    };
    attempt();
  });
}

function runCommand(cmd, args, extraEnv = {}) {
  const cleanEnv = { ...process.env, ...extraEnv };
  delete cleanEnv.ELECTRON_RUN_AS_NODE;
  return spawn(cmd, args, {
    cwd: rootDir,
    stdio: 'inherit',
    shell: isWindows,
    env: cleanEnv
  });
}

async function main() {
  const initialBuild = runCommand(npxCmd, ['tsc', '-p', 'tsconfig.electron.json']);
  await new Promise((resolve, reject) => {
    initialBuild.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Electron TypeScript build failed with code ${code}`));
    });
  });

  const children = [];
  const shutdown = () => {
    for (const child of children) {
      if (!child.killed) {
        child.kill();
      }
    }
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  const tscWatch = runCommand(npxCmd, ['tsc', '-p', 'tsconfig.electron.json', '--watch', '--preserveWatchOutput']);
  const viteProc = runCommand(npxCmd, ['vite', '--port', '5173']);
  children.push(tscWatch, viteProc);

  await waitForServer(DEV_URL);

  const electronProc = runCommand(npxCmd, ['electron', '.'], {
    VITE_DEV_SERVER_URL: DEV_URL
  });
  children.push(electronProc);

  electronProc.on('exit', () => {
    shutdown();
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
