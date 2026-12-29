import { Component, inject } from '@angular/core';
import { FormControl } from '@angular/forms';
import { Router } from '@angular/router';
import { Api } from '../../core/api/generated/api';
import { communitiesCreate } from '../../core/api/generated/fn/communities/communities-create';
import { communitiesNameAvailable } from '../../core/api/generated/fn/communities/communities-name-available';
import { Account } from '../../core/auth/account';
import { failureOf } from '../../core/errors/api-error';
import { nameAvailability } from '../../core/forms/name-availability';
import { fieldErrors, SubmitForm } from '../../core/forms/submit-form';
import { Toasts } from '../../core/toasts/toasts';
import { TextField } from '../../shared/forms/text-field';
import { ErrorState } from '../../shared/states/error-state';
import { Button } from '../../shared/ui/button';

// The rules of the API (communities/dto).
const NAME = /^[A-Za-z0-9_-]{1,50}$/;
const MAX_DESCRIPTION = 16_383;

@Component({
  selector: 'app-create-community',
  imports: [Button, ErrorState, TextField],
  template: `
    <h1>Create a community</h1>
    <p>Everyone can read and join it. You are its creator and moderate it.</p>
    <form class="stack" method="post" novalidate (submit)="$event.preventDefault(); create()">
      <app-text-field
        fieldId="community-name"
        label="Name"
        autocomplete="off"
        hint="1 to 50 letters, digits, underscores or hyphens. It is part of the address and cannot be changed later."
        [control]="name"
        [error]="errorOf('community-name')"
      />
      <p role="status">{{ availability() }}</p>
      <app-text-field
        fieldId="community-description"
        label="Description (optional)"
        autocomplete="off"
        hint="What the community is about. It helps others to find it."
        [rows]="5"
        [control]="description"
        [error]="errorOf('community-description')"
      />
      @if (error(); as description) {
        <app-error-state [error]="description" [retryable]="false" />
      }
      <button appButton type="submit" variant="primary">
        {{ busy() ? 'Creating community…' : 'Create community' }}
      </button>
    </form>
  `,
  host: { class: 'narrow-page stack' },
})
export class CreateCommunity extends SubmitForm {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly account = inject(Account);
  private readonly toasts = inject(Toasts);

  protected readonly name = new FormControl('', { nonNullable: true });
  protected readonly description = new FormControl('', { nonNullable: true });
  protected readonly availability = nameAvailability(this.name, NAME, (name) =>
    this.api.invoke(communitiesNameAvailable, { name }),
  );

  protected create(): Promise<void> {
    const name = this.name.value.trim();
    const description = this.description.value.trim();
    return this.submit(
      fieldErrors({
        'community-name':
          !NAME.test(name) && 'Use 1 to 50 letters, digits, underscores or hyphens.',
        'community-description':
          description.length > MAX_DESCRIPTION &&
          `Use at most ${MAX_DESCRIPTION.toLocaleString('en')} characters.`,
      }),
      async () => {
        const body = { name, ...(description ? { description } : {}) };
        const community = await this.api.invoke(communitiesCreate, { body });
        this.account.createdCommunity();
        this.toasts.show(`${community.name} created.`);
        await this.router.navigate(['/communities', community.name], { replaceUrl: true });
      },
      (error) => {
        switch (failureOf(error).kind) {
          case 'conflict':
            return `${name} is already taken. Choose another name.`;
          case 'validation':
            return `${name} cannot be used. Choose another name.`;
          default:
            return null;
        }
      },
    );
  }
}
