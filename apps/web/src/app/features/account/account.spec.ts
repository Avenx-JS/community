import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideApi } from '../../core/api/provide-api';
import { AccountNotices } from '../../core/errors/account-notices';
import { ConfirmEmail } from './confirm-email';
import { Restricted } from './restricted';

describe('account pages', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideApi(), provideHttpClientTesting(), provideRouter([])],
    });
  });

  async function open(component: typeof Restricted | typeof ConfirmEmail) {
    const fixture = TestBed.createComponent<Restricted | ConfirmEmail>(component);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    const http = TestBed.inject(HttpTestingController);
    return {
      page,
      http,
      text: () => page.textContent.replace(/\s+/g, ' '),
      type: (text: string) => {
        const field = page.querySelector<HTMLInputElement>('input, textarea')!;
        field.value = text;
        field.dispatchEvent(new Event('input'));
      },
      submit: async () => {
        page.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
        await fixture.whenStable();
      },
      settle: async () => {
        // The answer passes through several promises before the state changes.
        await new Promise((resolve) => setTimeout(resolve));
        await fixture.whenStable();
      },
      fixture,
    };
  }

  describe('restricted', () => {
    const restrict = (id: string | null) =>
      TestBed.inject(AccountNotices).setRestriction({
        type: 'suspension',
        expiresAt: '2027-01-01T12:00:00.000Z',
        id,
      });

    it('names the end of a suspension and sends the appeal', async () => {
      restrict('r-1');
      const { text, type, submit, http, settle, page } = await open(Restricted);
      expect(text()).toContain('suspended your account until Jan 1, 2027');

      type('  I did not write that post.  ');
      await submit();
      const call = http.expectOne('/api/appeals');
      expect(call.request.body).toEqual({
        target_type: 'restriction',
        target_id: 'r-1',
        reason: 'I did not write that post.',
      });
      call.flush({});
      await settle();
      expect(page.querySelector('[role=status]')?.textContent).toContain('Your appeal was sent');
      expect(page.querySelector('form')).toBeNull();
    });

    it('checks the length before sending', async () => {
      restrict('r-1');
      const { type, submit, http, page } = await open(Restricted);
      type('  short    ');
      await submit();
      http.expectNone('/api/appeals');
      expect(page.querySelector('#reason-error')?.textContent).toContain('Write between 10');
      expect(page.querySelector('textarea')?.getAttribute('aria-invalid')).toBe('true');
    });

    it('explains a decision that cannot be appealed, and a 429 with its time', async () => {
      restrict('r-1');
      const { type, submit, http, settle, page } = await open(Restricted);
      type('I did not write that post.');
      await submit();
      http.expectOne('/api/appeals').flush({}, { status: 409, statusText: 'Conflict' });
      await settle();
      expect(page.querySelector('[role=alert]')?.textContent).toContain('already appealed');

      await submit();
      http
        .expectOne('/api/appeals')
        .flush(
          {},
          { status: 429, statusText: 'Too Many Requests', headers: { 'Retry-After': '7200' } },
        );
      await settle();
      expect(page.querySelector('[role=alert]')?.textContent).toContain('Try again in 2 hours.');
    });

    it('says how to get to the appeal without the ID of the restriction', async () => {
      restrict(null);
      const { page, text } = await open(Restricted);
      expect(page.querySelector('form')).toBeNull();
      expect(text()).toContain('Sign in again to write your appeal here.');
    });
  });

  describe('confirm email', () => {
    it('confirms with the code and removes the notice', async () => {
      const notices = TestBed.inject(AccountNotices);
      notices.report({ kind: 'email-unverified' });
      const { type, submit, http, settle, page } = await open(ConfirmEmail);
      type(' the-code ');
      await submit();
      const call = http.expectOne('/api/auth/email/verify');
      expect(call.request.body).toEqual({ token: 'the-code' });
      call.flush({ status: 'verified', email: 'a@example.com' });
      await settle();
      expect(page.querySelector('[role=status]')?.textContent).toContain('is confirmed');
      expect(notices.emailUnverified()).toBe(false);
    });

    it('explains a wrong code', async () => {
      const { type, submit, http, settle, page } = await open(ConfirmEmail);
      type('wrong');
      await submit();
      http
        .expectOne('/api/auth/email/verify')
        .flush({ message: 'Invalid or expired code' }, { status: 400, statusText: 'Bad Request' });
      await settle();
      expect(page.querySelector('[role=alert]')?.textContent).toContain('This code is not valid');
    });

    it('sends a new code, and notices an address confirmed elsewhere', async () => {
      const { http, settle, page, text } = await open(ConfirmEmail);
      const newCode = () => page.querySelector<HTMLButtonElement>('button[type=button]')!.click();
      newCode();
      http.expectOne('/api/auth/email/verify-request').flush({ message: '' });
      await settle();
      expect(text()).toContain('A new code is on its way');

      newCode();
      http
        .expectOne('/api/auth/email/verify-request')
        .flush({}, { status: 409, statusText: 'Conflict' });
      await settle();
      expect(text()).toContain('already confirmed');
      expect(page.querySelector('form')).toBeNull();
    });
  });
});
