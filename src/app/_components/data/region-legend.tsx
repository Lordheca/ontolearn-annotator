'use client';

import { useTranslations } from 'next-intl';
import { NEUTRAL_COLOR, levelStyle, type RegionLevel, type StyledRegion } from '@/lib/annotation-style';

function LineSample({ level }: { level: RegionLevel }) {
  const { strokeWidth, dash } = levelStyle(level);
  return (
    <svg width="24" height="8" aria-hidden="true">
      <line x1="0" y1="4" x2="24" y2="4" stroke="currentColor" strokeWidth={strokeWidth} strokeDasharray={dash ?? undefined} />
    </svg>
  );
}

function Swatch({ color }: { color: string }) {
  return <span className="inline-block h-3 w-3 shrink-0 rounded-sm border border-black/20" style={{ backgroundColor: color }} aria-hidden="true" />;
}

export function RegionLegend({ regions }: { regions: StyledRegion[] }) {
  const t = useTranslations('Workflow.regions');
  if (regions.length === 0) return null;

  // Each class once, in the order it first appears on the image.
  const classes = new Map<string, string>();
  for (const region of regions) {
    if (region.label && !classes.has(region.label)) classes.set(region.label, region.color);
  }
  const hasUnclassified = regions.some((region) => !region.label);

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-700 dark:text-gray-300">
      <span className="font-medium">{t('legend')}</span>
      {Array.from(classes, ([label, color]) => (
        <span key={label} className="flex items-center gap-1">
          <Swatch color={color} />
          {label}
        </span>
      ))}
      {hasUnclassified && (
        <span className="flex items-center gap-1">
          <Swatch color={NEUTRAL_COLOR} />
          {t('unclassified')}
        </span>
      )}
      <span className="flex items-center gap-1">
        <LineSample level="crystal" />
        {t('crystal')}
      </span>
      <span className="flex items-center gap-1">
        <LineSample level="subsection" />
        {t('subsection')}
      </span>
    </div>
  );
}