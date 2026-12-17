import { Component, ElementRef, input, viewChild } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';

/**
 * A labelled text input with its hint and error. `fieldId` is also the name,
 * by which password managers recognise the field together with `autocomplete`.
 */
@Component({
  selector: 'app-text-field',
  imports: [ReactiveFormsModule],
  template: `
    <label [for]="fieldId()">{{ label() }}</label>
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
    <p [id]="fieldId() + '-hint'">{{ hint() }}</p>
    <p [id]="fieldId() + '-error'">{{ error() }}</p>
  `,
})
export class TextField {
  readonly fieldId = input.required<string>();
  readonly label = input.required<string>();
  readonly control = input.required<FormControl<string>>();
  readonly autocomplete = input.required<AutoFill>();
  readonly type = input<'text' | 'email' | 'password'>('text');
  readonly hint = input('');
  readonly error = input<string | null>(null);

  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  /** For the first invalid field after submitting: screen readers then read its error. */
  focus(): void {
    this.field().nativeElement.focus();
  }
}
