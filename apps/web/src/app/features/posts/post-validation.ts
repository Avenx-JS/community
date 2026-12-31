import { FlairResponse, PostResponse } from '../../core/api/generated/models';
import { failureOf } from '../../core/errors/api-error';
import { describeError } from '../../core/errors/describe-error';
import { ErrorDescription } from '../../shared/states/error-state';

export type PostType = PostResponse['type'];
export type PostErrorField = 'community' | 'title' | 'content' | 'media' | 'flair';
export type PostFieldErrors = Partial<Record<PostErrorField, string>>;
export type PostLabelKind = 'nsfw' | 'spoiler' | 'flair';

export const POST_TITLE_MAX = 300;
export const POST_CONTENT_MAX = 16_383;
export const POST_MEDIA_MAX_BYTES = 10 * 1024 * 1024;
export const POST_MEDIA_TYPES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'video/mp4',
  'video/webm',
] as const;
export const POST_MEDIA_ACCEPT = POST_MEDIA_TYPES.join(',');

export const POST_TYPE_LABELS: Readonly<Record<PostType, string>> = {
  text: 'Text',
  link: 'Link',
  media: 'Media',
};

export interface MappedPostErrors {
  readonly fieldErrors: PostFieldErrors;
  readonly formError: ErrorDescription | null;
}

export function isSafeHttpUrl(url: string | null | undefined): string | null {
  return url && /^https?:\/\//i.test(url) ? url : null;
}

