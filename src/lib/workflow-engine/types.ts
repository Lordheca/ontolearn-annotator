/**
 * Workflow Engine Type Definitions
 * 
 * This file defines the complete TypeScript type system for the Workflow DSL.
 * The workflow DSL allows declarative definition of annotation workflows with:
 * - Conditional branching
 * - Loops and repetition
 * - Nested sub-workflows
 * - Dynamic data sources
 * - State persistence
 * 
 * Architecture:
 * 1. YAML → WorkflowDefinition (parsed and validated)
 * 2. WorkflowDefinition → XState Machine (compiled)
 * 3. XState Machine → React UI (rendered)
 */

import { LocalizedText } from "./utils/localize";

// =============================================================================
// METADATA
// =============================================================================

export interface WorkflowMetadata {
  /** Unique identifier for the workflow */
  id: string;
  /** Semantic version (e.g., "1.0.0") */
  version: string;
  /** Human-readable workflow name */
  name: string;
  /** Optional description for documentation */
  description?: string;
  /** Workflow author(s) */
  author?: string;
  /** Creation date */
  createdAt?: string;
  /** Last modified date */
  updatedAt?: string;
}

// =============================================================================
// DATA SOURCES
// =============================================================================

/**
 * Static data source - embedded data in the workflow definition
 */
export interface StaticDataSource {
  type: 'static';
  /** Static data values (any JSON-serializable data) */
  data: unknown;
}

/**
 * Fetch-based data source - dynamically loaded from an API endpoint
 */
export interface FetchDataSource {
  type: 'fetch';
  /** API endpoint URL */
  endpoint: string;
  /** HTTP method (default: GET) */
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** Request headers */
  headers?: Record<string, string>;
  /** Request body (for POST/PUT) */
  body?: unknown;
  /** Query parameters (can reference context using ${context.path}) */
  params?: Record<string, string>;
  /** JSONPath or dot-notation path to extract data from response */
  responsePath?: string;
}

export type DataSource = StaticDataSource | FetchDataSource;

// =============================================================================
// FIELD DEFINITIONS (for annotation forms)
// =============================================================================

/**
 * Base field properties shared by all field types
 */
export interface BaseFieldDefinition {
  /** Unique field identifier */
  id: string;
  /** Display label (can be translation key) */
  label: string;
  /** Whether label is a translation key */
  isTranslatable?: boolean;
  /** Whether field is required */
  required?: boolean;
  /** Default value */
  defaultValue?: unknown;
  /** Path in context where value should be stored (e.g., "crystal.area") */
  storeAs?: string;
}

/**
 * Text input field
 */
export interface TextFieldDefinition extends BaseFieldDefinition {
  type: 'text' | 'textarea' | 'email' | 'number';
  placeholder?: string;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
}

/**
 * Select/dropdown field
 */
export interface SelectFieldOption {
  value: string;
  label: string;
  /** Nested options for hierarchical selects */
  children?: SelectFieldOption[];
}

export interface SelectFieldDefinition extends BaseFieldDefinition {
  type: 'select';
  /** Options configuration */
  options?: {
    /** DataSource reference to load options from */
    source?: string;
    /** Static options (used if source is not provided) */
    values?: SelectFieldOption[];
  };
  /** Allow multiple selections */
  multiple?: boolean;
  /** Use parent as optgroup (children cannot be selected) */
  useParentAsGroup?: boolean;
  placeholder?: string;
}

/**
 * Slider field (for numeric ranges)
 */
export interface SliderFieldDefinition extends BaseFieldDefinition {
  type: 'slider';
  min: number;
  max: number;
  step?: number;
  /** Optional labels for discrete steps */
  stepLabels?: string[];
}

/**
 * Yes/No boolean field
 */
export interface YesNoFieldDefinition extends BaseFieldDefinition {
  type: 'yes_no';
  yesLabel?: string;
  noLabel?: string;
}

