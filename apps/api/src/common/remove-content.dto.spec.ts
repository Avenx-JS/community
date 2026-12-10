import 'reflect-metadata';
import { describe, expect, it } from '@jest/globals';
import { ValidationPipe } from '@nestjs/common';
import { RemoveContentDto } from './remove-content.dto';

const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});
const validate = (body: object) =>
  pipe.transform(body, { type: 'body', metatype: RemoveContentDto });

describe('RemoveContentDto', () => {
  it('accepts no body and no reason: the reason is optional by decision', async () => {
    await expect(validate({})).resolves.toEqual({});
  });

  it('trims reason, removal_reason_id, and message_to_author', async () => {
    await expect(
      validate({
        reason: '  Spam  ',
        removal_reason_id: '  reason-1  ',
        message_to_author: '  Please read rule 1.  ',
      }),
    ).resolves.toEqual({
      reason: 'Spam',
      removal_reason_id: 'reason-1',
      message_to_author: 'Please read rule 1.',
    });
    await expect(validate({ reason: 'x'.repeat(2000) })).resolves.toBeDefined();
    await expect(
      validate({ message_to_author: 'x'.repeat(2000) }),
    ).resolves.toBeDefined();
  });

  it.each([
    [{ reason: 'x'.repeat(2001) }, 'over-long reason'],
    [{ reason: 'bad\u0000reason' }, 'a control character in reason'],
    [{ reason: '   ' }, 'blank reason'],
    [{ reason: null }, 'null reason'],
    [{ reason: 3 }, 'number reason'],
    [{ removal_reason_id: '' }, 'empty removal_reason_id'],
    [{ removal_reason_id: 'x'.repeat(37) }, 'over-long removal_reason_id'],
    [{ removal_reason_id: null }, 'null removal_reason_id'],
    [{ message_to_author: 'x'.repeat(2001) }, 'over-long message_to_author'],
    [
      { message_to_author: 'bad\u0000msg' },
      'control char in message_to_author',
    ],
    [{ message_to_author: '   ' }, 'blank message_to_author'],
    [{ message_to_author: null }, 'null message_to_author'],
    [{ reason: 'Spam', notify: false }, 'an unknown property'],
    [{ removed_by: 'someone-else' }, 'removed_by'],
  ] as [object, string][])('rejects %o (%s)', async (body) => {
    await expect(validate(body)).rejects.toThrow();
  });
});
