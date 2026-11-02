'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import OpenSeadragon from 'openseadragon';
import { styleRegions, type DrawnRegion, type StyledClass } from '@/lib/annotation-style';
import { attachRegionOverlay, type RegionOverlay } from './region-overlay';
import { RegionLegend } from './region-legend';
import { useLocale } from 'next-intl';

function isDzi(url: string): boolean {
  return /\.dzi(\?|$)/.test(url);
}

/**
 * The image with every region drawn so far, read-only (no drawing tool), and its legend.
 * Shown beside the steps that do not draw, so the annotator always sees the current state.
 */
export function RegionPreview({
  imageUrl,
  regions,
  classes,
  selectedId = null,
  height = '50vh',
}: {
  imageUrl: string;
  regions: DrawnRegion[];
  classes: StyledClass[];
  selectedId?: string | null;
  height?: string;
}) {
  const locale = useLocale();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<RegionOverlay | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!containerRef.current || !imageUrl) return;
    const viewer = OpenSeadragon({
      element: containerRef.current,
      tileSources: isDzi(imageUrl) ? imageUrl : { type: 'image', url: imageUrl },
      showNavigationControl: false,
    } as any);
    overlayRef.current = attachRegionOverlay(viewer);
    setReady(true);

    return () => {
      overlayRef.current?.destroy();
      overlayRef.current = null;
      setReady(false);
      viewer.destroy();
    };
  }, [imageUrl]);

  const styled = useMemo(
    () =>
      styleRegions(regions, classes, locale).map((region) =>
        region.id === selectedId ? { ...region, highlighted: true } : region
      ),
    [regions, classes, selectedId, locale]
  );

  useEffect(() => {
    overlayRef.current?.update(styled);
  }, [styled, ready]);

  return (
    <div className="space-y-2">
      <div className="relative border rounded bg-gray-50 dark:bg-gray-900" style={{ height: '50vh' }}>
        <div ref={containerRef} style={{ position: 'relative', height: '100%' }} />
      </div>
      <RegionLegend regions={styled} />
    </div>
  );
}