/**
 * Area selection field (polygon/rectangle drawing on image)
 */
export interface AreaSelectFieldDefinition extends BaseFieldDefinition {
  type: 'area_select';
  /** Image source (URL or context reference) */
  imageSource?: string;
  /** Drawing tool type */
  toolType?: 'rectangle' | 'polygon' | 'freehand' | 'both' | Array<'rectangle' | 'polygon' | 'freehand'>;
  /** Enable multiple area selection */
  allowMultiple?: boolean;
}

/**
 * Union type for all field definitions
 */
export type FieldDefinition =
  | TextFieldDefinition
  | SelectFieldDefinition
  | SliderFieldDefinition
  | YesNoFieldDefinition
  | AreaSelectFieldDefinition;

// =============================================================================
// TRANSITIONS & CONDITIONS
// =============================================================================

/**
 * Condition expression for conditional transitions
 * Supports:
 * - Equality: context.value == "expected"
 * - Comparison: context.number > 5
 * - Logical: context.a == 1 && context.b == 2
 */
export interface TransitionCondition {
  /** JavaScript-like expression evaluated against context */
  when?: string;
  /** Human-readable description of the condition */
  description?: string;
}

/**
 * Transition to next state
 */
export interface Transition extends TransitionCondition {
  /** Target state ID */
  target: string;
  /** Optional transition label */
  label?: string;
}

// =============================================================================
// STATE DEFINITIONS
// =============================================================================

/**
 * Base properties for all state types
 */
export interface BaseState {
  /** Unique state identifier */
  id: string;
  /** Human-readable state name */
  name?: LocalizedText;
  /** Optional description */
  description?: LocalizedText;
  /** Transitions to other states */
  transitions?: Transition[];
}

/**
 * Task state - displays fields for user input
 */
export interface TaskState extends BaseState {
  type: 'task';
  /** Fields to display in this task */
  fields: FieldDefinition[];
  /** Instructions or help text */
  instructions?: LocalizedText;
}

/**
 * Branch state - automatic branching based on conditions
 * No user input, automatically evaluates conditions and transitions
 */
export interface BranchState extends BaseState {
  type: 'branch';
  /** List of conditional transitions (first matching wins) */
  transitions: Transition[];
  /** Optional default transition if no condition matches */
  default?: string;
}

/**
 * Choice state - user selects one option from a list
 * Options can be static or loaded from a dataSource
 */
export interface ChoiceState extends BaseState {
  type: 'choice';
  /** Prompt text to display */
  prompt: LocalizedText;
  /** Options configuration */
  options: ClassHierarchyOptions & {
    /** DataSource reference to load options from */
    source?: string;
    /** Static options (used if source is not provided) */
    values?: Array<{
      value: string;
      label: LocalizedText;
    }>;
  };
  /** Path to store selected value */
  storeAs?: string;
}

/**
 * Multi-choice state - user selects multiple options from a list
 */
export interface MultiChoiceState extends BaseState {
  type: 'multi_choice';
  /** Prompt or question to display */
  prompt?: LocalizedText;
  /** Options configuration */
  options: {
    /** DataSource reference to load options from */
    source?: string;
    /** Static options (used if source is not provided) */
    values?: Array<{
      value: string;
      label: LocalizedText;
    }>;
  };
  /** Path to store selected values (array) */
  storeAs?: string;
}

/**
 * Yes/No state - binary choice
 * Can use either yesTarget/noTarget OR standard transitions with conditions
 */
export interface YesNoState extends BaseState {
  type: 'yes_no';
  /** Question to ask */
  question: LocalizedText;
  /** Label for "yes" option */
  yesLabel?: LocalizedText;
  /** Label for "no" option */
  noLabel?: LocalizedText;
  /** Target state for "yes" (alternative to using transitions) */
  yesTarget?: string;
  /** Target state for "no" (alternative to using transitions) */
  noTarget?: string;
  /** Path to store boolean result */
  storeAs?: string;
}

