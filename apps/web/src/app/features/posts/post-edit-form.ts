import {
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  OnInit,
  output,
  resource,
  signal,
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatError, MatFormField, MatHint, MatLabel } from '@angular/material/form-field';
import { MatOption, MatSelect } from '@angular/material/select';
import { Api } from '../../core/api/generated/api';
import { communitiesListModerators } from '../../core/api/generated/fn/communities/communities-list-moderators';
import { communitySettingsListFlairs } from '../../core/api/generated/fn/communities/community-settings-list-flairs';
import { postFlairClear } from '../../core/api/generated/fn/posts/post-flair-clear';
import { postFlairSet } from '../../core/api/generated/fn/posts/post-flair-set';
import { postViewsClearNsfw } from '../../core/api/generated/fn/posts/post-views-clear-nsfw';
import { postViewsClearSpoiler } from '../../core/api/generated/fn/posts/post-views-clear-spoiler';
import { postViewsSetNsfw } from '../../core/api/generated/fn/posts/post-views-set-nsfw';
import { postViewsSetSpoiler } from '../../core/api/generated/fn/posts/post-views-set-spoiler';
import { postsFindOne } from '../../core/api/generated/fn/posts/posts-find-one';
import { postsUpdate } from '../../core/api/generated/fn/posts/posts-update';
import { FlairResponse, PostResponse, UpdatePostDto } from '../../core/api/generated/models';
import { Session } from '../../core/auth/session';
import { Toasts } from '../../core/toasts/toasts';
import { TextField } from '../../shared/forms/text-field';
import { ErrorDescription, ErrorState } from '../../shared/states/error-state';
import {
  assignableFlairs,
  mapLabelError,
  mapPostApiErrors,
  POST_CONTENT_MAX,
  POST_TITLE_MAX,
  PostFieldErrors,
  PostLabelKind,
  validatePostContent,
  validatePostTitle,
} from './post-validation';

interface LabelUpdateResult {
  readonly label: PostLabelKind;
  readonly error: string;
}

/** Inline editor for a member's own post (title, content/URL/caption, marks, and flair). */
@Component({
  selector: 'app-post-edit-form',
  imports: [
    ErrorState,
    MatButton,
    MatCheckbox,
    MatError,
    MatFormField,
    MatHint,
    MatLabel,
    MatOption,
    MatSelect,
    ReactiveFormsModule,
    TextField,
  ],
  template: `
    <form class="stack" novalidate (submit)="$event.preventDefault(); save()">
      <p class="hint">Post type, community, and uploaded media cannot be changed.</p>

      <app-text-field
        fieldId="edit-post-title"
        label="Title"
        autocomplete="off"
        [hint]="titleHint()"
        [control]="title"
        [error]="fieldErrors().title ?? null"
      />

      <app-text-field
        fieldId="edit-post-content"
        [label]="contentLabel()"
        autocomplete="off"
        [hint]="contentHint()"
        [rows]="isUrlPost() ? undefined : 6"
        [control]="content"
        [error]="fieldErrors().content ?? null"
      />

      @if (flairsResource.hasValue() && (flairOptions().length > 0 || flairLockedByMod())) {
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Flair</mat-label>
          <mat-select
            [formControl]="flairId"
            [disabled]="flairLockedByMod()"
            [errorStateMatcher]="flairMatcher"
            aria-label="Post flair"
          >
            <mat-option value="">No flair</mat-option>
            @for (flair of flairOptions(); track flair.id) {
              <mat-option [value]="flair.id">{{ flair.text }}</mat-option>
            }
          </mat-select>
          @if (flairLockedByMod()) {
            <mat-hint>A moderator assigned this flair, so only a moderator can change it.</mat-hint>
          }
          @if (fieldErrors().flair; as flairError) {
            <mat-error>{{ flairError }}</mat-error>
          }
        </mat-form-field>
      } @else if (flairsResource.error()) {
        <p class="hint">Post flairs could not be loaded right now. You can still edit the post.</p>
      }

      <div class="flags">
        <div class="flag-row">
          <mat-checkbox [formControl]="nsfw">Mark as NSFW</mat-checkbox>
          @if (post().community_nsfw) {
            <span class="hint">This community is NSFW, so all its posts are treated as NSFW.</span>
          }
          @if (labelErrors().nsfw; as error) {
            <p class="field-error" role="alert">{{ error }}</p>
          }
        </div>
        <div class="flag-row">
          <mat-checkbox [formControl]="spoiler">Mark as spoiler</mat-checkbox>
          @if (labelErrors().spoiler; as error) {
            <p class="field-error" role="alert">{{ error }}</p>
          }
        </div>
      </div>

      @if (labelErrors().flair; as flairError) {
        <p class="field-error" role="alert">{{ flairError }}</p>
      }

      @if (formError(); as error) {
        <app-error-state [error]="error" [retryable]="false" />
      }

      <div class="actions">
        <button matButton="filled" type="submit" [disabled]="busy()">
          {{ busy() ? 'Saving…' : 'Save changes' }}
        </button>
        <button matButton type="button" [disabled]="busy()" (click)="cancelled.emit()">
          Cancel
        </button>
      </div>
    </form>
  `,
  styles: `
    :host {
      display: block;
    }
    mat-form-field {
      inline-size: 100%;
    }
    .hint {
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.875rem;
    }
    .flags {
      display: grid;
      gap: var(--space-2);
    }
    .flag-row {
      display: grid;
      gap: var(--space-1);
    }
    .field-error {
      color: var(--mat-sys-error);
      font-size: 0.875rem;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
  `,
})
export class PostEditForm implements OnInit {
  private readonly api = inject(Api);
  private readonly session = inject(Session);
  private readonly toasts = inject(Toasts);

