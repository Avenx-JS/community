import {
  Component,
  computed,
  effect,
  inject,
  input,
  resource,
  signal,
  untracked,
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { MatButtonToggle, MatButtonToggleGroup } from '@angular/material/button-toggle';
import { MatCard } from '@angular/material/card';
import { MatCheckbox } from '@angular/material/checkbox';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatError, MatFormField, MatHint, MatLabel } from '@angular/material/form-field';
import { MatOption, MatSelect } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import { Api } from '../../core/api/generated/api';
import { communitiesFindAll } from '../../core/api/generated/fn/communities/communities-find-all';
import { communitiesFindOne } from '../../core/api/generated/fn/communities/communities-find-one';
import { communitiesFindSubscription } from '../../core/api/generated/fn/communities/communities-find-subscription';
import { communitiesListModerators } from '../../core/api/generated/fn/communities/communities-list-moderators';
import { communitySettingsListFlairs } from '../../core/api/generated/fn/communities/community-settings-list-flairs';
import { mediaRemove } from '../../core/api/generated/fn/media/media-remove';
import { mediaUpload } from '../../core/api/generated/fn/media/media-upload';
import { postFlairSet } from '../../core/api/generated/fn/posts/post-flair-set';
import { postViewsSetNsfw } from '../../core/api/generated/fn/posts/post-views-set-nsfw';
import { postViewsSetSpoiler } from '../../core/api/generated/fn/posts/post-views-set-spoiler';
import { postsCreate } from '../../core/api/generated/fn/posts/posts-create';
import { subscriptionsFindAll } from '../../core/api/generated/fn/subscriptions/subscriptions-find-all';
import {
  CreatePostDto,
  FlairResponse,
  MediaResponse,
  PostResponse,
} from '../../core/api/generated/models';
import { MediaUrls } from '../../core/api/media-urls';
import { Session } from '../../core/auth/session';
import { failureOf } from '../../core/errors/api-error';
import { RulesConsent } from '../../core/rules/rules-consent';
import { Toasts } from '../../core/toasts/toasts';
import { Byline } from '../../shared/content/byline';
import { MentionText } from '../../shared/content/mention-text';
import { PostLabels } from '../../shared/content/post-labels';
import { TextField } from '../../shared/forms/text-field';
import { ErrorDescription, ErrorState } from '../../shared/states/error-state';
import { Avatar } from '../../shared/ui/avatar';
import { Icon } from '../../shared/ui/icon';
import {
  assignableFlairs,
  isSafeHttpUrl,
  mapLabelError,
  mapMediaUploadError,
  mapPostApiErrors,
  POST_CONTENT_MAX,
  POST_MEDIA_ACCEPT,
  POST_TITLE_MAX,
  POST_TYPE_LABELS,
  PostFieldErrors,
  PostLabelKind,
  PostType,
  validateMediaFile,
  validatePostContent,
  validatePostTitle,
} from './post-validation';

interface FailedLabel {
  readonly label: PostLabelKind;
  readonly flairId?: string;
  readonly error: string;
}

const POST_TYPES: readonly PostType[] = ['text', 'link', 'media'];

