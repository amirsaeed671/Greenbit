import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { useSync } from '../sync/engine';
import Browse from './Browse';

describe('Browse (phone)', () => {
  it('lists the places the bottom bar misses and opens settings from the gear, closing with Back', async () => {
    render(
      <MemoryRouter initialEntries={['/browse']}>
        <Routes><Route path="/browse" element={<Browse />} /></Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: /Inbox/ })).toHaveAttribute('href', '/inbox');
    expect(screen.getByRole('link', { name: /Goals/ })).toHaveAttribute('href', '/goals');
    expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const panel = await screen.findByRole('dialog', { name: 'Settings' });
    expect(await screen.findByRole('heading', { name: 'Preferences' })).toBeInTheDocument();
    expect(panel).toContainElement(screen.getByRole('link', { name: /Report a bug/ }));

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull());
  });

  it('shows sync status in its own labelled section, apart from the (empty) project list', () => {
    useSync.setState({ enabled: true, phase: 'idle' });
    render(
      <MemoryRouter initialEntries={['/browse']}>
        <Routes><Route path="/browse" element={<Browse />} /></Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText(/No projects yet/)).toBeInTheDocument();
    const sync = screen.getByRole('region', { name: 'Sync' });
    expect(sync).toContainElement(screen.getByRole('link', { name: /Sync status: Synced/ }));
    expect(screen.getByRole('navigation', { name: 'Browse' })).not.toContainElement(screen.getByRole('link', { name: /Sync status/ }));
    useSync.setState({ enabled: false, phase: 'off' });
  });
});
