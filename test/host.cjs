const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { setTimeout: wait } = require('node:timers/promises');
const vscode = require('vscode');

function fixture() {
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  assert.ok(folder && path.basename(folder) === 'project');
  const root = path.dirname(folder);
  assert.ok(path.basename(root).startsWith('edit-replay-host-'));
  assert.equal(path.relative(fs.realpathSync(os.tmpdir()), fs.realpathSync(path.dirname(root))), '');
  assert.equal(path.relative(fs.realpathSync(fs.readFileSync(path.join(folder, '.host-fixture'), 'utf8')), fs.realpathSync(root)), '');
  return folder;
}

const command = (name) => vscode.commands.executeCommand('editReplay.' + name);
const active = () => vscode.window.visibleTextEditors.find((e) => e.document.uri.scheme === 'edit-replay')?.document;
async function expectReplay(name) {
  const deadline = Date.now() + 7000;
  do {
    const doc = active();
    if (!name && !doc) return;
    if (name && doc?.uri.path.endsWith('▶ ' + name)) return;
    await wait(50);
  } while (Date.now() < deadline);
  throw Error('Expected ' + name + ', visible ' + active()?.uri.path);
}

async function checkWatchList(folder) {
  const show = (query) => vscode.commands.executeCommand('editReplay.showWatchedFiles', query);
  const accept = () => vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
  const current = () => path.relative(folder, vscode.window.activeTextEditor?.document.uri.fsPath || folder).replace(/\\/g, '/');
  async function expectFile(file) {
    const deadline = Date.now() + 4000;
    while (current() !== file && Date.now() < deadline) await wait(50);
    assert.equal(current(), file);
  }
  await command('toggle');
  try {
    for (const [query, file] of [['C.txt', 'C.txt'], ['Other\\B.txt', 'Other/B.txt']]) {
      await show(query);
      await wait(400);
      await accept();
      await expectFile(file);
    }
    for (const query of ['ignored.txt', 'skip-file.txt']) {
      await show(query);
      await wait(400);
      await accept();
      await wait(300);
      assert.equal(current(), 'Other/B.txt');
      await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
    }
    await show('새파일.txt');
    await wait(300);
    fs.writeFileSync(path.join(folder, '새파일.txt'), 'new snapshot\n');
    await wait(1200);
    await accept();
    await expectFile('새파일.txt');
    console.log('Watched files: name, path, folder and file exclusions, live creation while replay is off');
  } finally {
    await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
    await command('toggle');
  }
}

async function checkReplayReuse(folder) {
  const file = path.join(folder, 'Other/B.txt');
  const replay = async (text) => {
    const before = fs.readFileSync(file, 'utf8');
    fs.appendFileSync(file, text);
    await expectReplay('B.txt');
    const doc = active();
    assert.ok(doc.getText().startsWith(before), 'Replay starts from the full previous edit');
    return doc;
  };
  const first = await replay('1');
  await expectReplay(undefined);
  const second = await replay('2');
  if (!first.isClosed) assert.equal(second.uri.toString(), first.uri.toString(), 'Reuse the retained model');
  await expectReplay(undefined);

  const interrupted = await replay(' playback in progress '.repeat(4));
  await command('skipCurrent');
  await expectReplay(undefined);
  const next = await replay('3');
  assert.notEqual(next.uri.toString(), interrupted.uri.toString(), 'Discard a partial frame');
  await expectReplay(undefined);
  console.log('Repeated playback: complete model reused, interrupted model skipped');
}

async function run() {
  const folder = fixture();
  const a = 'Other/Source/Generated/A.txt';
  const append = async (file) => {
    fs.appendFileSync(path.join(folder, file), 'external edit for playback '.repeat(4) + '\n');
    await wait(480);
  };
  const ext = vscode.extensions.getExtension('GamnaBit.vscode-edit-replay');
  assert.ok(ext, 'Extension is installed');
  await ext.activate();
  await command('rebuildCache');
  await wait(750);
  const seen = [];
  const listener = vscode.workspace.onDidOpenTextDocument((doc) => {
    if (doc.uri.scheme === 'edit-replay') seen.push(doc.uri.path);
  });
  try {
    await append('Source/Generated/ignored.txt');
    await append('Source/Generated/ignored.txt');
    assert.equal(active(), undefined);
    await append(a);
    await expectReplay('A.txt');
    await append('B.txt');
    await append(a);
    await command('skipCurrent');
    await expectReplay('B.txt');
    await command('skipCurrent');
    await expectReplay('A.txt');
    await append(a);
    await append('C.txt');
    await command('skipFile');
    await expectReplay('C.txt');
    await append('B.txt');
    const tab = vscode.window.tabGroups.all.flatMap((group) => group.tabs)
      .find((entry) => entry.input?.uri?.scheme === 'edit-replay');
    assert.ok(tab);
    await vscode.window.tabGroups.close(tab, true);
    await expectReplay('B.txt');
    await append('C.txt');
    await command('skip');
    await expectReplay(undefined);
    await wait(750);
    assert.equal(active(), undefined);
    assert.ok(!seen.some((name) => name.includes('ignored.txt')));
    assert.equal(fs.readFileSync(path.join(folder, a), 'utf8').split('\n').length, 5);
    await checkWatchList(folder);
    await checkReplayReuse(folder);
    const result = [vscode.env.appName, vscode.version, ext.packageJSON.version, 'PASS', ...seen].join(' ');
    console.log(result);
    return result;
  } finally {
    listener.dispose();
    await command('skip');
  }
}

exports.run = run;
exports.activate = async () => {
  const result = path.join(fixture(), '..', 'result.log');
  try {
    fs.writeFileSync(result, await run());
  } catch (err) {
    fs.writeFileSync(result, 'FAIL ' + err.stack);
  }
};
