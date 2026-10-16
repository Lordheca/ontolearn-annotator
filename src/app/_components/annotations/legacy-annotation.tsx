"use client";

import { useState } from "react";
import { Eye } from "lucide-react";
import { Button } from "@/app/_components/ui/button";
import AoiPreviewModal from "@/app/_components/annotations/aoi-preview-modal";
import type { AoiPreview } from "@/lib/aoi-preview";

interface LegacyAnnotationProps {
  imageUrl: string;
  title: string;
  aois: AoiPreview[];
  annotationCount: number;
  lastAnnotated: Date | null;
  /** The Annotator, started empty. Shown only once the user chooses to annotate again. */
  children: React.ReactNode;
}

/**
 * An image annotated before ticket 7c has no saved steps to reopen (decision 4): its
 * regions are shown read-only, and it can be annotated again from the start. Saving that
 * new annotation replaces the old one; nothing changes until then.
 */
export function LegacyAnnotation({ imageUrl, title, aois, annotationCount, lastAnnotated, children }: LegacyAnnotationProps) {
  const [annotatingAgain, setAnnotatingAgain] = useState(false);

  const startAgain = () => {
    const confirmed = window.confirm(
      "This image will be annotated again from the start. When you save, the new annotation replaces the current one. Continue?"
    );
    if (confirmed) {
      setAnnotatingAgain(true);
    }
  };

  if (annotatingAgain) {
    return (
      <div className="space-y-4">
        <div className="p-3 bg-yellow-50 border-l-4 border-yellow-500 text-sm text-yellow-900">
          You are annotating this image again. The current annotation is replaced only when you save.
        </div>
        {children}
      </div>
    );
  }

  return (
    <div className="mb-4 p-4 bg-yellow-100 border-l-4 border-yellow-500 space-y-3">
      <p className="text-yellow-800">
        This image was annotated before annotations could be edited, so its steps cannot be reopened.
        You can look at the current annotation, or annotate the image again.
      </p>
      <div className="flex flex-wrap gap-2">
        <AoiPreviewModal
          trigger={
            <Button size="sm" variant="outline">
              <Eye className="w-4 h-4 mr-1" />
              View current annotation
            </Button>
          }
          imageUrl={imageUrl}
          aois={aois}
          title={title}
          annotationCount={annotationCount}
          aoiCount={aois.length}
          annotators={["USER"]}
          lastAnnotated={lastAnnotated}
        />
        <Button size="sm" onClick={startAgain}>
          Annotate again (replaces the current annotation)
        </Button>
      </div>
    </div>
  );
}