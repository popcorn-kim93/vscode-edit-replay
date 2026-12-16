import { strict as assert } from 'assert';
import { computeSegments, LineIndex, type Segment } from '../src/diffSegments';
import { buildFrames, estimateMs, type Frame, type Pace } from '../src/frames';
import { decodeKnown } from '../src/text';
import { ChangeLog, isReadOnlyMode, SOURCE_CONTROL_MARKERS } from '../src/filters';
import { excludedByFolder, isInside, pathKey, resolveExtraFolders } from '../src/folders';
import * as path from 'path';
import { TextCache } from '../src/cache';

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

  const names = new Set(['build', 'node_modules']);
  const inBuild = path.resolve('/build/app');
  assert.equal(excludedByFolder(path.join(inBuild, 'src', 'a.ts'), [inBuild], names), false);
  assert.equal(excludedByFolder(path.join(inBuild, 'build', 'a.ts'), [inBuild], names), true);
  assert.equal(excludedByFolder(path.join(inBuild, 'Node_Modules', 'x', 'a.js'), [inBuild], names), true);
  assert.equal(excludedByFolder(path.join(work, 'build', 'a.ts'), [proj], names), true);
  assert.equal(excludedByFolder(path.join(proj, 'build', 'x', 'a.ts'), [work, path.join(proj, 'build')], names), false);
  console.log('ok  추가 폴더 경로 해석·제외 폴더 판정');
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
