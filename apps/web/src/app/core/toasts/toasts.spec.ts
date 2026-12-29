import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { Toasts } from './toasts';

describe('Toasts', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } }],
    });
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  const toast = () => document.querySelector<HTMLElement>('app-toast');
  const wait = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    TestBed.tick();
  };
  const show = async (message: string) => {
    TestBed.inject(Toasts).show(message);
    TestBed.tick();
    await wait(200);
  };

  it('removes a toast after a while, or when dismissed', async () => {
    await show('One');
    expect(toast()?.textContent).toContain('One');
    await wait(8_000);
    expect(toast()).toBeNull();

    await show('Two');
    toast()!.querySelector('button')!.click();
    await wait(200);
    expect(toast()).toBeNull();
  });

  it('keeps a toast while the user is on it, and gives it the full time again', async () => {
    await show('One');
    toast()!.dispatchEvent(new Event('mouseenter'));
    await wait(60_000);
    expect(toast()).not.toBeNull();
    toast()!.dispatchEvent(new Event('mouseleave'));
    await wait(7_500);
    expect(toast()).not.toBeNull();
    await wait(1_000);
    expect(toast()).toBeNull();
  });
});
