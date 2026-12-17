const fs = require('fs');
const path = require('path');

const options = { delay: '1', gap: '7', pause: '2' };
const flags = new Set();
let folderArg;
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  const name = a.startsWith('--') ? a.slice(2) : undefined;
  if (name !== undefined && name in options) options[name] = process.argv[++i] ?? '';
  else if (name !== undefined) flags.add(name);
  else folderArg = a;
}
const defaultFolder = path.basename(__dirname) === 'scripts' ? path.join(__dirname, '..', '..', 'edit-replay-demo') : __dirname;
const folder = path.resolve(folderArg ?? defaultFolder);
const delaySeconds = Math.max(0, Math.round(Number(options.delay)));
const gapMs = Number(options.gap) * 1000;
const pauseMs = Number(options.pause) * 1000;

const text = (...lines) => lines.join('\n') + '\n';

const cartHead = ['export interface Item {', '  name: string;', '  price: number;', '  quantity: number;', '}', '', 'export class Cart {', '  private items: Item[] = [];', ''];
const cartAddPlain = ['  add(item: Item): void {', '    this.items.push(item);', '  }', ''];
const cartAddMerge = [
  '  add(item: Item): void {',
  '    const existing = this.items.find((i) => i.name === item.name);',
  '    if (existing) {',
  '      existing.quantity += item.quantity;',
  '      return;',
  '    }',
  '    this.items.push(item);',
  '  }',
  '',
];
const cartTotalLoop = ['  total(): number {', '    let sum = 0;', '    for (const item of this.items) {', '      sum += item.price * item.quantity;', '    }', '    return sum;', '  }', '}'];
const cartRemove = ['  remove(name: string): void {', '    this.items = this.items.filter((i) => i.name !== name);', '  }', ''];
const cartTotalReduce = [
  '  total(discount = 0): number {',
  '    const sum = this.items.reduce((acc, i) => acc + i.price * i.quantity, 0);',
  '    return sum * (1 - discount);',
  '  }',
  '}',
];

const userHead = ['export interface User {', '  id: number;', '  name: string;', '  email: string;', '}', ''];
const userValid = ['export function isValidEmail(email: string): boolean {', '  return /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email);', '}', ''];
const userDisplay = ['export function displayName(user: User): string {', '  return user.name;', '}'];
const userDisplay2 = ['export function displayName(user: User): string {', '  return user.name.trim() || user.email;', '}'];
const userCreate = [
  '',
  'export function createUser(id: number, name: string, email: string): User {',
  '  if (!isValidEmail(email)) {',
  '    throw new Error(`Invalid email: ${email}`);',
  '  }',
  '  return { id, name: name.trim(), email: email.toLowerCase() };',
  '}',
];

const formatPrice = ['export function formatPrice(value: number): string {', '  return `$${value.toFixed(2)}`;', '}'];
const formatPercent = ['', 'export function formatPercent(value: number): string {', '  return `${Math.round(value * 100)}%`;', '}'];

const files = {
  cart: {
    path: path.join(folder, 'src', 'cart.ts'),
    before: text(...cartHead, ...cartAddPlain, ...cartTotalLoop),
    v1: text(...cartHead, ...cartAddMerge, ...cartTotalLoop),
    v2: text(...cartHead, ...cartAddMerge, ...cartRemove, ...cartTotalReduce),
  },
  user: {
    path: path.join(folder, 'src', 'user.ts'),
    before: text(...userHead, ...userDisplay),
    v1: text(...userHead, ...userValid, ...userDisplay),
    v2: text(...userHead, ...userValid, ...userDisplay2, ...userCreate),
  },
  format: {
    path: path.join(folder, 'src', 'format.ts'),
    before: text(...formatPrice),
    extra: text(...formatPrice, ...formatPercent),
  },
};

const settings = {
  'editor.fontSize': 16,
  'editor.minimap.enabled': false,
  'breadcrumbs.enabled': false,
  'files.exclude': { '**/.vscode': true },
  'powermode.enabled': false,
  'powermodeReborn.enabled': false,
  'editReplay.openBeside': false,
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : undefined);
const name = (key) => path.basename(files[key].path);

function write(key, version) {
  fs.writeFileSync(files[key].path, files[key][version]);
  console.log(`${new Date().toLocaleTimeString()}  ${name(key)} -> ${version}`);
}

async function countdown(label, seconds) {
  for (let s = seconds; s > 0; s--) {
    process.stdout.write(`\r${label} ${s}... `);
    await sleep(1000);
  }
  process.stdout.write('\r' + ' '.repeat(label.length + 8) + '\r');
}

function prepare() {
  fs.mkdirSync(path.join(folder, 'src'), { recursive: true });
  fs.mkdirSync(path.join(folder, '.vscode'), { recursive: true });
  const settingsPath = path.join(folder, '.vscode', 'settings.json');
  let current = {};
  try {
    current = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
  } catch {}
  fs.writeFileSync(settingsPath, JSON.stringify({ ...current, ...settings }, null, 2) + '\n');
  const changed = [];
  for (const key of Object.keys(files)) {
    if (read(files[key].path) !== files[key].before) {
      fs.writeFileSync(files[key].path, files[key].before);
      changed.push(name(key));
    }
  }
  return changed;
}

async function main() {
  const changed = prepare();
  if (flags.has('reset')) {
    console.log(changed.length ? `Reset: ${changed.join(', ')}` : 'Already in the starting state.');
    console.log(`Demo folder: ${folder}`);
    return;
  }
  if (changed.length) {
    console.log(`These files were not in the starting state and were reset: ${changed.join(', ')}`);
    console.log('Let those replays finish, then run the demo again.');
    process.exitCode = 1;
    return;
  }

  await countdown('Starting in', delaySeconds);
  write('cart', 'v1');
  await sleep(gapMs);
  write('user', 'v1');
  await sleep(gapMs);
  write('cart', 'v2');
  await sleep(gapMs);
  write('user', 'v2');
  await sleep(gapMs);
  write('format', 'extra');
  await sleep(pauseMs);
  write('format', 'before');
  console.log('Done. Run with --reset after recording to restore the starting state.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
