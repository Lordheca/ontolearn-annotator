/**
 * The Annotator's event log (ticket 7c, decision 8).
 *
 * Every event the Annotator sends to the workflow machine is recorded, in order, as a
 * LoggedEvent, including the answers to a loop's "add another?" question, which are not
 * states of the YAML. The log is what the Annotator saves (and what is stored as the
 * image's trace). Replaying it into a fresh machine rebuilds the same state, without
 * inferring anything: "Go back" and reopening a saved image both use it.
 *
 * The step history shown on screen is derived from the log, never the other way round.
 */

import { createActor, type Actor, type AnyStateMachine } from 'xstate';
import { addHistoryStep, createHistoryStep, initializeHistory } from './history-manager';
import type { HistoryStep, WorkflowContext, WorkflowDefinition, WorkflowHistory, WorkflowState } from './types';
import { DataPathNavigator } from './utils/DataPathNavigator';
import type { LocalizedText } from './utils/localize';

/** The state the loop compiler adds to ask "add another?" (LoopStateCompiler). */
export const LOOP_CHECK_STATE = '__loop_check';

export type LoggedEventType = 'area' | 'choice' | 'multi_choice' | 'yes_no';

export interface LoggedEvent {
  id: string;
  stateId: string;
  type: LoggedEventType;
  timestamp: string;
  /** The answer, nested under the state's storeAs path ({ data } when it has none). */
  payload: any;
  /** The loop the state belongs to, if any. */
  parentState?: string;
  /** 0 for the first pass through the loop, 1 for the second... */
  iteration?: number;
}

/** Shape of AnnotationSession.trace (format 1). */
export interface StoredTrace {
  format: 1;
  events: LoggedEvent[];
}

/**
 * The events of a stored trace, or null if it is not one this code can read (an
 * unknown format, a malformed value). The caller then treats the image as having no
 * replayable session.
 */
export function eventsFromTrace(trace: unknown): LoggedEvent[] | null {
  if (!trace || typeof trace !== 'object') return null;
  const { format, events } = trace as { format?: unknown; events?: unknown };
  if (format !== 1 || !Array.isArray(events)) return null;
  const valid = events.every(
    (e) =>
      e &&
      typeof e === 'object' &&
      typeof (e as LoggedEvent).stateId === 'string' &&
      ['area', 'choice', 'multi_choice', 'yes_no'].includes((e as LoggedEvent).type)
  );
  return valid ? (events as LoggedEvent[]) : null;
}

export interface MachineEvent {
  type: string;
  data?: unknown;
}

export interface ActiveState {
  stateId: string;
  parentState?: string;
}

/**
 * The state waiting for input. A top-level state is a string ("select_crystal_area");
 * a loop step is { subsection_loop: "select_subsection_area" }. The engine does not
 * nest loops, so one level is enough.
 */
export function activeStateOf(value: unknown): ActiveState | null {
  if (typeof value === 'string') {
    return { stateId: value };
  }
  if (value && typeof value === 'object') {
    const [parentState] = Object.keys(value);
    const child = (value as Record<string, unknown>)[parentState];
    if (typeof child === 'string') {
      return { stateId: child, parentState };
    }
  }
  return null;
}

/** The YAML definition of a state: a top-level state, or a step of the loop `parentState`. */
export function findStateMeta(
  workflow: WorkflowDefinition,
  stateId: string,
  parentState?: string
): WorkflowState | undefined {
  if (parentState) {
    const parent = workflow.workflow.states.find((s) => s.id === parentState);
    if (parent && parent.type === 'loop' && Array.isArray(parent.steps)) {
      return parent.steps.find((s: WorkflowState) => s.id === stateId);
    }
    return undefined;
  }
  return workflow.workflow.states.find((s) => s.id === stateId);
}

function storeAsOf(meta: WorkflowState | undefined): string | undefined {
  const storeAs = (meta as { storeAs?: unknown } | undefined)?.storeAs;
  return typeof storeAs === 'string' && storeAs ? storeAs : undefined;
}

/**
 * The iteration of the loop `parentState` that an event appended after `previous`
 * belongs to: the "yes" answers to "add another?" since the loop was entered.
 */
export function loopIteration(previous: LoggedEvent[], parentState?: string): number | undefined {
  if (!parentState) {
    return undefined;
  }
  let iteration = 0;
  for (let i = previous.length - 1; i >= 0; i--) {
    const event = previous[i];
    if (event.parentState !== parentState) break;
    if (event.stateId === LOOP_CHECK_STATE) {
      // A "no" closed an earlier pass through this loop.
      if (event.payload?.answer !== true) break;
      iteration++;
    }
  }
  return iteration;
}

