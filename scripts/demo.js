const fs = require('fs');
const path = require('path');
const readline = require('readline');

const options = { pause: '15', delay: '3', only: '' };
const flags = new Set();
let folderArg;
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  const name = a.startsWith('--') ? a.slice(2) : undefined;
  if (name !== undefined && name in options) options[name] = process.argv[++i] ?? '';
  else if (name !== undefined) flags.add(name);
  else folderArg = a;
}
const folder = path.resolve(folderArg ?? path.join(__dirname, '..', '..', 'edit-replay-demo'));
const pauseMs = Number(options.pause) * 1000;
const delaySeconds = Math.max(0, Math.round(Number(options.delay)));
const once = flags.has('once');
const skipPrompt = flags.has('yes') || options.only !== '';
const file = path.join(folder, 'src', 'cart.ts');

const before = `export interface Item {
  name: string;
  price: number;
  quantity: number;
}

export class Cart {
  private items: Item[] = [];

  add(item: Item): void {
    this.items.push(item);
  }

  total(): number {
    let sum = 0;
    for (const item of this.items) {
      sum += item.price * item.quantity;
    }
    return sum;
  }
}
`;

const after = `export interface Item {
  name: string;
  price: number;
  quantity: number;
}

export class Cart {
  private items: Item[] = [];

  add(item: Item): void {
    const existing = this.items.find((i) => i.name === item.name);
    if (existing) {
      existing.quantity += item.quantity;
      return;
    }
    this.items.push(item);
  }

  remove(name: string): void {
    this.items = this.items.filter((i) => i.name !== name);
  }

  total(discount = 0): number {
    const sum = this.items.reduce((acc, i) => acc + i.price * i.quantity, 0);
    return sum * (1 - discount);
  }
}
`;

const settings = {
  'editor.fontSize': 16,
  'editor.minimap.enabled': false,
  'breadcrumbs.enabled': false,
  'files.exclude': { '**/.vscode': true },
  'powermode.enabled': false,
  'powermodeReborn.enabled': false,
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const write = (text) => fs.writeFileSync(file, text);

async function countdown(label, seconds) {
  for (let s = seconds; s > 0; s--) {
    process.stdout.write(`\r${label} ${s}... `);
    await sleep(1000);
  }
  process.stdout.write('\r' + ' '.repeat(label.length + 8) + '\r');
}

async function main() {
  const fresh = !fs.existsSync(file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.mkdirSync(path.join(folder, '.vscode'), { recursive: true });
  fs.writeFileSync(path.join(folder, '.vscode', 'settings.json'), JSON.stringify(settings, null, 2) + '\n');
  if (options.only === 'add' || options.only === 'remove') {
    if (fresh) write(before);
    await countdown(options.only === 'add' ? 'Adding code in' : 'Removing code in', delaySeconds);
    write(options.only === 'add' ? after : before);
    console.log(options.only === 'add' ? 'Added code.' : 'Removed the code.');
    return;
  }
  if (fresh || fs.readFileSync(file, 'utf8') !== before) write(before);

  console.log(`Demo folder: ${folder}`);
  console.log('1. Open this folder in VS Code (File > Open Folder) and open src/cart.ts.');
  console.log('2. Wait until the Edit Replay output shows the "Watching" line, then start recording.');
  console.log('3. Do not type in VS Code while recording: typing pauses the replay.');
  if (!skipPrompt) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    await new Promise((resolve) => rl.question('\nPress Enter to start (Ctrl+C to stop)...', resolve));
    rl.close();
  }

  process.on('SIGINT', () => {
    write(before);
    console.log('\nRestored src/cart.ts.');
    process.exit(0);
  });

  do {
    await countdown('Adding code in', delaySeconds);
    write(after);
    console.log('Added code. Waiting for the replay...');
    await sleep(pauseMs);
    write(before);
    console.log('Removed the code again.');
    await sleep(pauseMs);
  } while (!once);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