/** Browser-rendered form for creating a text, link, or media post with preview, marks, and flair. */
@Component({
  selector: 'app-create-post',
  imports: [
    Avatar,
    Byline,
    ErrorState,
    Icon,
    MatButton,
    MatButtonToggle,
    MatButtonToggleGroup,
    MatCard,
    MatCheckbox,
    MatError,
    MatFormField,
    MatHint,
    MatLabel,
    MatOption,
    MatSelect,
    MentionText,
    PostLabels,
    ReactiveFormsModule,
    RouterLink,
    TextField,
  ],
  template: `
    <h1>Create a post</h1>

    @if (publishedPost(); as created) {
      <mat-card class="stack" appearance="outlined">
        <p class="notice">
          Your post has been published, but some labels or flair could not be applied yet.
        </p>
        <ul class="failures" aria-label="Failed labels">
          @for (failure of failedLabels(); track failure.label) {
            <li>
              <strong>{{ labelDisplay(failure.label) }}:</strong> {{ failure.error }}
            </li>
          }
        </ul>
        <div class="actions">
          <button matButton="filled" type="button" [disabled]="busy()" (click)="retryLabels()">
            {{ busy() ? 'Retrying…' : 'Retry missing labels' }}
          </button>
          <a matButton="outlined" [routerLink]="['/posts', created.id]">View post</a>
        </div>
      </mat-card>
    } @else {
      <div class="mode-row">
        <mat-button-toggle-group
          aria-label="Editor view"
          [value]="viewMode()"
          (change)="viewMode.set($event.value)"
        >
          <mat-button-toggle value="write">Write</mat-button-toggle>
          <mat-button-toggle value="preview">Preview</mat-button-toggle>
        </mat-button-toggle-group>
      </div>

      @if (viewMode() === 'preview') {
        <mat-card class="preview stack" appearance="outlined" aria-label="Post preview">
          <div class="where">
            <app-avatar shape="square" [name]="selectedCommunityName() || '?'" />
            <p>
              <span class="community">{{ selectedCommunityName() || 'Select a community' }}</span>
              <app-byline
                [author]="session.user()?.username ?? null"
                [createdAt]="previewCreatedAt"
              />
            </p>
          </div>
          <h2>{{ title.value.trim() || 'Untitled post' }}</h2>
          <app-post-labels [post]="previewLabels()" />
          @if (postType() === 'media' && uploadedMedia(); as media) {
            @if (media.kind === 'image') {
              <img
                class="media-preview"
                alt="Uploaded post image preview"
                [src]="mediaUrls.of(media)"
                [attr.width]="media.width"
                [attr.height]="media.height"
              />
            } @else {
              <video class="media-preview" controls preload="metadata" [src]="mediaUrls.of(media)">
                Your browser cannot play this video.
              </video>
            }
          }
          @if (content.value.trim(); as text) {
            @if (postType() === 'link') {
              @if (safePreviewLink(); as url) {
                <p>
                  <a rel="nofollow ugc noopener noreferrer" [href]="url">{{ text }}</a>
                </p>
              } @else {
                <p class="text">{{ text }}</p>
              }
            } @else {
              <p class="text"><app-mention-text [text]="text" /></p>
            }
          } @else if (postType() !== 'media') {
            <p class="hint">Nothing to preview yet.</p>
          }
          <div class="actions">
            <button matButton="outlined" type="button" (click)="viewMode.set('write')">
              Back to editor
            </button>
          </div>
        </mat-card>
      } @else {
        <mat-card class="composer" appearance="outlined">
          <form
            class="stack"
            method="post"
            novalidate
            (submit)="$event.preventDefault(); publish()"
          >
            <mat-form-field appearance="outline" subscriptSizing="dynamic">
              <mat-label>Community</mat-label>
              <mat-select
                id="post-community"
                aria-label="Community"
                [formControl]="communityName"
                [errorStateMatcher]="communityMatcher"
                (selectionChange)="onCommunityChange()"
              >
                @for (option of communityOptions(); track option) {
                  <mat-option [value]="option">{{ option }}</mat-option>
                }
              </mat-select>
              @if (fieldErrors().community; as communityError) {
                <mat-error>{{ communityError }}</mat-error>
              } @else if (communityDetail.hasValue()) {
                <mat-hint>{{ allowedTypesHint() }}</mat-hint>
              }
            </mat-form-field>

            @if (membershipBlocked()) {
              <p class="notice">
                Only members can post in {{ selectedCommunityName() }}.
                <a [routerLink]="['/communities', selectedCommunityName()]">Visit the community</a>
                to join or ask to join.
              </p>
            }

            <fieldset class="type-fieldset">
              <legend>Post type</legend>
              <mat-button-toggle-group
                aria-label="Post type"
                [value]="postType()"
                (change)="selectType($event.value)"
              >
                @for (type of postTypes; track type) {
                  <mat-button-toggle [value]="type" [disabled]="!isTypeAllowed(type)">
                    @if (type === 'text') {
                      <app-icon name="article" />
                    } @else if (type === 'link') {
                      <app-icon name="link" />
                    }
                    {{ typeLabels[type] }}
                  </mat-button-toggle>
                }
              </mat-button-toggle-group>
            </fieldset>

            <app-text-field
              fieldId="post-title"
              label="Title"
              autocomplete="off"
              [hint]="titleHint()"
              [control]="title"
              [error]="fieldErrors().title ?? null"
            />

            @if (postType() === 'text') {
              <app-text-field
                fieldId="post-content"
                label="Text"
                autocomplete="off"
                [hint]="contentHint()"
                [rows]="8"
                [control]="content"
                [error]="fieldErrors().content ?? null"
              />
            } @else if (postType() === 'link') {
              <app-text-field
                fieldId="post-content"
                label="URL"
                autocomplete="off"
                hint="Enter an HTTP or HTTPS URL."
                [control]="content"
                [error]="fieldErrors().content ?? null"
              />
            } @else {
              <div class="media-field stack">
                <label class="file-label" for="post-media">Image or video</label>
                <input
                  #fileInput
                  id="post-media"
                  type="file"
                  [accept]="mediaAccept"
                  [disabled]="uploadingMedia() || busy()"
                  (change)="onFileSelected(fileInput)"
                />
                <p class="hint">JPEG, PNG, GIF, WebP, MP4, or WebM up to 10 MB.</p>
                @if (uploadingMedia()) {
                  <p role="status" class="hint">Uploading media…</p>
                }
                @if (uploadedMedia(); as media) {
                  <div class="uploaded stack">
                    @if (media.kind === 'image') {
                      <img
                        class="media-preview"
                        alt="Uploaded image preview"
                        [src]="mediaUrls.of(media)"
                        [attr.width]="media.width"
                        [attr.height]="media.height"
                      />
                    } @else {
                      <video
                        class="media-preview"
                        controls
                        preload="metadata"
                        [src]="mediaUrls.of(media)"
                      >
                        Your browser cannot play this video.
                      </video>
                    }
                    <div class="uploaded-meta">
                      <span class="hint">{{ uploadedFileName() }}</span>
                      <button
                        matButton="outlined"
                        class="danger"
                        type="button"
                        [disabled]="removingMedia() || busy()"
                        (click)="removeUploadedMedia()"
                      >
                        <app-icon matButtonIcon name="delete" />
                        {{ removingMedia() ? 'Removing…' : 'Remove file' }}
                      </button>
                    </div>
                  </div>
                }
                @if (fieldErrors().media; as mediaError) {
                  <p class="field-error" role="alert">{{ mediaError }}</p>
                }
              </div>

              <app-text-field
                fieldId="post-content"
                label="Caption (optional)"
                autocomplete="off"
                [hint]="contentHint()"
                [rows]="4"
                [control]="content"
                [error]="fieldErrors().content ?? null"
              />
            }

            @if (flairOptions().length > 0) {
              <mat-form-field appearance="outline" subscriptSizing="dynamic">
                <mat-label>Flair (optional)</mat-label>
                <mat-select
                  [formControl]="flairId"
                  [errorStateMatcher]="flairMatcher"
                  aria-label="Post flair"
                >
                  <mat-option value="">No flair</mat-option>
                  @for (flair of flairOptions(); track flair.id) {
                    <mat-option [value]="flair.id">{{ flair.text }}</mat-option>
                  }
                </mat-select>
                @if (fieldErrors().flair; as flairError) {
                  <mat-error>{{ flairError }}</mat-error>
                }
              </mat-form-field>
            }

            <div class="flags">
              <mat-checkbox [formControl]="nsfw">Mark as NSFW</mat-checkbox>
              @if (communityDetail.hasValue() && communityDetail.value().nsfw) {
                <p class="hint">This community is NSFW, so posts in it are treated as NSFW.</p>
              }
              <mat-checkbox [formControl]="spoiler">Mark as spoiler</mat-checkbox>
            </div>

            @if (formError(); as error) {
              <app-error-state [error]="error" [retryable]="false" />
            }

            <div class="actions">
              <button
                matButton="filled"
                type="submit"
                [disabled]="busy() || uploadingMedia() || removingMedia()"
              >
                {{ busy() ? 'Publishing…' : 'Publish post' }}
              </button>
              <button matButton="outlined" type="button" (click)="viewMode.set('preview')">
                Preview
              </button>
            </div>
          </form>
        </mat-card>
      }
    }
  `,
  host: { class: 'stack' },
  styles: `
    :host {
      display: block;
      max-inline-size: 46rem;
      margin-inline: auto;
    }
    mat-card {
      padding: var(--space-4);
    }
    mat-form-field {
      inline-size: 100%;
    }
    .mode-row {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
    .type-fieldset {
      display: grid;
      gap: var(--space-2);
      padding: 0;
      border: 0;
    }
    .type-fieldset legend {
      margin-block-end: var(--space-2);
      font-size: 0.9375rem;
      font-weight: 600;
    }
    .file-label {
      font-size: 0.9375rem;
      font-weight: 600;
    }
    .media-field input[type='file'] {
      max-inline-size: 100%;
    }
    .media-preview {
      inline-size: 100%;
      block-size: auto;
      max-block-size: 28rem;
      border-radius: 16px;
      background: var(--mat-sys-surface-container);
      object-fit: contain;
    }
    .uploaded-meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
    }
    .flags {
      display: grid;
      gap: var(--space-1);
    }
    .hint {
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.875rem;
    }
    .field-error {
      color: var(--mat-sys-error);
      font-size: 0.875rem;
    }
    .where {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      line-height: 1.35;
    }
    .community {
      display: block;
      font-weight: 650;
    }
    .text {
      white-space: pre-wrap;
    }
    .failures {
      display: grid;
      gap: var(--space-2);
      padding-inline-start: var(--space-5);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
    a {
      overflow-wrap: anywhere;
    }
    @media (min-width: 40rem) {
      mat-card {
        padding: var(--space-6);
      }
    }
  `,
})
export class CreatePost {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly rules = inject(RulesConsent);
  private readonly toasts = inject(Toasts);
  protected readonly session = inject(Session);
  protected readonly mediaUrls = inject(MediaUrls);