/**
 * Records an event sent to the machine while it waits in `active`. Returns null for
 * events that carry no answer (a branch's NEXT, a task form): see the known limitation
 * in ticket 7c §4.6.
 */
export function createLoggedEvent(
  workflow: WorkflowDefinition,
  machineEvent: MachineEvent,
  active: ActiveState,
  previous: LoggedEvent[],
  now: Date = new Date()
): LoggedEvent | null {
  const base = {
    id: `${active.stateId}-${now.getTime()}`,
    stateId: active.stateId,
    timestamp: now.toISOString(),
    parentState: active.parentState,
    iteration: loopIteration(previous, active.parentState),
  };

  switch (machineEvent.type) {
    case 'AREA_SELECTED':
      return { ...base, type: 'area', payload: { coordinates: machineEvent.data } };

    case 'YES':
    case 'NO':
      return { ...base, type: 'yes_no', payload: { answer: machineEvent.type === 'YES' } };

    case 'NEXT': {
      const meta = findStateMeta(workflow, active.stateId, active.parentState);
      if (meta?.type !== 'choice' && meta?.type !== 'multi_choice') {
        return null;
      }
      // storeAs "crystal.class" and "Hexagon" -> { crystal: { class: "Hexagon" } }
      const storeAs = storeAsOf(meta);
      const payload = storeAs
        ? DataPathNavigator.setValue({}, storeAs, machineEvent.data)
        : { data: machineEvent.data };
      return { ...base, type: meta.type, payload };
    }

    default:
      return null;
  }
}

/** The machine event that produced a logged event: the inverse of createLoggedEvent. */
export function toMachineEvent(workflow: WorkflowDefinition, event: LoggedEvent): MachineEvent | null {
  switch (event.type) {
    case 'area':
      // The raw coordinates, as the area renderer sends them.
      return { type: 'AREA_SELECTED', data: event.payload?.coordinates };

    case 'yes_no': {
      const answer = event.payload?.answer === true;
      return { type: answer ? 'YES' : 'NO', data: answer };
    }

    case 'choice':
    case 'multi_choice': {
      const storeAs = storeAsOf(findStateMeta(workflow, event.stateId, event.parentState));
      const data = storeAs ? DataPathNavigator.getValue(event.payload, storeAs) : event.payload?.data;
      return { type: 'NEXT', data };
    }

    default:
      return null;
  }
}

/**
 * The history step shown on screen for a logged event, or null for an event that is
 * not a YAML state (the loop's "add another?" answer).
 */
export function captureHistoryStep(
  workflow: WorkflowDefinition,
  event: LoggedEvent,
  contextBefore: WorkflowContext,
  previousStateId?: string
): HistoryStep | null {
  const meta = findStateMeta(workflow, event.stateId, event.parentState);
  if (!meta) {
    return null;
  }
  const step = createHistoryStep(
    event.stateId,
    meta,
    { id: event.id, payload: event.payload },
    contextBefore,
    previousStateId
  );
  // createHistoryStep names a step after Date.now(), so steps rebuilt by a replay (which
  // is synchronous) all got the same id, and React, which uses it as the key, drew some
  // twice and dropped others. The logged event's id is unique and stable across replays.
  step.id = `history-${event.id}`;
  step.timestamp = event.timestamp;
  if (event.parentState) {
    step.loopContext = { parentStateId: event.parentState, iteration: event.iteration ?? 0 };
  }
  return step;
}

/**
 * The log without its last visible step and anything recorded after it ("Go back").
 * A loop answer given after that step goes with it.
 */
export function withoutLastStep(workflow: WorkflowDefinition, events: LoggedEvent[]): LoggedEvent[] {
  for (let i = events.length - 1; i >= 0; i--) {
    if (findStateMeta(workflow, events[i].stateId, events[i].parentState)) {
      return events.slice(0, i);
    }
  }
  return [];
}

/**
 * The values a choice step accepts: its static `values`, or the items of its data source
 * once loadDataSources has run (for the class steps, every ACTIVE class of the project,
 * whatever filter the screen applies). Null when they cannot be known, for example a
 * fetch source that was not loaded: the check is then skipped.
 */
