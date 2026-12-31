import { strict as assert } from 'assert';
import { deflateRawSync } from 'node:zlib';
import { computeSegments, LineIndex, type Segment } from '../src/diffSegments';
import { buildFrames, catchUpSpeed, estimateMs, oldestSince, type Frame, type Pace } from '../src/frames';
import { decodeKnown, previewList } from '../src/text';
import { ChangeLog, isReadOnlyMode, SOURCE_CONTROL_MARKERS } from '../src/filters';
import { excludedByFile, excludedByFolder, fileMatchers, folderMatchers, globToRegExp, isInside, pathKey, resolveExtraFolders } from '../src/folders';
import * as path from 'path';
import { newest, TextCache } from '../src/cache';
import { snapshotSize, watchedFiles } from '../src/monitor';
import { burstBox, burstCss, burstSize, burstSvg, burstTuning, jitter, PRESETS, randomScale, restartable, svgDataUri } from '../src/particles';
import { blockExtent, stableLineAbove, visualColumn } from '../src/layout';
import { imageCandidates, loadImage, MAX_IMAGE_BYTES } from '../src/images';
import * as fs from 'fs';
import * as os from 'os';

function rebuildOld(newText: string, segs: Segment[]): string {
  let out = '';
  let cursor = 0;
  for (const s of segs) {
    const at = s.kind === 'ins' ? s.start : s.at;
    assert.ok(at >= cursor, `구간 순서가 어긋남: ${at} < ${cursor}`);
    out += newText.slice(cursor, at);
    if (s.kind === 'ins') cursor = s.end;
    else {
      out += s.text;
      cursor = at;
    }
  }
  return out + newText.slice(cursor);
}

function check(name: string, oldText: string, newText: string, expectKinds?: string): Segment[] {
  const segs = computeSegments(oldText, newText);
  assert.equal(rebuildOld(newText, segs), oldText, `${name}: 복원 실패`);
  if (expectKinds !== undefined) assert.equal(segs.map((s) => s.kind).join(','), expectKinds, `${name}: 구간 종류`);
  console.log(`ok  ${name}  (${segs.length}개 구간)`);
  return segs;
}

check('동일', 'a\nb\n', 'a\nb\n', '');
check('새 파일', '', 'int main() {}\n', 'ins');
check('전체 삭제', 'x\ny\n', '', 'del');

const rename = check(
  '식별자 변경',
  'int32 Count = 0;\nvoid Tick();\n',
  'int32 TotalCount = 0;\nvoid Tick();\n',
);
assert.ok(rename.every((s) => (s.kind === 'ins' ? s.end - s.start : s.text.length) < 20), '식별자 변경은 단어 단위여야 함');

check(
  '줄 삽입',
  'void A();\nvoid C();\n',
  'void A();\nvoid B();\nvoid C();\n',
  'ins',
);
check(
  '블록 삭제',
  'a\nb\nc\nd\n',
  'a\nd\n',
  'del',
);
check(
  '완전히 다른 줄은 통째로 교체',
  'return Foo(Bar);\n',
  'UE_LOG(LogTemp, Warning, TEXT("x"));\n',
);
check('한글 주석', '// 상점 그룹\nint32 A;\n', '// 상점 구매 그룹\nint32 A;\n');

let seed = 7;
const rand = (n: number) => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed % n;
};
const words = ['FString', 'int32', 'Count', 'UPROPERTY()', 'return', '{', '}', ';', 'if', '(', ')', '상점', 'Table', '\t', ' '];
const line = () => Array.from({ length: 1 + rand(8) }, () => words[rand(words.length)]).join(' ');
for (let t = 0; t < 300; t++) {
  const base = Array.from({ length: 5 + rand(60) }, line);
  const next = base.slice();
  for (let k = 0; k < 1 + rand(6); k++) {
    const i = rand(next.length + 1);
    const op = rand(3);
    if (op === 0) next.splice(i, 0, line());
    else if (op === 1 && next.length) next.splice(Math.min(i, next.length - 1), 1);
    else if (next.length) next[Math.min(i, next.length - 1)] = line();
  }
  const oldText = base.join('\n') + (rand(2) ? '\n' : '');
  const newText = next.join('\n') + (rand(2) ? '\n' : '');
  const segs = computeSegments(oldText, newText);
  assert.equal(rebuildOld(newText, segs), oldText, `무작위 ${t}: 복원 실패`);
}
console.log('ok  무작위 편집 300회');

const big = Array.from({ length: 20000 }, (_, i) => `line ${i}`).join('\n');
const bigNew = Array.from({ length: 20000 }, (_, i) => `row ${i * 7}`).join('\n');
const t0 = Date.now();
const bigSegs = computeSegments(big, bigNew);
assert.ok(rebuildOld(bigNew, bigSegs) === big, '2만 줄: 복원 실패');
assert.equal(bigSegs.map((s) => s.kind).join(','), 'del,ins', '2만 줄: 통째 교체로 처리해야 함');
const bigEdit = big.replace('line 9000\n', 'line 9000 changed\n');
const t1 = Date.now();
assert.ok(rebuildOld(bigEdit, computeSegments(big, bigEdit)) === big, '2만 줄 한 줄 수정: 복원 실패');
console.log(`ok  2만 줄 중 한 줄 수정 (${Date.now() - t1}ms)`);
console.log(`ok  2만 줄 전체 교체 (${Date.now() - t0}ms, ${bigSegs.length}개 구간)`);

