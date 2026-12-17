import {
  afterNextRender,
  Component,
  ElementRef,
  inject,
  Injector,
  input,
  viewChild,
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';

/**
 * A labelled text input with its hint and error; with `rows`, a text area.
 * `fieldId` is also the name, by which password managers recognise the field
 * together with `autocomplete`.
 */
@Component({
  selector: 'app-text-field',
  imports: [ReactiveFormsModule],
  template: `
    <label [for]="fieldId()">{{ label() }}</label>
    @if (rows(); as rows) {
      <textarea
        #field
        [id]="fieldId()"
        [attr.name]="fieldId()"
        [rows]="rows"
        [autocomplete]="autocomplete()"
        [attr.aria-describedby]="fieldId() + '-hint ' + fieldId() + '-error'"
        [attr.aria-invalid]="error() !== null"
        [formControl]="control()"
      ></textarea>
    } @else {
      <input
        #field
        autocapitalize="none"
        spellcheck="false"
        [id]="fieldId()"
        [attr.name]="fieldId()"
        [type]="type()"
        [autocomplete]="autocomplete()"
        [attr.aria-describedby]="fieldId() + '-hint ' + fieldId() + '-error'"
        [attr.aria-invalid]="error() !== null"
        [formControl]="control()"
      />
    }
    <p class="hint" [id]="fieldId() + '-hint'">{{ hint() }}</p>
    <p class="error" [id]="fieldId() + '-error'">{{ error() }}</p>
  `,
  styles: `
    :host {
      display: block;
    }
    label {
      display: block;
      margin-block-end: var(--space-1);
      font-weight: var(--weight-medium);
    }
    input,
    textarea {
      display: block;
      inline-size: 100%;
      min-block-size: var(--control-size);
      padding: var(--space-2) var(--space-3);
      border: 1px solid var(--color-control);
      border-radius: var(--radius-sm);
      background: var(--color-surface);
    }
    textarea {
      resize: vertical;
    }
    [aria-invalid='true'] {
      border-color: var(--color-danger);
      box-shadow: inset 0 0 0 1px var(--color-danger);
    }
    p:not(:empty) {
      margin-block-start: var(--space-1);
      font-size: var(--text-sm);
    }
    .hint {
      color: var(--color-muted);
    }
    .error {
      color: var(--color-danger);
      font-weight: var(--weight-medium);
    }
  `,
})
export class TextField {
  private readonly injector = inject(Injector);

  readonly fieldId = input.required<string>();
  readonly label = input.required<string>();
  readonly control = input.required<FormControl<string>>();
  readonly autocomplete = input.required<AutoFill>();
  readonly type = input<'text' | 'email' | 'password'>('text');
  readonly rows = input<number>();
  readonly hint = input('');
  readonly error = input<string | null>(null);

  private readonly field =
    viewChild.required<ElementRef<HTMLInputElement | HTMLTextAreaElement>>('field');

  /**
   * For the first invalid field after submitting. Waits until its error is in
   * the page, so that screen readers read it.
   */
  focus(): void {
    afterNextRender(() => this.field().nativeElement.focus(), { injector: this.injector });
  }
}
