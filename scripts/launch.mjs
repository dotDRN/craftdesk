#!/usr/bin/env node
/**
 * Unified, zero-setup local launcher for Local AI Writing Studio.
 *
 * Runs both the Python FastAPI backend and the Tauri desktop shell (or Vite web app)
 * inside a single terminal with merged, color-prefixed logs, automatic first-run
 * environment bootstrapping, port conflict handling, and clean process-tree shutdown.
 */

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const BACKEND_DIR = path.join(REPO_ROOT, 'backend');
const FRONTEND_DIR = path.join(REPO_ROOT, 'frontend');
const IS_WIN = process.platform === 'win32';
const FRONTEND_PORT = 5173;
const DEFAULT_BACKEND_PORT = 8000;

const USE_COLOR = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const ANSI = {
  reset: USE_COLOR ? '\x1b[0m' : '',
  bold: USE_COLOR ? '\x1b[1m' : '',
  dim: USE_COLOR ? '\x1b[2m' : '',
  red: USE_COLOR ? '\x1b[31m' : '',
  green: USE_COLOR ? '\x1b[32m' : '',
  yellow: USE_COLOR ? '\x1b[33m' : '',
  cyan: USE_COLOR ? '\x1b[36m' : '',
  brightCyan: USE_COLOR ? '\x1b[96m' : '',
};

function formatLine(prefix, color, message) {
  return `${color}${prefix}${ANSI.reset} ${message}\n`;
}

const log = {
  studio: (msg) => process.stdout.write(formatLine('[studio]', `${ANSI.bold}${ANSI.brightCyan}`, msg)),
  warn: (msg) => process.stdout.write(formatLine('[warn]', ANSI.yellow, msg)),
  error: (msg) => process.stderr.write(formatLine('[error]', ANSI.red, msg)),
};

function printHelp() {
  const helpText = `
Local AI Writing Studio — Unified Launcher

Usage:
  node scripts/launch.mjs [desktop|web] [options]

Modes:
  desktop          Launch FastAPI backend + native Tauri desktop window (default)
                   (Automatically falls back to web mode if Rust/Cargo is missing)
  web              Launch FastAPI backend + Vite dev server for browser use

Options:
  --desktop        Force desktop mode
  --web            Force web browser mode
  --no-reload      Disable uvicorn --reload
  --setup-only     Prepare .env, backend .venv, and frontend node_modules, then exit
  --port <number>  Preferred backend port (default: 8000; auto-increments if busy)
  --no-open        Do not automatically open the browser in web mode
  -h, --help       Show this help message

Examples:
  run-desktop.bat
  .\\run-desktop.ps1 --web
  ./run-desktop.sh --setup-only
  node scripts/launch.mjs web --port 8010 --no-open
`.trimStart();
  process.stdout.write(helpText);
}