  protected readonly flairMatcher: ErrorStateMatcher = {
    isErrorState: () => Boolean(this.fieldErrors().flair),
  };

  readonly post = input.required<PostResponse>();
  readonly saved = output<PostResponse>();
  readonly cancelled = output();

  protected readonly busy = signal(false);
  protected readonly formError = signal<ErrorDescription | null>(null);
  protected readonly fieldErrors = signal<PostFieldErrors>({});
  protected readonly labelErrors = signal<Partial<Record<PostLabelKind, string>>>({});

  // Server state snapshot updated incrementally when partial updates succeed.
  private readonly serverState = linkedSignal({
    source: this.post,
    computation: (post) => ({
      title: post.title,
      content: post.content,
      nsfw: post.nsfw,
      spoiler: post.spoiler,
      flairId: post.flair?.id ?? '',
      editedAt: post.edited_at,
    }),
  });

  protected readonly title = new FormControl('', { nonNullable: true });
  protected readonly content = new FormControl('', { nonNullable: true });
  protected readonly nsfw = new FormControl(false, { nonNullable: true });
  protected readonly spoiler = new FormControl(false, { nonNullable: true });
  protected readonly flairId = new FormControl('', { nonNullable: true });

  private readonly initializedFor = signal<string | null>(null);

  protected readonly isUrlPost = computed(() => {
    const post = this.post();
    return post.type === 'link' || (post.type === 'media' && !post.media);
  });

  protected readonly contentLabel = computed(() => {
    if (this.isUrlPost()) {
      return 'URL';
    }
    return this.post().type === 'media' ? 'Caption (optional)' : 'Text';
  });

  protected readonly contentHint = computed(() => {
    if (this.isUrlPost()) {
      return 'Must be an HTTP or HTTPS URL.';
    }
    if (this.post().type === 'media') {
      return this.serverState().content !== null
        ? `At most ${POST_CONTENT_MAX.toLocaleString('en')} characters. Once added, a caption cannot be cleared to empty.`
        : `Optional. At most ${POST_CONTENT_MAX.toLocaleString('en')} characters.`;
    }
    return `At most ${POST_CONTENT_MAX.toLocaleString('en')} characters.`;
  });

  protected readonly titleHint = computed(() => `1 to ${POST_TITLE_MAX} characters.`);

