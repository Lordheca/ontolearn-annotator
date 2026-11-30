'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/app/_components/ui/button';
import { v4 as uuid } from 'uuid';
// @ts-ignore
import BetterPolygon from '@recogito/annotorious-better-polygon';
// @ts-ignore
import SelectorPack from '@recogito/annotorious-selector-pack';
// @ts-ignore
import * as Annotorious from '@recogito/annotorious-openseadragon';
import '@recogito/annotorious-openseadragon/dist/annotorious.min.css';
import OpenSeadragon from 'openseadragon';
import { ZoomIn, ZoomOut, View, Maximize, Minimize, Hand } from 'lucide-react';
import { styleRegions, type DrawnRegion, type StyledClass } from '@/lib/annotation-style';
import { attachRegionOverlay, type RegionOverlay } from './region-overlay';
import { RegionLegend } from './region-legend'
import { pathToPoints, simplifyPolygon } from '@/lib/polygon-simplify';
import { api } from '@/trpc/react';
import { Undo2 } from 'lucide-react';

type DrawingTool = 'rectangle' | 'polygon' | 'freehand';

/** Annotorious' own name for each tool ('freehand' comes from the selector pack). */
const ANNOTORIOUS_TOOL: Record<DrawingTool, string> = {
  rectangle: 'rect',
  polygon: 'polygon',
  freehand: 'freehand',
};

/** The tools a step offers, in toolbar order; the first one is selected on open. */
function allowedTools(toolType: 'rectangle' | 'polygon' | 'freehand' | 'both' | DrawingTool[] | undefined): DrawingTool[] {
  if (Array.isArray(toolType)) return toolType;
  if (!toolType || toolType === 'both') return ['polygon', 'rectangle'];
  return [toolType];
}

interface ImageSegmentationProps {
  imageUrl: string;
  toolType?: 'rectangle' | 'polygon' | 'freehand' | 'both' | DrawingTool[];
  allowMultiple?: boolean;
  onAreaSelected: (coordinates: any) => void;
  existingRegions?: DrawnRegion[];
  classes?: StyledClass[];
}

function isDzi(url: string): boolean {
  return /\.dzi(\?|$)/.test(url);
}

