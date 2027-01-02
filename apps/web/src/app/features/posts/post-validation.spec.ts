import { ApiError, ApiFailure } from '../../core/errors/api-error';
import {
  assignableFlairs,
  isHttpUrl,
  isSafeHttpUrl,
  mapLabelError,
  mapMediaUploadError,
  mapPostApiErrors,
  POST_CONTENT_MAX,
  POST_MEDIA_MAX_BYTES,
  POST_TITLE_MAX,
  validateMediaFile,
  validatePostContent,
  validatePostTitle,
} from './post-validation';

const apiError = (failure: ApiFailure, status = 400) => new ApiError(failure, status);

describe('post-validation', () => {
  describe('URL helpers', () => {
    it('accepts valid HTTP and HTTPS URLs without credentials or backslashes', () => {
      expect(isHttpUrl('https://example.com/path?a=1')).toBe(true);
      expect(isHttpUrl('http://localhost:3000')).toBe(true);
      expect(isHttpUrl('javascript:alert(1)')).toBe(false);
      expect(isHttpUrl('https://user:pass@example.com')).toBe(false);
      expect(isHttpUrl('https://example.com\\path')).toBe(false);
      expect(isHttpUrl(' https://example.com')).toBe(false);
      expect(isHttpUrl('https://example.com/\nfoo')).toBe(false);
      expect(isSafeHttpUrl('https://example.com')).toBe('https://example.com');
      expect(isSafeHttpUrl('javascript:alert(1)')).toBeNull();
    });
  });

  describe('field validators', () => {
    it('validates post titles', () => {
      expect(validatePostTitle('Hello')).toBe(false);
      expect(validatePostTitle('   ')).toBe('Enter a title.');
      expect(validatePostTitle('a'.repeat(POST_TITLE_MAX + 1))).toContain('300');
      expect(validatePostTitle('bad\x00title')).toContain('control characters');
    });

    it('validates post content per type', () => {
      expect(validatePostContent('text', 'Body', { hasMedia: false, required: true })).toBe(false);
      expect(validatePostContent('text', '  ', { hasMedia: false, required: true })).toBe(
        'Write the post text.',
      );
      expect(
        validatePostContent('text', 'a'.repeat(POST_CONTENT_MAX + 1), {
          hasMedia: false,
          required: true,
        }),
      ).toContain('16,383');
      expect(
        validatePostContent('link', 'https://example.com', { hasMedia: false, required: true }),
      ).toBe(false);
      expect(
        validatePostContent('link', 'ftp://example.com', { hasMedia: false, required: true }),
      ).toContain('HTTP or HTTPS');
      expect(validatePostContent('media', '', { hasMedia: true, required: false })).toBe(false);
      expect(validatePostContent('media', '', { hasMedia: true, required: true })).toBe(
        'Enter a caption.',
      );
      expect(
        validatePostContent('media', 'not-a-url', { hasMedia: false, required: true }),
      ).toContain('HTTP or HTTPS');
    });

    it('validates media files against supported types and size limit', () => {
      expect(validateMediaFile(new File(['ok'], 'photo.png', { type: 'image/png' }))).toBeNull();
      expect(validateMediaFile(new File(['no'], 'doc.pdf', { type: 'application/pdf' }))).toContain(
        'JPEG',
      );
      const large = new File([new Uint8Array(POST_MEDIA_MAX_BYTES + 1)], 'big.png', {
        type: 'image/png',
      });
      expect(validateMediaFile(large)).toContain('10 MB');
    });
  });

  describe('assignableFlairs', () => {
    it('filters to post flairs and hides mod-only flairs from non-moderators', () => {
      const flairs = [
        {
          id: '1',
          text: 'Question',
          background_color: null,
          kind: 'post' as const,
          mod_only: false,
        },
        {
          id: '2',
          text: 'Official',
          background_color: null,
          kind: 'post' as const,
          mod_only: true,
        },
        { id: '3', text: 'Member', background_color: null, kind: 'user' as const, mod_only: false },
      ];
      expect(assignableFlairs(flairs, false).map((f) => f.id)).toEqual(['1']);
      expect(assignableFlairs(flairs, true).map((f) => f.id)).toEqual(['1', '2']);
    });
  });

  describe('API error mapping', () => {
    it('maps validation messages to their corresponding fields without leaking server text', () => {
      const mapped = mapPostApiErrors(
        apiError({
          kind: 'validation',
          messages: [
            'title must be shorter than or equal to 300 characters',
            'content must be an HTTP or HTTPS URL for link and media posts',
            'media_id applies only to media posts',
            'This community does not accept link posts',
          ],
        }),
        { mode: 'create', type: 'link' },
      );
      expect(mapped.formError).toBeNull();
      expect(mapped.fieldErrors.title).toBeDefined();
      expect(mapped.fieldErrors.content).toContain('HTTP or HTTPS');
      expect(mapped.fieldErrors.media).toBeDefined();
      expect(mapped.fieldErrors.community).toContain('link posts');
    });

    it('maps permission, conflict, and not-found errors appropriately', () => {
      expect(
        mapPostApiErrors(
          apiError({ kind: 'forbidden', reason: 'membership_required', details: {} }, 403),
          { mode: 'create', type: 'text' },
        ).fieldErrors.community,
      ).toContain('Only members');

      expect(
        mapPostApiErrors(apiError({ kind: 'forbidden', reason: null, details: {} }, 403), {
          mode: 'edit',
          type: 'text',
        }).formError?.message,
      ).toBe('Only the author can edit this post.');

      expect(
        mapPostApiErrors(apiError({ kind: 'conflict', reason: null, details: {} }, 409), {
          mode: 'edit',
          type: 'text',
        }).formError?.message,
      ).toContain('removed by a moderator');

      expect(
        mapPostApiErrors(apiError({ kind: 'not-found' }, 404), { mode: 'create', type: 'text' })
          .fieldErrors.community,
      ).toContain('not found');
    });

    it('maps media upload and label errors accurately', () => {
      expect(mapMediaUploadError(apiError({ kind: 'too-large' }, 413))).toContain('too large');
      expect(mapMediaUploadError(apiError({ kind: 'unsupported-media-type' }, 415))).toContain(
        'not supported',
      );
      expect(
        mapMediaUploadError(apiError({ kind: 'conflict', reason: null, details: {} }, 409)),
      ).toContain('unused uploads');
      expect(
        mapLabelError(
          apiError({ kind: 'forbidden', reason: null, details: {} }, 403),
          'nsfw',
          'clear',
        ),
      ).toContain('moderator set this label');
      expect(
        mapLabelError(
          apiError({ kind: 'forbidden', reason: null, details: {} }, 403),
          'flair',
          'set',
        ),
      ).toContain('moderator can assign');
      expect(
        mapLabelError(apiError({ kind: 'validation', messages: [] }, 400), 'flair', 'set'),
      ).toContain('not available');
    });
  });
});
