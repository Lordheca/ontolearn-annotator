import { describe, expect, it } from "vitest";
import {
  canAnnotate,
  canUpload,
  getSetupStatus,
  isSetupComplete,
  WORKFLOW_CONFIG_TYPE,
  type ProjectForSetup,
} from "../project-setup";

const project = (overrides: Partial<ProjectForSetup> = {}): ProjectForSetup => ({
  classTypes: [],
  sourceTypes: [],
  configurations: [],
  ...overrides,
});
const workflow = (settings: unknown) => [{ type: WORKFLOW_CONFIG_TYPE, settings }];

describe("getSetupStatus", () => {
  it("a new project has nothing set up", () => {
    const s = getSetupStatus(project());
    expect(s).toEqual({ hasClasses: false, hasWorkflow: false, hasSourceTypes: false });
    expect(canUpload(s)).toBe(false);
    expect(canAnnotate(s)).toBe(false);
    expect(isSetupComplete(s)).toBe(false);
  });

  it("only active classes count", () => {
    expect(getSetupStatus(project({ classTypes: [{ status: "INACTIVE" }] })).hasClasses).toBe(false);
    expect(
      getSetupStatus(project({ classTypes: [{ status: "INACTIVE" }, { status: "ACTIVE" }] })).hasClasses
    ).toBe(true);
  });

  it("a workflow counts only if its YAML is not empty", () => {
    expect(getSetupStatus(project({ configurations: workflow({ workflow: "metadata: {}" }) })).hasWorkflow).toBe(true);
    expect(getSetupStatus(project({ configurations: workflow("metadata: {}") })).hasWorkflow).toBe(true);
    expect(getSetupStatus(project({ configurations: workflow({ workflow: "   " }) })).hasWorkflow).toBe(false);
    expect(getSetupStatus(project({ configurations: workflow(null) })).hasWorkflow).toBe(false);
    expect(
      getSetupStatus(project({ configurations: [{ type: "other", settings: { workflow: "x" } }] })).hasWorkflow
    ).toBe(false);
  });

  it("upload needs source types; annotating needs classes and a workflow", () => {
    const uploadOnly = getSetupStatus(project({ sourceTypes: [{}] }));
    expect(canUpload(uploadOnly)).toBe(true);
    expect(canAnnotate(uploadOnly)).toBe(false);

    const annotateOnly = getSetupStatus(
      project({ classTypes: [{ status: "ACTIVE" }], configurations: workflow({ workflow: "x" }) })
    );
    expect(canAnnotate(annotateOnly)).toBe(true);
    expect(canUpload(annotateOnly)).toBe(false);
    expect(isSetupComplete(annotateOnly)).toBe(false);
  });
});