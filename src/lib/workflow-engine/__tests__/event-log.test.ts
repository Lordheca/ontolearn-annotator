/**
 * Event log and replay (ticket 7c): runs the real water-crystal workflow. The log a
 * live session records must replay into the same state, including sub-section loops,
 * which the old history-based replay could not do.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { createActor } from 'xstate';
import { compileWorkflowToMachine } from '../compiler';
import { parseWorkflowDefinition } from '../parser';
import {
  activeStateOf,
  captureHistoryStep,
  choiceValuesOf,
  createLoggedEvent,
  describePartialRestore,
  eventsFromTrace,
  findStateMeta,
  LOOP_CHECK_STATE,
  loopIteration,
  replayEvents,
  toMachineEvent,
  withoutLastStep,
  type LoggedEvent,
  type MachineEvent,
} from '../event-log';
import type { WorkflowDefinition } from '../types';

function loadWorkflow(transform: (yaml: string) => string = (y) => y): WorkflowDefinition {
  const yaml = readFileSync(
    resolve(__dirname, '../../../../workflows/examples/water-crystal-annotation.yaml'),
    'utf8'
  ).replace(/\$\{imageUrl\}/g, '/api/files/x');
  return parseWorkflowDefinition(transform(yaml));
}

const workflow = loadWorkflow();
const compile = (wf: WorkflowDefinition = workflow) => compileWorkflowToMachine(wf).machine;

const area = (x: number) => ({ x, y: 0, width: 10, height: 10 });

/**
 * What a user does, as the renderer sends it: two crystals, the second irregular with
 * two sub-sections. Each entry is sent live, and recorded the way the Annotator does.
 */
const SESSION: MachineEvent[] = [
  { type: 'AREA_SELECTED', data: area(1) },
  { type: 'NEXT', data: 'Hexagon' },
  { type: 'NEXT', data: 'high' },
  { type: 'YES', data: true }, // more crystals
  { type: 'AREA_SELECTED', data: area(2) },
  { type: 'NEXT', data: 'Singular Irregular' },
  { type: 'NEXT', data: 'Singular Irregular' }, // refine: keep the group
  { type: 'YES', data: true }, // sub-sections
  { type: 'AREA_SELECTED', data: area(3) },
  { type: 'NEXT', data: ['Hexagon'] },
  { type: 'YES', data: true }, // add another sub-section
  { type: 'AREA_SELECTED', data: area(4) },
  { type: 'NEXT', data: ['Dendrite', 'Hexagon'] },
  { type: 'NO', data: false }, // no more sub-sections
  { type: 'NO', data: false }, // no more crystals
];

/** Runs the session live, recording the log exactly as WorkflowAnnotator.handleEvent does. */
function recordLive(events: MachineEvent[] = SESSION) {
  const actor = createActor(compile());
  actor.start();
  const log: LoggedEvent[] = [];
  let clock = Date.UTC(2026, 9, 14);
  for (const machineEvent of events) {
    const active = activeStateOf(actor.getSnapshot().value)!;
    const logged = createLoggedEvent(workflow, machineEvent, active, log, new Date((clock += 1000)));
    if (logged) log.push(logged);
    actor.send(machineEvent);
  }
  return { log, snapshot: actor.getSnapshot() };
}

