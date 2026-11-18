"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { parseWorkflowDefinition } from "@/lib/workflow-engine/parser";
import { compileWorkflowToMachine } from "@/lib/workflow-engine/compiler";
import { loadDataSources } from "@/lib/workflow-engine/data-source-loader";
import { eventsFromTrace, replayEvents } from "@/lib/workflow-engine/event-log";
import type { HistoryStep } from "@/lib/workflow-engine/types";
import type { StyledClass } from "@/lib/annotation-style";
import { ReadOnlyStepRenderer } from "@/app/_components/workflow/read-only-step-renderer";
import type { HistoryVersion } from "./types";

type Props = {
  version: HistoryVersion;
  /** The project's current workflow YAML; null if none is configured. */
  workflowYaml: string | null;
  projectId: string;
  slug: string;
  imageUrl: string;
  classes: StyledClass[];
};

type Result =
  | { kind: "loading" }
  | { kind: "steps"; steps: HistoryStep[] }
  | { kind: "noTrace" }
  | { kind: "notReplayable" };

/**
 * The steps of a version, read-only (F1-08). The trace is replayed on the project's
 * current workflow, as the Annotator does when it reopens an image. If it replays to the
 * end, its steps are shown; if it stops early, or there is no trace (before ticket 7c),
 * a note is shown instead.
 */
export function VersionSteps({ version, workflowYaml, projectId, slug, imageUrl, classes }: Props) {
  const t = useTranslations("Annotations.history.steps");
  const [result, setResult] = useState<Result>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;

    const run = async (): Promise<Result> => {
      const events = eventsFromTrace(version.trace);
      if (!events) return { kind: "noTrace" };
      if (!workflowYaml) return { kind: "notReplayable" };

      // Same steps as WorkflowAnnotator.startWorkflow.
      const workflow = parseWorkflowDefinition(workflowYaml.replace(/\$\{imageUrl\}/g, imageUrl));
      const workflowWithData = await loadDataSources(workflow, { projectId, slug });
      const { machine } = compileWorkflowToMachine(workflowWithData);
      const replay = replayEvents(machine, workflowWithData, events);
      // Only the history is needed; nothing will interact with this actor.
      replay.actor.stop();

      return replay.stoppedAt === null
        ? { kind: "steps", steps: replay.history.steps }
        : { kind: "notReplayable" };
    };

    setResult({ kind: "loading" });
    run()
      .then((r) => !cancelled && setResult(r))
      .catch((err) => {
        // A workflow that fails to load is treated like one that does not replay.
        console.error("[History] Replay failed:", err);
        if (!cancelled) setResult({ kind: "notReplayable" });
      });

    return () => {
      cancelled = true;
    };
  }, [version, workflowYaml, projectId, slug, imageUrl]);

  if (result.kind === "loading") {
    return <p className="text-sm text-gray-500 dark:text-gray-400">{t("loading")}</p>;
  }

  if (result.kind === "noTrace") {
    return <Note>{t("noTrace")}</Note>;
  }

  if (result.kind === "notReplayable") {
    return (
      <Note>
        {version.workflowVersion
          ? t("otherWorkflow", { version: version.workflowVersion })
          : t("otherWorkflowUnknown")}
      </Note>
    );
  }

  return (
    <div>
      <h3 className="mb-2 text-sm font-medium text-gray-900 dark:text-gray-100">{t("title")}</h3>
      {result.steps.map((step, index) => (
        <ReadOnlyStepRenderer
          key={`${step.stateId}-${index}`}
          step={step}
          stepNumber={index + 1}
          imageUrl={imageUrl}
          classes={classes}
        />
      ))}
    </div>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded border-l-4 border-gray-400 bg-gray-50 p-3 text-sm text-gray-700 dark:bg-gray-800 dark:text-gray-300">
      {children}
    </p>
  );
}
