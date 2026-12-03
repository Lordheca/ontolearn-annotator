'use client';

import { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import { useLocale, useTranslations } from 'next-intl';
import { localize, type LocalizedText } from '@/lib/workflow-engine/utils/localize';
import { Button } from '@/app/_components/ui/button';
import { Label } from '@/app/_components/ui/label';
import { Input } from '@/app/_components/ui/input';
import { Textarea } from '@/app/_components/ui/textarea';
import { RadioGroup, RadioGroupItem } from '@/app/_components/ui/radio-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/app/_components/ui/select';
import type { ImageClasses } from '@/lib/annotations';
import type { DrawnRegion, StyledClass } from '@/lib/annotation-style';
import {
  selectClassOptions,
  suggestionsForStep,
  usesClassHierarchy,
  type ClassHierarchyRules,
  type ClassNode,
  type StepSuggestion,
  type SuggestionSource,
} from '@/lib/class-hierarchy';
import { classLabelWithCode } from '@/lib/class-label';

function LoadingImage() {
  const t = useTranslations('Workflow.areaSelect');
  return <div className="p-4 border rounded bg-gray-50 text-sm text-gray-600">{t('loadingImage')}</div>;
}

// Annotorious/OpenSeadragon rely on browser globals; load client-side only
const ImageSegmentation = dynamic(
  () => import('@/app/_components/data/image-segmentation').then((m) => m.ImageSegmentation),
  {
    ssr: false,
    loading: () => <LoadingImage />,
  }
);

/**
 * Utility: Resolve a dotted/bracket path (e.g., "dataSources.images.data[0].url") from an object
 */
function resolvePath(obj: any, path: string): any {
  if (!obj || !path) return undefined;
  // Tokenize: words between dots or indexes in brackets
  const tokens: Array<string | number> = [];
  const regex = /([^.[\]]+)|\[(\d+)\]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(path)) !== null) {
    if (match[1] !== undefined) tokens.push(match[1]);
    else if (match[2] !== undefined) tokens.push(Number(match[2]));
  }

  let current: any = obj;
  for (const token of tokens) {
    if (current == null) return undefined;
    current = current[token as any];
  }
  return current;
}

/**
 * Utility: Resolves imageSource from context for both "${...}" and plain paths
 */
function resolveTemplateString(template: string, context: any): string {
  if (typeof template !== 'string' || template.length === 0) return template as any;

  try {
    // Case 1: Template form ${...}
    const m = template.match(/\$\{(.+)\}/);
    if (m) {
      let path = m[1].trim();
      // Allow starting with "context." or not
      if (path.startsWith('context.')) path = path.slice('context.'.length);
      const value = resolvePath(context, path);
      return typeof value === 'string' ? value : template;
    }

    // Case 2: Plain path like "dataSources.images.data[0].url" or "context.dataSources..."
    if (template.startsWith('context.')) {
      const value = resolvePath({ context }, template); // resolve against { context }
      return typeof value === 'string' ? value : template;
    }
    if (template.startsWith('dataSources.') || template.startsWith('metadata.') || template.startsWith('data.')) {
      const value = resolvePath(context, template);
      return typeof value === 'string' ? value : template;
    }
  } catch (error) {
    console.error('[resolveTemplateString] Failed to resolve:', template, error);
  }

  return template;
}

/**
 * Utility: Recursively searches for metadata in nested state configurations
 */
function findMetadataForState(stateValue: any, config: any): any {
  // Handle simple state (string)
  if (typeof stateValue === 'string') {
    return config.states?.[stateValue]?.meta;
  }

  // Handle compound state (nested object)
  if (typeof stateValue === 'object' && stateValue !== null) {
    const parentKey = Object.keys(stateValue)[0];
    const childValue = stateValue[parentKey];
    const parentState = config.states?.[parentKey];

    if (parentState) {
      if (typeof childValue === 'string') {
        return parentState.states?.[childValue]?.meta;
      } else if (typeof childValue === 'object') {
        // Recursively search deeper nested states
        return findMetadataForState(childValue, parentState);
      }
    }
  }

  return null;
}

