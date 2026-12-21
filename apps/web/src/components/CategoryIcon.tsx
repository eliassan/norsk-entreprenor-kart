import {
  BrickWall,
  Building2,
  Construction,
  Hammer,
  Home,
  PaintRoller,
  Shovel,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type maplibregl from 'maplibre-gl';
import {
  CATEGORIES,
  CATEGORY_BY_ID,
  type CategoryId,
} from '@norsk-entreprenor-kart/shared';

const CATEGORY_ICON_COMPONENTS: Record<CategoryId, LucideIcon> = {
  0: Building2,
  1: Construction,
  2: Shovel,
  3: Zap,
  4: Wrench,
  5: Hammer,
  6: PaintRoller,
  7: Home,
  8: BrickWall,
};

/** Exact Lucide 24x24 inner SVG primitives for MapLibre pin sprite generation. */
const CATEGORY_SVG_BODIES: Record<CategoryId, string> = {
  // building-2
  0: '<path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/>',
  // construction
  1: '<rect x="2" y="6" width="20" height="8" rx="1"/><path d="M17 14v7"/><path d="M7 14v7"/><path d="M17 3v3"/><path d="M7 3v3"/><path d="M10 14 2.3 6.3"/><path d="m14 6 7.7 7.7"/><path d="m8 6 8 8"/>',
  // shovel
  2: '<path d="M2 22v-5l5-5 5 5-5 5z"/><path d="M9.5 14.5 16 8"/><path d="m17 2 5 5-.5.5a3.53 3.53 0 0 1-5 0s0 0 0 0a3.53 3.53 0 0 1 0-5L17 2"/>',
  // zap
  3: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
  // wrench
  4: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
  // hammer
  5: '<path d="m15 12-8.373 8.373a1 1 0 1 1-3-3L12 9"/><path d="m18 15 4-4"/><path d="m21.5 11.5-1.914-1.914A2 2 0 0 1 19 8.172V7l-2.26-2.26a6 6 0 0 0-4.202-1.756L9 2.96l.92.82A6.18 6.18 0 0 1 12 8.4V10l2 2h1.172a2 2 0 0 1 1.414.586L18.5 14.5"/>',
  // paint-roller
  6: '<rect width="16" height="6" x="2" y="2" rx="2"/><path d="M10 16v-2a2 2 0 0 1 2-2h8a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect width="4" height="6" x="8" y="16" rx="1"/>',
  // house (Home)
  7: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  // brick-wall
  8: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M12 9v6"/><path d="M16 15v6"/><path d="M16 3v6"/><path d="M3 15h18"/><path d="M3 9h18"/><path d="M8 15v6"/><path d="M8 3v6"/>',
};

export function CategoryIcon({
  cat,
  className = 'h-3.5 w-3.5',
}: {
  cat: CategoryId;
  className?: string;
}) {
  const IconComponent = CATEGORY_ICON_COMPONENTS[cat] ?? Building2;
  const meta = CATEGORY_BY_ID[cat] ?? CATEGORY_BY_ID[0];
  return (
    <IconComponent
      className={className}
      style={{ color: meta.iconColor }}
      aria-hidden="true"
    />
  );
}

const BADGE_SIZES = {
  xs: { box: 'h-4 w-4', icon: 'h-2.5 w-2.5' },
  sm: { box: 'h-5 w-5', icon: 'h-3 w-3' },
  md: { box: 'h-6 w-6', icon: 'h-3.5 w-3.5' },
} as const;

export function CategoryBadge({
  cat,
  size = 'sm',
  isApproved = false,
}: {
  cat: CategoryId;
  size?: 'xs' | 'sm' | 'md';
  isApproved?: boolean;
}) {
  const meta = CATEGORY_BY_ID[cat] ?? CATEGORY_BY_ID[0];
  const dims = BADGE_SIZES[size];
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full ${dims.box} ${
        isApproved ? 'ring-2 ring-amber-500 ring-offset-1 ring-offset-white' : 'ring-1 ring-black/10'
      }`}
      style={{ backgroundColor: meta.color }}
      aria-hidden="true"
    >
      <CategoryIcon cat={cat} className={dims.icon} />
    </span>
  );
}

function buildExactPinSvg(cat: CategoryId, isApproved: boolean): string {
  const meta = CATEGORY_BY_ID[cat] ?? CATEGORY_BY_ID[0];
  const body = CATEGORY_SVG_BODIES[cat] ?? CATEGORY_SVG_BODIES[0];

  const pinShape = isApproved
    ? `<path d="M32 71 C32 71 7 47 7 28 A25 25 0 1 1 57 28 C57 47 32 71 32 71 Z" fill="#f59e0b"/><circle cx="32" cy="28" r="21" fill="#ffffff"/><circle cx="32" cy="28" r="18.5" fill="${meta.color}"/>`
    : `<path d="M32 70 C32 70 8 46.5 8 28 A24 24 0 1 1 56 28 C56 46.5 32 70 32 70 Z" fill="#ffffff"/><circle cx="32" cy="28" r="19.5" fill="${meta.color}"/>`;

  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="76" viewBox="0 0 64 76">',
    '<defs><filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="1.8" stdDeviation="2" flood-color="#0f172a" flood-opacity="0.3"/></filter></defs>',
    `<g filter="url(#s)">${pinShape}</g>`,
    `<g transform="translate(21,17) scale(0.9167)" fill="none" stroke="${meta.iconColor}" stroke-width="2.35" stroke-linecap="round" stroke-linejoin="round">${body}</g>`,
    '</svg>',
  ].join('');
}

function buildApproxPinSvg(cat: CategoryId, isApproved: boolean): string {
  const meta = CATEGORY_BY_ID[cat] ?? CATEGORY_BY_ID[0];
  const body = CATEGORY_SVG_BODIES[cat] ?? CATEGORY_SVG_BODIES[0];

  const dashedRing = isApproved
    ? '<circle cx="32" cy="32" r="26" fill="none" stroke="#f59e0b" stroke-width="3.2" stroke-dasharray="6 3" stroke-linecap="round"/>'
    : '<circle cx="32" cy="32" r="25" fill="none" stroke="#334155" stroke-opacity="0.78" stroke-width="2.5" stroke-dasharray="5 3.5" stroke-linecap="round"/>';

  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">',
    `<circle cx="32" cy="32" r="28" fill="${meta.color}" fill-opacity="0.16"/>`,
    dashedRing,
    `<circle cx="32" cy="32" r="19.5" fill="#ffffff"/><circle cx="32" cy="32" r="17" fill="${meta.color}"/>`,
    `<g transform="translate(22,22) scale(0.8333)" fill="none" stroke="${meta.iconColor}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${body}</g>`,
    '</svg>',
  ].join('');
}

