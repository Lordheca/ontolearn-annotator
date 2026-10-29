"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { CheckCircle2, Circle } from "lucide-react";
import { Button } from "@/app/_components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/app/_components/ui/dialog";
import { isSetupComplete, type SetupStatus } from "@/lib/project-setup";

/** ?getting-started=1 opens the popup on arrival (set after creating a project). */
export const GETTING_STARTED_PARAM = "getting-started";

type Props = {
  slug: string;
  status: SetupStatus;
  /** settings:write — only admins get the buttons that open Settings. */
  canEditSettings: boolean;
};

export function GettingStarted({ slug, status, canEditSettings }: Props) {
  const t = useTranslations("Project.GettingStarted");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(searchParams.get(GETTING_STARTED_PARAM) === "1");

  if (isSetupComplete(status)) {
    return null;
  }

  const steps = [
    { key: "classes", done: status.hasClasses, href: `/projects/${slug}/settings/class-types` },
    { key: "workflow", done: status.hasWorkflow, href: `/projects/${slug}/settings/annotations` },
    { key: "sourceTypes", done: status.hasSourceTypes, href: `/projects/${slug}/settings/source-types/create` },
  ] as const;
  const doneCount = steps.filter((step) => step.done).length;

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    // Drop ?getting-started=1 once closed, so a refresh doesn't open it again.
    if (!next && searchParams.has(GETTING_STARTED_PARAM)) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete(GETTING_STARTED_PARAM);
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname);
    }
  };

  return (
    <>
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 rounded-md border bg-background p-4">
        <p className="text-sm">
          {canEditSettings
            ? t("banner", { done: doneCount })
            : t("bannerReadOnly", { done: doneCount })}
        </p>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          {t("open")}
        </Button>
      </div>

      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("title")}</DialogTitle>
            <DialogDescription>{t("description")}</DialogDescription>
          </DialogHeader>

          <ol className="grid gap-3">
            {steps.map((step, i) => (
              <li key={step.key} className="flex items-start gap-3 rounded-md border p-3">
                {step.done ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-green-600" aria-label={t("done")} />
                ) : (
                  <Circle className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
                )}
                <div className="flex-1">
                  <p className="font-medium">
                    {t("step", { n: i + 1 })} · {t(`${step.key}.title`)}
                  </p>
                  <p className="text-sm text-muted-foreground">{t(`${step.key}.description`)}</p>
                </div>
                {canEditSettings && !step.done && (
                  <Button asChild size="sm">
                    {/* Navigating away drops the query string, so closing is enough. */}
                    <Link href={step.href} onClick={() => setOpen(false)}>
                      {t(`${step.key}.action`)}
                    </Link>
                  </Button>
                )}
              </li>
            ))}
          </ol>

          {!canEditSettings && <p className="text-sm text-muted-foreground">{t("askAdmin")}</p>}
        </DialogContent>
      </Dialog>
    </>
  );
}