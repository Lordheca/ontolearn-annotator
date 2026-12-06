import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';
import { WorkflowStateRenderer, resolveChoiceOptions } from '../workflow-state-renderer';
import type { ClassNode } from '@/lib/class-hierarchy';
import type { ImageClasses } from '@/lib/annotations';

// Annotorious needs browser APIs jsdom lacks; no area step is rendered here.
vi.mock('@/app/_components/data/image-segmentation', () => ({ ImageSegmentation: () => null }));

// Two consecutive steps of the same type, as ask_subsections -> ask_more_crystals.
const machine = {
  config: {
    states: {
      ask_subsections: { meta: { type: 'yes_no', name: 'Sub-sections' } },
      ask_more_crystals: { meta: { type: 'yes_no', name: 'More crystals' } },
    },
  },
};

// Real en.json, so a missing key fails the test.
const at = (value: string) => (
  <NextIntlClientProvider locale="en" messages={messages}>
    <WorkflowStateRenderer
      state={{ value, context: { data: {}, dataSources: {} } }}
      machine={machine}
      onEvent={() => {}}
      projectId="project-1"
      dataFileId="file-1"
      userId="user-1"
    />
  </NextIntlClientProvider>
);

describe('WorkflowStateRenderer', () => {
  it('starts each step with nothing selected, even after a step of the same type', () => {
    const { rerender } = render(at('ask_subsections'));
    const continueButton = () => screen.getByRole('button', { name: 'Continue' });

    expect(continueButton()).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'No' }));
    expect(continueButton()).toBeEnabled();

    rerender(at('ask_more_crystals'));
    expect(screen.getByText('More crystals')).toBeInTheDocument();
    expect(continueButton()).toBeDisabled();
  });
});