const NO_IMAGE_CLASSES: ImageClasses = { expert: null, suggestions: [] };
const NO_REGIONS: DrawnRegion[] = [];
const NO_CLASSES: StyledClass[] = [];

export type ChoiceOption = { value: string; label: string; keepsParent?: boolean };

/** The class tree of a step's source; empty when the source is a plain list of names. */
function classTreeOf(meta: any, context: any): ClassNode[] {
  const sourceData = meta.options?.source ? context?.dataSources?.[meta.options.source] : undefined;
  const data = sourceData?.type === 'static' && Array.isArray(sourceData.data) ? sourceData.data : [];
  return data.filter(
    (item: any) => item && typeof item === 'object' && typeof item.name === 'string' && 'parent' in item
  );
}

/**
 * The options of a choice step. A step with class hierarchy rules (level, filterByExpert,
 * childrenOf, includeParent) reads a class tree and is filtered by the image's expert
 * class; any other step resolves its options exactly as before.
 */
export function resolveChoiceOptions(
  meta: any,
  context: any,
  imageClasses: ImageClasses,
  showAll: boolean,
  locale: string = 'en'
): { options: ChoiceOption[]; filtered: boolean } {
  const rules: ClassHierarchyRules = {
    level: meta.options?.level,
    filterByExpert: meta.options?.filterByExpert,
    childrenOf: meta.options?.childrenOf,
    includeParent: meta.options?.includeParent,
  };

  if (usesClassHierarchy(rules)) {
    const tree = classTreeOf(meta, context);
    const step = selectClassOptions(tree, rules, {
      expertClass: imageClasses.expert,
      data: context?.data,
      showAll,
    });
    // Shown as "1.1 Microparticle" (or "1.1 微粒子付き" in Japanese); the stored value stays the English class name.
    const nodeOf = new Map(tree.map((c) => [c.name, c]));
    const labelOf = (name: string) => {
      const node = nodeOf.get(name);
      return node ? classLabelWithCode(node, locale) : name;
    };
    return {
      options: step.names.map((name) => ({ value: name, label: labelOf(name), keepsParent: name === step.keptParent })),
      filtered: step.filtered,
    };
  }

  // Resolve options from dataSources or use static values
  // Inline values: label may be per-language; the stored value never is.
  let options = (meta.options?.values || []).map((o: any) => ({
    ...o,
    label: localize(o.label, locale) || o.value,
  }));

  if (meta.options?.source && context?.dataSources) {
    const sourceData = context.dataSources[meta.options.source];

    if (sourceData?.type === 'static' && Array.isArray(sourceData.data)) {
      options = sourceData.data.map((item: any) => {
        if (typeof item === 'string') {
          return { value: item, label: item };
        }
        // A class tree node (/classes?format=tree): shown as "1.1 Microparticle" in the user's language,
        // stored as the English class name.
        if (typeof item?.name === 'string' && 'parent' in item) {
          return { value: item.name, label: classLabelWithCode(item, locale) };
        }
        // Handle both {value, label} and {id, label} formats
        return {
          value: item.value || item.id,
          label: localize(item.label, locale) || item.value || item.id        };
      });
    } else if (sourceData?.type === 'fetch') {
      // Fetch type should have been loaded already, but if not, show warning
      console.warn(`Data source '${meta.options.source}' is of type 'fetch' but data was not pre-loaded`);
      options = [];
    }
  }

  return { options, filtered: false };
}

const RegionPreview = dynamic(
  () => import('@/app/_components/data/region-preview').then((m) => m.RegionPreview),
  { ssr: false }
);

const STEPS_WITH_PREVIEW = ['choice', 'multi_choice', 'yes_no', 'loop_check', 'final'];

interface WorkflowStateRendererProps {
  state: any;
  machine: any;
  onEvent: (eventType: string, data?: any) => void;
  projectId: string;
  dataFileId: string;
  userId: string;
  imageClasses?: ImageClasses;
  existingRegions?: DrawnRegion[];
  classes?: StyledClass[];
  imageUrl?: string;
}

