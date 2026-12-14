import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';

describe('App', () => {
  async function open(url: string): Promise<HTMLElement> {
    TestBed.configureTestingModule({ providers: [provideRouter(routes)] });
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl(url);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows the home page at /', async () => {
    const page = await open('/');

    expect(page.querySelector('h1')?.textContent).toBe('Avenx.js Community');
    expect(TestBed.inject(Title).getTitle()).toBe('Avenx.js Community');
  });

  it.each(['/does-not-exist', '/does/not/exist'])('shows the not-found page at %s', async (url) => {
    const page = await open(url);

    expect(page.querySelector('h1')?.textContent).toBe('Page not found');
    expect(page.querySelector('a')?.getAttribute('href')).toBe('/');
    expect(TestBed.inject(Title).getTitle()).toBe('Page not found | Avenx.js Community');
    expect(TestBed.inject(Router).url).toBe(url);
  });
});
