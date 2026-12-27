// The Perforce client is the editing workspace. Git runs only in a separate clean clone.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { parseArgs } = require('node:util');
const { notesFor } = require('./release-info.js');
const { setTimeout: sleep } = require('node:timers/promises');

const project = path.resolve(__dirname, '..');
const repo = 'popcorn-kim93/vscode-edit-replay';
const url = 'https://github.com/' + repo + '.git';
const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: { change: { type: 'string' }, message: { type: 'string' }, bump: { type: 'string' },
    version: { type: 'string' }, 'dry-run': { type: 'boolean' } },
});
const release = positionals[0] === 'release';
const dry = args['dry-run'];
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'edit-replay-deliver-'));
const mirror = path.join(process.env.LOCALAPPDATA || os.homedir(), 'EditReplay', 'github');
const env = { ...process.env, P4CHARSET: 'utf8', GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1' };
for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES']) delete env[key];

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function run(cmd, argv, options = {}) {
  const { status, stdout, stderr, error } = spawnSync(cmd, argv, {
    cwd: project, encoding: 'utf8', env, windowsHide: true, maxBuffer: 16 * 1024 * 1024, ...options,
  });
  if (error) throw error;
  check(status === 0, [cmd + ' ' + argv[0] + ' failed', stderr, stdout].filter(Boolean).join('\n'));
  return stdout?.trim() || '';
}

const git = (...argv) => run('git', ['-C', mirror, '-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential', ...argv]);
const gh = (...argv) => run('gh', [...argv, '--repo', repo]);
const p4 = (...argv) => run('p4', argv);
function records(...argv) {
  const output = p4('-Mj', '-ztag', ...argv);
  if (!output) return [];
  return output.split(/\r?\n/).map((line) => JSON.parse(line)).filter((row) => {
    if (row.severity === 2 && row.generic === 17) return false;
    check(!row.severity, row.data);
    return true;
  });
}
function latest() {
  return records('changes', '-s', 'submitted', '-m', '1', '...')[0].change;
}
function exportChange(cl) {
  const dir = fs.mkdtempSync(path.join(temp, 'depot-'));
  p4('print', '-q', '-L', 'unix', '-o', path.join(dir, '...'), '...@' + cl);
  check(fs.existsSync(path.join(dir, 'package.json')), 'Empty export for CL ' + cl);
  return dir;
}

// Use a disposable index. The real clone's files change only via a fast-forward.
function tree(dir) {
  const index = path.join(temp, 'index-' + path.basename(dir));
  const invoke = (...argv) => run('git', ['--git-dir=' + path.join(mirror, '.git'), '--work-tree=' + dir, ...argv],
    { cwd: dir, env: { ...env, GIT_INDEX_FILE: index } });
  invoke('add', '--force', '--all');
  return invoke('write-tree');
}

function nextVersion(current) {
  const parts = current.split('.').map(Number);
  const i = ['major', 'minor', 'patch'].indexOf(args.bump);
  let target = args.version;
  if (!target) {
    check(i >= 0, 'Use patch, minor or major.');
    parts[i]++;
    parts.fill(0, i + 1);
    target = parts.join('.');
  }
  check(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(target), 'Use a stable x.y.z version.');
  const old = current.split('.').map(Number);
  const diff = target.split('.').map((n, index) => Number(n) - old[index]).find((n) => n);
  check(diff === undefined || diff > 0, 'Refusing a version downgrade.');
  return target;
}

function stageVersion(dir) {
  const read = (file) => fs.readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n');
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  const version = nextVersion(pkg.version);
  const tag = 'v' + version;
  const changes = [];
  function stage(file, data) {
    if (read(file) === data) return;
    changes.push(file);
    fs.chmodSync(path.join(dir, file), 0o600);
    fs.writeFileSync(path.join(dir, file), data);
  }
  const log = read('CHANGELOG.md').replace(/^## Unreleased$/m, '## ' + version);
  check(log.split(/^## /m)[1]?.startsWith(version + '\n'), 'Put ## Unreleased or ## ' + version + ' first in CHANGELOG.md.');
  notesFor(version, log);
  pkg.version = lock.version = lock.packages[''].version = version;
  stage('package.json', JSON.stringify(pkg, null, 2) + '\n');
  stage('package-lock.json', JSON.stringify(lock, null, 2) + '\n');
  stage('CHANGELOG.md', log);
  check(!git('ls-remote', 'origin', 'refs/tags/' + tag), tag + ' already exists. Retry failed Publish jobs on GitHub.');
  console.log('Release', tag, 'version files:', changes.join(', ') || 'already prepared');
  return { version, tag, changes };
}

function validate(dir, tag) {
  const npm = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  const opts = { cwd: dir, stdio: 'inherit' };
  if (tag) run(process.execPath, ['scripts/release-info.js'], { cwd: dir, env: { ...env, GITHUB_REF: 'refs/tags/' + tag } });
  for (const command of [['ci', '--no-audit', '--no-fund'], ['test'], ['run', 'package']]) {
    if (fs.existsSync(npm)) run(process.execPath, [npm, ...command], opts);
    else run('npm', command, { ...opts, shell: process.platform === 'win32' });
  }
}

function submit(dir, opened, info) {
  let cl = args.change;
  if (info.changes.length) {
    if (!cl) {
      const description = '편집 도구의 새 버전과 변경 내역을 배포용으로 확정합니다\n\tEdit Replay ' + info.version + ' 패키지와 잠금 파일 및 변경 내역의 버전을 일치시킵니다.';
      const result = run('p4', ['change', '-i'], { input: 'Change: new\n\nDescription:\n\t' + description + '\n' });
      cl = result.match(/Change (\d+) created/)?.[1];
      check(cl, result);
      console.log('Release CL', cl);
    }
    const edit = info.changes.filter((file) => !opened.includes(file));
    if (edit.length) p4('edit', '-c', cl, ...edit);
    for (const file of info.changes) fs.copyFileSync(path.join(dir, file), path.join(project, file));
  }
  if (!cl) return latest();
  const allowed = new Set([...opened, ...info.changes]);
  const scope = records('opened', '-c', cl);
  const prefix = records('where', '...')[0].depotFile.slice(0, -3);
  check(scope.length === allowed.size && scope.every((f) => f.depotFile.startsWith(prefix) &&
    allowed.has(f.depotFile.slice(prefix.length))), 'CL contents changed. Review CL ' + cl);
  const result = p4('submit', '-c', cl);
  console.log(result);
  const submitted = result.match(/(?:Change |renamed change )(\d+)(?: and)? submitted/i)?.[1];
  check(submitted, 'Check the submitted CL before retrying.');
  return submitted;
}

async function watch(tag, sha) {
  for (let i = 0; i < 30; i++) {
    const runs = JSON.parse(gh('run', 'list', '--workflow', 'publish.yml', '--commit', sha, '--json', 'databaseId,headBranch,url'));
    const runInfo = runs.find((r) => r.headBranch === tag);
    if (runInfo) {
      console.log(runInfo.url);
      run('gh', ['run', 'watch', String(runInfo.databaseId), '--repo', repo, '--exit-status', '--compact', '--interval', '10'], { stdio: 'inherit' });
      return;
    }
    await sleep(4000);
  }
  throw Error('Tag pushed. Check https://github.com/' + repo + '/actions/workflows/publish.yml');
}

async function main() {
  check(positionals.length === 1 && ['sync', 'release'].includes(positionals[0]), 'Use sync.ps1 or release.ps1.');
  check(!args.change || /^[1-9]\d*$/.test(args.change), 'Use a numbered Perforce changelist.');
  check(Number(process.versions.node.split('.')[0]) >= 22, 'Node.js 22+ required');
  const mapping = records('where', '...');
  check(mapping.length === 1 && mapping[0].depotFile.endsWith('/...'), 'Expected a single project mapping');
  const prefix = mapping[0].depotFile.slice(0, -3);
  const projectFiles = records('opened', '...');
  check(projectFiles.every((f) => f.change === args.change), 'Open this task in one numbered CL and pass -Change <number>.');
  if (args.change) {
    check(projectFiles.length && records('opened', '-c', args.change).length === projectFiles.length, 'Use a pending CL containing only this project.');
  }
  const missing = records('reconcile', '-n', '...');
  check(!missing.length, 'Reconcile untracked changes into your CL first: ' + missing.map((f) => f.depotFile).join(', '));
  const base = latest();
  const have = new Map(records('have', '...').map((f) => [f.depotFile, f.haveRev]));
  const files = records('files', '-e', '...');
  check(files.length === have.size && files.every((f) => have.get(f.depotFile) === f.rev), 'Sync Perforce to the latest revision first.');
  check(run('gh', ['repo', 'view', repo, '--json', 'viewerPermission', '--jq', '.viewerPermission']).match(/^(ADMIN|MAINTAIN|WRITE)$/), 'GitHub write access required');
  if (!fs.existsSync(mirror)) {
    run('git', ['clone', url, mirror]);
    const user = JSON.parse(run('gh', ['api', 'user']));
    git('config', 'user.name', user.login);
    git('config', 'user.email', user.id + '+' + user.login + '@users.noreply.github.com');
  }
  check(git('remote', 'get-url', 'origin') === url && git('remote', 'get-url', '--push', 'origin') === url, 'Unexpected Git remote');
  check(git('branch', '--show-current') === 'main' && !git('status', '--porcelain'), 'The dedicated Git clone must be clean on main.');
  const head = git('rev-parse', 'HEAD');
  const remote = git('ls-remote', 'origin', 'refs/heads/main').split(/\s/)[0];
  const before = git('rev-parse', 'HEAD^{tree}');
  const dir = exportChange(base);
  const baseline = tree(dir);
  const retry = head !== remote && before === baseline && git('rev-parse', 'HEAD^') === remote;
  check(head === remote || retry, 'Remote and local main diverged. Inspect the dedicated clone before publishing.');
  if (before !== baseline) {
    const previous = records('changes', '-s', 'submitted', '...').slice(1);
    check(previous.some((r) => {
      const snapshot = exportChange(r.change);
      try { return tree(snapshot) === before; }
      finally { fs.rmSync(snapshot, { recursive: true, force: true }); }
    }), 'No P4 snapshot matches Git main. Reconcile histories first.');
  }
  const opened = projectFiles.map((f) => {
    check(f.depotFile.startsWith(prefix), 'Unexpected depot path');
    const name = f.depotFile.slice(prefix.length);
    check(!name.split('/').some((p) => !p || p === '..' || p === '.git' || p.includes('%') || p.includes('\\')), 'Unsupported path ' + name);
    const dest = path.join(dir, name);
    if (fs.existsSync(dest)) fs.chmodSync(dest, 0o600);
    if (['delete', 'move/delete'].includes(f.action)) fs.unlinkSync(dest);
    else {
      const src = path.join(project, name);
      check(fs.lstatSync(src).isFile(), 'Expected a regular file: ' + name);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
    }
    return name;
  });
  const info = release ? stageVersion(dir) : { changes: [] };
  const candidate = tree(dir);
  console.log('Source CL', base, 'pending', args.change || 'none', 'Git tree', candidate);
  console.log(git('diff', '--stat', before, candidate));
  git('diff', '--check', before, candidate);
  git('push', '--atomic', '--dry-run', 'origin', 'HEAD:refs/heads/main');
  validate(dir, info.tag);
  if (dry) return console.log('Dry run passed. No submit, commit, push or publication.');
  check(latest() === base && git('ls-remote', 'origin', 'refs/heads/main').split(/\s/)[0] === remote, 'Source changed during validation.');
  const cl = submit(dir, opened, info);
  check(cl === latest() && tree(exportChange(cl)) === candidate, 'P4 snapshot differs from the tested tree. Git push stopped.');
  if (before !== candidate) {
    const title = release ? 'Release ' + info.version : args.message || 'Update Edit Replay sources';
    const commit = git('commit-tree', candidate, '-p', head, '-m', title);
    git('merge', '--ff-only', commit);
  }
  const sha = git('rev-parse', 'HEAD');
  check(git('rev-parse', 'HEAD^{tree}') === candidate, 'Unexpected Git tree');
  const refs = ['HEAD:refs/heads/main'];
  if (release) refs.push('HEAD:refs/tags/' + info.tag);
  git('push', '--atomic', 'origin', ...refs);
  console.log('Submitted CL', cl, 'GitHub https://github.com/' + repo + '/commit/' + sha);
  if (release) await watch(info.tag, sha);
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
}).finally(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 }));
