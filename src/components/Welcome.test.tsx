import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { repo } from '../db/repo';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], offlineReady: [false, () => {}], updateServiceWorker: () => {} }),
}));

describe('Welcome and features', () => {
  it('asks a new person what they want, then hides what they turned off', async () => {
    const { default: App } = await import('../App');
    render(<App />);
    const dialog = await screen.findByRole('dialog', { name: /Welcome to Greenbit/ });
    expect(within(dialog).getByText(/change this any time in Settings/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('switch', { name: 'Habits' }));
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Notes' }));
    // Tasks is the last one on, so it can't be turned off.
    expect(within(dialog).getByRole('switch', { name: 'Tasks' })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Get started' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Welcome/ })).toBeNull());
    const settings = await repo.getSettings();
    expect(settings.modules).toEqual({ tasks: true, notes: false, habits: false });
    expect(settings.modulesChosenAt).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Notes' })).toBeNull());
    expect(screen.queryByRole('link', { name: 'Garden' })).toBeNull();
    expect(screen.getAllByRole('link', { name: /Upcoming/ }).length).toBeGreaterThan(0);
  });
});