function parseAnnotationGeometry(annotation: any) {
  const selector = annotation?.target?.selector;
  if (!selector) return { type: 'unknown', raw: annotation };

  // Rectangle via Media Fragment: xywh=pixel:x,y,w,h (allow floats)
  if (selector.type === 'FragmentSelector' && typeof selector.value === 'string') {
    const m = selector.value.match(/xywh=pixel:([0-9.]+),([0-9.]+),([0-9.]+),([0-9.]+)/);
    if (m) {
      return {
        type: 'rectangle',
        coordinates: { x: Number(m[1]), y: Number(m[2]), width: Number(m[3]), height: Number(m[4]) },
        timestamp: new Date().toISOString(),
      };
    }
  }

  // Polygon via SVG selector with <polygon points="x,y ...">
  if (selector.type === 'SvgSelector' && typeof selector.value === 'string') {
    const pointsMatch = selector.value.match(/points=\"([^\"]+)\"/);
    if (pointsMatch) {
      const pointsStr = pointsMatch[1];
      const points = pointsStr
        .trim()
        .split(/\s+/)
        .map((p: string) => p.split(',').map((n: string) => Number(n)))
        .filter((arr: number[]) => arr.length === 2);
      if (points.length > 2) {
        return {
          type: 'polygon',
          coordinates: points,
          timestamp: new Date().toISOString(),
        };
      }
    }
  }
  // Freehand (pen) via SVG selector with <path d="...">: saved as a plain polygon,
  // so the history, preview and table code need no change.
  if (selector.type === 'SvgSelector' && typeof selector.value === 'string') {
    const pathMatch = selector.value.match(/\sd=["']([^"']+)["']/);
    if (pathMatch) {
      const points = simplifyPolygon(pathToPoints(pathMatch[1]));
      if (points.length > 2) {
        return {
          type: 'polygon',
          coordinates: points,
          timestamp: new Date().toISOString(),
        };
      }
    }
  }
  return { type: 'unknown', raw: annotation };
}

export function ImageSegmentation({
  imageUrl,
  toolType = 'polygon',
  allowMultiple = false,
  onAreaSelected,
  existingRegions,
  classes,
}: ImageSegmentationProps) {
  const t = useTranslations("Workflow.areaSelect");
  const locale = useLocale();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [annotate, setAnnotate] = useState<any>(null);
  // The pen is the user's choice (Settings > Appearance): the standard polygon tool,
  // or vertex mode (click to place dots, Done connects them).
  const { data: account } = api.account.get.useQuery(undefined, { retry: false, staleTime: 60_000 });
  const tools = allowedTools(toolType);
  const [selectedTool, setSelectedTool] = useState<'mouse' | DrawingTool>(tools[0]);
  // Vertex mode: the polygon tool, drawn as dots that Done connects.
  const vertexMode = account?.drawingMode === 'VERTICES' && selectedTool === 'polygon';
  const vertexModeRef = useRef(false);
  vertexModeRef.current = vertexMode;
  const [vertices, setVertices] = useState<[number, number][]>([]);
  const dotsRef = useRef<HTMLElement[]>([]);
  // Accepts a finished shape; shared by the standard tool and by Done.
  const acceptSelectionRef = useRef<((selection: any) => void) | null>(null);
  useEffect(() => {
    if (!vertexMode) setVertices([]);
  }, [vertexMode]);
  // Store only raw coordinates (rectangle object or polygon points array)
  const [areas, setAreas] = useState<any[]>([]);
  const lastAnnotationRef = useRef<any>(null);
  // True while a region is drawn; read by the Annotorious handlers, which only see
  // the state of the first render.
  const hasAreaRef = useRef(false);
  const overlayRef = useRef<RegionOverlay | null>(null);
  const viewerRef = useRef<any>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    if (!containerRef.current || !imageUrl) return;

    const viewerInstance = OpenSeadragon({
      element: containerRef.current,
      tileSources: isDzi(imageUrl) ? imageUrl : { type: 'image', url: imageUrl },
      showNavigationControl: false, // our own buttons replace it (step 2)
      // Zoom range
      maxZoomPixelRatio: 4,    // up to 4× the image's native pixels
      minZoomImageRatio: 0.8,  // can zoom out a little past "fit"
      visibilityRatio: 0.5,    // at least half the image stays on screen when panning
      // Mouse: wheel zooms, clicks never zoom (clicks are for drawing)
      gestureSettingsMouse: {
        scrollToZoom: true,
        clickToZoom: false,
        dblClickToZoom: false,
      },
    } as any);

    viewerRef.current = viewerInstance;
    overlayRef.current = attachRegionOverlay(viewerInstance);
    setVertices([]);
    viewerInstance.addHandler('canvas-click', (e: any) => {
      if (!vertexModeRef.current || !e.quick) return; // a drag pans, a short click places a point
      const p = viewerInstance.viewport.viewerElementToImageCoordinates(e.position);
      setVertices((prev) => [...prev, [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100]]);
    });
    const annotorious = Annotorious(viewerInstance, { disableEditor: true });
    setAnnotate(annotorious);
    BetterPolygon(annotorious);
    SelectorPack(annotorious, { tools: ['freehand'] });

    // initialize tool
    annotorious.setDrawingEnabled(true);
    annotorious.setDrawingTool(ANNOTORIOUS_TOOL[selectedTool === 'mouse' ? tools[0] : selectedTool]);

    // events
    const acceptSelection = (selection: any) => {
      // Build a persistent WebAnnotation with an explicit id
      const annotation = {
        ...selection,
        type: 'Annotation',
        id: `#${uuid()}`,
      };

      // Enforce single selection if required: remove all existing first
      if (!allowMultiple && typeof annotorious.getAnnotations === 'function') {
        const existing = annotorious.getAnnotations();
        existing.forEach((a: any) => annotorious.removeAnnotation(a));
      }

      // Add to Annotorious so it stays visible
      annotorious.addAnnotation(annotation, true);

      // Parse and store only raw coordinates for upstream consumer
      const parsed = parseAnnotationGeometry(annotation);
      const coords = parsed.coordinates ?? parsed; // fallback just in case
      if (allowMultiple) {
        setAreas(prev => [...prev, coords]);
      } else {
        setAreas([coords]);
        lastAnnotationRef.current = annotation;
      }

      // Single-region steps: stop drawing once a region exists, so a stray click
      // cannot start a second shape. Clear turns drawing back on.
      hasAreaRef.current = true;
      annotorious.cancelSelected();
      annotorious.setDrawingEnabled(allowMultiple && !vertexModeRef.current);
    };
    acceptSelectionRef.current = acceptSelection;
    annotorious.on('createSelection', acceptSelection);

    // Listen for annotation updates (when user edits existing annotation)
    annotorious.on('updateAnnotation', (annotation: any, previous: any) => {      
      // Parse the updated coordinates
      const parsed = parseAnnotationGeometry(annotation);
      const coords = parsed.coordinates ?? parsed;

      if (allowMultiple) {
        // Find and update the specific annotation
        setAreas(prev => {
          const idx = prev.findIndex((a: any) => {
            // Try to match by comparing coordinates (rough match)
            return JSON.stringify(a) === JSON.stringify(parseAnnotationGeometry(previous).coordinates ?? parseAnnotationGeometry(previous));
          });
          if (idx >= 0) {
            const updated = [...prev];
            updated[idx] = coords;
            return updated;
          }
          return prev;
        });
      } else {
        // Single selection: just replace
        setAreas([coords]);
        lastAnnotationRef.current = annotation;
      }
    });

    annotorious.on('cancelSelected', () => {
      annotorious.setDrawingEnabled(!vertexModeRef.current && (allowMultiple || !hasAreaRef.current));
    });

    return () => {
      overlayRef.current?.destroy();
      overlayRef.current = null;
      viewerRef.current = null;
      viewerInstance?.destroy();
    };

  }, [imageUrl]);

  useEffect(() => {
    if (!annotate) return;
    // Dragging pans only in Hand mode; in a drawing mode a drag never moves the image.
    const viewer = viewerRef.current;
    if (viewer) {
      viewer.panHorizontal = selectedTool === 'mouse' || vertexMode;
      viewer.panVertical = selectedTool === 'mouse' || vertexMode;
    }
    if (selectedTool === 'mouse' || vertexMode) {
      annotate.setDrawingEnabled(false);
    } else {
      annotate.setDrawingEnabled(allowMultiple || !hasAreaRef.current);
      annotate.setDrawingTool(ANNOTORIOUS_TOOL[selectedTool]);
      annotate.cancelSelected();
    }
  }, [selectedTool, annotate, vertexMode]);

  // Keep drawing in step with the regions: always on for multi-region steps; for
  // single-region steps only while no region is drawn (e.g. after Clear).
  useEffect(() => {
    hasAreaRef.current = areas.length > 0;
    if (!annotate || selectedTool === 'mouse' || vertexMode) return;
    annotate.setDrawingEnabled(allowMultiple || areas.length === 0);
  }, [areas, annotate, allowMultiple, selectedTool, vertexMode]);

  // Draw the placed points as dots pinned to the image (first one blue).
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    dotsRef.current.forEach((el) => viewer.removeOverlay(el));
    dotsRef.current = vertices.map(([x, y], i) => {
      const el = document.createElement('div');
      el.style.cssText =
        'width:12px;height:12px;border-radius:9999px;border:2px solid white;' +
        'box-shadow:0 0 2px rgba(0,0,0,.7);pointer-events:none;' +
        `background:${i === 0 ? '#2563eb' : '#ef4444'};`;
      viewer.addOverlay({
        element: el,
        location: viewer.viewport.imageToViewportCoordinates(x, y),
        placement: (OpenSeadragon as any).Placement.CENTER,
      });
      return el;
    });
  }, [vertices]);

  // Done: connect the points into the same polygon the standard tool produces.
  const finishVertices = () => {
    if (vertices.length < 3 || !acceptSelectionRef.current) return;
    const points = vertices.map(([x, y]) => `${x},${y}`).join(' ');
    acceptSelectionRef.current({
      type: 'Annotation',
      body: [],
      target: {
        source: imageUrl,
        selector: { type: 'SvgSelector', value: `<svg><polygon points="${points}"></polygon></svg>` },
      },
    });
    setVertices([]);
  };

  useEffect(() => {
    const onChange = () => setIsFullscreen(document.fullscreenElement === wrapperRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const styledRegions = useMemo(
    () => styleRegions(existingRegions ?? [], classes ?? [], locale),
    [existingRegions, classes, locale]
  );
  useEffect(() => {
    overlayRef.current?.update(styledRegions);
  }, [styledRegions, annotate]);

  const handleConfirm = () => {
    // Get fresh annotations from Annotorious in case they were edited
    if (annotate && typeof annotate.getAnnotations === 'function') {
      const currentAnnotations = annotate.getAnnotations();

      if (currentAnnotations && currentAnnotations.length > 0) {
        // Parse all current annotations fresh
        const freshAreas = currentAnnotations.map((ann: any) => {
          const parsed = parseAnnotationGeometry(ann);
          return parsed.coordinates ?? parsed;
        });

        if (allowMultiple) {
          onAreaSelected(freshAreas);
        } else if (freshAreas[0]) {
          onAreaSelected(freshAreas[0]);
        }
        return;
      }
    }

    // Fallback to cached state if Annotorious doesn't have getAnnotations
    if (allowMultiple) {
      onAreaSelected(areas);
    } else if (areas[0]) {
      onAreaSelected(areas[0]);
    }
  };

  const handleClear = () => {
    setAreas([]);
    setVertices([]);
    lastAnnotationRef.current = null;
    if (annotate && typeof annotate.getAnnotations === 'function') {
      const anns = annotate.getAnnotations();
      anns.forEach((a: any) => annotate.removeAnnotation(a));
    }
    annotate?.cancelSelected();
  };

  const zoomBy = (factor: number) => {
    const viewport = viewerRef.current?.viewport;
    if (!viewport) return;
    viewport.zoomBy(factor);
    viewport.applyConstraints(); // keep within maxZoomPixelRatio / minZoomImageRatio
  };

  const fitView = () => {
    viewerRef.current?.viewport.goHome();
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      wrapperRef.current?.requestFullscreen();
    }
  };

  return (
    <div
      ref={wrapperRef}
      className={`space-y-4 ${isFullscreen ? 'bg-background p-4 h-screen flex flex-col overflow-auto' : ''}`}
    >
      <div className="p-2 flex items-center gap-2 text-sm">
        <span className="font-medium">{t("toolLabel")}</span>
        {tools.includes('polygon') && (
          <Button
            variant={selectedTool === 'polygon' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setSelectedTool('polygon')}
          >
            {t("tools.polygon")}
          </Button>
        )}
        {tools.includes('rectangle') && (
          <Button
            variant={selectedTool === 'rectangle' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setSelectedTool('rectangle')}
          >
            {t("tools.rectangle")}
          </Button>
        )}
        {vertexMode && (
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="icon" disabled={vertices.length === 0}
              title={t("vertices.undo")} aria-label={t("vertices.undo")}
              onClick={() => setVertices((v) => v.slice(0, -1))}>
              <Undo2 className="h-4 w-4" />
            </Button>
            <Button type="button" size="sm" disabled={vertices.length < 3} onClick={finishVertices}>
              {t("vertices.done")}
            </Button>
          </div>
        )}
        {tools.includes('freehand') && (
          <Button
            variant={selectedTool === 'freehand' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setSelectedTool('freehand')}
          >
            {t("tools.freehand")}
          </Button>
        )}
        <Button
          variant={selectedTool === 'mouse' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setSelectedTool('mouse')}
        >
          <Hand className="h-4 w-4 mr-1" />
          {t("tools.mouse")}
        </Button>
        {selectedTool === 'mouse' && (
          <span className="ml-2 text-gray-600 italic">{t("mouseHint")}</span>
        )}
        {allowMultiple && (
          <span className="ml-2 px-2 py-1 bg-purple-100 text-purple-700 rounded">
            {t("multipleAllowed")}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          <Button variant="outline" size="sm" onClick={() => zoomBy(1.5)}
            title={t("zoomIn")} aria-label={t("zoomIn")}>
            <ZoomIn className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="sm" onClick={() => zoomBy(1 / 1.5)}
            title={t("zoomOut")} aria-label={t("zoomOut")}>
            <ZoomOut className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="sm" onClick={fitView}
            title={t("fitView")} aria-label={t("fitView")}>
            <View className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="sm" onClick={toggleFullscreen}
            title={isFullscreen ? t("exitFullscreen") : t("fullscreen")}
            aria-label={isFullscreen ? t("exitFullscreen") : t("fullscreen")}>
            {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      <div
        className={`relative border rounded bg-gray-50 ${isFullscreen ? 'flex-1 min-h-0' : ''}`}
        style={isFullscreen ? undefined : { height: '60vh' }}
      >
        <div ref={containerRef} className="seadragon-viewer" style={{ position: 'relative', height: '100%' }} />

        {allowMultiple && areas.length > 0 && (
          <div className="absolute top-4 right-4 bg-green-500 text-white px-3 py-1 rounded-full text-xs">
            ✓ {t("selected", { count: areas.length })}
          </div>
        )}
      </div>

      <RegionLegend regions={styledRegions} />

      <div className="flex gap-2">
        <Button
          onClick={handleConfirm}
          disabled={areas.length === 0}
          className="flex-1"
        >
          {allowMultiple
            ? t("confirmMultiple", { count: areas.length })
            : t("confirmSingle")}
        </Button>
        {areas.length > 0 && (
          <Button onClick={handleClear} variant="outline">{t("clear")}</Button>
        )}
      </div>
    </div>
  );
}