  protected readonly communityMatcher: ErrorStateMatcher = {
    isErrorState: () => Boolean(this.fieldErrors().community),
  };
  protected readonly flairMatcher: ErrorStateMatcher = {
    isErrorState: () => Boolean(this.fieldErrors().flair),
  };

  /** Optional `?community=<name>` query parameter. */
  readonly community = input<string>();

  protected readonly postTypes = POST_TYPES;
  protected readonly typeLabels = POST_TYPE_LABELS;
  protected readonly mediaAccept = POST_MEDIA_ACCEPT;
  protected readonly previewCreatedAt = new Date().toISOString();

  protected readonly communityName = new FormControl('', { nonNullable: true });
  protected readonly title = new FormControl('', { nonNullable: true });
  protected readonly content = new FormControl('', { nonNullable: true });
  protected readonly flairId = new FormControl('', { nonNullable: true });
  protected readonly nsfw = new FormControl(false, { nonNullable: true });
  protected readonly spoiler = new FormControl(false, { nonNullable: true });

  protected readonly selectedCommunityName = signal('');
  protected readonly postType = signal<PostType>('text');
  protected readonly viewMode = signal<'write' | 'preview'>('write');

  protected readonly uploadedMedia = signal<MediaResponse | null>(null);
  protected readonly uploadedFileName = signal('');
  protected readonly uploadingMedia = signal(false);
  protected readonly removingMedia = signal(false);