describe('recording the log', () => {
  const { log, snapshot } = recordLive();

  it('ends in the final state', () => {
    expect(snapshot.value).toBe('final');
  });

  it('records every event, including the loop answers', () => {
    expect(log).toHaveLength(SESSION.length);
    const loopAnswers = log.filter((e) => e.stateId === LOOP_CHECK_STATE);
    expect(loopAnswers.map((e) => e.payload.answer)).toEqual([true, false]);
    expect(loopAnswers.every((e) => e.parentState === 'subsection_loop')).toBe(true);
  });

  it('numbers the loop iterations from 0', () => {
    const subAreas = log.filter((e) => e.stateId === 'select_subsection_area');
    expect(subAreas.map((e) => e.iteration)).toEqual([0, 1]);
    expect(log[0].iteration).toBeUndefined();
  });

  it('nests choice answers under storeAs, as the save route expects', () => {
    expect(log[1].payload).toEqual({ crystal: { class: 'Hexagon' } });
    expect(log[9].payload).toEqual({ subsection: { classes: ['Hexagon'] } });
    expect(log[0].payload).toEqual({ coordinates: area(1) });
  });

  it('restarts the iteration count when the loop is entered again', () => {
    const previous: LoggedEvent[] = [
      { id: 'a', stateId: 'select_subsection_area', type: 'area', timestamp: '', payload: {}, parentState: 'subsection_loop', iteration: 0 },
      { id: 'b', stateId: LOOP_CHECK_STATE, type: 'yes_no', timestamp: '', payload: { answer: true }, parentState: 'subsection_loop', iteration: 0 },
      { id: 'c', stateId: 'select_subsection_area', type: 'area', timestamp: '', payload: {}, parentState: 'subsection_loop', iteration: 1 },
      { id: 'd', stateId: LOOP_CHECK_STATE, type: 'yes_no', timestamp: '', payload: { answer: false }, parentState: 'subsection_loop', iteration: 1 },
    ];
    expect(loopIteration(previous.slice(0, 2), 'subsection_loop')).toBe(1);
    // After a "no", the next pass through the loop (another crystal) starts at 0.
    expect(loopIteration(previous, 'subsection_loop')).toBe(0);
    expect(loopIteration(previous, undefined)).toBeUndefined();
  });
});

describe('toMachineEvent', () => {
  const { log } = recordLive();

  it('is the inverse of createLoggedEvent', () => {
    log.forEach((event, i) => {
      expect(toMachineEvent(workflow, event)).toEqual(SESSION[i]);
    });
  });

  it('sends an area as raw coordinates, not { coordinates }', () => {
    expect(toMachineEvent(workflow, log[0])?.data).toEqual(area(1));
  });
});

describe('replayEvents', () => {
  const live = recordLive();

  it('rebuilds the exact live state from the log, sub-section loop included', () => {
    const result = replayEvents(compile(), workflow, live.log);

    expect(result.stoppedAt).toBeNull();
    expect(result.applied).toEqual(live.log);
    const snapshot = result.actor.getSnapshot();
    expect(snapshot.value).toBe('final');
    expect(snapshot.context.data).toEqual(live.snapshot.context.data);
  });

  it('stores the area in the context as the live session does', () => {
    const snapshot = replayEvents(compile(), workflow, live.log.slice(0, 1)).actor.getSnapshot();
    expect((snapshot.context.data as any).crystal.area).toEqual(area(1));
  });

  it('rebuilds the history: YAML steps only, with their loop iteration', () => {
    const { history } = replayEvents(compile(), workflow, live.log);

    expect(history.steps).toHaveLength(SESSION.length - 2); // minus the two loop answers
    expect(history.steps.some((s) => s.stateId === LOOP_CHECK_STATE)).toBe(false);
    const loopSteps = history.steps.filter((s) => s.loopContext);
    expect(loopSteps.map((s) => [s.stateId, s.loopContext!.iteration])).toEqual([
      ['select_subsection_area', 0],
      ['select_subsection_classes', 0],
      ['select_subsection_area', 1],
      ['select_subsection_classes', 1],
    ]);
    expect(history.currentIndex).toBe(history.steps.length - 1);
    expect(history.steps[0].timestamp).toBe(live.log[0].timestamp);
  });

    it('gives every rebuilt step a unique id (the React key), stable across replays', () => {
    // A replay is synchronous: ids based on Date.now() used to collide, and React drew
    // some steps twice when an image was reopened.
    const first = replayEvents(compile(), workflow, live.log).history.steps.map((s) => s.id);
    const second = replayEvents(compile(), workflow, live.log).history.steps.map((s) => s.id);
    expect(new Set(first).size).toBe(first.length);
    expect(second).toEqual(first);
  });

  it('matches the history the live session would build step by step', () => {
    const { history } = replayEvents(compile(), workflow, live.log);
    const actor = createActor(compile());
    actor.start();
    const liveIds: string[] = [];
    for (const event of live.log) {
      const step = captureHistoryStep(workflow, event, actor.getSnapshot().context as any);
      if (step) liveIds.push(step.stateId);
      actor.send(toMachineEvent(workflow, event)!);
    }
    expect(history.steps.map((s) => s.stateId)).toEqual(liveIds);
  });

  it('an empty log leaves the machine at the entry state', () => {
    const result = replayEvents(compile(), workflow, []);
    expect(result.actor.getSnapshot().value).toBe('select_crystal_area');
    expect(result.history.steps).toHaveLength(0);
  });

  it('stops at the first event whose step no longer exists, keeping what came before', () => {
    // The workflow was edited: the quality step was renamed.
    const edited = loadWorkflow((yaml) => yaml.replace(/quality_assessment/g, 'crystal_quality'));
    const result = replayEvents(compile(edited), edited, live.log);

    expect(result.stoppedAt).toBe(2);
    expect(result.applied).toEqual(live.log.slice(0, 2));
    expect(result.actor.getSnapshot().value).toBe('crystal_quality');
    expect(result.history.steps).toHaveLength(2);
  });

  it('stops when the machine no longer accepts an answer', () => {
    // A recorded "yes" to more crystals, replayed while the machine waits elsewhere.
    const shuffled = [live.log[0], live.log[3]];
    const result = replayEvents(compile(), workflow, shuffled);
    expect(result.stoppedAt).toBe(1);
    expect(result.actor.getSnapshot().value).toBe('select_crystal_class');
  });
});