const idx = new LineIndex('ab\ncd\n\nef');
assert.deepEqual(idx.position(0), { line: 0, character: 0 });
assert.deepEqual(idx.position(4), { line: 1, character: 1 });
assert.deepEqual(idx.position(6), { line: 2, character: 0 });
assert.deepEqual(idx.position(9), { line: 3, character: 2 });
console.log('ok  줄/열 변환');

assert.equal(decodeKnown(Buffer.from('a\r\nb\rc\n', 'utf8')), 'a\nb\nc\n');
assert.equal(decodeKnown(Buffer.from([0xef, 0xbb, 0xbf, 0x41])), 'A');
assert.equal(decodeKnown(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('한글\r\n', 'utf16le')])), '한글\n');
assert.equal(decodeKnown(Buffer.from([0xc7, 0xd1, 0xb1, 0xdb])), null);
assert.equal(decodeKnown(Buffer.from('한글', 'utf8')), '한글');
assert.equal(decodeKnown(Buffer.from([0x00, 0x01, 0x02])), undefined);
assert.equal(decodeKnown(Buffer.from([0xc7, 0x00, 0xb1])), undefined);
console.log('ok  인코딩 (UTF-8/BOM/UTF-16/비UTF-8은 VS Code에 위임/바이너리)');

const pace: Pace = { charsPerSecond: 50, deleteLinesPerSecond: 6, maxDurationMs: 8000, minFrameMs: 30 };

function playAll(oldText: string, newText: string, p: Pace = pace): Frame[] {
  const frames = [...buildFrames(oldText, newText, computeSegments(oldText, newText), p)];
  for (const f of frames) {
    for (const [a, b] of f.typed) assert.ok(0 <= a && a <= b && b <= f.text.length, '초록 구간이 텍스트 밖');
    if (f.doomed) assert.ok(0 <= f.doomed[0] && f.doomed[0] <= f.doomed[1] && f.doomed[1] <= f.text.length, '빨간 구간이 텍스트 밖');
    assert.ok(f.focus >= 0 && f.focus <= f.text.length, '포커스가 텍스트 밖');
  }
  assert.ok(frames.length > 0 && frames[frames.length - 1].text === newText, '마지막 프레임이 새 내용과 다름');
  return frames;
}

const lineDel = playAll('a\nb\nc\nd\n', 'a\nd\n');
assert.deepEqual(
  lineDel.map((f) => f.text),
  ['a\nb\nc\nd\n', 'a\nb\nd\n', 'a\nd\n', 'a\nd\n'],
  '여러 줄 삭제는 아래 줄부터 한 줄씩',
);
assert.deepEqual(lineDel[0].doomed, [2, 6], '삭제 전에 지울 줄 전체를 빨갛게 표시');
console.log('ok  여러 줄 삭제가 아래부터 한 줄씩 지워짐');

{
  const erased = (frames: Frame[]) => frames.filter((f) => f.erasedLines).map((f) => [f.erasedLines!.at, f.erasedLines!.text]);
  assert.deepEqual(erased(lineDel), [[4, 'c\n'], [2, 'b\n']], '지운 줄과 그 줄이 있던 자리');
  assert.deepEqual(erased(playAll('x\ny\n', 'x\n')), [[2, 'y\n']]);
  const added = playAll('a\n', 'a\nfoo();\n\tbar();\n');
  assert.deepEqual(erased(added), [], '줄 추가에는 줄 폭죽 없음');
  for (const f of added) {
    if (f.spark !== undefined) assert.ok(f.spark > 0 && f.text.charCodeAt(f.spark - 1) > 32, '파티클은 마지막으로 친 글자에서');
  }
  assert.ok(added.some((f) => f.spark === 8 && f.caret === 10), '줄 끝을 친 프레임은 커서가 다음 줄로 가도 파티클은 줄 끝에서');
  assert.equal(visualColumn('\tab', 1, 4), 4);
  assert.equal(visualColumn('한글a', 2, 4), 4);
  assert.equal(visualColumn('ab', 5, 4), 5);
  assert.deepEqual(blockExtent([{ text: '  foo  ', from: 0 }, { text: '', from: 0 }, { text: '\tbarbaz', from: 0 }], 4), { left: 2, right: 10, first: 0, last: 2 });
  assert.deepEqual(blockExtent([{ text: 'abc', from: 3 }, { text: '   ', from: 0 }], 4), undefined, '빈 줄만 지우면 폭죽 없음');
  assert.equal(stableLineAbove(10, 200, 6 / 1000, 800, 40), 194, '초당 6줄·0.8초 폭죽: 지울 줄 6줄 위에 붙여야 재생 중에 안 지워짐');
  assert.equal(stableLineAbove(198, 200, 6 / 1000, 800, 40), 198, '지우는 구간 첫 줄보다 위로는 안 감');
  assert.equal(stableLineAbove(10, 200, 30 / 1000, 3100, 40), 160, '화면 높이를 넘지 않음');
  assert.equal(stableLineAbove(10, 200, 6 / 1000, 800, 0), 199, '화면이 아주 작아도 지워지는 줄 자리(아래 글자가 올라오는 줄)에는 안 붙임');
  console.log('ok  줄 삭제 폭죽 위치, 타이핑 파티클은 친 글자에서');
}

