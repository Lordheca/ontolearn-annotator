import OpenSeadragon from 'openseadragon';
import type { StyledRegion } from '@/lib/annotation-style';

const SVG_NS = 'http://www.w3.org/2000/svg';
// Redraw whenever the image moves, zooms, resizes or (re)loads.
const REDRAW_EVENTS = ['open', 'animation', 'resize', 'update-viewport'] as const;

export interface RegionOverlay {
  update(regions: StyledRegion[]): void;
  destroy(): void;
}

type Point = [number, number];

function pointsOf(coordinates: unknown): Point[] | null {
  if (Array.isArray(coordinates)) {
    const points = coordinates.filter(
      (p): p is Point => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number')
    );
    return points.length > 2 ? points : null;
  }
  const r = coordinates as { x?: unknown; y?: unknown; width?: unknown; height?: unknown } | null;
  if (r && [r.x, r.y, r.width, r.height].every((n) => typeof n === 'number')) {
    const { x, y, width, height } = r as { x: number; y: number; width: number; height: number };
    return [[x, y], [x + width, y], [x + width, y + height], [x, y + height]];
  }
  return null;
}

export function attachRegionOverlay(viewer: OpenSeadragon.Viewer): RegionOverlay {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.style.position = 'absolute';
  svg.style.left = '0';
  svg.style.top = '0';
  svg.style.width = '100%';
  svg.style.height = '100%';
  svg.style.pointerEvents = 'none'; // never blocks drawing
  viewer.canvas.appendChild(svg);

  let regions: StyledRegion[] = [];

  const draw = () => {
    svg.replaceChildren();
    if (viewer.world.getItemCount() === 0) return; 

    for (const region of regions) {
      const points = pointsOf(region.coordinates);
      if (!points) continue;
      const screen = points.map(([x, y]) =>
        viewer.viewport.imageToViewerElementCoordinates(new OpenSeadragon.Point(x, y))
      );

      const shape = document.createElementNS(SVG_NS, 'polygon');
      shape.setAttribute('points', screen.map((p) => `${p.x},${p.y}`).join(' '));
      shape.setAttribute('stroke', region.color);
      shape.setAttribute('stroke-width', String(region.strokeWidth + (region.highlighted ? 2 : 0)));
      shape.setAttribute('stroke-opacity', region.highlighted ? '1' : '0.8');
      shape.setAttribute('stroke-linejoin', 'round');
      if (region.dash) shape.setAttribute('stroke-dasharray', region.dash);
      shape.setAttribute('fill', region.color);
      shape.setAttribute('fill-opacity', region.highlighted ? '0.3' : '0.12');
      svg.appendChild(shape);

      if (region.label) {
        const left = Math.min(...screen.map((p) => p.x));
        const top = Math.min(...screen.map((p) => p.y));
        const text = document.createElementNS(SVG_NS, 'text');
        text.setAttribute('x', String(left + 4));
        text.setAttribute('y', String(top + 14));
        text.setAttribute('font-size', '12');
        text.setAttribute('font-family', 'sans-serif');
        text.setAttribute('fill', 'white');
        text.setAttribute('stroke', 'rgba(0, 0, 0, 0.75)');
        text.setAttribute('stroke-width', '3');
        text.setAttribute('paint-order', 'stroke');
        text.textContent = region.label;
        svg.appendChild(text);
      }
    }
  };

  for (const name of REDRAW_EVENTS) viewer.addHandler(name, draw);

  return {
    update(next) {
      regions = next;
      draw();
    },
    destroy() {
      for (const name of REDRAW_EVENTS) viewer.removeHandler(name, draw);
      svg.remove();
    },
  };
}