function useTx() {
  const locale = useLocale();
  return (text: LocalizedText | undefined) => localize(text, locale);
}

export function WorkflowStateRenderer({ state, machine, onEvent, projectId, dataFileId, userId, imageClasses = NO_IMAGE_CLASSES, existingRegions = NO_REGIONS, classes = NO_CLASSES, imageUrl }: WorkflowStateRendererProps) {
  const t = useTranslations("Workflow");

  if (!state || !machine) {
    return <div className="p-4 text-gray-500">{t("loading")}</div>;
  }

  const stateValue = state.value;
  const stateMeta = findMetadataForState(stateValue, machine.config);

  if (!stateMeta) {
    console.warn('[WorkflowStateRenderer] No metadata found for state:', stateValue);

    return (
      <div className="p-4 border rounded bg-yellow-50">
        <p className="text-gray-700">{t("errors.noMetadata")} <code className="font-mono">{JSON.stringify(stateValue)}</code></p>
        <Button onClick={() => onEvent('NEXT')} className="mt-4">
          {t("actions.nextDefault")}
        </Button>
      </div>
    );
  }

  const stateType = stateMeta.type;

  // One component instance per state. Two consecutive steps of the same type (crystal
  // class -> quality, sub-sections? -> more crystals?) used to share one instance, so
  // the previous step's selection carried over and Continue started enabled.

  const stepKey = JSON.stringify(stateValue);

  // Render component based on state type
  const renderStep = () => {
    switch (stateType) {
      case 'task':
        return <TaskRenderer key={stepKey} meta={stateMeta} onEvent={onEvent} t={t} />;

      case 'branch':
        // Branch states auto-transition based on guards
        // Trigger NEXT event immediately to evaluate guards
        return <BranchRenderer key={stepKey} meta={stateMeta} onEvent={onEvent} t={t} />;

      case 'yes_no':
      case 'loop_check':
        return <YesNoRenderer key={stepKey} meta={stateMeta} onEvent={onEvent} t={t} />;

      case 'area_select':
        return (
          <AreaSelectRenderer
            key={stepKey}
            meta={stateMeta}
            context={state.context}
            onEvent={onEvent}
            existingRegions={existingRegions}
            classes={classes}
          />
        );

      case 'choice':
        return <ChoiceRenderer key={stepKey} meta={stateMeta} context={state.context} imageClasses={imageClasses} onEvent={onEvent} t={t} />;

      case 'multi_choice':
        return <MultiChoiceRenderer key={stepKey} meta={stateMeta} context={state.context} imageClasses={imageClasses} onEvent={onEvent} t={t} />;

      case 'final':
        return <FinalRenderer key={stepKey} meta={stateMeta} onEvent={onEvent} t={t} />;

      default:
        console.warn('[WorkflowStateRenderer] Unsupported state type:', stateType);

        return (
          <div className="p-4 border rounded">
            <p className="text-sm text-gray-600">{t("errors.unsupportedType")} {stateType}</p>
            <Button onClick={() => onEvent('NEXT')} className="mt-4">
              {t("actions.next")}
            </Button>
          </div>
        );
    }
  };

  const step = renderStep();
  if (!imageUrl || !STEPS_WITH_PREVIEW.includes(stateType)) {
    return step;
  }

  // Not keyed by step: the image stays loaded from one question to the next.
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
      <div className="lg:w-1/2 lg:shrink-0">
        <RegionPreview imageUrl={imageUrl} regions={existingRegions} classes={classes} />
      </div>
      <div className="flex-1 min-w-0">{step}</div>
    </div>
  );
}

/**
 * Renderer for Branch states
 * Branch states automatically route based on guard conditions
 * This component triggers the NEXT event immediately to evaluate guards
 */
