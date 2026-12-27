// Create only disposable, isolated test workspaces. Never use the open project.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'edit-replay-host-'));
const project = path.join(root, 'project');
for (const dir of ['.vscode', 'Source/Generated', 'Other/Source/Generated']) {
  fs.mkdirSync(path.join(project, dir), { recursive: true });
}
fs.writeFileSync(path.join(project, '.vscode/settings.json'), JSON.stringify({
  'editReplay.include': '**/*.txt',
  'editReplay.excludeFolders': ['Source/Generated'],
  'editReplay.excludeFiles': ['skip-file.txt'],
  'editReplay.charsPerSecond': 3,
  'editReplay.debounceMs': 50,
  'editReplay.idleMs': 0,
  'editReplay.maxDurationMs': 20000,
  'editReplay.catchUp.enabled': false,
  'editReplay.effects.particles': 'off',
  'editReplay.effects.shake': false,
}));
for (const file of ['Source/Generated/ignored.txt', 'Other/Source/Generated/A.txt', 'B.txt', 'C.txt', 'skip-file.txt', 'Other/B.txt']) {
  fs.writeFileSync(path.join(project, file), 'original\n');
}
fs.writeFileSync(path.join(project, '.host-fixture'), root);

// code-server runs this probe on startup. Desktop hosts use --extensionTestsPath.
const probe = path.join(root, 'probe');
fs.mkdirSync(probe);
fs.writeFileSync(path.join(probe, 'package.json'), JSON.stringify({
  name: 'host-probe', publisher: 'local', version: '1.0.0', engines: { vscode: '^1.100.0' },
  activationEvents: ['onStartupFinished'], main: './host.cjs',
}));
fs.copyFileSync(path.join(__dirname, 'host.cjs'), path.join(probe, 'host.cjs'));
console.log(root);