const typing = playAll('void A();\n', 'void A();\nvoid B();\n');
assert.ok(typing.length >= 4, '타이핑이 여러 프레임에 걸쳐야 함');
for (let i = 1; i < typing.length; i++) assert.ok(typing[i].text.length >= typing[i - 1].text.length, '타이핑 중 글자가 줄어듦');
const typingMs = typing.reduce((n, f) => n + f.delayMs, 0);
assert.ok(typingMs > 100 && typingMs < 400, `'void B();' 7글자를 50자/초로: ${typingMs}ms`);
console.log(`ok  타이핑 속도 (7글자 ${Math.round(typingMs)}ms)`);

const shop = 'bool FInventory::HasLimit() const\n{\n\treturn MaxCount > 0 || DailyCount > 0;\n}\n';
const base = '#include "Inventory.h"\n\n//==== Section ====//\n';
const addMs = playAll(base, base + '\n' + shop).reduce((n, f) => n + f.delayMs, 0);
const delFrames = playAll(base + '\n' + shop, base);
const delMs = delFrames.reduce((n, f) => n + f.delayMs, 0);
console.log(`ok  지난번 테스트 함수: 추가 ${(addMs / 1000).toFixed(1)}초, 삭제 ${(delMs / 1000).toFixed(1)}초 (${delFrames.length - 2}줄을 한 줄씩)`);

for (let t = 0; t < 200; t++) {
  const a = Array.from({ length: 3 + rand(40) }, line);
  const b = a.slice();
  for (let k = 0; k < 1 + rand(5); k++) {
    const i = rand(b.length + 1);
    const op = rand(3);
    if (op === 0) b.splice(i, 0, line(), line());
    else if (op === 1 && b.length) b.splice(Math.min(i, b.length - 1), 1 + rand(3));
    else if (b.length) b[Math.min(i, b.length - 1)] = line();
  }
  const frames = playAll(a.join('\n') + '\n', b.join('\n') + '\n');
  const ms = frames.reduce((n, f) => n + f.delayMs, 0);
  assert.ok(ms <= pace.maxDurationMs * 1.25, `무작위 ${t}: ${ms}ms가 최대 시간 초과`);
}
console.log('ok  무작위 재생 200회 (마지막 프레임 = 새 내용, 최대 시간 준수)');

const hugeOld = Array.from({ length: 3000 }, (_, i) => `old line ${i}`).join('\n');
const hugeNew = Array.from({ length: 3000 }, (_, i) => `new row ${i}`).join('\n');
const hugeMs = playAll(hugeOld, hugeNew, { ...pace, minFrameMs: 30 + Math.floor(hugeNew.length / 20000) * 10 }).reduce((n, f) => n + f.delayMs, 0);
assert.ok(hugeMs <= pace.maxDurationMs * 1.25, `3000줄 통째 교체: ${hugeMs}ms`);
console.log(`ok  3000줄 통째 교체 ${(hugeMs / 1000).toFixed(1)}초`);

import { dropLastLine } from '../src/frames';
for (const [input, expected] of [['\n', ''], ['\n\n', '\n'], ['a\nb\n', 'a\n'], ['a\n', ''], ['x\ny', 'x\n'], ['y', ''], ['', '']] as const) {
  assert.equal(dropLastLine(input), expected, `dropLastLine(${JSON.stringify(input)})`);
}
console.log('ok  마지막 줄 지우기 경계값 (줄바꿈 한 글자 포함)');

{
  const opts = { windowMs: 2000, skipSourceControl: true, bulkThreshold: 10 };
  const log = new ChangeLog();
  log.recordFile('a', 1000);
  assert.equal(log.skipReason(1000, opts), undefined);
  log.recordSourceControl(2500);
  assert.equal(log.skipReason(1000, opts), 'sourceControl');
  assert.equal(log.skipReason(1000, { ...opts, skipSourceControl: false }), undefined);
  assert.equal(log.skipReason(5000, opts), undefined);

  const bulk = new ChangeLog();
  for (let i = 0; i < 12; i++) bulk.recordFile(`f${i}`, 10000 + i * 100);
  assert.equal(bulk.skipReason(10000, opts), 'bulk');
  assert.equal(bulk.skipReason(10000, { ...opts, bulkThreshold: 0 }), undefined);
  assert.equal(bulk.skipReason(20000, opts), undefined);

  const same = new ChangeLog();
  for (let i = 0; i < 30; i++) same.recordFile('one', 10000 + i * 10);
  assert.equal(same.skipReason(10000, opts), undefined);

  const agent = new ChangeLog();
  for (let i = 0; i < 12; i++) agent.recordFile(`f${i}`, 10000 + i * 3000);
  assert.equal(agent.skipReason(10000 + 6 * 3000, opts), undefined);

  const pruned = new ChangeLog(60000);
  pruned.recordSourceControl(0);
  pruned.recordFile('x', 100000);
  assert.equal(pruned.sourceControlBetween(-1000, 1000), false);
  console.log('ok  소스 컨트롤·일괄 변경 필터');
}

