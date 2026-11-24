import { describe, it, expect } from 'vitest';
import { pathToPoints, simplifyPolygon } from '../polygon-simplify';

describe('pathToPoints', () => {
  it('reads both path styles', () => {
    expect(pathToPoints('M10 20 L30 40 L50 60')).toEqual([[10, 20], [30, 40], [50, 60]]);
    expect(pathToPoints('M10,20L30.5,40.25')).toEqual([[10, 20], [30.5, 40.25]]);
  });
});

describe('simplifyPolygon', () => {
  it('drops points along a straight edge and keeps the corners', () => {
    const square: [number, number][] = [];
    for (let x = 0; x <= 100; x += 5) square.push([x, 0]);
    for (let y = 5; y <= 100; y += 5) square.push([100, y]);
    for (let x = 95; x >= 0; x -= 5) square.push([x, 100]);
    for (let y = 95; y >= 0; y -= 5) square.push([0, y]);
    expect(simplifyPolygon(square)).toEqual([[0, 0], [100, 0], [100, 100], [0, 100]]);
  });

  it('leaves a triangle alone', () => {
    expect(simplifyPolygon([[0, 0], [10, 0], [5, 8]])).toEqual([[0, 0], [10, 0], [5, 8]]);
  });
});