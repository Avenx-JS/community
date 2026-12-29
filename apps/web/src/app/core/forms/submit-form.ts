import { Directive, signal, viewChildren } from '@angular/core';
import { TextField } from '../../shared/forms/text-field';
import { ErrorDescription } from '../../shared/states/error-state';
import { describeError } from '../errors/describe-error';

type FieldErrors = Readonly<Record<string, string>>;

/** What pages with a form have in common. Errors are keyed by `fieldId`. */
@Directive()
export abstract class SubmitForm {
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
      this.fields()
        .find(({ fieldId }) => errors[fieldId()])
        ?.focus();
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
