import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EmptyState } from './empty-state';
import { ErrorDescription, ErrorState } from './error-state';
import { LoadingState } from './loading-state';

@Component({
  imports: [EmptyState, ErrorState, LoadingState],
  template: `
    <app-loading-state />
    <app-empty-state message="No posts yet."><a href="/new">Write one</a></app-empty-state>
    @if (error(); as description) {
      <app-error-state
        [error]="description"
        [retryable]="retryable()"
        (retry)="retries = retries + 1"
      />
    }
  `,
})
class Host {
  readonly error = signal<ErrorDescription | null>(null);
  readonly retryable = signal(true);
  retries = 0;
}

describe('state components', () => {
  async function setUp(error: ErrorDescription | null) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.error.set(error);
    await fixture.whenStable();
    return { fixture, host: fixture.componentInstance, page: fixture.nativeElement as HTMLElement };
  }

  it('announces loading and shows what to do when empty', async () => {
    const { page } = await setUp(null);
    expect(page.querySelector('[role=status]')?.textContent).toBe('Loading…');
    expect(page.querySelector('app-empty-state')?.textContent).toContain('No posts yet.');
    expect(page.querySelector('app-empty-state a')?.textContent).toBe('Write one');
    expect(page.querySelector('[role=alert]')).toBeNull();
  });

  it('announces the error and retries on request', async () => {
    const { page, host } = await setUp({ message: 'Try later.', canRetry: true });
    expect(page.querySelector('[role=alert]')?.textContent).toContain('Try later.');
    expect(host.retries).toBe(0);
    page.querySelector('button')?.click();
    expect(host.retries).toBe(1);
  });

  it('has no retry button where it cannot help or the form has its own', async () => {
    const { page, host, fixture } = await setUp({ message: 'Gone.', canRetry: false });
    expect(page.querySelector('button')).toBeNull();
    host.error.set({ message: 'Try later.', canRetry: true });
    host.retryable.set(false);
    await fixture.whenStable();
    expect(page.querySelector('button')).toBeNull();
  });
});