assert.equal(isReadOnlyMode(0o100444), true);
assert.equal(isReadOnlyMode(0o100644), false);
assert.equal(isReadOnlyMode(0o100666), false);
assert.deepEqual(SOURCE_CONTROL_MARKERS.map((m) => m.dir), ['.git', '.svn', '.hg', '.plastic']);
console.log('ok  읽기 전용 판별 (Perforce)·소스 컨트롤 메타데이터 목록');

{
  const work = path.resolve('/work');
  const proj = path.join(work, 'proj');
  const shared = path.join(work, 'shared');
  const home = path.resolve('/home/me');

  assert.equal(isInside(path.join(proj, 'src', 'a.ts'), proj), true);
  assert.equal(isInside(proj, proj), true);
  assert.equal(isInside(shared, proj), false);
  assert.equal(isInside(path.join(work, 'proj2'), proj), false);
  assert.equal(isInside(path.join(work, '..proj'), work), true);

  assert.deepEqual(resolveExtraFolders(['../shared', shared + path.sep, '', '  '], [proj], home), [shared]);
  assert.deepEqual(resolveExtraFolders(['~/libs', '~'], [], home), [path.join(home, 'libs'), home]);
  assert.deepEqual(resolveExtraFolders(['sub'], [proj, shared], home), [path.join(proj, 'sub'), path.join(shared, 'sub')]);
  assert.deepEqual(resolveExtraFolders(['sub'], [], home), []);

  const names = folderMatchers(['build', 'node_modules']);
  const inBuild = path.resolve('/build/app');
  assert.equal(excludedByFolder(path.join(inBuild, 'src', 'a.ts'), [inBuild], names), false);
  assert.equal(excludedByFolder(path.join(inBuild, 'build', 'a.ts'), [inBuild], names), true);
  assert.equal(excludedByFolder(path.join(inBuild, 'Node_Modules', 'x', 'a.js'), [inBuild], names), true);
  assert.equal(excludedByFolder(path.join(work, 'build', 'a.ts'), [proj], names), true);
  assert.equal(excludedByFolder(path.join(proj, 'build', 'x', 'a.ts'), [work, path.join(proj, 'build')], names), false);
  console.log('ok  추가 폴더 경로 해석·제외 폴더 판정');
}

{
  const root = path.resolve('/work/project');
  const extra = path.resolve('/shared');
  const rules = folderMatchers(['build', 'Source/Generated', './Cache', 'Tools\\Output\\', 'Plugins/*/Gen', '**/Vendor', '../bad', '/']);
  const ex = (p: string, base = root) => excludedByFolder(path.join(base, p), [root, extra], rules);
  assert.equal(rules.searchExclude, '**/build/**');
  assert.equal(ex('Source/Generated/a.ts'), true);
  assert.equal(ex('source/generated/sub/b.ts', extra), true);
  assert.equal(ex('Plugins/Source/Generated/b.ts'), false);
  assert.equal(ex('Source/GeneratedExtra/c.ts'), false);
  assert.equal(ex('Source/Generated'), false);
  assert.equal(ex('x/build/a.ts'), true);
  assert.equal(ex('Cache/a.ts'), true);
  assert.equal(ex('sub/Cache/a.ts'), false);
  assert.equal(ex('Tools/Output/deep/a.ts'), true);
  assert.equal(ex('Plugins/Foo/Gen/a.ts'), true);
  assert.equal(ex('Plugins/Foo/Bar/Gen/a.ts'), false);
  assert.equal(ex('Vendor/a.ts'), true);
  assert.equal(ex('a/b/Vendor/c.ts'), true);
  assert.equal(excludedByFolder(path.join(root, 'Source/Generated/a.ts'), [root, path.join(root, 'Source')], rules), false);
  console.log('ok  감시 루트별 상대 폴더·구분자·패턴·동명 경로 구분');
}

