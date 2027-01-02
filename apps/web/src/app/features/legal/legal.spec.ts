import { TestBed } from '@angular/core/testing';
import { provideRouter, TitleStrategy } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { PageTitleStrategy } from '../../core/rendering/page-meta';
import { LEGAL_DETAILS, LegalDetails } from './legal-details';
import { privacyRoutes, termsRoutes } from './legal.routes';
import { STORED_DATA } from './stored-data';

const COMPLETE: LegalDetails = {
  reviewedOn: 'the day of the review',
  operator: 'Test operator',
  postalAddress: 'Test address',
  contact: 'Test contact',
  hostingProvider: 'Test host',
  emailProvider: 'Test mail',
  backupProvider: 'Test storage',
  legalBasis: 'Test basis',
  supervisoryAuthority: 'Test authority',
  minimumAge: 'Test age',
  liability: 'Test liability',
  governingLaw: 'Test law',
};

describe('legal pages', () => {
  async function open(url: string, details?: LegalDetails): Promise<HTMLElement> {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'privacy', children: privacyRoutes },
          { path: 'terms', children: termsRoutes },
        ]),
        { provide: TitleStrategy, useExisting: PageTitleStrategy },
        ...(details ? [{ provide: LEGAL_DETAILS, useValue: details }] : []),
      ],
    });
    const harness = await RouterTestingHarness.create(url);
    TestBed.tick();
    return harness.fixture.nativeElement as HTMLElement;
  }

  const robots = () => document.head.querySelector('meta[name=robots]')?.getAttribute('content');
  const canonical = () =>
    document.head.querySelector('link[rel=canonical]')?.getAttribute('href') ?? null;

  it.each([
    ['/privacy', 'Privacy policy'],
    ['/terms', 'Terms of use'],
  ])('shows %s as a draft while one detail is open', async (url, heading) => {
    const page = await open(url, { ...COMPLETE, contact: null });
    expect(page.querySelector('h1')?.textContent).toBe(heading);
    expect(document.title).toBe(`${heading} | Avenx.js Community`);
    expect(page.querySelector('.notice')?.textContent).toContain('This is a draft.');
    expect(page.querySelector('mark')?.textContent).toContain('Still open: contact');
    expect(robots()).toBe('noindex');
    expect(canonical()).toBeNull();
  });

  it.each(['/privacy', '/terms'])(
    'shows %s as reviewed once every detail is there',
    async (url) => {
      const page = await open(url, COMPLETE);
      expect(page.querySelector('.notice')).toBeNull();
      expect(page.querySelector('mark')).toBeNull();
      expect(page.textContent).toContain('Last reviewed on the day of the review.');
      expect(page.textContent).toContain('Test operator');
      expect(robots()).toBeUndefined();
      expect(canonical()).toBe(location.origin + url);
    },
  );

  it('is a draft until the maintainers fill in the details', async () => {
    const page = await open('/privacy');
    expect(page.querySelector('.notice')).not.toBeNull();
  });

  it('says for every kind of data what, why and how long', async () => {
    const page = await open('/privacy', COMPLETE);
    const titles = [...page.querySelectorAll('h3')].map((heading) => heading.textContent);
    expect(titles).toEqual([...STORED_DATA.map(({ title }) => title), 'Legal basis']);
    for (const { what, why, kept } of STORED_DATA) {
      expect(page.textContent).toContain(what);
      expect(page.textContent).toContain(why);
      expect(page.textContent).toContain(kept);
    }
  });

  it('has the sections for a copy and for deletion, to which the terms link', async () => {
    const privacy = await open('/privacy');
    expect(privacy.querySelector('#copy')?.textContent).toBe('Get a copy of your data');
    expect(privacy.querySelector('#deletion')?.textContent).toBe('Have your data deleted');
    TestBed.resetTestingModule();
    const terms = await open('/terms');
    expect(terms.querySelector('a[href="/privacy#deletion"]')).not.toBeNull();
  });
});