function buildApproxHubSvg(): string {
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">',
    '<circle cx="32" cy="32" r="28" fill="#475569" fill-opacity="0.14" stroke="#475569" stroke-opacity="0.82" stroke-width="2.4" stroke-dasharray="5.5 3.5" stroke-linecap="round"/>',
    '<circle cx="32" cy="32" r="20.5" fill="#475569" stroke="#ffffff" stroke-width="2.2"/>',
    '</svg>',
  ].join('');
}

function loadSvgImage(svg: string, width = 64, height = 64): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image(width, height);
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

/**
 * Registers crisp 2x pin sprites for exact teardrop pins (`pin-0..8`, `pin-sg-0..8`),
 * approximate dashed-ring markers (`pin-approx-0..8`, `pin-approx-sg-0..8`),
 * and the dashed postal-area hub sprite (`approx-hub`) with MapLibre.
 */
export async function registerCategoryPinSprites(map: maplibregl.Map): Promise<void> {
  const tasks: Promise<void>[] = [];

  for (const cat of CATEGORIES) {
    for (const isApproved of [false, true]) {
      const exactId = isApproved ? `pin-sg-${cat.id}` : `pin-${cat.id}`;
      if (!map.hasImage(exactId)) {
        const svg = buildExactPinSvg(cat.id, isApproved);
        tasks.push(
          loadSvgImage(svg, 64, 76).then((img) => {
            if (!map.hasImage(exactId)) {
              map.addImage(exactId, img, { pixelRatio: 2 });
            }
          })
        );
      }

      const approxId = isApproved ? `pin-approx-sg-${cat.id}` : `pin-approx-${cat.id}`;
      if (!map.hasImage(approxId)) {
        const svg = buildApproxPinSvg(cat.id, isApproved);
        tasks.push(
          loadSvgImage(svg, 64, 64).then((img) => {
            if (!map.hasImage(approxId)) {
              map.addImage(approxId, img, { pixelRatio: 2 });
            }
          })
        );
      }
    }
  }

  if (!map.hasImage('approx-hub')) {
    tasks.push(
      loadSvgImage(buildApproxHubSvg(), 64, 64).then((img) => {
        if (!map.hasImage('approx-hub')) {
          map.addImage('approx-hub', img, { pixelRatio: 2 });
        }
      })
    );
  }

  await Promise.all(tasks);
}