{
  const g = (glob: string, s: string) => globToRegExp(glob).test(s);
  assert.equal(g('*.min.js', 'app.min.js'), true);
  assert.equal(g('*.min.js', 'app.js'), false);
  assert.equal(g('*.min.js', 'dist/app.min.js'), false);
  assert.equal(g('**/*.ts', 'a.ts'), true);
  assert.equal(g('**/*.ts', 'src/x/a.ts'), true);
  assert.equal(g('src/**', 'src/x/a.ts'), true);
  assert.equal(g('src/**', 'lib/src/a.ts'), false);
  assert.equal(g('*.{json,yaml}', 'a.yaml'), true);
  assert.equal(g('*.{json,yaml}', 'a.yml'), false);
  assert.equal(g('file?.txt', 'file1.txt'), true);
  assert.equal(g('file[0-9].txt', 'file7.txt'), true);
  assert.equal(g('file[!0-9].txt', 'file7.txt'), false);
  assert.equal(g('a+b(c).txt', 'a+b(c).txt'), true);
  assert.equal(g('Package-Lock.json', 'package-lock.json'), true);

  const root = path.resolve('/work/app');
  const m = fileMatchers(['package-lock.json', '*.min.js', 'src/generated/**', '/Config/*.ini', ' ', 'logs/', 'src\\legacy\\*.ts']);
  const ex = (...parts: string[]) => excludedByFile(path.join(root, ...parts), [root], m);
  assert.equal(m.length, 6);
  assert.equal(ex('package-lock.json'), true);
  assert.equal(ex('web', 'package-lock.json'), true);
  assert.equal(ex('web', 'vendor', 'jquery.min.js'), true);
  assert.equal(ex('src', 'generated', 'api', 'client.ts'), true);
  assert.equal(ex('lib', 'src', 'generated', 'client.ts'), false);
  assert.equal(ex('Config', 'Default.ini'), true);
  assert.equal(ex('Plugin', 'Config', 'Default.ini'), false);
  assert.equal(ex('logs', 'today.txt'), true);
  assert.equal(ex('src', 'legacy', 'old.ts'), true);
  assert.equal(ex('src', 'main.ts'), false);
  assert.equal(excludedByFile(path.join(root, 'package-lock.json'), [root], []), false);
  console.log('ok  제외 파일 패턴 판정');
}

{
  const cache = new TextCache();
  const text = Array.from({ length: 300 }, (_, i) => `\t// 상점 항목 ${i}: FInventory::HasLimit() 확인\n`).join('');
  cache.set('a', text);
  cache.set('empty', '');
  assert.equal(cache.get('a'), text);
  assert.equal(cache.get('empty'), '');
  assert.equal(cache.get('missing'), undefined);
  assert.equal(cache.has('a'), true);
  assert.ok(cache.byteSize() < Buffer.byteLength(text) / 3, '압축 후 1/3 미만이어야 함');
  cache.delete('a');
  assert.equal(cache.has('a'), false);
  assert.equal(cache.size, 1);
  cache.clear();
  assert.equal(cache.size, 0);
  console.log('ok  압축 스냅샷 캐시 (한글 포함 왕복)');
}

{
  const cache = new TextCache();
  cache.capacity = 2;
  const bytes = (text: string) => deflateRawSync(Buffer.from(text), { level: 1 }).length;
  const check = (paths: string[], size: number) => {
    assert.deepEqual([...cache.paths()], paths);
    assert.equal(cache.size, paths.length);
    assert.equal(cache.byteSize(), size);
    assert.equal(cache.allocatedByteSize(), size);
  };
  cache.set('a', 'one', 'Source/A.ts');
  cache.set('b', '', 'Other/A.ts');
  const rev = cache.pathRevision;
  check(['Source/A.ts', 'Other/A.ts'], bytes('one') + bytes(''));
  cache.set('a', '한글 변경', 'Source/A.ts');
  cache.touch('b');
  cache.reorder(['a', 'b']);
  assert.equal(cache.pathRevision, rev);
  check(['Source/A.ts', 'Other/A.ts'], bytes('한글 변경') + bytes(''));
  cache.touch('a', 'Source/a.ts');
  assert.ok(cache.pathRevision > rev);
  assert.deepEqual(cache.set('c', 'new', 'C.ts'), ['b']);
  check(['Source/a.ts', 'C.ts'], bytes('한글 변경') + bytes('new'));
  cache.delete('a');
  cache.delete('a');
  check(['C.ts'], bytes('new'));
  cache.clear();
  check([], 0);
  console.log('ok  감시 파일 경로와 압축 바이트 합계 (갱신·중복 이름·퇴출·삭제·초기화)');
}

{
  const cache = new TextCache();
  const small = '작은 문서 📝\n';
  const smallBytes = deflateRawSync(Buffer.from(small), { level: 1 }).byteLength;
  for (let i = 0; i < 1000; i++) cache.set(String(i), small);
  assert.equal(cache.allocatedByteSize(), smallBytes * 1000, 'small snapshots must not retain zlib chunks');
  const large = Array.from({ length: 20000 }, (_, i) => `항목 ${i}\n`).join('');
  const largeBytes = deflateRawSync(Buffer.from(large), { level: 1 }).byteLength;
  assert.ok(largeBytes > 16384);
  cache.set('0', large);
  assert.equal(cache.get('0'), large);
  assert.equal(cache.get('999'), small);
  assert.equal(cache.allocatedByteSize(), smallBytes * 999 + largeBytes);
  cache.set('0', small);
  assert.equal(cache.allocatedByteSize(), smallBytes * 1000);
  cache.clear();
  assert.equal(cache.allocatedByteSize(), 0);
  console.log('ok  작은 스냅샷 1,000개와 큰 문서 교체 시 실제 버퍼 할당량');
}

{
  assert.equal(snapshotSize(0), '0 B');
  assert.equal(snapshotSize(700), '700 B');
  assert.equal(snapshotSize(1024), '1 KiB');
  assert.equal(snapshotSize(1024 * 1024), '1 MiB');
  assert.equal(snapshotSize(1024 ** 3), '1 GiB');
  console.log('ok  압축 메모리 단위 자동 선택');
}