  protected readonly flairsResource = resource({
    params: () => ({ name: this.post().community_name }),
    loader: ({ params }) =>
      this.api.invoke(communitySettingsListFlairs, { name: params.name, kind: 'post' }),
  });

  private readonly moderatorsResource = resource({
    params: () => ({
      name: this.post().community_name,
      user: this.session.user()?.id ?? null,
    }),
    loader: async ({ params }) => {
      try {
        return await this.api.invoke(communitiesListModerators, {
          name: params.name,
          limit: 100,
        });
      } catch {
        return null;
      }
    },
  });

  private readonly isModerator = computed(() => {
    const username = this.session.user()?.username;
    const list = this.moderatorsResource.hasValue() ? this.moderatorsResource.value() : null;
    if (!username || !list) {
      return false;
    }
    return (
      list.creator?.username === username ||
      list.items.some((moderator) => moderator.username === username)
    );
  });

  protected readonly flairLockedByMod = computed(() => {
    const currentId = this.serverState().flairId;
    if (!currentId || this.isModerator() || !this.flairsResource.hasValue()) {
      return false;
    }
    const matched = this.flairsResource.value().items.find((flair) => flair.id === currentId);
    return matched?.mod_only ?? false;
  });

  protected readonly flairOptions = computed((): FlairResponse[] => {
    const all = this.flairsResource.hasValue() ? this.flairsResource.value().items : [];
    const available = assignableFlairs(all, this.isModerator());
    const currentFlair = this.post().flair;
    if (currentFlair && !available.some((flair) => flair.id === currentFlair.id)) {
      const matched = all.find((flair) => flair.id === currentFlair.id);
      return [
        {
          id: currentFlair.id,
          text: currentFlair.text,
          background_color: currentFlair.background_color,
          kind: 'post',
          mod_only: matched?.mod_only ?? false,
        },
        ...available,
      ];
    }
    return available;
  });

  ngOnInit(): void {
    this.syncControls(this.post());
  }

  private syncControls(post: PostResponse): void {
    if (this.initializedFor() === post.id) {
      return;
    }
    this.initializedFor.set(post.id);
    this.title.setValue(post.title);
    this.content.setValue(post.content ?? '');
    this.nsfw.setValue(post.nsfw);
    this.spoiler.setValue(post.spoiler);
    this.flairId.setValue(post.flair?.id ?? '');
  }