function BranchRenderer({ meta, onEvent, t }: { meta: any; onEvent: (eventType: string, data?: any) => void; t: any }) {
  const tx = useTx();
  useEffect(() => {
    // Auto-trigger transition after a brief delay to show the routing message
    const timer = setTimeout(() => {
      onEvent('NEXT');
    }, 500);

    return () => clearTimeout(timer);
  }, [onEvent]);

  return (
    <div className="p-6 border rounded-lg space-y-4 bg-blue-50 border-blue-200">
      <div className="text-center">
        <div className="text-4xl mb-4">🔀</div>
        <h2 className="text-xl font-bold">{tx(meta.name) || t("branch.routing")}</h2>
        {tx(meta.description) && (
          <p className="text-sm text-gray-600 mt-2">{tx(meta.description)}</p>
        )}
        <p className="text-sm text-blue-600 mt-2">{t("branch.evaluating")}</p>
      </div>
    </div>
  );
}

/**
 * Renderer for Task states
 * Displays a form with multiple fields for data collection
 */
function TaskRenderer({ meta, onEvent, t }: { meta: any; onEvent: (eventType: string, data?: any) => void; t: any }) {
  const tx = useTx();
  const [formData, setFormData] = useState<Record<string, any>>({});

  const handleFieldChange = (fieldId: string, value: any) => {
    setFormData(prev => ({ ...prev, [fieldId]: value }));
  };

  const handleSubmit = () => {
    // Send the form data
    onEvent('NEXT', formData);
  };

  // Check if all required fields are filled
  const isValid = meta.fields?.every((field: any) => {
    if (field.required) {
      const value = formData[field.id];
      return value !== undefined && value !== null && value !== '';
    }
    return true;
  }) ?? false;

  return (
    <div className="p-6 border rounded-lg space-y-4">
      <div>
        <h2 className="text-xl font-bold">{tx(meta.name)}</h2>
        {tx(meta.description) && (
          <p className="text-sm text-gray-600 mt-1">{tx(meta.description)}</p>
        )}
        {tx(meta.instructions) && (
          <p className="text-sm text-blue-600 mt-2">{tx(meta.instructions)}</p>
        )}
      </div>

      <div className="space-y-4">
        {meta.fields?.map((field: any) => (
          <div key={field.id} className="space-y-2">
            <Label htmlFor={field.id}>
              {field.label}
              {field.required && <span className="text-red-500 ml-1">*</span>}
            </Label>

            {(field.type === 'text' || field.type === 'email') && (
              <Input
                id={field.id}
                type={field.type}
                placeholder={field.placeholder}
                value={formData[field.id] || ''}
                onChange={(e) => handleFieldChange(field.id, e.target.value)}
                required={field.required}
              />
            )}

            {field.type === 'number' && (
              <Input
                id={field.id}
                type="number"
                placeholder={field.placeholder}
                value={formData[field.id] || ''}
                onChange={(e) => handleFieldChange(field.id, e.target.valueAsNumber)}
                required={field.required}
              />
            )}

            {field.type === 'textarea' && (
              <Textarea
                id={field.id}
                placeholder={field.placeholder}
                value={formData[field.id] || ''}
                onChange={(e) => handleFieldChange(field.id, e.target.value)}
                required={field.required}
                rows={4}
              />
            )}
          </div>
        ))}
      </div>

      <Button
        onClick={handleSubmit}
        disabled={!isValid}
        className="w-full"
      >
        {t("actions.continue")}
      </Button>
    </div>
  );
}

/**
 * Renderer for Yes/No and Loop Check states
 * Displays a question with two radio button options
 */
function YesNoRenderer({ meta, onEvent, t }: { meta: any; onEvent: (eventType: string, data?: any) => void; t: any }) {
  const tx = useTx();
  const [selectedValue, setSelectedValue] = useState<string>('');

  const handleSubmit = () => {
    const eventType = selectedValue === 'yes' ? 'YES' : 'NO';
    const eventData = selectedValue === 'yes';
    onEvent(eventType, eventData);
  };

  return (
    <div className="p-6 border rounded-lg space-y-4">
      <div>
        <h2 className="text-xl font-bold">{tx(meta.name) || tx(meta.question)}</h2>
        {tx(meta.description) && (
          <p className="text-sm text-gray-600 mt-1">{tx(meta.description)}</p>
        )}
      </div>

      <RadioGroup value={selectedValue} onValueChange={setSelectedValue}>
        <div className="flex items-center space-x-2">
          <RadioGroupItem value="yes" id="yes" />
          <Label htmlFor="yes" className="cursor-pointer">
            {tx(meta.yesLabel) || t("actions.yes")}
          </Label>
        </div>
        <div className="flex items-center space-x-2">
          <RadioGroupItem value="no" id="no" />
          <Label htmlFor="no" className="cursor-pointer">
            {tx(meta.noLabel) || t("actions.no")}
          </Label>
        </div>
      </RadioGroup>

      <Button
        onClick={handleSubmit}
        disabled={!selectedValue}
        className="w-full"
      >
        {t("actions.continue")}
      </Button>
    </div>
  );
}

