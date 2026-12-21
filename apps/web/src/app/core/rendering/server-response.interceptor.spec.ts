import { HttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { RESPONSE_INIT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { provideApi } from '../api/provide-api';

describe('serverResponseInterceptor', () => {
  async function answer(status: number, headers: Record<string, string> = {}) {
    const response: ResponseInit = {};
    TestBed.configureTestingModule({
      providers: [
        provideApi(),
        provideHttpClientTesting(),
        { provide: RESPONSE_INIT, useValue: response },
      ],
    });
    const result = firstValueFrom(TestBed.inject(HttpClient).get('/api/posts'));
    const call = TestBed.inject(HttpTestingController).expectOne('/api/posts');
    if (status === 0) {
      call.error(new ProgressEvent('error'));
    } else {
      call.flush({}, { status, statusText: 'Status', headers });
    }
    await result.catch(() => undefined);
    return {
      status: response.status,
      retryAfter: new Headers(response.headers).get('Retry-After'),
    };
  }

  it('takes over how long to wait from a rate limit', async () => {
    expect(await answer(429, { 'Retry-After': '48' })).toEqual({ status: 503, retryAfter: '48' });
  });

  it.each([0, 429, 500, 502, 503])('turns %i into a 503', async (status) => {
    expect(await answer(status)).toEqual({ status: 503, retryAfter: '30' });
  });

  it.each([200, 403, 404])('leaves the page alone after a %i', async (status) => {
    expect(await answer(status)).toEqual({ status: undefined, retryAfter: null });
  });
});
