"use client";

import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { localize } from "@/lib/workflow-engine/utils/localize";
import type { Actor, AnyStateMachine } from "xstate";
import { parseWorkflowDefinition } from "@/lib/workflow-engine/parser";
import { compileWorkflowToMachine } from "@/lib/workflow-engine/compiler";
import { loadDataSources } from "@/lib/workflow-engine/data-source-loader";
import { 
  initializeHistory, 
  addHistoryStep, 
  getCompletedSteps
} from "@/lib/workflow-engine/history-manager";
import {
  activeStateOf,
  captureHistoryStep,
  createLoggedEvent,
  describePartialRestore,
  replayEvents,
  withoutLastStep,
  type LoggedEvent,
  type PartialRestore,
} from "@/lib/workflow-engine/event-log";
import type { WorkflowHistory, WorkflowDefinition } from "@/lib/workflow-engine/types";
import { WorkflowStateRenderer } from "@/app/_components/workflow/workflow-state-renderer";
import { HistoryStepRenderer } from "@/app/_components/workflow/history-step-renderer";
import { Button } from "@/app/_components/ui/button";
import type { ImageClasses } from "@/lib/annotations";
import { regionsFromAnnotations, type StyledClass } from "@/lib/annotation-style";

interface WorkflowAnnotatorProps {
  projectId: string;
  projectSlug: string;
  dataFileId: string;
  userId: string;
  imageUrl: string;
  workflowYaml?: string;
  /** The image's expert class and suggestions, used by the class steps. */
  imageClasses?: ImageClasses;
  /**
   * updatedAt of the image's saved AnnotationSession, null when it has none. Sent back
   * on save: if someone saved the image in the meantime, the save is refused (409).
   */
  sessionUpdatedAt?: string | null;
  /**
   * The event log of the image's saved session. When given, it is replayed on mount:
   * the Annotator opens on the step after the last saved one (the final step, with Save).
   */
  initialEvents?: LoggedEvent[];
  /** Workflow version the saved session was recorded with (AnnotationSession.workflowVersion). */
  savedWorkflowVersion?: string | null;
  classes?: StyledClass[];
}

// One shared value, so a missing prop does not create a new object on every render.
const NO_IMAGE_CLASSES: ImageClasses = { expert: null, suggestions: [] };
const NO_EVENTS: LoggedEvent[] = [];
const NO_CLASSES: StyledClass[] = [];