  protected async save(): Promise<void> {
    if (this.busy()) {
      return;
    }
    const post = this.post();
    const current = this.serverState();
    const nextTitle = this.title.value.trim();
    const nextContent = this.content.value.trim();
    const nextNsfw = this.nsfw.value;
    const nextSpoiler = this.spoiler.value;
    const nextFlairId = this.flairLockedByMod() ? current.flairId : this.flairId.value;

    const clientErrors: PostFieldErrors = {};
    const titleError = validatePostTitle(nextTitle);
    if (titleError) {
      clientErrors.title = titleError;
    }

    const hasMedia = post.type === 'media' && post.media !== null;
    const captionCleared = hasMedia && current.content !== null && !nextContent;
    if (captionCleared) {
      clientErrors.content = 'A caption cannot be cleared once added. Keep at least 1 character.';
    } else {
      const contentRequired = !hasMedia;
      const contentError = validatePostContent(post.type, nextContent, {
        hasMedia,
        required: contentRequired,
      });
      if (contentError) {
        clientErrors.content = contentError;
      }
    }

    this.formError.set(null);
    this.labelErrors.set({});
    this.fieldErrors.set(clientErrors);
    if (Object.keys(clientErrors).length > 0) {
      return;
    }

    const body: UpdatePostDto = {};
    if (nextTitle !== current.title) {
      body.title = nextTitle;
    }
    const currentContent = current.content ?? '';
    if (nextContent !== currentContent && nextContent.length > 0) {
      body.content = nextContent;
    }

    const nsfwChanged = nextNsfw !== current.nsfw;
    const spoilerChanged = nextSpoiler !== current.spoiler;
    const flairChanged = nextFlairId !== current.flairId;

    if (
      body.title === undefined &&
      body.content === undefined &&
      !nsfwChanged &&
      !spoilerChanged &&
      !flairChanged
    ) {
      this.cancelled.emit();
      return;
    }

    this.busy.set(true);
    try {
      let updated: PostResponse = post;
      if (body.title !== undefined || body.content !== undefined) {
        try {
          updated = await this.api.invoke(postsUpdate, { id: post.id, body });
          this.serverState.update((state) => ({
            ...state,
            title: updated.title,
            content: updated.content,
            editedAt: updated.edited_at,
          }));
        } catch (error) {
          const mapped = mapPostApiErrors(error, { mode: 'edit', type: post.type });
          this.fieldErrors.set(mapped.fieldErrors);
          this.formError.set(mapped.formError);
          return;
        }
      }

      const labelTasks: {
        label: PostLabelKind;
        action: 'set' | 'clear';
        promise: Promise<unknown>;
        onSuccess: () => void;
      }[] = [];

      if (nsfwChanged) {
        const action = nextNsfw ? 'set' : 'clear';
        labelTasks.push({
          label: 'nsfw',
          action,
          promise: this.api.invoke(nextNsfw ? postViewsSetNsfw : postViewsClearNsfw, {
            id: post.id,
          }),
          onSuccess: () => {
            this.serverState.update((state) => ({ ...state, nsfw: nextNsfw }));
          },
        });
      }
      if (spoilerChanged) {
        const action = nextSpoiler ? 'set' : 'clear';
        labelTasks.push({
          label: 'spoiler',
          action,
          promise: this.api.invoke(nextSpoiler ? postViewsSetSpoiler : postViewsClearSpoiler, {
            id: post.id,
          }),
          onSuccess: () => {
            this.serverState.update((state) => ({ ...state, spoiler: nextSpoiler }));
          },
        });
      }
      if (flairChanged) {
        const action = nextFlairId ? 'set' : 'clear';
        labelTasks.push({
          label: 'flair',
          action,
          promise: nextFlairId
            ? this.api.invoke(postFlairSet, { id: post.id, body: { flair_id: nextFlairId } })
            : this.api.invoke(postFlairClear, { id: post.id }),
          onSuccess: () => {
            this.serverState.update((state) => ({
              ...state,
              flairId: nextFlairId,
            }));
          },
        });
      }

      const failures: LabelUpdateResult[] = [];
      if (labelTasks.length > 0) {
        const results = await Promise.allSettled(labelTasks.map((task) => task.promise));
        results.forEach((result, index) => {
          const task = labelTasks[index];
          if (result.status === 'fulfilled') {
            task.onSuccess();
          } else {
            failures.push({
              label: task.label,
              error: mapLabelError(result.reason, task.label, task.action),
            });
          }
        });
      }

      if (failures.length > 0) {
        const nextLabelErrors: Partial<Record<PostLabelKind, string>> = {};
        for (const failure of failures) {
          nextLabelErrors[failure.label] = failure.error;
        }
        this.labelErrors.set(nextLabelErrors);
        this.formError.set({
          message: 'Some labels or flair changes could not be saved.',
          canRetry: false,
        });
        return;
      }

      let finalPost = updated;
      try {
        finalPost = await this.api.invoke(postsFindOne, { id: post.id });
      } catch {
        const state = this.serverState();
        const chosenFlair = state.flairId
          ? (this.flairOptions().find((option) => option.id === state.flairId) ?? null)
          : null;
        finalPost = {
          ...updated,
          nsfw: state.nsfw,
          spoiler: state.spoiler,
          flair: chosenFlair
            ? {
                id: chosenFlair.id,
                text: chosenFlair.text,
                background_color: chosenFlair.background_color,
              }
            : null,
        };
      }
      this.toasts.show('Post updated.');
      this.saved.emit(finalPost);
    } finally {
      this.busy.set(false);
    }
  }
}