/**
 * Renderer for Area Selection states
 * Displays an image with annotation tools (polygon/rectangle)
 */
function AreaSelectRenderer({
  meta,
  context,
  onEvent,
  existingRegions,
  classes,
}: {
  meta: any;
  context: any;
  onEvent: (eventType: string, data?: any) => void;
  existingRegions: DrawnRegion[];
  classes: StyledClass[];
}) {
  const tx = useTx();
  const handleAreaSelected = (coordinates: any) => {
    // Send ONLY the raw coordinates - the compiler will handle nesting via storeAs
    onEvent('AREA_SELECTED', coordinates);
  };

  const imageUrl = resolveTemplateString(meta.imageSource, context);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-bold">{tx(meta.name)}</h2>
        {tx(meta.description) && (
          <p className="text-sm text-gray-600 mt-1">{tx(meta.description)}</p>
        )}
        {tx(meta.instructions) && (
          <p className="text-sm text-blue-600 mt-2">{tx(meta.instructions)}</p>
        )}
      </div>

      <ImageSegmentation
        imageUrl={imageUrl}
        toolType={meta.toolType || 'polygon'}
        allowMultiple={meta.allowMultiple || false}
        onAreaSelected={handleAreaSelected}
        existingRegions={existingRegions}
        classes={classes}
      />
    </div>
  );
}

/**
 * One button per suggestion that the step can offer (see suggestionsForStep), for
 * example "1.7 Singular Irregular — Current category: 1.7.3 Deficient Hexagonal · Model 64%".
 * Clicking only picks the option; the annotator still presses Continue.
 */
function SuggestionRow({
  suggestions,
  options,
  optionText,
  tree,
  isSelected,
  onPick,
  t,
}: {
  suggestions: StepSuggestion[];
  options: ChoiceOption[];
  optionText: (option: ChoiceOption) => string;
  tree: ClassNode[];
  isSelected: (value: string) => boolean;
  onPick: (value: string) => void;
  t: any;
}) {
  const locale = useLocale();
  if (suggestions.length === 0) return null;

  const classText = (name: string) => {
    const node = tree.find((c) => c.name === name);
    return node ? classLabelWithCode(node, locale) : name;
  };
  const sourceText = (source: SuggestionSource) => {
    const percent = Math.round((source.confidence ?? 0) * 100);
    if (source.by === 'expert') {
      return source.via ? t("suggestions.expertVia", { name: classText(source.via) }) : t("suggestions.expert");
    }
    return source.via
      ? t("suggestions.modelVia", { percent, name: classText(source.via) })
      : t("suggestions.model", { percent });
  };
  const buttonText = (suggestion: StepSuggestion) => {
    const option = options.find((o) => o.value === suggestion.value);
    const head = option ? optionText(option) : suggestion.value;
    return `${head} — ${suggestion.sources.map(sourceText).join(' · ')}`;
  };

  return (
    <div className="space-y-2">
      <Label>{t("suggestions.label")}</Label>
      <div className="flex flex-wrap gap-2">
        {suggestions.map((suggestion) => (
          <Button
            key={suggestion.value}
            type="button"
            variant={isSelected(suggestion.value) ? 'default' : 'outline'}
            aria-pressed={isSelected(suggestion.value)}
            className="h-auto whitespace-normal text-left"
            onClick={() => onPick(suggestion.value)}
          >
            {buttonText(suggestion)}
          </Button>
        ))}
      </div>
    </div>
  );
}