export function isHttpUrl(value: string): boolean {
  if (!value || value !== value.trim() || value.includes('\\') || hasControlChars(value, false)) {
    return false;
  }
  try {
    const parsed = new URL(value);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.hostname.length > 0 &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

export function validatePostTitle(rawTitle: string): string | false {
  const title = rawTitle.trim();
  if (!title) {
    return 'Enter a title.';
  }
  if (title.length > POST_TITLE_MAX) {
    return `Use at most ${POST_TITLE_MAX} characters.`;
  }
  if (hasControlChars(title, false)) {
    return 'Remove unsupported control characters from the title.';
  }
  return false;
}

export function validatePostContent(
  type: PostType,
  rawContent: string,
  options: { readonly hasMedia: boolean; readonly required: boolean },
): string | false {
  const content = rawContent.trim();
  const expectsUrl = type === 'link' || (type === 'media' && !options.hasMedia);

  if (!content) {
    if (!options.required) {
      return false;
    }
    if (expectsUrl) {
      return 'Enter an HTTP or HTTPS URL.';
    }
    return type === 'media' ? 'Enter a caption.' : 'Write the post text.';
  }
  if (content.length > POST_CONTENT_MAX) {
    return `Use at most ${POST_CONTENT_MAX.toLocaleString('en')} characters.`;
  }
  if (expectsUrl && !isHttpUrl(content)) {
    return 'Enter a valid HTTP or HTTPS URL without credentials or backslashes.';
  }
  if (hasControlChars(content, true)) {
    return 'Remove unsupported control characters.';
  }
  return false;
}

export function validateMediaFile(file: File): string | null {
  if (!(POST_MEDIA_TYPES as readonly string[]).includes(file.type)) {
    return 'Choose a JPEG, PNG, GIF, WebP image or an MP4/WebM video.';
  }
  if (file.size > POST_MEDIA_MAX_BYTES) {
    return 'Choose a file of 10 MB or less.';
  }
  return null;
}

export function assignableFlairs(
  flairs: readonly FlairResponse[],
  isModerator: boolean,
): FlairResponse[] {
  return flairs.filter((flair) => flair.kind === 'post' && (isModerator || !flair.mod_only));
}

export function mapPostApiErrors(
  error: unknown,
  context: { readonly mode: 'create' | 'edit'; readonly type: PostType },
): MappedPostErrors {
  const failure = failureOf(error);

  if (failure.kind === 'validation') {
    const fieldErrors: PostFieldErrors = {};
    for (const raw of failure.messages) {
      const message = raw.toLowerCase();
      if (message.includes('media_id') || message.includes('media upload')) {
        fieldErrors.media = 'Upload a valid image or video for this post.';
      } else if (message.includes('community_id') || message.includes('does not accept')) {
        fieldErrors.community = message.includes('does not accept')
          ? `This community does not accept ${context.type} posts.`
          : 'Choose a valid community.';
      } else if (message.includes('flair')) {
        fieldErrors.flair = 'Choose a valid flair for this community.';
      } else if (message.includes('title')) {
        fieldErrors.title = `Title must be 1 to ${POST_TITLE_MAX} characters without control characters.`;
      } else if (message.includes('content') || message.includes('http or https url')) {
        fieldErrors.content =
          context.type === 'link'
            ? 'Enter a valid HTTP or HTTPS URL without credentials or backslashes.'
            : `Text must be 1 to ${POST_CONTENT_MAX.toLocaleString('en')} characters without control characters.`;
      }
    }
    if (Object.keys(fieldErrors).length > 0) {
      return { fieldErrors, formError: null };
    }
    return { fieldErrors: {}, formError: describeError(error) };
  }

  if (failure.kind === 'forbidden') {
    if (failure.reason === 'membership_required') {
      return {
        fieldErrors: { community: 'Only members can post in this community.' },
        formError: null,
      };
    }
    if (context.mode === 'edit' && !failure.reason) {
      return {
        fieldErrors: {},
        formError: { message: 'Only the author can edit this post.', canRetry: false },
      };
    }
    return { fieldErrors: {}, formError: describeError(error) };
  }

  if (failure.kind === 'conflict' && context.mode === 'edit') {
    return {
      fieldErrors: {},
      formError: {
        message: 'This post was removed by a moderator and cannot be edited.',
        canRetry: false,
      },
    };
  }

  if (failure.kind === 'not-found') {
    if (context.mode === 'create') {
      return {
        fieldErrors: { community: 'This community was not found or is no longer available.' },
        formError: null,
      };
    }
    return {
      fieldErrors: {},
      formError: {
        message: 'This post no longer exists or is no longer available.',
        canRetry: false,
      },
    };
  }

  return { fieldErrors: {}, formError: describeError(error) };
}

export function mapMediaUploadError(error: unknown): string {
  const failure = failureOf(error);
  switch (failure.kind) {
    case 'too-large':
      return 'This file is too large. Choose a smaller image or video.';
    case 'unsupported-media-type':
      return 'This file type is not supported. Choose a JPEG, PNG, GIF, WebP image or an MP4/WebM video.';
    case 'conflict':
      return 'You have too many unused uploads waiting. Remove one and try again.';
    case 'validation':
      return 'The selected file could not be processed. Choose another image or video.';
    default:
      return describeError(error).message;
  }
}

export function mapLabelError(
  error: unknown,
  label: PostLabelKind,
  action: 'set' | 'clear',
): string {
  const failure = failureOf(error);
  if (failure.kind === 'forbidden' && !failure.reason) {
    if (label === 'flair') {
      return action === 'clear'
        ? 'Only a moderator can remove a moderator-only flair.'
        : 'Only a moderator can assign this flair.';
    }
    return action === 'clear'
      ? 'A moderator set this label, so only a moderator can remove it.'
      : 'Only the author or a moderator can update this label.';
  }
  if (failure.kind === 'validation' && label === 'flair') {
    return 'This flair is not available for this community.';
  }
  return describeError(error).message;
}

function hasControlChars(value: string, allowNewlines: boolean): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    const isAllowedWhitespace = allowNewlines && (code === 0x09 || code === 0x0a || code === 0x0d);
    if (
      !isAllowedWhitespace &&
      ((code >= 0x00 && code <= 0x1f) || (code >= 0x7f && code <= 0x9f))
    ) {
      return true;
    }
  }
  return false;
}