{
  const files = ['D:\\Project\\UI\\Item10.ts', 'D:\\Project\\UI\\Item2.ts', 'D:\\Project\\Game\\Item2.ts', '/shared/나무.cpp'];
  const relative = (p: string) => p.replace('D:\\Project\\', 'GameRoot\\');
  const items = watchedFiles(files, relative, false);
  const same = items.filter((item) => item.label === 'Item2.ts');
  assert.deepEqual(same.map((item) => item.description), ['GameRoot/Game', 'GameRoot/UI']);
  assert.equal(same[0].filePath, files[2]);
  assert.equal(items.find((item) => item.label === '나무.cpp')?.description, '/shared');
  assert.ok(items.indexOf(same[1]) < items.findIndex((item) => item.label === 'Item10.ts'));
  const full = watchedFiles(files, relative, true);
  assert.equal(full.find((item) => item.description.endsWith('UI/Item2.ts'))?.filePath, files[1]);
  assert.deepEqual(watchedFiles([], relative, false), []);
  console.log('ok  감시 목록 정렬·동명 파일·한글·경로 검색');
}

{
  assert.equal(oldestSince(50, []), 50);
  assert.equal(oldestSince(50, [{ since: 70 }, { since: 20 }, { since: 40 }]), 20);
  const huge = Array.from({ length: 300000 }, (_, i) => ({ since: 1000 + i }));
  huge[123456].since = 5;
  assert.equal(oldestSince(999, huge), 5);
  console.log('ok  가장 오래 밀린 시각 (대기 30만 건)');
}

{
  assert.deepEqual(previewList([1, 2, 3], 5), { shown: [1, 2, 3], more: 0 });
  assert.deepEqual(previewList([1, 2, 3], 3), { shown: [1, 2, 3], more: 0 });
  const big = Array.from({ length: 50000 }, (_, i) => i);
  const p = previewList(big, 20);
  assert.equal(p.shown.length, 20);
  assert.equal(p.shown[19], 19);
  assert.equal(p.more, 49980);
  console.log('ok  툴팁 대기 목록 줄이기');
}

{
  const opts = { windowMs: 2000, skipSourceControl: false, bulkThreshold: 50 };
  const burst = new ChangeLog();
  for (let i = 0; i < 100000; i++) burst.recordFile(`f${i}`, 100000 + Math.floor(i / 100));
  assert.equal(burst.filesBetween(98000, 102000), 100000);
  assert.equal(burst.filesBetween(98000, 102000, 50), 50);
  const started = Date.now();
  for (let i = 0; i < 20000; i++) assert.equal(burst.skipReason(100000 + (i % 1000), opts), 'bulk');
  assert.ok(Date.now() - started < 3000, `대량 판정 2만 번이 ${Date.now() - started}ms`);
  const few = new ChangeLog();
  for (let i = 0; i < 49; i++) few.recordFile(`f${i}`, 1000);
  assert.equal(few.skipReason(1000, opts), undefined);
  console.log('ok  대량 변경 판정 조기 종료 (10만 건 동시 변경)');
}

{
  const c = new TextCache();
  c.capacity = 3;
  assert.deepEqual(c.set('a', 'A'), []);
  c.set('b', 'B');
  c.set('c', 'C');
  assert.deepEqual(c.set('d', 'D'), ['a']);
  assert.equal(c.has('a'), false);
  c.touch('b');
  assert.deepEqual(c.set('e', 'E'), ['c']);
  c.set('b', 'B2');
  assert.deepEqual(c.set('f', 'F'), ['d']);
  assert.equal(c.get('b'), 'B2');
  assert.equal(c.size, 3);

  const r = new TextCache();
  for (const k of ['x', 'y', 'z', 'late']) r.set(k, k);
  r.reorder(['z', 'x', 'y', 'gone']);
  r.capacity = 2;
  assert.deepEqual(r.set('new', 'N'), ['z', 'x', 'y']);
  assert.equal(r.has('late'), true);
  console.log('ok  스냅샷 상한: 가장 오래 수정되지 않은 파일부터 교체');
}

{
  const files = [{ f: 'a', mtime: 30 }, { f: 'b', mtime: 10 }, { f: 'c', mtime: 50 }, { f: 'd', mtime: 20 }, { f: 'e', mtime: 40 }];
  assert.deepEqual(newest(files, 3).map((x) => x.f).sort(), ['a', 'c', 'e']);
  assert.deepEqual(newest(files, 10).map((x) => x.f), ['a', 'b', 'c', 'd', 'e']);
  assert.equal(files[0].f, 'a');
  const many = Array.from({ length: 100000 }, (_, i) => ({ mtime: (i * 7919) % 100000 }));
  const top = newest(many, 50000);
  assert.equal(top.length, 50000);
  assert.ok(top.every((x) => x.mtime >= 50000));
  console.log('ok  시작 스캔: 최근 수정 파일 우선 선택');
}

