export const PRESETS = ['sparks', 'pixels', 'stars', 'confetti', 'fire'] as const;
export type Preset = (typeof PRESETS)[number];
export type BurstKind = 'type' | 'erase' | 'finish';
export type ColorMode = 'preset' | 'syntax';

export interface Tuning {
  size: number;
  count: number;
  durationMs: number;
}

export interface Spread {
  w: number;
  h: number;
}

const BASE_BOX: Record<BurstKind, number> = { type: 120, erase: 120, finish: 420 };
const FINISH_COUNT_FACTOR = 5;
const FINISH_DURATION_FACTOR = 2;
const LINE_SCALE = 1.3;
const LINE_PARTICLE_PX = 100;
const LINE_ROW_PX = 40;

const MIXED = ['#5CF2A0', '#7FDBFF', '#FFE66D', '#FF7AC6', '#B6FF7A', '#FF9F43'];
const WARM = ['#FFE66D', '#FFB347', '#FF9F43', '#FF6B4A'];
const REDS = ['#FF5A5A', '#FF9F43', '#FFD166'];
const COLORS: Record<Preset, Record<BurstKind, readonly string[]>> = {
  sparks: { type: ['#5CF2A0', '#B6FF7A', '#7FDBFF', '#FFE66D'], erase: REDS, finish: MIXED },
  pixels: { type: ['#5CF2A0', '#B6FF7A', '#7FDBFF', '#FFE66D'], erase: REDS, finish: MIXED },
  stars: { type: ['#FFE66D', '#FFFFFF', '#7FDBFF'], erase: REDS, finish: ['#FFE66D', '#FFFFFF', '#7FDBFF', '#FF7AC6'] },
  confetti: { type: MIXED, erase: REDS, finish: MIXED },
  fire: { type: WARM, erase: ['#FF6B4A', '#E0412B', '#FF9F43'], finish: WARM },
};

type Point = [number, number];
interface Motion {
  peak: Point;
  end: Point;
  spin: number;
}

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T>(items: readonly T[]) => items[Math.floor(Math.random() * items.length)];
const fmt = (n: number) => (Math.round(n * 10) / 10).toString();

export function burstBox(kind: BurstKind, size: number): number {
  return Math.round(BASE_BOX[kind] * size);
}

export function burstSize(kind: BurstKind, size: number, spread?: Spread): Spread {
  const box = burstBox(kind, size);
  if (!spread) return { w: box, h: box };
  return { w: Math.round(box * LINE_SCALE + spread.w), h: Math.round(box * LINE_SCALE + spread.h) };
}

export function burstTuning(kind: BurstKind, tuning: Tuning, spread?: Spread): Tuning {
  if (spread) {
    const scale = (1 + spread.w / LINE_PARTICLE_PX) * Math.sqrt(1 + spread.h / LINE_ROW_PX);
    return { ...tuning, count: Math.round(tuning.count * scale) };
  }
  if (kind !== 'finish') return tuning;
  return {
    size: tuning.size,
    count: Math.max(24, tuning.count * FINISH_COUNT_FACTOR),
    durationMs: Math.max(1000, tuning.durationMs * FINISH_DURATION_FACTOR),
  };
}

function motion(preset: Preset, kind: BurstKind, half: number): Motion {
  const spin = preset === 'stars' ? rand(-270, 270) : preset === 'confetti' ? rand(-720, 720) : 0;
  if (preset === 'fire') {
    const dx = rand(-0.25, 0.25) * half * (kind === 'finish' ? 2.5 : 1);
    const up = rand(0.45, 0.9) * half;
    return { peak: [dx * 0.6, -up * 0.55], end: [dx, -up], spin };
  }
  if (kind === 'finish') {
    const angle = rand(0, Math.PI * 2);
    const dist = rand(0.35, 0.8) * half;
    const x = Math.cos(angle) * dist;
    const y = Math.sin(angle) * dist * 0.75 - half * 0.15;
    const fall = preset === 'stars' ? 0 : rand(0.2, preset === 'confetti' ? 0.6 : 0.4) * half;
    return { peak: [x, y], end: [x * 1.15, y + fall], spin };
  }
  if (kind === 'erase') {
    const dx = rand(-0.5, 0.5) * half;
    return { peak: [dx * 0.5, -rand(0.05, 0.2) * half], end: [dx, rand(0.4, 0.8) * half], spin };
  }
  if (preset === 'stars') {
    const angle = rand(0, Math.PI * 2);
    const dist = rand(0.4, 0.8) * half;
    const x = Math.cos(angle) * dist;
    const y = Math.sin(angle) * dist;
    return { peak: [x * 0.7, y * 0.7], end: [x, y], spin };
  }
  const dx = rand(-0.6, 0.6) * half;
  const up = rand(0.3, preset === 'confetti' ? 0.6 : 0.75) * half;
  const fall = rand(0.3, 0.6) * half * (preset === 'confetti' ? 2 : 1);
  return { peak: [dx * 0.7, -up], end: [dx, -up + fall], spin };
}