/**
 * Renderer for Single Choice states
 * Displays a dropdown with options from static data or data sources
 */
function ChoiceRenderer({ meta, context, imageClasses, onEvent, t }: { meta: any; context: any; imageClasses: ImageClasses; onEvent: (eventType: string, data?: any) => void; t: any }) {
  const tx = useTx();
  const [selectedValue, setSelectedValue] = useState<string>('');
  const [showAll, setShowAll] = useState(false);
  const locale = useLocale();
  const { options, filtered } = resolveChoiceOptions(meta, context, imageClasses, showAll, locale);
  const tree = classTreeOf(meta, context);
  const stepSuggestions = suggestionsForStep(
    imageClasses.suggestions,
    options.map((o) => o.value),
    tree
  );

  // Same text in the dropdown and on the buttons ("1.7 Singular Irregular (no more specific)").
  const optionText = (option: ChoiceOption) =>
    option.keepsParent ? t("choice.keepParent", { name: option.label }) : option.label;

  const handleSubmit = () => {
    // Send ONLY the raw value - the compiler will handle nesting via storeAs
    onEvent('NEXT', selectedValue);
  };

  return (
    <div className="p-6 border rounded-lg space-y-4">
      <div>
        <h2 className="text-xl font-bold">{tx(meta.name)}</h2>
        {tx(meta.prompt) && (
          <p className="text-sm text-gray-600 mt-1">{tx(meta.prompt)}</p>
        )}
      </div>

      <SuggestionRow
        suggestions={stepSuggestions}
        options={options}
        optionText={optionText}
        tree={tree}
        isSelected={(value) => value === selectedValue}
        onPick={setSelectedValue}
        t={t}
      />

      <div className="space-y-2">
        <Label>{t("choice.selectLabel")}</Label>
        <Select value={selectedValue} onValueChange={setSelectedValue}>
          <SelectTrigger>
            <SelectValue placeholder={t("placeholders.chooseOption")} />
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {optionText(option)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {filtered && (
          <Button
            type="button"
            variant="link"
            className="h-auto p-0 text-sm"
            onClick={() => setShowAll(true)}
          >
            {t("choice.showAllClasses")}
          </Button>
        )}
      </div>

      <Button
        onClick={handleSubmit}
        disabled={!selectedValue}
        className="w-full"
      >
        {t("actions.continue")}
      </Button>
    </div>
  );
}

/**
 * Renderer for Multi-Choice states with ranked selection
 * Allows selecting multiple options and ordering them by rank (1 to n)
 */
function MultiChoiceRenderer({ meta, context, imageClasses, onEvent, t }: { meta: any; context: any; imageClasses: ImageClasses; onEvent: (eventType: string, data?: any) => void; t: any }) {
  const tx = useTx();
  const [selectedOptions, setSelectedOptions] = useState<Array<{ value: string; label: string; rank: number }>>([]);
  const [availableValue, setAvailableValue] = useState<string>('');
  const locale = useLocale();
  
  // Same resolution as a choice step without hierarchy rules: static values, a list of
  // names, or a class tree shown as "1.1 Microparticle".
  const { options: allOptions } = resolveChoiceOptions(meta, context, NO_IMAGE_CLASSES, false, locale);
  const tree = classTreeOf(meta, context);
  const stepSuggestions = suggestionsForStep(
    imageClasses.suggestions,
    allOptions.map((o) => o.value),
    tree
  );

  const isSelected = (value: string) => selectedOptions.some((s) => s.value === value);

  // Filter out already selected options
  const availableOptions = allOptions.filter((option) => !isSelected(option.value));

  // Adds a class at the end of the ranked selection; a class already there is left as is.
  const addValue = (value: string) => {
    if (!value || isSelected(value)) return;
    const option = allOptions.find((opt) => opt.value === value);
    if (!option) return;
    setSelectedOptions((prev) => [...prev, { value: option.value, label: option.label, rank: prev.length + 1 }]);
  };

  const handleAdd = () => {
    addValue(availableValue);
    setAvailableValue('');
  };

  const handleRemove = (valueToRemove: string) => {
    const updatedOptions = selectedOptions
      .filter(opt => opt.value !== valueToRemove)
      .map((opt, index) => ({ ...opt, rank: index + 1 })); // Recompute ranks

    setSelectedOptions(updatedOptions);
  };

  const handleSubmit = () => {
    const rankedValues = selectedOptions.map(opt => opt.value);

    // Send ONLY the raw ranked values - the compiler will handle nesting via storeAs
    onEvent('NEXT', rankedValues);
  };

  return (
    <div className="p-6 border rounded-lg space-y-4">
      <div>
        <h2 className="text-xl font-bold">{tx(meta.name)}</h2>
        {tx(meta.prompt) && (
          <p className="text-sm text-gray-600 mt-1">{tx(meta.prompt)}</p>
        )}
        <p className="text-sm text-blue-600 mt-2">
          {t("multiChoice.instructions")}
        </p>
      </div>

      <SuggestionRow
        suggestions={stepSuggestions}
        options={allOptions}
        optionText={(option) => option.label}
        tree={tree}
        isSelected={isSelected}
        onPick={addValue}
        t={t}
      />

      {/* Add new option */}
      <div className="space-y-2">
        <Label>{t("multiChoice.addLabel")}</Label>
        <div className="flex gap-2">
          <Select
            value={availableValue}
            onValueChange={setAvailableValue}
            disabled={availableOptions.length === 0}
          >
            <SelectTrigger className="flex-1">
              <SelectValue placeholder={
                availableOptions.length === 0
                  ? t("placeholders.allSelected")
                  : t("placeholders.chooseOption")
              } />
            </SelectTrigger>
            <SelectContent>
              {availableOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            onClick={handleAdd}
            disabled={!availableValue}
            type="button"
          >
            {t("actions.add")}
          </Button>
        </div>
      </div>

      {/* Selected options with ranks */}
      {selectedOptions.length > 0 && (
        <div className="space-y-2">
          <Label>{t("multiChoice.selectedLabel")}</Label>
          <div className="space-y-2">
            {selectedOptions.map((option) => (
              <div
                key={option.value}
                className="flex items-center justify-between p-3 bg-blue-50 border border-blue-200 rounded"
              >
                <div className="flex items-center gap-3">
                  <span className="flex items-center justify-center w-8 h-8 bg-blue-600 text-white font-bold rounded-full text-sm">
                    {option.rank}
                  </span>
                  <span className="font-medium text-gray-800">{option.label}</span>
                </div>
                <Button
                  onClick={() => handleRemove(option.value)}
                  variant="ghost"
                  size="sm"
                  className="text-red-600 hover:text-red-700 hover:bg-red-50"
                >
                  {t("actions.remove")}
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      <Button
        onClick={handleSubmit}
        disabled={selectedOptions.length === 0}
        className="w-full"
      >
        {t("actions.continue")}
      </Button>
    </div>
  );
}

/**
 * Renderer for Final states
 * Displays completion message with save button
 */
function FinalRenderer({ meta, onEvent, t }: { meta: any; onEvent: (eventType: string, data?: any) => void; t: any }) {
  const tx = useTx();
  const handleSave = () => {
    onEvent('SAVE');
  };

  return (
    <div className="p-6 border rounded-lg space-y-4 bg-green-50 border-green-200">
      <div className="text-center">
        <div className="text-4xl mb-4">✅</div>
        <h2 className="text-2xl font-bold text-green-800">{t("final.title")}</h2>
        {tx(meta.message) ? (
          <p className="text-gray-600 mt-2">{tx(meta.message)}</p>
        ) : (
          <p className="text-gray-600 mt-2">{t("final.message")}</p>
        )}
      </div>

      <Button
        onClick={handleSave}
        className="w-full bg-green-600 hover:bg-green-700"
      >
        {t("actions.saveAnnotations")}
      </Button>
    </div>
  );
}