{
  const body = Array.from({ length: 60 }, (_, i) => `int32 Value${i} = Compute(${i});`).join('\n') + '\n';
  const total = (p: Pace) => playAll('', body, p).reduce((n, f) => n + f.delayMs, 0);
  const capped = total({ ...pace, maxDurationMs: 2000 });
  const unlimited = total({ ...pace, maxDurationMs: 0 });
  const estimate = estimateMs(body, computeSegments('', body), pace);
  assert.ok(capped <= 2000 + 200, `제한 2초: ${capped}ms`);
  assert.ok(unlimited >= estimate * 0.9, `제한 없음은 원래 속도: ${unlimited}ms / 예상 ${estimate}ms`);
  console.log(`ok  maxDurationMs 0 = 제한 없음 (제한 2초 ${(capped / 1000).toFixed(1)}초, 제한 없음 ${(unlimited / 1000).toFixed(1)}초)`);
}

{
  const oldBody = Array.from({ length: 30 }, (_, i) => `old line ${i}`).join('\n') + '\n';
  const body = Array.from({ length: 40 }, (_, i) => `int32 Value${i} = Compute(${i});`).join('\n') + '\n';
  const total = (p: Pace) => playAll(oldBody, body, p).reduce((n, f) => n + f.delayMs, 0);
  for (const max of [0, 2000]) {
    const normal = total({ ...pace, maxDurationMs: max });
    const fast = total({ ...pace, maxDurationMs: max, speed: 3 });
    const frames = playAll(oldBody, body, { ...pace, maxDurationMs: max, speed: 3 });
    assert.equal(frames[frames.length - 1].text, body);
    assert.ok(fast <= normal / 3 + 100 && fast >= normal / 3 - 100, `3배속 (제한 ${max}): ${fast.toFixed(0)}ms / 보통 ${normal.toFixed(0)}ms`);
  }
  console.log('ok  대기열 따라잡기 speed 3 = 3배 빠름 (제한 있음·없음 모두)');
}

{
  const stages = [{ seconds: 10, speed: 1.5 }, { seconds: 20, speed: 2 }, { seconds: 30, speed: 3 }];
  const at = (n: number, s = stages) => catchUpSpeed(n, s);
  assert.deepEqual([0, 9.9, 10, 15, 20, 29, 30, 300].map((n) => at(n)), [1, 1, 1.5, 1.5, 2, 2, 3, 3]);
  assert.equal(at(25, [{ seconds: 0, speed: 9 }, { seconds: 20, speed: 2 }]), 2);
  assert.equal(at(40, [{ seconds: 30, speed: 3 }, { seconds: 10, speed: 1.5 }]), 3);
  assert.equal(at(999, []), 1);
  console.log('ok  따라잡기 3단계 밀린 시간 기준 (0초 = 단계 끔, 순서 무관, 꺼짐 = 1배)');
}

{
  const body = Array.from({ length: 60 }, (_, i) => `int32 Value${i} = Compute(${i});`).join('\n') + '\n';
  const frames = playAll('a\nb\n', body, { ...pace, maxDurationMs: 1 });
  const ms = frames.reduce((n, f) => n + f.delayMs, 0);
  assert.equal(frames[frames.length - 1].text, body);
  assert.ok(frames.length <= 10 && ms <= 300, `1ms 제한은 거의 즉시: ${frames.length}프레임 ${ms.toFixed(0)}ms`);
  console.log(`ok  maxDurationMs 1 = 사실상 즉시 (${frames.length}프레임, ${ms.toFixed(0)}ms)`);
}

{
  const sample = path.join(path.resolve('/work'), 'Src', 'Foo.ts');
  assert.equal(pathKey(sample), process.platform === 'win32' ? sample.toLowerCase() : sample);
  console.log(`ok  경로 키 대소문자 (${process.platform === 'win32' ? 'Windows: 무시' : '구분'})`);
}

