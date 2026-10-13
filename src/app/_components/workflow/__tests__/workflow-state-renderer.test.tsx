import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';
import { WorkflowStateRenderer } from '../workflow-state-renderer';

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