/**
 * Area selection state - image annotation step
 */
export interface AreaSelectState extends BaseState {
  type: 'area_select';
  /** Image source (URL or data source reference) */
  imageSource: string;
  /** Drawing tool configuration */
  toolType?: 'rectangle' | 'polygon' | 'freehand' | 'both' | Array<'rectangle' | 'polygon' | 'freehand'>;
  /** Allow multiple areas */
  allowMultiple?: boolean;
  /** Fields to display after area selection */
  fields?: FieldDefinition[];
  /** Instructions */
  instructions?: LocalizedText;
  /** Path to store area coordinates */
  storeAs?: string;
}

/**
 * Loop state - repeats a sub-workflow
 * Two modes: iteration over array OR conditional repetition
 */
export interface LoopState extends BaseState {
  type: 'loop';
  
  /** Variable name to store current iteration data */
  as?: string;
  
  /** Mode 1: Iterate over array */
  over?: string;
  
  /** Mode 2: Conditional repetition (do-while loop) */
  repeatWhile?: {
    type: 'yes_no';
    question: LocalizedText;
  };
  
  /** Sub-workflow steps to execute */
  steps: WorkflowState[];
  
  /** Path to store loop results (array) */
  storeAs?: string;
}

/**
 * Final state - workflow completion
 */
export interface FinalState extends BaseState {
  type: 'final';
  /** Completion message */
  message?: LocalizedText;
  /** Summary data to display */
  summary?: string[];
}

/**
 * Union type for all state definitions
 */
export type WorkflowState =
  | TaskState
  | BranchState
  | ChoiceState
  | MultiChoiceState
  | YesNoState
  | AreaSelectState
  | LoopState
  | FinalState;

// =============================================================================
// WORKFLOW DEFINITION
// =============================================================================

/**
 * Complete workflow definition (YAML DSL parsed to this structure)
 */
export interface WorkflowDefinition {
  /** Workflow metadata */
  metadata: WorkflowMetadata;
  
  /** Named data sources available to the workflow */
  dataSources?: Record<string, DataSource>;
  
  /** Workflow states */
  workflow: {
    /** Entry state ID (where workflow starts) */
    entry: string;
    /** All workflow states */
    states: WorkflowState[];
  };
}

// =============================================================================
// WORKFLOW CONTEXT (Runtime State)
// =============================================================================

/**
 * Workflow execution context - stores all runtime data
 * This is the XState machine context
 */
export interface WorkflowContext {
  /** Workflow metadata */
  metadata: WorkflowMetadata;
  
  /** Current state ID */
  currentState: string;
  
  /** User-provided data collected during workflow execution */
  data: Record<string, unknown>;
  
  /** Loaded data sources */
  dataSources?: Record<string, unknown>;
  
  /** Loop iteration context (for nested workflows) */
  loopContext?: {
    item: unknown;
    index: number;
    total: number;
  };
  
  /** Error information */
  error?: {
    message: string;
    state: string;
    timestamp: string;
  };
  
  /** Execution history for debugging */
  history?: Array<{
    state: string;
    timestamp: string;
    data?: unknown;
  }>;
}

// =============================================================================
// HISTORY NAVIGATION TYPES
// =============================================================================

/**
 * A single step in the workflow history
 * Captures everything needed to display and restore this step
 */
export interface HistoryStep {
  /** Unique identifier for this history step */
  id: string;
  
  /** State identification */
  stateId: string;
  stateName: LocalizedText;
  stateType: 'area_select' | 'choice' | 'multi_choice' | 'yes_no' | 'loop' | 'final' | 'task' | 'branch';
  
  /** Timing */
  timestamp: string;
  
  /** Context snapshot at this point in time */
  contextSnapshot: {
    data: Record<string, unknown>;
    dataSources?: Record<string, unknown>;
    currentState: string;
  };
  
