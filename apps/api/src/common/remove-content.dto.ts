import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Length, Validate, ValidateIf } from 'class-validator';
import {
  PlainTextConstraint,
  SafeIdentifierConstraint,
} from './safe-text.constraint';

// Body of POST /posts/:id/remove, POST /comments/:id/remove, and
// POST /communities/:name/reports/:id/remove. All fields are optional:
// a moderator clearing obvious spam should not have to type.
//
// Visibility boundary (IMPORTANT):
// - `reason`: INTERNAL, moderator-only. Stored on the post/comment
//   (`removal_reason`) and in the moderation log; NEVER sent to the author.
// - `removal_reason_id`: PUBLIC template reference (must belong to the
//   community). Stored on the post/comment (`removal_reason_id`); its title
//   and message are sent to the author in the `content_removed` notification.
// - `message_to_author`: PUBLIC plain-text message sent to the author in
//   `content_removed`, overriding the template's default `message` when both
//   are given, or sent on its own when no template is selected.
//
// @ValidateIf(!== undefined) rather than @IsOptional(), so an explicit null
// or an empty string is a 400 rather than silently "no reason".
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class RemoveContentDto {
  /** Internal moderator-only reason; never shown to the author. */
  @ApiPropertyOptional({
    minLength: 1,
    maxLength: 2000,
    description:
      'Internal moderator-only reason. Stored on the row and in the ' +
      'moderation log; never sent to the author.',
  })
  @ValidateIf((input: RemoveContentDto) => input.reason !== undefined)
  @Transform(trim)
  @IsString()
  @Length(1, 2000)
  @Validate(PlainTextConstraint)
  reason?: string;

  /** Predefined community removal reason ID; its title and message are sent to the author. */
  @ApiPropertyOptional({
    minLength: 1,
    maxLength: 36,
    description:
      'ID of a predefined removal reason belonging to the community. ' +
      'Its public title and message are sent to the author.',
  })
  @ValidateIf(
    (input: RemoveContentDto) => input.removal_reason_id !== undefined,
  )
  @Transform(trim)
  @IsString()
  @Length(1, 36)
  @Validate(SafeIdentifierConstraint)
  removal_reason_id?: string;

  /** Public message to the author; overrides the template message when both are given. */
  @ApiPropertyOptional({
    minLength: 1,
    maxLength: 2000,
    description:
      'Public message sent to the author in the content_removed ' +
      'notification. Overrides the predefined reason message if both are provided.',
  })
  @ValidateIf(
    (input: RemoveContentDto) => input.message_to_author !== undefined,
  )
  @Transform(trim)
  @IsString()
  @Length(1, 2000)
  @Validate(PlainTextConstraint)
  message_to_author?: string;
}