describe('going back (withoutLastStep + replay)', () => {
  const { log } = recordLive();

  it('from the final step: removes the last answer only', () => {
    const kept = withoutLastStep(workflow, log);
    expect(kept).toEqual(log.slice(0, -1));
    const snapshot = replayEvents(compile(), workflow, kept).actor.getSnapshot();
    // Regression: the history-based replay used to end here in the wrong state after
    // a two-sub-section loop.
    expect(snapshot.value).toBe('ask_more_crystals');
  });

  it('after a loop answer: removes the step before it and the answer', () => {
    // The user answered "add another sub-section? yes" and is drawing the second one.
    const upToSecondPass = log.slice(0, 11);
    expect(upToSecondPass[10].stateId).toBe(LOOP_CHECK_STATE);

    const kept = withoutLastStep(workflow, upToSecondPass);
    expect(kept).toEqual(log.slice(0, 9));
    const snapshot = replayEvents(compile(), workflow, kept).actor.getSnapshot();
    expect(snapshot.value).toEqual({ subsection_loop: 'select_subsection_classes' });
  });

  it('back to the start leaves an empty log', () => {
    expect(withoutLastStep(workflow, log.slice(0, 1))).toEqual([]);
    expect(withoutLastStep(workflow, [])).toEqual([]);
  });
});

describe('reopening a saved image (eventsFromTrace + replay)', () => {
  const { log } = recordLive();

  it('replays a trace that went through the database (JSON) to the final step', () => {
    // What POST /api/workflow/save stores and the page reads back.
    const stored = JSON.parse(JSON.stringify({ format: 1, events: log }));
    const events = eventsFromTrace(stored);

    expect(events).not.toBeNull();
    const result = replayEvents(compile(), workflow, events!);
    expect(result.stoppedAt).toBeNull();
    expect(result.actor.getSnapshot().value).toBe('final');
    expect(result.history.steps).toHaveLength(SESSION.length - 2);
  });

  it('rejects what is not a format-1 trace', () => {
    expect(eventsFromTrace(null)).toBeNull();
    expect(eventsFromTrace({})).toBeNull();
    expect(eventsFromTrace({ format: 2, events: [] })).toBeNull();
    expect(eventsFromTrace({ format: 1, events: 'x' })).toBeNull();
    expect(eventsFromTrace({ format: 1, events: [{ stateId: 'a', type: 'task' }] })).toBeNull();
    expect(eventsFromTrace({ format: 1, events: [] })).toEqual([]);
  });
});

