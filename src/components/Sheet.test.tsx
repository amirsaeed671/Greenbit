import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Sheet } from './Sheet';

function Editor() {
  const [name, setName] = useState('home');
  const [on, setOn] = useState(false);
  return (
    <>
      <button>Opener</button>
      {/* A new onClose every render, as most callers pass. */}
      <Sheet open title="Edit label" onClose={() => {}}>
        <button aria-pressed={on} onClick={() => setOn(!on)}>Toggle</button>
        <input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} />
      </Sheet>
    </>
  );
}

describe('Sheet', () => {
  it('keeps focus where it is when the content re-renders (typing, toggling)', async () => {
    vi.useFakeTimers();
    render(<Editor />);
    act(() => vi.advanceTimersByTime(50));
    const input = screen.getByRole('textbox', { name: 'Name' });
    input.focus();
    fireEvent.change(input, { target: { value: 'home!' } });
    act(() => vi.advanceTimersByTime(50));
    expect(document.activeElement).toBe(input);

    const toggle = screen.getByRole('button', { name: 'Toggle' });
    toggle.focus();
    fireEvent.click(toggle);
    act(() => vi.advanceTimersByTime(50));
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(document.activeElement).toBe(toggle);
    vi.useRealTimers();
  });
});
