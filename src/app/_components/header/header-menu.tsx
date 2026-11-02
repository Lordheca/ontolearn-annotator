import { Button } from "@/app/_components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/app/_components/ui/sheet";
import { Project } from "@/lib/definitions";
import { Brain, Menu } from "lucide-react";
import { GettingStartedIcon } from "@/app/_components/projects/getting-started";
import type { SetupStatus } from "@/lib/project-setup";
import { getTranslations } from "next-intl/server";
import { checkPermission } from "@/lib/abac-client";
import Link from "next/link";
import DropdownUser from "./dropdown-user";
import HeaderLink from "./header-link";

export default async function HeaderMenu({
  project,
  annotationsEnabled = true,
  gettingStarted,
}: {
  project?: Project;
  /** Getting started: false until the project has active classes and a workflow YAML. */
  annotationsEnabled?: boolean;
  /** Getting started: shows the checklist icon (admins, setup complete). */
  gettingStarted?: { slug: string; status: SetupStatus; canEditSettings: boolean };
}) {
  const t = await getTranslations("Project.Header");
  
  // Check permissions server-side
  const canReadData = project ? await checkPermission(project.id, "data:read") : false;
  const canWritePlayground = project ? await checkPermission(project.id, "playground:write") : false;
  const canReadTask = project ? await checkPermission(project.id, "task:read") : false;

  
  const annotationsLink = !project ? null : annotationsEnabled ? (
    <HeaderLink href={`/projects/${project.slug}/annotations`}>{t('annotations')}</HeaderLink>
  ) : (
    <span
      title={t('annotationsDisabled')}
      aria-disabled="true"
      className="cursor-not-allowed text-muted-foreground/50"
    >
      {t('annotations')}
    </span>
  );

  return (
    <header className="sticky top-0 flex h-16 items-center gap-4 border-b bg-background px-4 md:px-6 z-10">
      <nav className="hidden flex-col gap-6 text-lg font-medium md:flex md:flex-row md:items-center md:gap-5 md:text-sm lg:gap-6">
        <Link
          href="/projects"
          className="flex items-center gap-2 text-lg font-semibold md:text-base"
        >
          <Brain className="h-6 w-6" />
          <span className="sr-only">{t('title')}</span>
        </Link>
        {project && (
          <>
            <HeaderLink href={`/projects/${project.slug}`}>{t('dashboard')}</HeaderLink>
            {canReadData && (
              <HeaderLink href={`/projects/${project.slug}/data`}>{t('data')}</HeaderLink>
            )}
            {canWritePlayground && (
              <HeaderLink href={`/projects/${project.slug}/playground`}>{t('playground')}</HeaderLink>
            )}
            {canReadTask && (
              <HeaderLink href={`/projects/${project.slug}/tasks`}>{t('tasks')}</HeaderLink>
            )}
            {annotationsLink}
            <HeaderLink href={`/projects/${project.slug}/settings`}>{t('settings')}</HeaderLink>
          </>
        )}
      </nav>
      <Sheet>
        <SheetTrigger asChild>
          <Button
            variant="outline"
            size="icon"
            className="shrink-0 md:hidden"
          >
            <Menu className="h-5 w-5" />
            <span className="sr-only">{t('toggleNavigation')}</span>
          </Button>
        </SheetTrigger>
        <SheetContent side="left">
          <nav className="grid gap-6 text-lg font-medium">
            <Link
              href="/projects"
              className="flex items-center gap-2 text-lg font-semibold"
            >
              <Brain className="h-6 w-6" />
              <span className="sr-only">{t('title')}</span>
            </Link>
            {project && (
              <>
                {/* Same gating as the desktop nav above: it hid these three, the mobile
                    sheet showed them to everyone. */}
                <HeaderLink href={`/projects/${project.slug}`}>{t('dashboard')}</HeaderLink>
                {canReadData && (
                  <HeaderLink href={`/projects/${project.slug}/data`}>{t('data')}</HeaderLink>
                )}
                {canWritePlayground && (
                  <HeaderLink href={`/projects/${project.slug}/playground`}>{t('playground')}</HeaderLink>
                )}
                {canReadTask && (
                  <HeaderLink href={`/projects/${project.slug}/tasks`}>{t('tasks')}</HeaderLink>
                )}
                {annotationsLink}
                <HeaderLink href={`/projects/${project.slug}/settings`}>{t('settings')}</HeaderLink>
              </>
            )}
          </nav>
        </SheetContent>
      </Sheet>
      <div className="flex w-full justify-end items-center gap-4 md:ml-auto md:gap-2 lg:gap-4">
        {gettingStarted && <GettingStartedIcon {...gettingStarted} />}
        <DropdownUser />
      </div>
    </header>
  )
}