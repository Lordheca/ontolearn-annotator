"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { CheckCircle2, Circle, ListChecks } from "lucide-react";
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
  /** settings:write — only admins get the step buttons and the header icon. */
  canEditSettings: boolean;
};

function stepsOf(slug: string, status: SetupStatus) {
  return [
    { key: "classes", done: status.hasClasses, href: `/projects/${slug}/settings/class-types` },
    { key: "sourceTypes", done: status.hasSourceTypes, href: `/projects/${slug}/settings/source-types/create` },
    { key: "workflow", done: status.hasWorkflow, href: `/projects/${slug}/settings/annotations` },
  ] as const;
}

/** The popup itself, shared by the banner (setup incomplete) and the header icon (complete). */
function GettingStartedDialog({
  slug,
  status,
  canEditSettings,
  open,
  onOpenChange,
  onNavigate,
}: Props & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A step button was clicked: close without touching the URL, the link navigates. */
  onNavigate: () => void;
}) {
  const t = useTranslations("Project.GettingStarted");
  const steps = stepsOf(slug, status);
  const doneCount = steps.filter((step) => step.done).length;
  const complete = doneCount === steps.length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-6 p-8">
        <DialogHeader className="space-y-2">
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{complete ? t("descriptionComplete") : t("description")}</DialogDescription>
        </DialogHeader>

        <ol className="grid gap-5">
          {steps.map((step, i) => (
            <li key={step.key} className="flex flex-col gap-4 rounded-lg border p-5">
              <div className="flex items-start gap-3">
                {step.done ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-green-600" aria-label={t("done")} />
                ) : (
                  <Circle className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
                )}
                <div className={step.done ? "space-y-1 opacity-60" : "space-y-1"}>
                  <p className="font-medium">
                    {t("step", { n: i + 1 })} · {t(`${step.key}.title`)}
                  </p>
                  <p className="text-sm text-muted-foreground">{t(`${step.key}.description`)}</p>
                </div>
              </div>
              {canEditSettings &&
                (step.done ? (
                  // Done: same button, greyed out, not clickable.
                  <Button size="sm" variant="secondary" disabled className="w-52 self-center">
                    {t(`${step.key}.action`)}
                  </Button>
                ) : (
                  <Button asChild size="sm" className="w-52 self-center">
                    <Link href={step.href} onClick={onNavigate}>
                      {t(`${step.key}.action`)}
                    </Link>
                  </Button>
                ))}
            </li>
          ))}
        </ol>

        {!canEditSettings && (
          <p className="text-center text-sm text-muted-foreground">{t("askAdmin")}</p>
        )}

        <p
          className={
            complete
              ? "text-center text-sm font-semibold text-green-500"
              : "text-center text-sm text-muted-foreground"
          }
        >
          {t("progress", { done: doneCount, total: steps.length })}
        </p>
      </DialogContent>
    </Dialog>
  );
}

/** Banner + popup while setup is incomplete (everyone sees the banner). */
export function GettingStarted({ slug, status, canEditSettings }: Props) {
  const t = useTranslations("Project.GettingStarted");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(searchParams.get(GETTING_STARTED_PARAM) === "1");
  const complete = isSetupComplete(status);

  // The App Router keeps layouts mounted between pages, so the status computed in
  // layout.tsx would stay as it was on arrival. While setup is incomplete, re-render
  // the server components on each navigation so the checkmarks follow Settings.
  useEffect(() => {
    if (!complete) {
      router.refresh();
    }
    // Only on navigation: `complete` and `router` changing must not trigger a refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  if (complete) {
    return null;
  }

  const doneCount = stepsOf(slug, status).filter((step) => step.done).length;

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
      <GettingStartedDialog
        slug={slug}
        status={status}
        canEditSettings={canEditSettings}
        open={open}
        onOpenChange={onOpenChange}
        onNavigate={() => setOpen(false)}
      />
    </>
  );
}

/** Header icon once setup is complete: admins can still look at the steps. */
export function GettingStartedIcon({ slug, status, canEditSettings }: Props) {
  const t = useTranslations("Project.GettingStarted");
  const [open, setOpen] = useState(false);

  if (!canEditSettings || !isSetupComplete(status)) {
    return null;
  }

  return (
    <>
      <Button variant="outline" size="icon" onClick={() => setOpen(true)} title={t("open")} aria-label={t("open")}>
        <ListChecks className="h-5 w-5 text-green-500" />
      </Button>
      <GettingStartedDialog
        slug={slug}
        status={status}
        canEditSettings={canEditSettings}
        open={open}
        onOpenChange={setOpen}
        onNavigate={() => setOpen(false)}
      />
    </>
  );
}