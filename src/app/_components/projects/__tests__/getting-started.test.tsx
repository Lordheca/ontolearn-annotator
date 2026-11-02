import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../../messages/en.json';
import { GettingStarted, GettingStartedIcon } from '../getting-started';
import type { SetupStatus } from '@/lib/project-setup';

// vi.mock is hoisted above the imports: vi.hoisted lets the mock share these.
const nav = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn(), search: new URLSearchParams() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: nav.replace, refresh: nav.refresh }),
  usePathname: () => '/projects/demo',
  useSearchParams: () => nav.search,
}));

const NONE: SetupStatus = { hasClasses: false, hasWorkflow: false, hasSourceTypes: false };

function show(status: SetupStatus, { admin = true, query = '' } = {}) {
  nav.search = new URLSearchParams(query);
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <GettingStarted slug="demo" status={status} canEditSettings={admin} />
    </NextIntlClientProvider>
  );
}

beforeEach(() => nav.replace.mockClear());

describe('GettingStarted', () => {
  it('renders nothing once all three steps are done', () => {
    const { container } = show({ hasClasses: true, hasWorkflow: true, hasSourceTypes: true });
    expect(container.innerHTML).toBe('');
  });

  it('shows the banner with the number of finished steps, popup closed', () => {
    show({ ...NONE, hasClasses: true });
    expect(screen.getByText('Finish setting up this project (1 of 3 steps done).')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens from the banner button', () => {
    show(NONE);
    fireEvent.click(screen.getByRole('button', { name: 'Getting started' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('opens on arrival with ?getting-started=1', () => {
    show(NONE, { query: 'getting-started=1' });
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('admin: a button for each unfinished step, linking to its Settings page', () => {
    show({ ...NONE, hasClasses: true }, { query: 'getting-started=1' });

    expect(screen.queryByRole('link', { name: 'Add classes' })).toBeNull(); // done
    expect(screen.getByRole('link', { name: 'Add workflow' }).getAttribute('href')).toBe(
      '/projects/demo/settings/annotations'
    );
    expect(screen.getByRole('link', { name: 'Add source type' }).getAttribute('href')).toBe(
      '/projects/demo/settings/source-types/create'
    );
    expect(screen.queryByText(/Ask a project admin/)).toBeNull();
  });

  it('non-admin: no buttons, asked to contact an admin', () => {
    show(NONE, { admin: false, query: 'getting-started=1' });

    expect(screen.getByText('This project is still being set up (0 of 3 steps done).')).toBeTruthy();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getByText(/Ask a project admin/)).toBeTruthy();
  });
  it('shows the progress and greys out finished steps instead of removing their button', () => {
    show({ ...NONE, hasClasses: true }, { query: 'getting-started=1' });

    expect(screen.getByText('1/3 steps completed')).toBeTruthy();
    const done = screen.getByRole('button', { name: 'Add classes' }) as HTMLButtonElement;
    expect(done.disabled).toBe(true);
  });

  it('closing removes ?getting-started=1 so a refresh does not reopen it', () => {
    show(NONE, { query: 'getting-started=1' });
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(nav.replace).toHaveBeenCalledWith('/projects/demo');
  });
});

const ALL: SetupStatus = { hasClasses: true, hasWorkflow: true, hasSourceTypes: true };

function showIcon(status: SetupStatus, admin = true) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <GettingStartedIcon slug="demo" status={status} canEditSettings={admin} />
    </NextIntlClientProvider>
  );
}

describe('GettingStartedIcon (header)', () => {
  it('admin, setup complete: opens the popup with every step done and greyed out', () => {
    showIcon(ALL);
    fireEvent.click(screen.getByRole('button', { name: 'Getting started' }));

    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText('This project is set up. You can change any of these in Settings.')).toBeTruthy();
    expect(screen.getByText('3/3 steps completed')).toBeTruthy();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    for (const name of ['Add classes', 'Add source type', 'Add workflow']) {
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it('non-admin: no icon, even when setup is complete', () => {
    const { container } = showIcon(ALL, false);
    expect(container.innerHTML).toBe('');
  });

  it('setup incomplete: no icon (the banner covers it)', () => {
    const { container } = showIcon({ ...ALL, hasWorkflow: false });
    expect(container.innerHTML).toBe('');
  });
});