export function choiceValuesOf(workflow: WorkflowDefinition, meta: WorkflowState | undefined): Set<string> | null {
  const options = (meta as { options?: { values?: unknown; source?: unknown } } | undefined)?.options;
  if (!options) return null;

  const valueOf = (item: any): string | undefined => {
    if (typeof item === 'string') return item;
    if (typeof item?.name === 'string' && 'parent' in item) return item.name; // class tree node
    const value = item?.value ?? item?.id;
    return typeof value === 'string' ? value : undefined;
  };
  const collect = (items: unknown[]) =>
    new Set(items.map(valueOf).filter((v): v is string => v !== undefined));

  if (Array.isArray(options.values)) {
    return collect(options.values);
  }
  if (typeof options.source === 'string') {
    const source = workflow.dataSources?.[options.source] as { type?: string; data?: unknown } | undefined;
    if (source?.type === 'static' && Array.isArray(source.data)) {
      return collect(source.data);
    }
  }
  return null;
}

/**
 * Whether a logged choice is still one of the step's options. A class that was renamed
 * or deactivated since the image was saved is not.
 */
export function choiceStillValid(workflow: WorkflowDefinition, event: LoggedEvent): boolean {
  if (event.type !== 'choice' && event.type !== 'multi_choice') return true;
  const allowed = choiceValuesOf(workflow, findStateMeta(workflow, event.stateId, event.parentState));
  if (!allowed) return true;
  const data = toMachineEvent(workflow, event)?.data;
  const values = Array.isArray(data) ? data : [data];
  // An empty multi_choice names no class, so nothing in it can have been removed.
  return values.every((v) => typeof v === 'string' && allowed.has(v));
}

/** Why a saved log could not be fully replayed, for the message shown to the annotator. */
export interface PartialRestore {
  /** "version": the workflow changed since the save; "options": a saved answer is no longer offered. */
  cause: 'version' | 'options';
  /** Name of the last restored step; null when none could be restored. */
  lastStepName: LocalizedText | null;
}

export function describePartialRestore(
  result: Pick<ReplayResult, 'stoppedAt' | 'history'>,
  savedWorkflowVersion: string | null | undefined,
  currentWorkflowVersion: string
): PartialRestore | null {
  if (result.stoppedAt === null) return null;
  const lastStep = result.history.steps[result.history.steps.length - 1];
  return {
    cause: savedWorkflowVersion && savedWorkflowVersion !== currentWorkflowVersion ? 'version' : 'options',
    lastStepName: lastStep ? lastStep.stateName : null,
  };
}

export interface ReplayResult {
  /** Started, waiting at the state after the last applied event. */
  actor: Actor<AnyStateMachine>;
  /** The events that were applied: all of them, or those before `stoppedAt`. */
  applied: LoggedEvent[];
  /** The history rebuilt from the applied events. */
  history: WorkflowHistory;
  /** Index of the first event that no longer fits the workflow; null if all fit. */
  stoppedAt: number | null;
}

/**
 * Sends the logged events, in order, to a fresh actor of `machine`. Synchronous: the
 * engine has no delayed or invoked transitions.
 *
 * An event is applied only if the machine is waiting in the state that recorded it and
 * accepts it (guards included), and a choice only if its value is still an option. The first one that does not fit - a renamed step, an
 * answer the workflow no longer routes - stops the replay there, so the caller can tell
 * the user how far it got. Nothing is skipped or guessed.
 */
export function replayEvents(
  machine: AnyStateMachine,
  workflow: WorkflowDefinition,
  events: LoggedEvent[]
): ReplayResult {
  const actor = createActor(machine);
  actor.start();

  const applied: LoggedEvent[] = [];
  let history = initializeHistory();

  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    const snapshot = actor.getSnapshot();
    const active = activeStateOf(snapshot.value);
    const machineEvent = toMachineEvent(workflow, event);

    const fits =
      snapshot.status === 'active' &&
      active !== null &&
      active.stateId === event.stateId &&
      active.parentState === event.parentState &&
      machineEvent !== null &&
      choiceStillValid(workflow, event) &&
      snapshot.can(machineEvent);

    if (!fits) {
      return { actor, applied, history, stoppedAt: i };
    }

    const step = captureHistoryStep(
      workflow,
      event,
      snapshot.context as WorkflowContext,
      history.steps[history.currentIndex]?.stateId
    );
    if (step) {
      history = addHistoryStep(history, step);
    }

    actor.send(machineEvent);
    applied.push(event);
  }

  return { actor, applied, history, stoppedAt: null };
}