/** The workflow with its class sources loaded, as loadDataSources leaves them. */
function withActiveClasses(wf: WorkflowDefinition, names: string[]): WorkflowDefinition {
  const tree = names.map((name) => ({ name, code: null, parent: null, hasChildren: false }));
  const copy = structuredClone(wf);
  (copy.dataSources as any).class_tree = { type: 'static', data: tree };
  (copy.dataSources as any).sub_crystal_classes = { type: 'static', data: tree };
  return copy;
}

const ALL_CLASSES = ['Hexagon', 'Dendrite', 'Singular Irregular', 'Multiple Irregulars'];

describe('replay failure (ticket 7c, step 6)', () => {
  const { log } = recordLive();

  it('replays everything while every saved class is still active', () => {
    const wf = withActiveClasses(workflow, ALL_CLASSES);
    const result = replayEvents(compile(wf), wf, log);
    expect(result.stoppedAt).toBeNull();
    expect(describePartialRestore(result, '1.1.0', '1.1.0')).toBeNull();
  });

  it('stops at the first answer that uses a deactivated class', () => {
    const wf = withActiveClasses(workflow, ALL_CLASSES.filter((c) => c !== 'Dendrite'));
    const result = replayEvents(compile(wf), wf, log);

    // The second sub-section's classes were ["Dendrite", "Hexagon"].
    expect(result.stoppedAt).toBe(12);
    expect(result.applied).toEqual(log.slice(0, 12));
    expect(result.actor.getSnapshot().value).toEqual({ subsection_loop: 'select_subsection_classes' });
    expect(describePartialRestore(result, '1.1.0', '1.1.0')).toEqual({
      cause: 'options',
      lastStepName: 'Select sub-section area',
    });
  });

  it('a new version of the workflow that still fits replays in full', () => {
    const bumped = loadWorkflow((yaml) => yaml.replace('version: 1.1.0', 'version: 1.2.0'));
    const result = replayEvents(compile(bumped), bumped, log);
    expect(result.stoppedAt).toBeNull();
    expect(describePartialRestore(result, '1.1.0', bumped.metadata.version)).toBeNull();
  });

  it('a new version that no longer fits names the last restored step', () => {
    const edited = loadWorkflow((yaml) =>
      yaml.replace('version: 1.1.0', 'version: 1.2.0').replace(/quality_assessment/g, 'crystal_quality')
    );
    const result = replayEvents(compile(edited), edited, log);
    expect(describePartialRestore(result, '1.1.0', edited.metadata.version)).toEqual({
      cause: 'version',
      lastStepName: 'Crystal class',
    });
  });

  it('says so when not even the first step could be restored', () => {
    const edited = loadWorkflow((yaml) =>
      yaml.replace('version: 1.1.0', 'version: 2.0.0').replace(/select_crystal_area/g, 'draw_crystal')
    );
    const result = replayEvents(compile(edited), edited, log);
    expect(result.stoppedAt).toBe(0);
    expect(describePartialRestore(result, '1.1.0', '2.0.0')).toEqual({ cause: 'version', lastStepName: null });
  });

  it('skips the class check when the class list was not loaded', () => {
    // A fetch source before loadDataSources: nothing to compare with.
    expect(choiceValuesOf(workflow, findStateMeta(workflow, 'select_crystal_class'))).toBeNull();
    // Static values are always known.
    expect(choiceValuesOf(workflow, findStateMeta(workflow, 'quality_assessment'))).toEqual(
      new Set(['low', 'medium', 'high'])
    );
  });
});