describe('Choice steps with class hierarchy rules', () => {
  const tree: ClassNode[] = [
    { name: 'Hexagon', code: '1.2', parent: null, hasChildren: false },
    { name: 'Singular Irregular', code: '1.7', parent: null, hasChildren: true },
    { name: 'Simple Plate', code: '1.7.1', parent: 'Singular Irregular', hasChildren: false },
    { name: 'Combination', code: '2.1', parent: null, hasChildren: false },
    { name: 'Multiple Irregulars', code: '2.4', parent: null, hasChildren: true },
  ];
    const JA: Record<string, string> = {
    Hexagon: '六角形',
    'Singular Irregular': '単数の不定形',
    'Simple Plate': '板状',
    'Multiple Irregulars': '複数の不定形',
  };
  const jaTree: ClassNode[] = tree.map((c) => (JA[c.name] ? { ...c, translations: { ja: JA[c.name]! } } : c));
  const jaSources = { class_tree: { type: 'static', data: jaTree } };

  it('labels the options in Japanese and keeps the English name as the value', () => {
    const context = { data: {}, dataSources: jaSources };
    expect(resolveChoiceOptions(classStep, context, classes('Hexagon'), false, 'ja').options).toEqual([
      { value: 'Hexagon', label: '1.2 六角形', keepsParent: false },
      { value: 'Combination', label: '2.1 Combination', keepsParent: false }, // no translation
    ]);
  });

  it('shows a Japanese suggestion button that still sends the English class name', () => {
    const onEvent = vi.fn();
    const machineWithClass = { config: { states: { select_crystal_class: { meta: classStep } } } };
    render(
      <NextIntlClientProvider locale="ja" messages={messages}>
        <WorkflowStateRenderer
          state={{ value: 'select_crystal_class', context: { data: {}, dataSources: jaSources } }}
          machine={machineWithClass}
          onEvent={onEvent}
          projectId="project-1"
          dataFileId="file-1"
          userId="user-1"
          imageClasses={{ expert: 'Simple Plate', suggestions: [{ name: 'Simple Plate', expert: true, ml: null }] }}
        />
      </NextIntlClientProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: '1.7 単数の不定形 — Current category: 1.7.1 板状' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onEvent).toHaveBeenCalledWith('NEXT', 'Singular Irregular');
  });
  const dataSources = { class_tree: { type: 'static', data: tree } };
  const classStep = {
    type: 'choice',
    name: 'Crystal class',
    options: { source: 'class_tree', level: 'top', filterByExpert: true },
  };
  const refineStep = {
    type: 'choice',
    name: 'Refine class',
    options: { source: 'class_tree', childrenOf: 'crystal.class', includeParent: true },
  };
  const classes = (expert: string | null): ImageClasses => ({ expert, suggestions: [] });

  it('filters the class step by the expert class, unless showAll', () => {
    const context = { data: {}, dataSources };
    expect(resolveChoiceOptions(classStep, context, classes('Hexagon'), false)).toEqual({
      options: [
        { value: 'Hexagon', label: '1.2 Hexagon', keepsParent: false },
        { value: 'Combination', label: '2.1 Combination', keepsParent: false },
      ],
      filtered: true,
    });
    expect(
      resolveChoiceOptions(classStep, context, classes('Simple Plate'), false).options.map((o) => o.value)
    ).toEqual(['Singular Irregular', 'Multiple Irregulars']);
    const all = resolveChoiceOptions(classStep, context, classes('Hexagon'), true);
    expect(all.filtered).toBe(false);
    expect(all.options).toHaveLength(4);
  });

  it('lists the parent first in the refinement step, marked as kept', () => {
    const context = { data: { crystal: { class: 'Singular Irregular' } }, dataSources };
    expect(resolveChoiceOptions(refineStep, context, classes(null), false).options).toEqual([
      { value: 'Singular Irregular', label: '1.7 Singular Irregular', keepsParent: true },
      { value: 'Simple Plate', label: '1.7.1 Simple Plate', keepsParent: false },
    ]);
  });

  it('resolves a step without hierarchy rules as before', () => {
    const plain = { type: 'choice', name: 'Quality', options: { source: 'quality_levels' } };
    const context = { data: {}, dataSources: { quality_levels: { type: 'static', data: ['low', 'high'] } } };
    expect(resolveChoiceOptions(plain, context, classes('Hexagon'), false)).toEqual({
      options: [
        { value: 'low', label: 'low' },
        { value: 'high', label: 'high' },
      ],
      filtered: false,
    });
  });

  it('offers "Show all classes" only when the list is filtered, and hides it once used', () => {
    const machineWithClass = { config: { states: { select_crystal_class: { meta: classStep } } } };
    const renderWith = (imageClasses: ImageClasses) =>
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <WorkflowStateRenderer
            state={{ value: 'select_crystal_class', context: { data: {}, dataSources } }}
            machine={machineWithClass}
            onEvent={() => {}}
            projectId="project-1"
            dataFileId="file-1"
            userId="user-1"
            imageClasses={imageClasses}
          />
        </NextIntlClientProvider>
      );

    const { unmount } = renderWith(classes(null));
    expect(screen.queryByRole('button', { name: 'Show all classes' })).not.toBeInTheDocument();
    unmount();

    renderWith(classes('Hexagon'));
    fireEvent.click(screen.getByRole('button', { name: 'Show all classes' }));
    expect(screen.queryByRole('button', { name: 'Show all classes' })).not.toBeInTheDocument();
  });

  it('shows the name alone for a class without a code', () => {
    const handTyped: ClassNode[] = [{ name: 'Other', code: null, parent: null, hasChildren: false }];
    const context = { data: {}, dataSources: { class_tree: { type: 'static', data: handTyped } } };
    expect(resolveChoiceOptions(classStep, context, classes(null), false).options).toEqual([
      { value: 'Other', label: 'Other', keepsParent: false },
    ]);
  });

    it('offers the expert class on its parent, selects it on click, and sends the class name', () => {
    const onEvent = vi.fn();
    const machineWithClass = { config: { states: { select_crystal_class: { meta: classStep } } } };
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <WorkflowStateRenderer
          state={{ value: 'select_crystal_class', context: { data: {}, dataSources } }}
          machine={machineWithClass}
          onEvent={onEvent}
          projectId="project-1"
          dataFileId="file-1"
          userId="user-1"
          imageClasses={{
            expert: 'Simple Plate',
            suggestions: [
              { name: 'Simple Plate', expert: true, ml: null },
              // Hidden by the filter (expert is irregular): not offered.
              { name: 'Hexagon', expert: false, ml: { rank: 1, confidence: 0.71 } },
            ],
          }}
        />
      </NextIntlClientProvider>
    );

    expect(screen.getByText('Suggested')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Model 71%/ })).not.toBeInTheDocument();

    const button = screen.getByRole('button', { name: '1.7 Singular Irregular — Current category: 1.7.1 Simple Plate' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();

    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(onEvent).not.toHaveBeenCalled(); // selecting does not continue

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onEvent).toHaveBeenCalledWith('NEXT', 'Singular Irregular');
  });

  it('shows no suggestion row when nothing matches', () => {
    const machineWithClass = { config: { states: { select_crystal_class: { meta: classStep } } } };
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <WorkflowStateRenderer
          state={{ value: 'select_crystal_class', context: { data: {}, dataSources } }}
          machine={machineWithClass}
          onEvent={() => {}}
          projectId="project-1"
          dataFileId="file-1"
          userId="user-1"
          imageClasses={{ expert: null, suggestions: [] }}
        />
      </NextIntlClientProvider>
    );
    expect(screen.queryByText('Suggested')).not.toBeInTheDocument();
  });
});