export function WorkflowAnnotator({ projectId, projectSlug, dataFileId, userId, imageUrl, workflowYaml, imageClasses = NO_IMAGE_CLASSES, sessionUpdatedAt = null, initialEvents = NO_EVENTS, savedWorkflowVersion = null, classes = NO_CLASSES }: WorkflowAnnotatorProps) {
  const router = useRouter();
  const t = useTranslations("Workflow");
  const locale = useLocale();
  const [actor, setActor] = useState<Actor<AnyStateMachine> | null>(null);
  const [currentState, setCurrentState] = useState<any>(null);
  const [context, setContext] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [machine, setMachine] = useState<any>(null);
  // The event log: every event sent to the machine, in order, loop answers included.
  // It is what gets saved, and replaying it rebuilds the workflow (see event-log.ts).
  const [annotations, setAnnotations] = useState<LoggedEvent[]>([]);
  const [workflowDef, setWorkflowDef] = useState<WorkflowDefinition | null>(null);
  // Set when the saved steps could only be restored in part (never fails silently).
  const [partialRestore, setPartialRestore] = useState<PartialRestore | null>(null);
  
  // History management: the steps shown on screen, derived from the log.
  const [history, setHistory] = useState<WorkflowHistory>(initializeHistory());
  const knownClassNames = useMemo(() => new Set(classes.map((c) => c.name)), [classes]);
  const regions = useMemo(
    () => regionsFromAnnotations(annotations, knownClassNames),
    [annotations, knownClassNames]
  );

  // Auto-start workflow on mount
  useEffect(() => {
    startWorkflow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Empty dependency array = run once on mount

  /** Makes `newActor` the running one and shows the state it is in. */
  const attachActor = (newActor: Actor<AnyStateMachine>, newMachine: AnyStateMachine) => {
    newActor.subscribe((snapshot) => {
      setCurrentState(snapshot);
      setContext(snapshot.context);
    });
    const snapshot = newActor.getSnapshot();
    setCurrentState(snapshot);
    setContext(snapshot.context);
    setMachine(newMachine);
    setActor(newActor);
  };

  const startWorkflow = async () => {
    try {
      setError(null);
      setAnnotations([]);
      setHistory(initializeHistory()); // Reset history

      const yaml = workflowYaml;
      if (!yaml) {
        throw new Error("No workflow definition provided.");
      }
      const finalYaml = yaml.replace(/\$\{imageUrl\}/g, imageUrl);
      
      const workflow = parseWorkflowDefinition(finalYaml);
      
      setWorkflowDef(workflow);
      
      // Load fetch-type data sources
      const workflowWithData = await loadDataSources(workflow, { 
        projectId,
        slug: projectSlug
      });
      
      const { machine } = compileWorkflowToMachine(workflowWithData);

      // A saved image reopens where it was left: its log is replayed into the machine.
      const result = replayEvents(machine, workflowWithData, initialEvents);
      setPartialRestore(describePartialRestore(result, savedWorkflowVersion, workflow.metadata.version));

      attachActor(result.actor, machine);
      setAnnotations(result.applied);
      setHistory(result.history);
      
    } catch (err) {
      console.error('[Workflow] Error:', err);
      setError(err instanceof Error ? err.message : String(err));
      setCurrentState(null);
      setContext(null);
    }
  };

  /**
   * Discards the last step (and any loop answer after it) and rebuilds the workflow by
   * replaying the rest of the log into a fresh machine.
   */
  const handleGoBack = async () => {
    if (!history.canGoBack || !workflowDef) {
      return;
    }

    const confirmed = window.confirm(t("navigation.goBackConfirm"));
    
    if (!confirmed) {
      return;
    }

    try {
      const kept = withoutLastStep(workflowDef, annotations);

      if (actor) {
        actor.stop();
        setActor(null);
      }

      // Load data sources again (needed for dynamic data)
      const workflowWithData = await loadDataSources(workflowDef, { 
        projectId,
        slug: projectSlug
      });
      const { machine } = compileWorkflowToMachine(workflowWithData);

      const result = replayEvents(machine, workflowWithData, kept);
      if (result.stoppedAt !== null) {
        // The same workflow replaying its own log: only a bug can get here.
        throw new Error(`step "${kept[result.stoppedAt].stateId}" could not be replayed`);
      }

      attachActor(result.actor, machine);
      setAnnotations(result.applied);
      setHistory(result.history);
      
    } catch (err) {
      console.error('[History] Error going back:', err);
      setError(t("errors.goBackFailed", { message: err instanceof Error ? err.message : String(err) }));
    }
  };

  const stopWorkflow = () => {
    if (actor) {
      actor.stop();
      setActor(null);
      setCurrentState(null);
      setContext(null);
      setMachine(null);
    }
  };

  // Stop button: leave the Annotator without saving. Asks first when steps were taken.
  const handleStop = () => {
    if (annotations.length > 0 && !window.confirm(t("navigation.stopConfirm"))) return;
    router.push(`/projects/${projectSlug}/annotations`);
  };

  const handleEvent = (eventType: string, data?: any) => {
    if (!currentState) return;

    const active = activeStateOf(currentState.value);
    const event =
      active && workflowDef
        ? createLoggedEvent(workflowDef, { type: eventType, data }, active, annotations)
        : null;

    if (event) {
      setAnnotations((prev) => [...prev, event]);

      // The history shows YAML states only; a loop's "add another?" answer has no step.
      if (context && workflowDef) {
        const step = captureHistoryStep(
          workflowDef,
          event,
          context,
          history.steps[history.currentIndex]?.stateId
        );
        if (step) {
          setHistory((prev) => addHistoryStep(prev, step));
        }
      }
    }

    if (actor) {
      actor.send({ type: eventType, data });
    }
  };

  const handleSave = async () => {
    const saveData = {
      projectId,
      dataFileId,
      userId,
      workflowContext: context?.data,
      // The event log: stored as the session's trace, so the image can be reopened.
      annotations: annotations,
      // A trace only replays on the workflow that recorded it.
      workflow: workflowDef
        ? { id: workflowDef.metadata.id, version: workflowDef.metadata.version }
        : undefined,
      baseUpdatedAt: sessionUpdatedAt,
      completedAt: new Date().toISOString(),
    };

    try {
      const response = await fetch("/api/workflow/save", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(saveData),
      });

      const result = await response.json();

      if (response.status === 409) {
        // Someone else saved this image after it was opened: nothing was written.
        alert(t("save.conflict"));
        return;
      }

      if (!response.ok) {
        alert(t("save.failed", { error: String(result.error ?? response.status) }));
        return;
      }

      alert(t("save.saved"));
      
      // Redirect to project annotations page
      setTimeout(() => {
        stopWorkflow();
        // Clear the browser's page cache: the list and a reopened image must show this save,
        // not a copy cached before it (seen in F1-11: a saved image still listed as pending).
        router.refresh();
        router.push(`/projects/${projectSlug}/annotations`);
      }, 500);
    } catch (error) {
      alert(t("errors.networkError", { message: error instanceof Error ? error.message : String(error) }));
    }
  };

  return (
    <div className="space-y-4">
      {!actor && !error && (
        <div className="text-center py-6">
          <p className="text-gray-700">{t("loading")}</p>
        </div>
      )}

      {partialRestore && (
        <div className="p-3 bg-amber-50 border-l-4 border-amber-500 text-sm text-amber-900" role="status">
          {partialRestore.cause === "version"
            ? t("restore.versionChanged") : t("restore.optionsChanged")}{" "}
          {partialRestore.lastStepName
            ? t("restore.restoredUpTo", { step: localize(partialRestore.lastStepName, locale) ?? "" })            
            : t("restore.nothingRestored")}
        </div>
      )}
      
      {currentState && context && (
        <div className="space-y-4">
          {/* History Navigation Bar */}
          <div className="flex items-center gap-3 p-3 bg-gray-50 border rounded-lg">
            <Button
              onClick={handleGoBack}
              disabled={!history.canGoBack}
              variant="outline"
              size="sm"
            >
              ← {t("navigation.previousStep")}
            </Button>
            <span className="text-sm text-gray-600">
              {history.steps.length > 0 
                ? t("navigation.stepsCompleted", { count: history.steps.length })
                : t("navigation.noStepsYet")}
            </span>
          </div>

          {/* Workflow History Container */}
          <div className="space-y-4">
            {/* 
              LOOP HISTORY DISPLAY STRATEGY:
              
              We need to group steps by loop context to show a clear hierarchy:
              
              Example structure:
              - Step 1: Regular step
              - Step 2: Regular step  
              - Step 3: Loop entry (ask_subsections: YES)
                - Iteration 1:
                  - Step 4: select_subsection_area
                  - Step 5: select_subsection_classes
                - Iteration 2:
                  - Step 6: select_subsection_area
                  - Step 7: select_subsection_classes
              - Step 8: quality_assessment
              
              Implementation:
              1. Track current loop context and iteration
              2. When loop context changes, show loop header
              3. When iteration changes within same loop, show iteration divider
              4. Indent loop steps visually
            */}
            
            {(() => {
              const completedSteps = getCompletedSteps(history);
              const elements: JSX.Element[] = [];
              let currentLoop: string | null = null;
              let currentIteration = -1;
              let stepCounter = 0; // Global step counter across all contexts
              
              completedSteps.forEach((step, index) => {
                stepCounter++;
                
                // Check if this step is inside a loop
                const isInLoop = !!step.loopContext;
                const loopParent = step.loopContext?.parentStateId ?? null;
                const iteration = step.loopContext?.iteration ?? -1;
                
                // ============================================================
                // LOOP CONTEXT CHANGE DETECTION
                // ============================================================
                
                // Case 1: Entering a loop (was not in loop, now in loop)
                if (isInLoop && currentLoop !== loopParent) {
                  // Show loop entry header
                  elements.push(
                    <div key={`loop-header-${loopParent}-${index}`} className="ml-4 mt-2 text-sm font-semibold text-gray-700">
                      📁 {t("loops.loop")}: {loopParent}
                    </div>
                  );
                  currentLoop = loopParent;
                  currentIteration = -1; // Reset iteration counter
                }
                
                // Case 2: Exiting a loop (was in loop, now not in loop)
                if (!isInLoop && currentLoop !== null) {
                  currentLoop = null;
                  currentIteration = -1;
                }
                
                // ============================================================
                // ITERATION CHANGE DETECTION (within same loop)
                // ============================================================
                
                if (isInLoop && iteration !== currentIteration) {
                  // Show iteration divider
                  elements.push(
                    <div key={`iteration-${loopParent}-${iteration}-${index}`} className="ml-8 mt-1 text-xs text-gray-600 border-l-2 border-blue-300 pl-2">
                      🔄 {t("loops.iteration", { number: iteration + 1 })}
                    </div>
                  );
                  currentIteration = iteration;
                }
                
                // ============================================================
                // RENDER THE STEP (with appropriate indentation)
                // ============================================================
                
                const marginClass = isInLoop ? 'ml-12' : 'ml-0';
                
                elements.push(
                  <div key={`${step.id}-${index}`} className={marginClass}>
                    <HistoryStepRenderer
                      step={step}
                      stepNumber={stepCounter}
                      isActive={false}
                      isReadOnly={true}
                      imageUrl={imageUrl}
                      classes={classes}
                    />
                  </div>
                );
              });
              
              return <>{elements}</>;
            })()}

            {/* Render active step (interactive) */}
            <div>
              <div className="mb-3 flex items-center gap-2">
                <span className="px-2 py-1 bg-blue-100 text-blue-800 text-xs font-semibold rounded">
                  {t("navigation.currentStep")}
                </span>
              </div>
              <WorkflowStateRenderer
                state={currentState}
                machine={machine}
                onEvent={(eventType, data) => {
                  if (eventType === "SAVE") {
                    handleSave();
                  } else {
                    handleEvent(eventType, data);
                  }
                }}
                projectId={projectId}
                dataFileId={dataFileId}
                userId={userId}
                imageClasses={imageClasses}
                existingRegions={regions}
                classes={classes}
                imageUrl={imageUrl}
              />
            </div>

            {/* Control buttons */}
            <div className="flex gap-2">
              <Button className="bg-red-500 text-white hover:bg-red-600" size="sm" onClick={handleStop}>
                {t("navigation.stopWorkflow")}
              </Button>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-sm text-red-800 rounded">
          {error}
        </div>
      )}
    </div>
  );
}
