import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Button } from './button';
import { Dialog } from './dialog';

@Component({
  imports: [Button, Dialog],
  template: `
    <app-dialog heading="Delete this post?" [(open)]="open">
      <p>This cannot be undone.</p>
      <button dialogAction appButton type="button" variant="danger">Delete</button>
    </app-dialog>
  `,
})
class Host {
  readonly open = signal(false);
}

describe('Dialog', () => {
  it('has the same ID in every rendering, and its own within a page', () => {
    const id = () => {
      const fixture = TestBed.createComponent(Host);
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement).querySelector('h2')!.id;
    };
    const first = [id(), id()];
    expect(first[0]).not.toBe(first[1]);
    // Another application, as for the next visitor on the server.
    TestBed.resetTestingModule();
    expect([id(), id()]).toEqual(first);
  });

  it('opens as a modal, and closes with the button and with Escape', async () => {
    const fixture = TestBed.createComponent(Host);
    const { open } = fixture.componentInstance;
    const dialog = (fixture.nativeElement as HTMLElement).querySelector('dialog')!;
    // jsdom has the element, but not these methods.
    const showModal = vi.fn(() => (dialog.open = true));
    dialog.showModal = showModal;
    dialog.close = vi.fn(() => {
      dialog.open = false;
      dialog.dispatchEvent(new Event('close'));
    });
    await fixture.whenStable();
    expect(showModal).not.toHaveBeenCalled();

    open.set(true);
    await fixture.whenStable();
    expect(showModal).toHaveBeenCalledOnce();
    const heading = dialog.querySelector('h2')!;
    expect(heading.textContent).toBe('Delete this post?');
    expect(dialog.getAttribute('aria-labelledby')).toBe(heading.id);
    expect(dialog.querySelector('footer button')?.textContent).toBe('Delete');

    dialog.querySelector<HTMLButtonElement>('[aria-label=Close]')!.click();
    await fixture.whenStable();
    expect(dialog.open).toBe(false);
    expect(open()).toBe(false);

    open.set(true);
    await fixture.whenStable();
    expect(dialog.open).toBe(true);
    // The browser closes it on Escape and reports only this.
    dialog.open = false;
    dialog.dispatchEvent(new Event('close'));
    await fixture.whenStable();
    expect(open()).toBe(false);
  });
});
