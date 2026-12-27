const counts = new Intl.NumberFormat();
const amounts = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

export function countLabel(count: number): string {
  return counts.format(count);
}

export function snapshotSize(bytes: number): string {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let unit = 0;
  while (bytes >= 1024 && unit < units.length - 1) {
    bytes /= 1024;
    unit++;
  }
  return amounts.format(bytes) + ' ' + units[unit];
}

export interface WatchedFile {
  readonly label: string;
  readonly description: string;
  readonly filePath: string;
}

const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

// Native Quick Pick matching checks label and description separately. Include the
// filename in the path when a query spans both, e.g. "Source/Camera.cpp".
export function watchedFiles(paths: Iterable<string>, relative: (path: string) => string, pathSearch: boolean): WatchedFile[] {
  const items: WatchedFile[] = [];
  for (const filePath of paths) {
    const display = relative(filePath).replace(/\\/g, '/');
    const slash = display.lastIndexOf('/');
    items.push({
      label: display.slice(slash + 1),
      description: pathSearch ? display : display.substring(0, slash),
      filePath,
    });
  }
  return items.sort((a, b) => order.compare(a.label, b.label) || order.compare(a.description, b.description));
}
