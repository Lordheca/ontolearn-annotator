export type Point = [number, number];

/** Reads every x,y pair of an SVG path ("M10 20 L30 40" or "M10,20L30,40"). */
export function pathToPoints(d: string): Point[] {
  const nums = (d.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);
  const points: Point[] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) points.push([nums[i], nums[i + 1]]);
  return points;
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSq));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/**
 * Ramer–Douglas–Peucker: drops points that lie within `tolerance` image pixels of
 * the line between their neighbours. A pen stroke of hundreds of points becomes a
 * few dozen, with no visible difference. Coordinates are rounded to 0.1 px.
 */
export function simplifyPolygon(points: Point[], tolerance = 1.5): Point[] {
  if (points.length <= 3) return points;
  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = true;
  keep[points.length - 1] = true;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    let maxDist = 0;
    let index = -1;
    for (let i = start + 1; i < end; i++) {
      const dist = distanceToSegment(points[i], points[start], points[end]);
      if (dist > maxDist) {
        maxDist = dist;
        index = i;
      }
    }
    if (index !== -1 && maxDist > tolerance) {
      keep[index] = true;
      stack.push([start, index], [index, end]);
    }
  }
  const result = points
    .filter((_, i) => keep[i])
    .map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10] as Point);
  // A polygon is closed implicitly: drop a last point that repeats the first.
  const first = result[0];
  const last = result[result.length - 1];
  if (result.length > 3 && first[0] === last[0] && first[1] === last[1]) result.pop();
  return result;
}