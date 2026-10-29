// Getting Started: what a project still needs before it can be used.
// Uploading needs a source type; annotating needs active classes and a workflow YAML
// (Settings → Annotations, stored as the "annotation_workflow" Configuration row).

export const WORKFLOW_CONFIG_TYPE = "annotation_workflow";

export type SetupStatus = {
  hasClasses: boolean;
  hasWorkflow: boolean;
  hasSourceTypes: boolean;
};

/** What getSetupStatus reads: pass `setupInclude` to fetchProject to load it. */
export type ProjectForSetup = {
  classTypes: { status: string }[];
  sourceTypes: unknown[];
  configurations: { type: string; settings: unknown }[];
};

/** The `include` that loads exactly what getSetupStatus needs, and nothing more. */
export const setupInclude = {
  classTypes: { select: { status: true } },
  sourceTypes: { select: { id: true } },
  configurations: {
    where: { type: WORKFLOW_CONFIG_TYPE },
    select: { type: true, settings: true },
  },
};

/** The YAML saved in Settings → Annotations, or null if none (or only whitespace). */
function workflowYamlOf(settings: unknown): string | null {
  const yaml =
    typeof settings === "string"
      ? settings
      : (settings as { workflow?: unknown } | null)?.workflow;
  return typeof yaml === "string" && yaml.trim() !== "" ? yaml : null;
}

export function getSetupStatus(project: ProjectForSetup): SetupStatus {
  const workflow = project.configurations.find((c) => c.type === WORKFLOW_CONFIG_TYPE);
  return {
    // Deactivated classes are not offered in the annotator, so they don't count.
    hasClasses: project.classTypes.some((c) => c.status === "ACTIVE"),
    hasWorkflow: workflowYamlOf(workflow?.settings) !== null,
    hasSourceTypes: project.sourceTypes.length > 0,
  };
}

export const canUpload = (s: SetupStatus) => s.hasSourceTypes;
export const canAnnotate = (s: SetupStatus) => s.hasClasses && s.hasWorkflow;
export const isSetupComplete = (s: SetupStatus) =>
  s.hasClasses && s.hasWorkflow && s.hasSourceTypes;