  protected readonly busy = signal(false);
  protected readonly fieldErrors = signal<PostFieldErrors>({});
  protected readonly formError = signal<ErrorDescription | null>(null);
  protected readonly publishedPost = signal<PostResponse | null>(null);
  protected readonly failedLabels = signal<FailedLabel[]>([]);

  private readonly subscriptionsResource = resource({
    params: () => this.session.user()?.id ?? null,
    loader: async () => {
      try {
        return await this.api.invoke(subscriptionsFindAll, { limit: 100 });
      } catch {
        return null;
      }
    },
  });

  private readonly communitiesResource = resource({
    params: () => this.session.user()?.id ?? null,
    loader: async () => {
      try {
        return await this.api.invoke(communitiesFindAll, { sort: 'name', limit: 100 });
      } catch {
        return null;
      }
    },
  });

  protected readonly communityDetail = resource({
    params: () => this.selectedCommunityName() || undefined,
    loader: ({ params: name }) => this.api.invoke(communitiesFindOne, { name }),
  });

  private readonly membershipResource = resource({
    params: () => {
      const detail = this.communityDetail.hasValue() ? this.communityDetail.value() : null;
      const user = this.session.user()?.id;
      return detail && user && detail.visibility !== 'public'
        ? { name: detail.name, user }
        : undefined;
    },
    loader: async ({ params }) => {
      try {
        return await this.api.invoke(communitiesFindSubscription, { name: params.name });
      } catch {
        return null;
      }
    },
  });

