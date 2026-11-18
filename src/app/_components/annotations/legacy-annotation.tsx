"use client";

import { useState } from "react";
import { Eye } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/app/_components/ui/button";
import AoiPreviewModal from "@/app/_components/annotations/aoi-preview-modal";
import type { AoiPreview } from "@/lib/aoi-preview";
import type { StyledClass } from "@/lib/annotation-style";

interface LegacyAnnotationProps {
  imageUrl: string;
  title: string;
  aois: AoiPreview[];
  annotationCount: number;
  lastAnnotated: Date | null;
  /** Names, or the author type ("USER") when there is none; see annotatorsOf. */
  annotators?: string[];
  classes?: StyledClass[];
  /** The Annotator, started empty. Shown only once the user chooses to annotate again. */
  children: React.ReactNode;
}

/**
 * An image annotated before ticket 7c has no saved steps to reopen (decision 4): its
 * regions are shown read-only, and it can be annotated again from the start. Saving that
 * new annotation replaces the old one; nothing changes until then.
 */
export function LegacyAnnotation({ imageUrl, title, aois, annotationCount, lastAnnotated, annotators = ["USER"], classes, children }: LegacyAnnotationProps) {
  const t = useTranslations("Annotations.legacy");

  const [annotatingAgain, setAnnotatingAgain] = useState(false);

  const startAgain = () => {
    const confirmed = window.confirm(t("confirm"));
    if (confirmed) {
      setAnnotatingAgain(true);
    }
  };

  if (annotatingAgain) {
    return (
      <div className="space-y-4">
        <div className="p-3 bg-yellow-50 border-l-4 border-yellow-500 text-sm text-yellow-900">
          {t("annotatingAgain")}
        </div>
        {children}
      </div>
    );
  }

  return (
    <div className="mb-4 p-4 bg-yellow-100 border-l-4 border-yellow-500 space-y-3">
      <p className="text-yellow-800">
        {t("notice")}
      </p>
      <div className="flex flex-wrap gap-2">
        <AoiPreviewModal
          trigger={
            <Button size="sm" variant="outline">
              <Eye className="w-4 h-4 mr-1" />
              {t("view")}
            </Button>
          }
          imageUrl={imageUrl}
          aois={aois}
          title={title}
          annotationCount={annotationCount}
          aoiCount={aois.length}
          annotators={annotators}
          lastAnnotated={lastAnnotated}
          classes={classes}
        />
        <Button size="sm" onClick={startAgain}>
          {t("annotateAgain")}
        </Button>
      </div>
    </div>
  );
}