import { FetchBackend, HttpRequest } from '@angular/common/http';
import { REQUEST, REQUEST_CONTEXT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EMPTY, lastValueFrom } from 'rxjs';
import { provideApiConfiguration } from '../api/generated/api-configuration';
import { InternalApiBackend } from './internal-api';

describe('InternalApiBackend', () => {
  const sent: HttpRequest<unknown>[] = [];

  beforeEach(() => (sent.length = 0));

  function send(url: string, headers: Record<string, string> = {}) {
    TestBed.configureTestingModule({
      providers: [
        InternalApiBackend,
        provideApiConfiguration('/api'),
        {
          provide: FetchBackend,
          useValue: {
            handle: (request: HttpRequest<unknown>) => {
              sent.push(request);
              return EMPTY;
            },
          },
        },
        {
          provide: REQUEST_CONTEXT,
          useValue: { apiUrl: 'http://api.internal:3000', publicOrigin: '', fail: () => undefined },
        },
        { provide: REQUEST, useValue: new Request('https://community.example/', { headers }) },
      ],
    });
    const request = new HttpRequest('GET', url);
    return lastValueFrom(TestBed.inject(InternalApiBackend).handle(request), {
      defaultValue: null,
    });
  }

  it('sends a request for the API to its internal address, without the prefix', async () => {
    await send('https://community.example/api/posts?page=2&sort=new');
    expect(sent.map(({ url }) => url)).toEqual(['http://api.internal:3000/posts?page=2&sort=new']);
  });

  it('passes the address of the visitor on unchanged, and nothing else', async () => {
    await send('/api/posts', {
      'X-Forwarded-For': '203.0.113.7, 10.0.0.1',
      Authorization: 'Bearer secret',
      'X-Forwarded-Proto': 'https',
    });
    expect(sent[0].headers.keys()).toEqual(['X-Forwarded-For']);
    expect(sent[0].headers.get('X-Forwarded-For')).toBe('203.0.113.7, 10.0.0.1');
  });

  it.each([
    'https://community.example/theme.js',
    'https://evil.example/',
    '/api',
    '/apiary/1',
    '/api/../secret',
  ])('refuses %s', async (url) => {
    await expect(send(url)).rejects.toMatchObject({ status: 0 });
    expect(sent).toEqual([]);
  });
});