function parseArgs(argv) {
  const options = {
    mode: 'desktop',
    reload: true,
    setupOnly: false,
    port: DEFAULT_BACKEND_PORT,
    openBrowser: true,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      options.help = true;
    } else if (arg === 'desktop' || arg === '--desktop') {
      options.mode = 'desktop';
    } else if (arg === 'web' || arg === '--web') {
      options.mode = 'web';
    } else if (arg === '--no-reload') {
      options.reload = false;
    } else if (arg === '--setup-only') {
      options.setupOnly = true;
    } else if (arg === '--no-open') {
      options.openBrowser = false;
    } else if (arg === '--port') {
      const raw = argv[i + 1];
      if (!raw) {
        throw new Error('Missing value for --port');
      }
      i += 1;
      options.port = parsePort(raw);
    } else if (arg.startsWith('--port=')) {
      options.port = parsePort(arg.slice('--port='.length));
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

function parsePort(raw) {
  const port = Number.parseInt(raw, 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid port number: ${raw}`);
  }
  return port;
}

function buildChildEnv() {
  const env = { ...process.env, PYTHONUNBUFFERED: '1' };
  const cargoBin = path.join(os.homedir(), '.cargo', 'bin');
  if (fs.existsSync(cargoBin)) {
    const pathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
    const currentPath = env[pathKey] || '';
    const entries = currentPath.split(path.delimiter).map((p) => p.toLowerCase());
    if (!entries.includes(cargoBin.toLowerCase())) {
      env[pathKey] = currentPath ? `${cargoBin}${path.delimiter}${currentPath}` : cargoBin;
    }
  }
  return env;
}

function runSyncCommand(cmd, args, opts = {}) {
  const needsShell = opts.shell ?? (IS_WIN && !cmd.toLowerCase().endsWith('.exe'));
  return spawnSync(cmd, args, {
    windowsHide: true,
    ...opts,
    shell: needsShell,
  });
}

function hasCommand(cmd, env, versionArgs = ['--version']) {
  const res = runSyncCommand(cmd, versionArgs, {
    env,
    stdio: 'ignore',
  });
  return !res.error && res.status === 0;
}

function findSystemPython(env) {
  const candidates = IS_WIN
    ? [
        { cmd: 'py', prefixArgs: ['-3'] },
        { cmd: 'python', prefixArgs: [] },
        { cmd: 'python3', prefixArgs: [] },
      ]
    : [
        { cmd: 'python3', prefixArgs: [] },
        { cmd: 'python', prefixArgs: [] },
      ];

  for (const candidate of candidates) {
    const res = runSyncCommand(
      candidate.cmd,
      [...candidate.prefixArgs, '-c', 'import sys; print(f"{sys.version_info[0]}.{sys.version_info[1]}")'],
      { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    );
    if (res.error || res.status !== 0) continue;
    const parts = (res.stdout || '').trim().split('.');
    const major = Number.parseInt(parts[0], 10);
    const minor = Number.parseInt(parts[1], 10);
    if (major === 3 && minor >= 11) {
      return candidate;
    }
  }
  return null;
}

function parsePyprojectDependencies(pyprojectPath) {
  if (!fs.existsSync(pyprojectPath)) return [];
  const raw = fs.readFileSync(pyprojectPath, 'utf8');
  const match = raw.match(/dependencies\s*=\s*\[([\s\S]*?)\]/);
  if (!match) return [];
  const deps = [];
  for (const item of match[1].matchAll(/["']([^"']+)["']/g)) {
    const dep = item[1].trim();
    if (dep) deps.push(dep);
  }
  return deps;
}

function ensureEnvFile() {
  const backendEnv = path.join(BACKEND_DIR, '.env');
  const rootEnv = path.join(REPO_ROOT, '.env');
  const exampleEnv = path.join(REPO_ROOT, '.env.example');

  if (!fs.existsSync(backendEnv) && !fs.existsSync(rootEnv) && fs.existsSync(exampleEnv)) {
    fs.copyFileSync(exampleEnv, backendEnv);
    log.studio('Created backend/.env from .env.example');
  }
}

function getBackendVenvPaths() {
  if (IS_WIN) {
    return {
      python: path.join(BACKEND_DIR, '.venv', 'Scripts', 'python.exe'),
      uvicorn: path.join(BACKEND_DIR, '.venv', 'Scripts', 'uvicorn.exe'),
    };
  }
  return {
    python: path.join(BACKEND_DIR, '.venv', 'bin', 'python'),
    uvicorn: path.join(BACKEND_DIR, '.venv', 'bin', 'uvicorn'),
  };
}

function ensureBackendReady(env) {
  const { python: venvPython, uvicorn: venvUvicorn } = getBackendVenvPaths();
  if (fs.existsSync(venvPython) && fs.existsSync(venvUvicorn)) {
    return venvPython;
  }

  log.studio('Setting up Python backend environment (first-time setup)...');

  if (hasCommand('uv', env)) {
    const syncRes = runSyncCommand('uv', ['sync'], {
      cwd: BACKEND_DIR,
      env,
      stdio: 'inherit',
    });
    if (syncRes.status !== 0) {
      throw new Error('Failed to create backend virtual environment with `uv sync`.');
    }
    if (fs.existsSync(venvPython)) {
      return venvPython;
    }
  }

  const sysPy = findSystemPython(env);
  if (!sysPy) {
    log.error('Python 3.11+ or `uv` is required to set up the backend.');
    log.error('Install uv (https://docs.astral.sh/uv/) or Python 3.14 (https://www.python.org/downloads/) and re-run.');
    process.exit(1);
  }

  const venvRes = runSyncCommand(sysPy.cmd, [...sysPy.prefixArgs, '-m', 'venv', '.venv'], {
    cwd: BACKEND_DIR,
    env,
    stdio: 'inherit',
  });
  if (venvRes.status !== 0 || !fs.existsSync(venvPython)) {
    throw new Error('Failed to create Python virtual environment in backend/.venv.');
  }

  const deps = parsePyprojectDependencies(path.join(BACKEND_DIR, 'pyproject.toml'));
  if (deps.length > 0) {
    log.studio('Installing backend Python dependencies...');
    const pipRes = runSyncCommand(venvPython, ['-m', 'pip', 'install', ...deps], {
      cwd: BACKEND_DIR,
      env,
      shell: false,
      stdio: 'inherit',
    });
    if (pipRes.status !== 0) {
      throw new Error('Failed to install backend Python dependencies via pip.');
    }
  }

  return venvPython;
}

function ensureFrontendReady(mode, env) {
  const binExt = IS_WIN ? '.cmd' : '';
  const viteBin = path.join(FRONTEND_DIR, 'node_modules', '.bin', `vite${binExt}`);
  const tauriBin = path.join(FRONTEND_DIR, 'node_modules', '.bin', `tauri${binExt}`);

  const hasVite = fs.existsSync(viteBin);
  const hasTauri = mode !== 'desktop' || fs.existsSync(tauriBin);

  if (hasVite && hasTauri) {
    return;
  }

  log.studio('Installing frontend dependencies (first-time setup)...');
  const installRes = runSyncCommand('npm', ['install'], {
    cwd: FRONTEND_DIR,
    env,
    stdio: 'inherit',
  });
  if (installRes.status !== 0) {
    throw new Error('Failed to install frontend dependencies with `npm install`.');
  }
}

function readEnvValue(key, env) {
  if (env[key] && env[key].trim()) {
    return env[key].trim();
  }
  for (const filePath of [path.join(BACKEND_DIR, '.env'), path.join(REPO_ROOT, '.env')]) {
    if (!fs.existsSync(filePath)) continue;
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const k = trimmed.slice(0, eqIdx).trim();
      if (k === key) {
        const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
        if (val) return val;
      }
    }
  }
  return null;
}

function checkOllamaAvailability(env) {
  const baseUrl = (readEnvValue('OLLAMA_URL', env) || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  let parsed;
  try {
    parsed = new URL(`${baseUrl}/api/tags`);
  } catch {
    return Promise.resolve();
  }

  const client = parsed.protocol === 'https:' ? https : http;
  return new Promise((resolve) => {
    const req = client.get(parsed, { timeout: 600 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
          try {
            const json = JSON.parse(body);
            const count = Array.isArray(json.models) ? json.models.length : 0;
            if (count > 0) {
              log.studio(`Ollama connected (${count} local model${count === 1 ? '' : 's'} ready).`);
            } else {
              log.studio('Ollama connected, but no models pulled yet. Tip: `ollama pull qwen3:8b` & `ollama pull nomic-embed-text`.');
            }
          } catch {
            log.studio(`Ollama connected at ${baseUrl}.`);
          }
        } else {
          log.warn(`Ollama responded with HTTP ${res.statusCode} at ${baseUrl}. AI features can still be configured in Settings.`);
        }
        resolve();
      });
    });

    req.on('timeout', () => {
      req.destroy();
      log.studio('Ollama not detected locally — editor works offline; start Ollama or configure a provider in Settings for AI.');
      resolve();
    });

    req.on('error', () => {
      log.studio('Ollama not detected locally — editor works offline; start Ollama or configure a provider in Settings for AI.');
      resolve();
    });
  });
}

function isPortFree(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', (err) => {
      if (host !== '127.0.0.1' && (err.code === 'EAFNOSUPPORT' || err.code === 'EADDRNOTAVAIL')) {
        resolve(true);
      } else {
        resolve(false);
      }
    });
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, host);
  });
}

async function findAvailableBackendPort(preferredPort) {
  for (let offset = 0; offset <= 25; offset += 1) {
    const candidate = preferredPort + offset;
    if (candidate > 65535) break;
    if (await isPortFree(candidate, '127.0.0.1')) {
      return candidate;
    }
  }
  throw new Error(`No available backend port found in range ${preferredPort}-${Math.min(65535, preferredPort + 25)}.`);
}

async function ensureFrontendPortFree() {
  const freeV4 = await isPortFree(FRONTEND_PORT, '127.0.0.1');
  const freeV6 = await isPortFree(FRONTEND_PORT, '::1');
  if (!freeV4 || !freeV6) {
    throw new Error(
      `Port ${FRONTEND_PORT} is already in use (required by Vite/Tauri dev server). Stop the process using port ${FRONTEND_PORT} and try again.`,
    );
  }
}

function pipePrefixedOutput(stream, prefix, color) {
  if (!stream) return;
  let buffer = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.trim().length > 0) {
        process.stdout.write(formatLine(prefix, color, line));
      }
    }
  });
  stream.on('end', () => {
    if (buffer.trim().length > 0) {
      process.stdout.write(formatLine(prefix, color, buffer));
      buffer = '';
    }
  });
}

function pollHttpReady(url, signal, intervalMs = 250) {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(false);
      return;
    }

    let timer = null;
    const onAbort = () => {
      if (timer) clearTimeout(timer);
      resolve(false);
    };
    signal.addEventListener('abort', onAbort, { once: true });

    const attempt = () => {
      if (signal.aborted) {
        resolve(false);
        return;
      }
      const req = http.get(url, { timeout: 1000 }, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode >= 200 && res.statusCode < 400) {
          signal.removeEventListener('abort', onAbort);
          resolve(true);
        } else {
          timer = setTimeout(attempt, intervalMs);
        }
      });
      req.on('timeout', () => {
        req.destroy();
        timer = setTimeout(attempt, intervalMs);
      });
      req.on('error', () => {
        timer = setTimeout(attempt, intervalMs);
      });
    };

    attempt();
  });
}

function openBrowserUrl(url) {
  if (IS_WIN) {
    spawn('cmd', ['/c', 'start', '', url], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    }).unref();
  } else if (process.platform === 'darwin') {
    spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  }
}

function killProcessTree(child) {
  if (!child || !child.pid || child.exitCode !== null || child.killed) {
    return;
  }
  if (IS_WIN) {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    return;
  }

  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    try {
      child.kill('SIGTERM');
    } catch {
      // Process already exited
    }
  }
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (err) {
    log.error(err.message);
    printHelp();
    process.exit(2);
  }

  if (options.help) {
    printHelp();
    process.exit(0);
  }

  const childEnv = buildChildEnv();
  let mode = options.mode;

  log.studio('Preparing Local AI Writing Studio...');

  ensureEnvFile();
  const venvPython = ensureBackendReady(childEnv);

  if (mode === 'desktop' && !options.setupOnly && !hasCommand('cargo', childEnv)) {
    log.warn('Rust/Cargo was not found — native desktop shell requires Rust (https://rustup.rs).');
    log.warn('Falling back to Web Browser mode so you can run the app immediately.');
    mode = 'web';
  }

  ensureFrontendReady(mode, childEnv);
  await checkOllamaAvailability(childEnv);

  if (options.setupOnly) {
    const launcherHint = IS_WIN ? 'run-desktop.bat' : './run-desktop.sh';
    log.studio(`Setup complete! Run ${launcherHint} to launch.`);
    process.exit(0);
  }

  const backendPort = await findAvailableBackendPort(options.port);
  if (backendPort !== options.port) {
    log.studio(`Port ${options.port} is in use; using port ${backendPort} for backend.`);
  }
  await ensureFrontendPortFree();

  if (mode === 'desktop') {
    const tauriDebugDir = path.join(FRONTEND_DIR, 'src-tauri', 'target', 'debug');
    if (!fs.existsSync(tauriDebugDir)) {
      log.studio('First-time Rust desktop build detected — initial compile may take 1-2 minutes (subsequent launches are fast).');
    }
  }

  const backendOrigin = `http://127.0.0.1:${backendPort}`;
  const frontendTag = mode === 'desktop' ? '[desktop]' : '[web]';

  log.studio(`Starting backend (${backendOrigin}) and ${mode === 'desktop' ? 'desktop window' : 'web UI'} in single terminal...`);

  const uvicornArgs = [
    '-m',
    'uvicorn',
    'app.main:app',
    '--host',
    '127.0.0.1',
    '--port',
    String(backendPort),
  ];
  if (options.reload) {
    uvicornArgs.push('--reload');
  }

  const backendChild = spawn(venvPython, uvicornArgs, {
    cwd: BACKEND_DIR,
    env: childEnv,
    shell: false,
    windowsHide: true,
    detached: !IS_WIN,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  pipePrefixedOutput(backendChild.stdout, '[backend]', ANSI.cyan);
  pipePrefixedOutput(backendChild.stderr, '[backend]', ANSI.cyan);

  const frontendEnv = {
    ...childEnv,
    WRITING_STUDIO_PORT: String(backendPort),
    VITE_API_ORIGIN: backendOrigin,
  };
  const npmArgs = mode === 'desktop' ? ['run', 'tauri', 'dev'] : ['run', 'dev'];
  const frontendChild = spawn('npm', npmArgs, {
    cwd: FRONTEND_DIR,
    env: frontendEnv,
    shell: IS_WIN,
    windowsHide: true,
    detached: !IS_WIN,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  pipePrefixedOutput(frontendChild.stdout, frontendTag, ANSI.green);
  pipePrefixedOutput(frontendChild.stderr, frontendTag, ANSI.green);

  const abortController = new AbortController();
  let shuttingDown = false;

  const shutdown = (exitCode = 0, reason = null) => {
    if (shuttingDown) return;
    shuttingDown = true;
    abortController.abort();

    if (reason) {
      log.studio(reason);
    }

    killProcessTree(frontendChild);
    killProcessTree(backendChild);

    setTimeout(() => {
      process.exit(exitCode);
    }, 150);
  };

  process.on('SIGINT', () => shutdown(0, 'Shutting down Local AI Writing Studio...'));
  process.on('SIGTERM', () => shutdown(0, 'Shutting down Local AI Writing Studio...'));

  frontendChild.on('error', (err) => {
    if (!shuttingDown) {
      log.error(`Failed to start ${mode} process: ${err.message}`);
      shutdown(1);
    }
  });

  backendChild.on('error', (err) => {
    if (!shuttingDown) {
      log.error(`Failed to start backend server: ${err.message}`);
      shutdown(1);
    }
  });

  frontendChild.on('exit', (code) => {
    if (!shuttingDown) {
      const msg =
        mode === 'desktop'
          ? 'Desktop window closed — shutting down backend...'
          : 'Frontend exited — shutting down backend...';
      shutdown(code ?? 0, msg);
    }
  });

  backendChild.on('exit', (code) => {
    if (!shuttingDown) {
      log.error(`Backend server stopped unexpectedly (exit code ${code ?? 'unknown'}).`);
      shutdown(code && code !== 0 ? code : 1);
    }
  });

  pollHttpReady(`${backendOrigin}/health`, abortController.signal).then((ready) => {
    if (ready && !shuttingDown) {
      log.studio(`Backend ready at ${backendOrigin} (API docs: ${backendOrigin}/docs)`);
    }
  });

  if (mode === 'web') {
    const appUrl = `http://localhost:${FRONTEND_PORT}`;
    pollHttpReady(appUrl, abortController.signal).then((ready) => {
      if (ready && !shuttingDown) {
        log.studio(`App ready at ${appUrl}`);
        if (options.openBrowser) {
          openBrowserUrl(appUrl);
        }
      }
    });
  }
}

main().catch((err) => {
  log.error(err?.message || String(err));
  process.exit(1);
});