function shape(preset: Preset, kind: BurstKind, size: number, fill: string, style: string, line: boolean): string {
  const big = kind === 'finish' ? 1.4 : line ? 1.2 : 1;
  const k = size * big;
  switch (preset) {
    case 'pixels': {
      const s = rand(2.5, 4.5) * k;
      return `<rect x="${fmt(-s / 2)}" y="${fmt(-s / 2)}" width="${fmt(s)}" height="${fmt(s)}" fill="${fill}" style="${style}"/>`;
    }
    case 'confetti': {
      const w = rand(2, 3.5) * k;
      const h = rand(5, 8) * k;
      return `<rect x="${fmt(-w / 2)}" y="${fmt(-h / 2)}" width="${fmt(w)}" height="${fmt(h)}" fill="${fill}" style="${style}"/>`;
    }
    case 'stars': {
      const r = rand(3, 6) * k;
      const i = r * 0.3;
      const d = `M0 ${fmt(-r)}L${fmt(i)} ${fmt(-i)}L${fmt(r)} 0L${fmt(i)} ${fmt(i)}L0 ${fmt(r)}L${fmt(-i)} ${fmt(i)}L${fmt(-r)} 0L${fmt(-i)} ${fmt(-i)}Z`;
      return `<path d="${d}" fill="${fill}" style="${style}"/>`;
    }
    case 'fire': {
      const rx = rand(1.5, 3) * k;
      return `<ellipse rx="${fmt(rx)}" ry="${fmt(rx * 1.6)}" fill="${fill}" style="${style}"/>`;
    }
    default:
      return `<circle r="${fmt(rand(1.2, 2.4) * k)}" fill="${fill}" style="${style}"/>`;
  }
}

export function burstSvg(kind: BurstKind, preset: Preset, tuning: Tuning, spread?: Spread): string {
  const { size, count, durationMs } = burstTuning(kind, tuning, spread);
  const { w, h } = burstSize(kind, size, spread);
  const half = (burstBox(kind, size) / 2) * (spread ? LINE_SCALE : 1);
  const keyframes: string[] = [];
  const shapes: string[] = [];
  const fire = preset === 'fire';
  const scales = fire ? ['.6', '1.3', '.3'] : preset === 'stars' ? ['1', '1.1', '.3'] : ['1', '.9', '.2'];
  for (let i = 0; i < count; i++) {
    const { peak, end, spin } = motion(preset, kind, half);
    const ox = spread ? rand(-spread.w / 2, spread.w / 2) : 0;
    const oy = spread ? rand(-spread.h / 2, spread.h / 2) : 0;
    const at = (p: Point) => `translate(${fmt(ox + p[0])}px,${fmt(oy + p[1])}px)`;
    const fill = pick(COLORS[preset][kind]);
    const delay = Math.round(rand(0, kind === 'finish' ? durationMs * 0.1 : durationMs * 0.06));
    const turn = (f: number) => (spin === 0 ? '' : ` rotate(${fmt(spin * f)}deg)`);
    const color = (c: string) => (fire ? `;fill:${c}` : '');
    keyframes.push(
      `@keyframes p${i}{0%{transform:${at([0, 0])}${turn(0)} scale(${scales[0]});opacity:1${color(WARM[0])}}` +
        `45%{transform:${at(peak)}${turn(0.5)} scale(${scales[1]});opacity:1${color(fill)}}` +
        `100%{transform:${at(end)}${turn(1)} scale(${scales[2]});opacity:0${color(WARM[3])}}}`,
    );
    shapes.push(shape(preset, kind, size, fill, `animation:p${i} ${durationMs - delay}ms cubic-bezier(.2,.7,.4,1) ${delay}ms both`, spread !== undefined));
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${-w / 2} ${-h / 2} ${w} ${h}">` +
    `<style>${keyframes.join('')}*{transform-box:fill-box;transform-origin:center}</style>` +
    `${shapes.join('')}</svg>`
  );
}

function marginLeft(shift: Shift, w: number): string {
  const dx = Math.round(shift.dx ?? 0);
  if (shift.ch === 0 && dx === 0) return `margin-left:-${w / 2}px`;
  const px = dx === 0 ? '' : dx > 0 ? ` + ${dx}px` : ` - ${-dx}px`;
  return `margin-left:calc(${fmt(shift.ch)}ch${px} - ${w / 2}px)`;
}

export function svgDataUri(svg: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

export function restartable(uri: string, seq: number): string {
  if (!uri.startsWith('data:')) return `${uri}${uri.includes('?') ? '&' : '?'}r=${seq}`;
  const comma = uri.indexOf(',');
  if (comma < 0) return uri;
  const head = uri.slice(0, comma);
  const base64 = head.endsWith(';base64');
  return `${base64 ? head.slice(0, -7) : head};r=${seq}${base64 ? ';base64' : ''}${uri.slice(comma)}`;
}

export interface Shift {
  px: number;
  ch: number;
  dx?: number;
}

export function randomScale(percent: number, r = Math.random()): number {
  return percent > 0 ? Math.max(0.1, 1 + ((r * 2 - 1) * percent) / 100) : 1;
}

export function jitter(range: number, r = Math.random()): number {
  return range > 0 ? (r * 2 - 1) * range : 0;
}

export function burstCss(uri: string, w: number, h: number, color: ColorMode, fit: 'exact' | 'contain', shift: Shift = { px: 0, ch: 0 }): string {
  const sizing = fit === 'contain' ? 'contain' : `${w}px ${h}px`;
  const image = `url("${uri}") no-repeat center / ${sizing}`;
  const paint = color === 'syntax' ? ['background-color:currentColor', `-webkit-mask:${image}`, `mask:${image}`] : [`background:${image}`];
  return [
    'none',
    'position:absolute',
    'display:inline-block',
    `width:${w}px`,
    `height:${h}px`,
    marginLeft(shift, w),
    `margin-top:calc(0.7em + ${Math.round(shift.px)}px - ${h / 2}px)`,
    'pointer-events:none',
    'z-index:10',
    ...paint,
  ].join(';');
}
