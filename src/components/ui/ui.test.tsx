import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Sheet } from '../Sheet';
import { Select } from './Select';
import { TimeInput } from './TimeInput';

const OPTIONS = [
  { value: 1, label: 'Priority 1', shortcut: '1' },
  { value: 2, label: 'Priority 2', shortcut: '2' },
  { value: 3, label: 'Priority 3', shortcut: '3' },
];

function PrioritySelect({ onClose = () => {} }: { onClose?: () => void }) {
  const [v, setV] = useState(2);
  return (
    <Sheet open title="Task" onClose={onClose}>
      <Select label="Priority" value={v} options={OPTIONS} onChange={setV} />
    </Sheet>
  );
}

describe('Select', () => {
  it('opens a listbox and picks with the arrow keys and Enter', () => {
    render(<PrioritySelect />);
    fireEvent.click(screen.getByRole('button', { name: 'Priority: Priority 2' }));
    const list = screen.getByRole('listbox', { name: 'Priority' });
    expect(screen.getByRole('option', { name: /Priority 2/ })).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(list, { key: 'ArrowDown' });
    fireEvent.keyDown(list, { key: 'Enter' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'Priority: Priority 3' })).toBeInTheDocument();
  });

  it('picks by shortcut key', () => {
    render(<PrioritySelect />);
    fireEvent.click(screen.getByRole('button', { name: /Priority:/ }));
    fireEvent.keyDown(screen.getByRole('listbox'), { key: '1' });
    expect(screen.getByRole('button', { name: 'Priority: Priority 1' })).toBeInTheDocument();
  });

  it('Escape closes the menu but not the sheet behind it', () => {
    const onClose = vi.fn();
    render(<PrioritySelect onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /Priority:/ }));
    act(() => {
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    // With the menu closed, Escape reaches the sheet again.
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('filters long lists', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ value: String(i), label: `Project ${i}` }));
    render(<Select label="Project" value="0" options={[...many, { value: 'h', label: 'Health' }]} onChange={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Project:/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Filter project' }), { target: { value: 'hea' } });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Health']);
  });
});

describe('TimeInput', () => {
  it('suggests both readings of an ambiguous time and saves the chosen one', () => {
    const onChange = vi.fn();
    render(<TimeInput label="Due time" onChange={onChange} />);
    const box = screen.getByRole('combobox', { name: 'Due time' });
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: '930' } });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['9:30 AM', '9:30 PM']);
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('21:30');
    expect(box).toHaveValue('9:30 PM');
  });

  it('flags text that is not a time', () => {
    render(<TimeInput label="Due time" onChange={() => {}} />);
    const box = screen.getByRole('combobox');
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: 'soon' } });
    expect(box).toHaveAttribute('aria-invalid', 'true');
  });
});