  private readonly flairsResource = resource({
    params: () => (this.communityDetail.hasValue() ? this.communityDetail.value().name : undefined),
    loader: async ({ params: name }) => {
      try {
        return await this.api.invoke(communitySettingsListFlairs, { name, kind: 'post' });
      } catch {
        return null;
      }
    },
  });

  private readonly moderatorsResource = resource({
    params: () => {
      const detail = this.communityDetail.hasValue() ? this.communityDetail.value() : null;
      const user = this.session.user()?.id;
      return detail && user ? { name: detail.name, user } : undefined;
    },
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

  protected readonly communityOptions = computed(() => {
    const names = new Set<string>();
    const preselected = this.community()?.trim();
    if (preselected) {
      names.add(preselected);
    }
    if (this.communityDetail.hasValue()) {
      names.add(this.communityDetail.value().name);
    }
    const subscriptions = this.subscriptionsResource.hasValue()
      ? this.subscriptionsResource.value()
      : null;
    for (const item of subscriptions?.items ?? []) {
      names.add(item.community.name);
    }
    const listed = this.communitiesResource.hasValue() ? this.communitiesResource.value() : null;
    for (const item of listed?.items ?? []) {
      names.add(item.name);
    }
    return [...names].sort((a, b) => a.localeCompare(b));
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

  protected readonly flairOptions = computed((): FlairResponse[] => {
    const list = this.flairsResource.hasValue() ? this.flairsResource.value() : null;
    return list ? assignableFlairs(list.items, this.isModerator()) : [];
  });

  protected readonly allowedTypesHint = computed(() => {
    if (!this.communityDetail.hasValue()) {
      return '';
    }
    const labels = this.communityDetail.value().allowed_post_types.map((t) => POST_TYPE_LABELS[t]);
    return `Allowed post types: ${labels.join(', ')}.`;
  });

  protected readonly membershipBlocked = computed(() => {
    if (!this.communityDetail.hasValue()) {
      return false;
    }
    const detail = this.communityDetail.value();
    if (detail.visibility === 'public') {
      return false;
    }
    if (detail.creator_id === this.session.user()?.id || this.isModerator()) {
      return false;
    }
    return (
      this.membershipResource.hasValue() && this.membershipResource.value()?.subscribed === false
    );
  });

  protected readonly titleHint = computed(() => `1 to ${POST_TITLE_MAX} characters.`);
  protected readonly contentHint = computed(
    () => `At most ${POST_CONTENT_MAX.toLocaleString('en')} characters.`,
  );

  protected readonly safePreviewLink = computed(() => isSafeHttpUrl(this.content.value.trim()));

  protected readonly previewLabels = computed(() => {
    const selectedFlair = this.flairOptions().find((flair) => flair.id === this.flairId.value);
    return {
      nsfw: this.nsfw.value,
      community_nsfw: this.communityDetail.hasValue() ? this.communityDetail.value().nsfw : false,
      spoiler: this.spoiler.value,
      locked_at: null,
      pinned_at: null,
      flair: selectedFlair ? { text: selectedFlair.text } : null,
    };
  });

  constructor() {
    effect(() => {
      const requested = this.community()?.trim();
      untracked(() => {
        if (requested && requested !== this.selectedCommunityName()) {
          this.communityName.setValue(requested);
          this.selectedCommunityName.set(requested);
          this.flairId.setValue('');
          this.clearError('community');
        }
      });
    });

    effect(() => {
      const error = this.communityDetail.error();
      if (error) {
        const failure = failureOf(error);
        if (failure.kind === 'not-found' || failure.kind === 'forbidden') {
          untracked(() => {
            this.fieldErrors.update((current) => ({
              ...current,
              community: 'This community could not be found or is only for members.',
            }));
          });
        }
      }
    });

    effect(() => {
      if (!this.communityDetail.hasValue()) {
        return;
      }
      const allowed = this.communityDetail.value().allowed_post_types;
      const currentType = this.postType();
      if (allowed.length > 0 && !allowed.includes(currentType)) {
        untracked(() => {
          this.postType.set(allowed[0]);
          this.clearError('content');
          this.clearError('media');
        });
      }
    });

    effect(() => {
      const available = this.flairOptions();
      const chosen = this.flairId.value;
      if (chosen && !available.some((flair) => flair.id === chosen)) {
        untracked(() => this.flairId.setValue(''));
      }
    });
  }

  protected onCommunityChange(): void {
    this.selectedCommunityName.set(this.communityName.value);
    this.flairId.setValue('');
    this.clearError('community');
  }

  protected isTypeAllowed(type: PostType): boolean {
    if (!this.communityDetail.hasValue()) {
      return true;
    }
    return this.communityDetail.value().allowed_post_types.includes(type);
  }

  protected selectType(type: PostType): void {
    if (!this.isTypeAllowed(type)) {
      return;
    }
    this.postType.set(type);
    this.clearError('content');
    this.clearError('media');
  }

  protected async onFileSelected(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.uploadingMedia()) {
      return;
    }
    const validationError = validateMediaFile(file);
    if (validationError) {
      this.fieldErrors.update((current) => ({ ...current, media: validationError }));
      return;
    }

    this.clearError('media');
    this.formError.set(null);
    this.uploadingMedia.set(true);
    const previous = this.uploadedMedia();
    try {
      const uploaded = await this.api.invoke(mediaUpload, { body: { file } });
      this.uploadedMedia.set(uploaded);
      this.uploadedFileName.set(file.name);
      if (previous) {
        this.deleteUnattachedMedia(previous.id);
      }
    } catch (error) {
      this.fieldErrors.update((current) => ({
        ...current,
        media: mapMediaUploadError(error),
      }));
    } finally {
      this.uploadingMedia.set(false);
    }
  }

  protected async removeUploadedMedia(): Promise<void> {
    const current = this.uploadedMedia();
    if (!current || this.removingMedia()) {
      return;
    }
    this.removingMedia.set(true);
    try {
      await this.api.invoke(mediaRemove, { id: current.id });
    } catch {
      // Unattached uploads are swept by the server if deletion fails here.
    } finally {
      this.uploadedMedia.set(null);
      this.uploadedFileName.set('');
      this.removingMedia.set(false);
    }
  }

  protected labelDisplay(label: PostLabelKind): string {
    switch (label) {
      case 'nsfw':
        return 'NSFW mark';
      case 'spoiler':
        return 'Spoiler mark';
      case 'flair':
        return 'Flair';
    }
  }

  protected async publish(): Promise<void> {
    if (this.busy() || this.uploadingMedia() || this.removingMedia()) {
      return;
    }
    const selectedName = this.selectedCommunityName();
    const detail = this.communityDetail.hasValue() ? this.communityDetail.value() : null;
    const type = this.postType();
    const rawTitle = this.title.value.trim();
    const rawContent = this.content.value.trim();
    const media = this.uploadedMedia();

    const errors: PostFieldErrors = {};
    if (!selectedName || !detail) {
      errors.community = 'Choose a community.';
    } else if (!detail.allowed_post_types.includes(type)) {
      errors.community = `This community does not accept ${type} posts.`;
    }

    const titleError = validatePostTitle(rawTitle);
    if (titleError) {
      errors.title = titleError;
    }

    if (type === 'media' && !media) {
      errors.media = 'Upload an image or video first.';
    }

    const contentError = validatePostContent(type, rawContent, {
      hasMedia: type === 'media',
      required: type !== 'media',
    });
    if (contentError) {
      errors.content = contentError;
    }

    this.formError.set(null);
    this.fieldErrors.set(errors);
    if (Object.keys(errors).length > 0 || !detail) {
      return;
    }

    const body: CreatePostDto = {
      community_id: detail.id,
      type,
      title: rawTitle,
      ...(rawContent ? { content: rawContent } : {}),
      ...(type === 'media' && media ? { media_id: media.id } : {}),
    };

    this.busy.set(true);
    try {
      let created: PostResponse;
      try {
        created = await this.rules.run(() => this.api.invoke(postsCreate, { body }));
      } catch (error) {
        const mapped = mapPostApiErrors(error, { mode: 'create', type });
        this.fieldErrors.set(mapped.fieldErrors);
        this.formError.set(mapped.formError);
        return;
      }

      const pending: { label: PostLabelKind; flairId?: string }[] = [];
      if (this.nsfw.value) {
        pending.push({ label: 'nsfw' });
      }
      if (this.spoiler.value) {
        pending.push({ label: 'spoiler' });
      }
      if (this.flairId.value) {
        pending.push({ label: 'flair', flairId: this.flairId.value });
      }

      const failures = await this.applyLabels(created.id, pending);
      if (failures.length > 0) {
        this.publishedPost.set(created);
        this.failedLabels.set(failures);
        this.toasts.show('Post published, but some labels could not be applied.');
        return;
      }

      this.toasts.show('Post published.');
      await this.router.navigate(['/posts', created.id]);
    } finally {
      this.busy.set(false);
    }
  }

  protected async retryLabels(): Promise<void> {
    const created = this.publishedPost();
    const pending = this.failedLabels();
    if (!created || pending.length === 0 || this.busy()) {
      return;
    }
    this.busy.set(true);
    try {
      const failures = await this.applyLabels(created.id, pending);
      if (failures.length > 0) {
        this.failedLabels.set(failures);
        return;
      }
      this.toasts.show('Post labels saved.');
      await this.router.navigate(['/posts', created.id]);
    } finally {
      this.busy.set(false);
    }
  }

  private async applyLabels(
    postId: string,
    targets: readonly { label: PostLabelKind; flairId?: string }[],
  ): Promise<FailedLabel[]> {
    if (targets.length === 0) {
      return [];
    }
    const results = await Promise.allSettled(
      targets.map((target) => {
        switch (target.label) {
          case 'nsfw':
            return this.api.invoke(postViewsSetNsfw, { id: postId });
          case 'spoiler':
            return this.api.invoke(postViewsSetSpoiler, { id: postId });
          case 'flair':
            return this.api.invoke(postFlairSet, {
              id: postId,
              body: { flair_id: target.flairId ?? '' },
            });
        }
      }),
    );

    const failures: FailedLabel[] = [];
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        const target = targets[index];
        failures.push({
          label: target.label,
          ...(target.flairId ? { flairId: target.flairId } : {}),
          error: mapLabelError(result.reason, target.label, 'set'),
        });
      }
    });
    return failures;
  }

  private deleteUnattachedMedia(id: string): void {
    void this.api.invoke(mediaRemove, { id }).catch(() => {
      // Unattached uploads are swept automatically by the server.
    });
  }

  private clearError(field: keyof PostFieldErrors): void {
    this.fieldErrors.update((current) => {
      if (!current[field]) {
        return current;
      }
      const next = { ...current };
      delete next[field];
      return next;
    });
  }
}