{
  const tuning = { size: 1, count: 9, durationMs: 700 };
  const tag = { sparks: '<circle ', pixels: '<rect ', confetti: '<rect ', stars: '<path ', fire: '<ellipse ' } as const;
  const sizes: string[] = [];
  for (const preset of PRESETS) {
    for (const kind of ['type', 'erase', 'finish'] as const) {
      const svg = burstSvg(kind, preset, tuning);
      const count = burstTuning(kind, tuning).count;
      assert.equal(svg.split(tag[preset]).length - 1, count, `${preset}/${kind}: 입자 수`);
      assert.equal((svg.match(/@keyframes p\d+\{/g) ?? []).length, count, `${preset}/${kind}: 키프레임 수`);
      assert.ok(!/NaN|undefined|Infinity/.test(svg), `${preset}/${kind}: 잘못된 숫자`);
      assert.ok(svg.startsWith('<svg ') && svg.endsWith('</svg>'));
      if (kind === 'finish') sizes.push(`${preset} ${(svg.length / 1024).toFixed(1)}KB`);
    }
  }
  assert.equal(burstBox('type', 2), 240);
  assert.equal(burstTuning('finish', tuning).count, 45);
  assert.equal(burstTuning('finish', { ...tuning, count: 100 }).count, 500);
  for (const edge of [{ size: 0 }, { durationMs: 0 }, { count: 0 }]) {
    assert.ok(!/NaN|undefined|Infinity/.test(burstSvg('type', 'fire', { ...tuning, ...edge })), JSON.stringify(edge));
  }
  assert.ok(burstSvg('type', 'sparks', { ...tuning, size: 2 }).includes('width="240"'));
  const uri = svgDataUri(burstSvg('type', 'sparks', tuning));
  assert.match(burstCss(uri, 120, 120, 'preset', 'exact', { px: 38, ch: -3 }), /;margin-left:calc\(-3ch - 60px\);margin-top:calc\(0\.7em \+ 38px - 60px\);/);
  assert.match(burstCss(uri, 120, 120, 'preset', 'exact'), /^none;position:absolute;.*background:url\("data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+"\) no-repeat center \/ 120px 120px$/);
  const syntax = burstCss(uri, 120, 120, 'syntax', 'contain');
  assert.ok(syntax.includes('background-color:currentColor') && syntax.includes('-webkit-mask:url(') && syntax.includes('/ contain'));
  assert.notEqual(burstSvg('type', 'sparks', tuning), burstSvg('type', 'sparks', tuning), '매번 다른 이미지');
  const spread = { w: 400, h: 0 };
  assert.deepEqual(burstSize('type', 1, spread), { w: 556, h: 156 }, '줄 폭죽은 줄 길이만큼 넓고 크게');
  assert.equal(burstTuning('type', tuning, spread).count, 45, '줄이 길수록 입자가 많음');
  for (const preset of PRESETS) {
    const wideSvg = burstSvg('erase', preset, tuning, { w: 300, h: 60 });
    assert.ok(wideSvg.includes('width="456" height="216"') && !/NaN|undefined|Infinity/.test(wideSvg), `${preset}: 줄 폭죽`);
  }
  assert.match(burstCss(uri, 120, 120, 'preset', 'exact', { px: 10, ch: 0, dx: 0 }), /;margin-left:-60px;margin-top:calc\(0\.7em \+ 10px - 60px\);/);
  assert.match(burstCss(uri, 120, 120, 'preset', 'exact', { px: 0, ch: 0, dx: 15 }), /;margin-left:calc\(0ch \+ 15px - 60px\);/);
  assert.match(burstCss(uri, 120, 120, 'preset', 'exact', { px: 0, ch: 2, dx: -7.6 }), /;margin-left:calc\(2ch - 8px - 60px\);/);
  assert.deepEqual([0, 0.5, 1].map((r) => randomScale(30, r)), [0.7, 1, 1.3]);
  assert.equal(randomScale(0, 0), 1);
  assert.equal(randomScale(500, 0), 0.1);
  assert.deepEqual([0, 0.5, 1].map((r) => jitter(20, r)), [-20, 0, 20]);
  assert.equal(jitter(0, 0), 0);
  assert.match(burstCss(uri, 556, 156, 'preset', 'exact', { px: 0, ch: 12.5 }), /;width:556px;height:156px;margin-left:calc\(12\.5ch - 278px\);margin-top:calc\(0\.7em \+ 0px - 78px\);/);
  console.log(`ok  파티클 프리셋 5종 (마무리 폭죽 크기: ${sizes.join(', ')})`);
}

{
  assert.equal(restartable('data:image/gif;base64,AAAA', 5), 'data:image/gif;r=5;base64,AAAA');
  assert.equal(restartable('data:image/svg+xml,<svg/>', 5), 'data:image/svg+xml;r=5,<svg/>');
  assert.equal(restartable('https://x.dev/a.gif', 5), 'https://x.dev/a.gif?r=5');
  assert.equal(restartable('https://x.dev/a.gif?v=1', 5), 'https://x.dev/a.gif?v=1&r=5');
  console.log('ok  GIF 재시작 주소');
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'edit-replay-img-'));
  const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  fs.writeFileSync(path.join(dir, 'boom.gif'), gif);
  fs.writeFileSync(path.join(dir, 'big.png'), Buffer.alloc(MAX_IMAGE_BYTES + 1));
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
  const home = path.join(dir, 'home');
  assert.deepEqual(imageCandidates('~/a.gif', [dir], home), [path.join(home, 'a.gif')]);
  assert.deepEqual(imageCandidates('fx/a.gif', ['/w1', '/w2'], home), [path.resolve('/w1', 'fx/a.gif'), path.resolve('/w2', 'fx/a.gif')]);
  assert.equal(await loadImage('boom.gif', ['/nowhere', dir], home), `data:image/gif;base64,${gif.toString('base64')}`);
  assert.equal(await loadImage(path.join(dir, 'boom.gif'), [], home), `data:image/gif;base64,${gif.toString('base64')}`);
  assert.equal(await loadImage('data:image/png;base64,AAAA', [], home), 'data:image/png;base64,AAAA');
  const fails = async (entry: string, message: RegExp) => assert.rejects(loadImage(entry, [dir], home), message);
  await fails('big.png', /larger than 1024 KB/);
  await fails('notes.txt', /unsupported image type: \.txt/);
  await fails('missing.gif', /file not found/);
  await fails('http://x.dev/a.gif', /only https/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('ok  사용자 이미지 불러오기 (경로·크기 제한·형식·https만 허용)');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
