import { afterNextRender, Directive, inject, Injector, signal, viewChildren } from '@angular/core';
import { describeError } from '../../core/errors/describe-error';
import { TextField } from '../../shared/forms/text-field';
import { ErrorDescription } from '../../shared/states/error-state';

type FieldErrors = Readonly<Record<string, string>>;

/** What the forms of this feature have in common. Errors are keyed by `fieldId`. */
@Directive()
export abstract class AuthForm {
  private readonly injector = inject(Injector);
  private readonly fields = viewChildren(TextField);

  protected readonly busy = signal(false);
  protected readonly error = signal<ErrorDescription | null>(null);
  private readonly fieldErrors = signal<FieldErrors>({});

  protected errorOf(fieldId: string): string | null {
    return this.fieldErrors()[fieldId] ?? null;
  }

  /** Sends only valid input, and only once at a time. `explain` may name a failure better. */
  protected async submit(
    errors: FieldErrors,
    send: () => Promise<void>,
    explain: (error: unknown) => string | null = () => null,
  ): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.error.set(null);
    this.fieldErrors.set(errors);
    if (Object.keys(errors).length > 0) {
      // Once the error is in the page, so that screen readers read it.
      afterNextRender(
        () =>
          this.fields()
            .find(({ fieldId }) => errors[fieldId()])
            ?.focus(),
        { injector: this.injector },
      );
      return;
    }

    this.busy.set(true);
    try {
      await send();
    } catch (error) {
      const message = explain(error);
      this.error.set(message === null ? describeError(error) : { message, canRetry: false });
    } finally {
      this.busy.set(false);
    }
  }
}

/** Drops the entries without a message. */
export function fieldErrors(errors: Record<string, string | false>): FieldErrors {
  return Object.fromEntries(
    Object.entries(errors).filter((entry): entry is [string, string] => entry[1] !== false),
  );
}

// The rules of the API (auth/dto).
export const PASSWORD_HINT = 'Between 12 and 128 characters.';

export function passwordError(password: string): string | false {
  return (password.length < 12 || password.length > 128) && 'Use between 12 and 128 characters.';
}

export function emailError(email: string): string | false {
  return !/^\S+@\S+\.\S+$/.test(email) && 'Enter an email address, such as name@example.com.';
}
