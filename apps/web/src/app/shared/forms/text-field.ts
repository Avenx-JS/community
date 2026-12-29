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
import { ErrorStateMatcher } from '@angular/material/core';
import { MatError, MatFormField, MatHint, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';

/**
 * A labelled text input with its hint, or its error in the place of the hint;
 * with `rows`, a text area. `fieldId` is also the name, by which password
 * managers recognise the field together with `autocomplete`.
 */
@Component({
  selector: 'app-text-field',
  imports: [MatError, MatFormField, MatHint, MatInput, MatLabel, ReactiveFormsModule],
  template: `
    <mat-form-field appearance="outline" subscriptSizing="dynamic">
      <mat-label>{{ label() }}</mat-label>
      @if (rows(); as rows) {
        <textarea
          #field
          matInput
          [id]="fieldId()"
          [name]="fieldId()"
          [rows]="rows"
          [autocomplete]="autocomplete()"
          [errorStateMatcher]="matcher"
          [formControl]="control()"
        ></textarea>
      } @else {
        <input
          #field
          matInput
          autocapitalize="none"
          spellcheck="false"
          [id]="fieldId()"
          [name]="fieldId()"
          [type]="type()"
          [autocomplete]="autocomplete()"
          [errorStateMatcher]="matcher"
          [formControl]="control()"
        />
      }
      @if (hint()) {
        <mat-hint [id]="fieldId() + '-hint'">{{ hint() }}</mat-hint>
      }
      @if (error(); as error) {
        <mat-error [id]="fieldId() + '-error'">{{ error }}</mat-error>
      }
    </mat-form-field>
  `,
  styles: `
    :host {
      display: block;
    }
    mat-form-field {
      inline-size: 100%;
    }
    textarea {
      resize: vertical;
    }
    mat-hint {
      color: var(--mat-sys-on-surface-variant);
    }
    mat-hint,
    mat-error {
      padding-block: var(--space-1);
      font-size: 0.875rem;
      line-height: 1.4;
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

  /** The page decides what is wrong, not the validators of the control. */
  protected readonly matcher: ErrorStateMatcher = { isErrorState: () => this.error() !== null };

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
