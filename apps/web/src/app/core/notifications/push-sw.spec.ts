interface WorkerEvent {
  waitUntil(work: Promise<unknown>): void;
  notification?: { close(): void; data: unknown };
}

// public/push-sw.js is a plain script outside the build: run it with a fake
// worker scope.
describe('push-sw.js', () => {
  const listeners = new Map<string, (event: WorkerEvent) => void>();
  const claim = vi.fn(() => Promise.resolve());
  const matchAll = vi.fn<() => Promise<unknown[]>>();
  const openWindow = vi.fn(() => Promise.resolve(null));

  beforeAll(async () => {
    vi.stubGlobal('self', {
      addEventListener: (type: string, listener: (event: WorkerEvent) => void) =>
        listeners.set(type, listener),
      clients: { claim, matchAll, openWindow },
      location: { origin: 'https://community.example' },
    });
    // @ts-expect-error A script without types.
    await import('../../../../public/push-sw.js'); // eslint-disable-line boundaries/no-unknown-dependencies
  });
  afterAll(() => vi.unstubAllGlobals());
  beforeEach(() => vi.clearAllMocks());

  async function dispatch(type: string, event: Partial<WorkerEvent> = {}): Promise<void> {
    let work: Promise<unknown> = Promise.resolve();
    listeners.get(type)!({
      ...event,
      waitUntil: (promise) => {
        work = promise;
      },
    });
    await work;
  }

  const click = () =>
    dispatch('notificationclick', {
      notification: { close: vi.fn(), data: { url: '/posts/p-1' } },
    });

  function tab(navigate: () => Promise<unknown>) {
    return { url: 'https://community.example/', navigate: vi.fn(navigate), focus: vi.fn() };
  }

  it('takes over open tabs when it is activated', async () => {
    await dispatch('activate');
    expect(claim).toHaveBeenCalledTimes(1);
  });

  it('navigates and focuses an open tab on click', async () => {
    const open = tab(() => Promise.resolve(null));
    matchAll.mockResolvedValueOnce([open]);
    await click();
    expect(open.navigate).toHaveBeenCalledWith('/posts/p-1');
    expect(open.focus).toHaveBeenCalledTimes(1);
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('opens a new window when the tab cannot be navigated', async () => {
    matchAll.mockResolvedValueOnce([tab(() => Promise.reject(new TypeError('not controlled')))]);
    await click();
    expect(openWindow).toHaveBeenCalledWith('/posts/p-1');
  });

  it('opens a new window when no tab is open', async () => {
    matchAll.mockResolvedValueOnce([]);
    await click();
    expect(openWindow).toHaveBeenCalledWith('/posts/p-1');
  });
});
