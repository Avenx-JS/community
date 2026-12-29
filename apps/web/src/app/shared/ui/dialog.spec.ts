import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatButton } from '@angular/material/button';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { Dialog } from './dialog';

@Component({
  imports: [Dialog, MatButton],
  template: `
    <button id="opener" type="button">Open</button>
    <app-dialog heading="Delete this post?" [(open)]="open">
      <p>This cannot be undone.</p>
      <button dialogAction matButton="filled" class="danger" type="button">Delete</button>
    </app-dialog>
  `,
})
class Host {
  readonly open = signal(false);
}

describe('Dialog', () => {
  const dialog = () => document.querySelector<HTMLElement>('[role=dialog]');

  async function setUp() {
    TestBed.configureTestingModule({
      providers: [{ provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } }],
    });
    const fixture = TestBed.createComponent(Host);
    // Only elements in the document can have the focus.
    document.body.append(fixture.nativeElement as HTMLElement);
    await fixture.whenStable();
    const settle = async () => {
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
      await fixture.whenStable();
    };
    return { fixture, settle, open: fixture.componentInstance.open };
  }

  it('opens as a modal on its heading, and gives the focus back', async () => {
    const { open, settle } = await setUp();
    const opener = document.getElementById('opener')!;
    opener.focus();
    expect(dialog()).toBeNull();

    open.set(true);
    await settle();
    const heading = dialog()!.querySelector('h2')!;
    expect(heading.textContent).toBe('Delete this post?');
    expect(dialog()!.getAttribute('aria-labelledby')).toBe(heading.id);
    expect(dialog()!.querySelector('mat-dialog-content')?.textContent).toContain('undone');
    expect(dialog()!.querySelector('mat-dialog-actions button')?.textContent).toBe('Delete');
    expect(document.activeElement).toBe(heading);

    dialog()!.querySelector<HTMLButtonElement>('[aria-label=Close]')!.click();
    await settle();
    expect(open()).toBe(false);
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('closes on Escape, but not on a click beside it', async () => {
    const { open, settle } = await setUp();
    open.set(true);
    await settle();
    document.querySelector<HTMLElement>('.cdk-overlay-backdrop')!.click();
    await settle();
    expect(open()).toBe(true);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    expect(open()).toBe(false);
    expect(dialog()).toBeNull();
  });

  it('opens again, and disappears with its page', async () => {
    const { fixture, open, settle } = await setUp();
    open.set(true);
    await settle();
    open.set(false);
    await settle();
    open.set(true);
    await settle();
    expect(dialog()?.textContent).toContain('This cannot be undone.');
    fixture.destroy();
    await new Promise((resolve) => setTimeout(resolve));
    expect(dialog()).toBeNull();
  });
});
