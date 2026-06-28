const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

function findNewestRceditInCache(cacheRoot) {
  if (!cacheRoot || !fs.existsSync(cacheRoot)) return null;
  var newest = null;
  var stack = [cacheRoot];
  while (stack.length) {
    var dir = stack.pop();
    var entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { continue; }
    entries.forEach(function(entry) {
      var fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
        return;
      }
      if (entry.isFile() && entry.name.toLowerCase() === 'rcedit-x64.exe') {
        var stat = fs.statSync(fullPath);
        if (!newest || stat.mtimeMs > newest.mtimeMs) newest = { path: fullPath, mtimeMs: stat.mtimeMs };
      }
    });
  }
  return newest && newest.path;
}

function resolveRcedit(projectDir) {
  var candidates = [
    path.join(projectDir, 'node_modules', 'rcedit', 'bin', 'rcedit-x64.exe')
  ];
  var localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    var cached = findNewestRceditInCache(path.join(localAppData, 'electron-builder', 'Cache', 'winCodeSign'));
    if (cached) candidates.push(cached);
  }
  candidates.push(path.join(projectDir, 'node_modules', 'electron-winstaller', 'vendor', 'rcedit.exe'));
  var hit = candidates.find(function(candidate) { return candidate && fs.existsSync(candidate); });
  if (!hit) throw new Error('No usable rcedit executable was found for Mineradio icon injection.');
  return hit;
}

function assertContains(filePath, needle, message) {
  const text = fs.readFileSync(filePath, 'utf8');
  if (!text.includes(needle)) {
    throw new Error(`${message}: ${filePath}`);
  }
  return text;
}

function assertNotContains(filePath, needle, message) {
  const text = fs.readFileSync(filePath, 'utf8');
  if (text.includes(needle)) {
    throw new Error(`${message}: ${filePath}`);
  }
  return text;
}

function verifyPackagedSecurityBoundaries(appOutDir) {
  const appRoot = path.join(appOutDir, 'resources', 'app');
  const mainPath = path.join(appRoot, 'desktop', 'main.js');
  const serverPath = path.join(appRoot, 'server.js');
  const indexPath = path.join(appRoot, 'public', 'index.html');

  assertContains(mainPath, "sandbox: true", 'Packaged desktop windows must keep Chromium sandbox enabled');
  assertContains(mainPath, "attachTrustedNavigationGuards(mainWindow, port);", 'Packaged main window must guard in-app navigation');
  assertContains(serverPath, "const HOST = process.env.HOST || '127.0.0.1';", 'Packaged server must default to localhost only');
  assertContains(serverPath, "throw updateError('UPDATE_DIGEST_MISSING', 'Update digest is required');", 'Packaged installer download must require update digests');
  assertContains(serverPath, "Content-Security-Policy", 'Packaged server must emit CSP and security headers');
  assertNotContains(indexPath, "import('https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2')", 'Packaged renderer must not execute remote AI model scripts');
}

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;

  const appName = context.packager.appInfo.productFilename || 'Mineradio';
  const exePath = path.join(context.appOutDir, `${appName}.exe`);
  const iconPath = path.join(context.packager.info.buildResourcesDir, 'icon.ico');
  const rceditPath = resolveRcedit(context.packager.projectDir);

  if (!fs.existsSync(exePath)) throw new Error(`Mineradio executable was not found: ${exePath}`);
  if (!fs.existsSync(iconPath)) throw new Error(`Mineradio icon was not found: ${iconPath}`);

  const version = context.packager.appInfo.version;
  console.log(`  • injecting Mineradio resources  rcedit=${rceditPath}`);
  execFileSync(rceditPath, [
    exePath,
    '--set-icon', iconPath,
    '--set-version-string', 'FileDescription', 'Mineradio',
    '--set-version-string', 'ProductName', 'Mineradio',
    '--set-version-string', 'CompanyName', 'Mineradio',
    '--set-version-string', 'OriginalFilename', `${appName}.exe`,
    '--set-file-version', version,
    '--set-product-version', version
  ], { stdio: 'inherit' });

  console.log('  • verifying Mineradio packaged security boundaries');
  verifyPackagedSecurityBoundaries(context.appOutDir);
};
