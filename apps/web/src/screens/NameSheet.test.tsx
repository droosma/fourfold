import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { NameSheet } from './NameSheet';

const input = () => screen.getByRole('textbox', { name: 'Display name' });
const submit = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Continue' });
const type = (value: string) => fireEvent.change(input(), { target: { value } });

describe('NameSheet', () => {
  it.each(['', '   '])('cannot save the empty name "%s"', (value) => {
    const onSubmit = vi.fn();
    render(<NameSheet initial="Robin" onSubmit={onSubmit} />);
    type(value);
    expect(submit().disabled).toBe(true);
    fireEvent.submit(screen.getByRole('dialog'));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('keeps the text and says so when the name is not saved', async () => {
    render(<NameSheet onSubmit={async () => false} />);
    type('Sam');
    fireEvent.click(submit());
    expect((await screen.findByRole('alert')).textContent).toContain('not saved');
    expect((input() as HTMLInputElement).value).toBe('Sam');
    expect(submit().disabled).toBe(false);
  });

  it('can be left only when it has a way to close', () => {
    const onClose = vi.fn();
    const view = render(<NameSheet onSubmit={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    view.rerender(<NameSheet onSubmit={vi.fn()} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.keyDown(input(), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('keeps the focus inside the sheet with Tab', () => {
    render(<NameSheet initial="Robin" onSubmit={vi.fn()} onClose={vi.fn()} />);
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    cancel.focus();
    fireEvent.keyDown(cancel, { key: 'Tab' });
    expect(document.activeElement).toBe(input());
  });
});
