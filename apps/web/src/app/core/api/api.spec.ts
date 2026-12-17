import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Api } from './generated/api';
import { postsFindAll } from './generated/fn/posts/posts-find-all';
import { PostListResponse } from './generated/models';
import { provideApi } from './provide-api';

describe('generated API client', () => {
  function setUp() {
    TestBed.configureTestingModule({
      providers: [provideApi(), provideHttpClientTesting()],
    });
    return { api: TestBed.inject(Api), http: TestBed.inject(HttpTestingController) };
  }

  it('calls GET /posts below /api with typed parameters and response', async () => {
    const { api, http } = setUp();
    const answer: PostListResponse = {
      items: [],
      page: 2,
      limit: 20,
      total: 0,
      sort: 'top',
      time: 'week',
    };

    const result = api.invoke(postsFindAll, { page: 2, sort: 'top', time: 'week' });
    expectTypeOf(result).resolves.toEqualTypeOf<PostListResponse>();

    const call = http.expectOne('/api/posts?page=2&sort=top&time=week');
    expect(call.request.method).toBe('GET');
    call.flush(answer);
    await expect(result).resolves.toEqual(answer);
    http.verify();
  });

  // Checked by the compiler: the test build fails if one of these is accepted.
  it('rejects parameters the API does not know', () => {
    const { api } = setUp();
    const invalidCalls = () => [
      // @ts-expect-error: no such sort
      api.invoke(postsFindAll, { sort: 'best' }),
      // @ts-expect-error: no such parameter
      api.invoke(postsFindAll, { community: 'angular' }),
    ];
    expect(invalidCalls).toBeTypeOf('function');
  });
});