  /** User input/annotation for this step */
  annotation: {
    id: string;
    payload: any; // The actual user input
  };
  
  /** State metadata (for rendering) */
  stateMeta: WorkflowState;
  
  /** Navigation links */
  previousStateId?: string;
  nextStateId?: string;
  
  /** Loop context if inside a loop */
  loopContext?: {
    parentStateId: string;
    iteration: number;
  };
}

/**
 * Workflow history manager
 * Tracks all completed steps and current position
 */
export interface WorkflowHistory {
  /** All completed steps */
  steps: HistoryStep[];
  
  /** Index of currently active step (last step = current) */
  currentIndex: number;
  
  /** Whether user can go back */
  canGoBack: boolean;
  
  /** Whether user can go forward (if they went back) */
  canGoForward: boolean;
}

// =============================================================================
// WORKFLOW EVENTS (XState Events)
// =============================================================================

/**
 * Event: User completed a task state
 */
export interface TaskCompleteEvent {
  type: 'TASK_COMPLETE';
  /** Field values from completed task */
  data: Record<string, unknown>;
}

/**
 * Event: User selected a choice
 */
export interface ChoiceSelectedEvent {
  type: 'CHOICE_SELECTED';
  /** Selected choice value */
  choice: string;
}

/**
 * Event: User answered yes/no
 */
export interface YesNoAnsweredEvent {
  type: 'YES_NO_ANSWERED';
  /** Boolean answer */
  answer: boolean;
}

/**
 * Event: User completed area selection
 */
export interface AreaSelectCompleteEvent {
  type: 'AREA_SELECT_COMPLETE';
  /** Selected area coordinates */
  areas: Array<{
    type: 'rectangle' | 'polygon';
    coordinates: number[][];
  }>;
  /** Additional field data */
  data?: Record<string, unknown>;
}

/**
 * Event: Loop iteration completed
 */
export interface LoopIterationCompleteEvent {
  type: 'LOOP_ITERATION_COMPLETE';
  /** Result data from iteration */
  data: unknown;
}

/**
 * Event: All loop iterations completed
 */
export interface LoopCompleteEvent {
  type: 'LOOP_COMPLETE';
  /** Array of results from all iterations */
  results: unknown[];
}

/**
 * Event: Navigation (back button)
 */
export interface NavigateBackEvent {
  type: 'NAVIGATE_BACK';
}

/**
 * Event: Error occurred
 */
export interface ErrorEvent {
  type: 'ERROR';
  message: string;
}

/**
 * Union type for all workflow events
 */
export type WorkflowEvent =
  | TaskCompleteEvent
  | ChoiceSelectedEvent
  | YesNoAnsweredEvent
  | AreaSelectCompleteEvent
  | LoopIterationCompleteEvent
  | LoopCompleteEvent
  | NavigateBackEvent
  | ErrorEvent;

// =============================================================================
// COMPILER OUTPUT
// =============================================================================

/**
 * Compiled workflow - ready for XState execution
 */
export interface CompiledWorkflow {
  /** Original workflow definition */
  definition: WorkflowDefinition;
  /** XState machine configuration (will be typed properly in compiler) */
  machineConfig: unknown;
  /** Validation errors/warnings */
  validationResults?: {
    errors: string[];
    warnings: string[];
  };
}

/**
 * Opt-in rules for a choice step whose source is a class tree
 * (`GET /api/projects/{slug}/classes?format=tree`). See src/lib/class-hierarchy.ts.
 */
export interface ClassHierarchyOptions {
  /** "top": only classes without a parent. */
  level?: 'top';
  /** With level "top": only the classes of the expert category's group (with or without children). */
  filterByExpert?: boolean;
  /** Path in `data` (for example "crystal.class") holding the class whose children are listed. */
  childrenOf?: string;
  /** With childrenOf: list that class itself first, so it can be kept as the answer. */
  includeParent?: boolean;
}