describe('Sub-section (multi_choice) steps', () => {
  const subTree: ClassNode[] = [
    { name: 'Hexagon', code: '1.2', parent: null, hasChildren: false },
    { name: 'Simple Plate', code: '1.7.1', parent: 'Singular Irregular', hasChildren: false },
  ];
  const meta = { type: 'multi_choice', name: 'Sub-section classes', options: { source: 'sub_tree' } };
  const context = { data: {}, dataSources: { sub_tree: { type: 'static', data: subTree } } };

  it('shows class codes for a class tree source, storing the names', () => {
    expect(resolveChoiceOptions(meta, context, { expert: null, suggestions: [] }, false).options).toEqual([
      { value: 'Hexagon', label: '1.2 Hexagon' },
      { value: 'Simple Plate', label: '1.7.1 Simple Plate' },
    ]);
  });

  it('adds a suggested class to the ranked selection once, and sends the names', () => {
    const onEvent = vi.fn();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <WorkflowStateRenderer
          state={{ value: 'select_subsection_classes', context }}
          machine={{ config: { states: { select_subsection_classes: { meta } } } }}
          onEvent={onEvent}
          projectId="project-1"
          dataFileId="file-1"
          userId="user-1"
          imageClasses={{
            expert: 'Simple Plate',
            suggestions: [
              { name: 'Simple Plate', expert: true, ml: null },
              { name: 'Hexagon', expert: false, ml: { rank: 1, confidence: 0.71 } },
            ],
          }}
        />
      </NextIntlClientProvider>
    );

    const plate = screen.getByRole('button', { name: '1.7.1 Simple Plate — Current category' });
    const hexagon = screen.getByRole('button', { name: '1.2 Hexagon — Model 71%' });

    fireEvent.click(plate);
    fireEvent.click(plate); // already selected: not added twice
    expect(plate).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(hexagon);
    expect(onEvent).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onEvent).toHaveBeenCalledWith('NEXT', ['Simple Plate', 'Hexagon']);
  });

  it('labels the sub-section classes in Japanese, storing the English names', () => {
  const jaSub: ClassNode[] = subTree.map((c) => (c.name === 'Hexagon' ? { ...c, translations: { ja: '六角形' } } : c));
  const jaContext = { data: {}, dataSources: { sub_tree: { type: 'static', data: jaSub } } };
  expect(resolveChoiceOptions(meta, jaContext, { expert: null, suggestions: [] }, false, 'ja').options).toEqual([
      { value: 'Hexagon', label: '1.2 六角形' },
      { value: 'Simple Plate', label: '1.7.1 Simple Plate' },
  ]);
  });
});