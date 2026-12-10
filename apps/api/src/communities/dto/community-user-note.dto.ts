import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
  Validate,
  ValidateIf,
} from 'class-validator';
import {
  PlainTextConstraint,
  SafeIdentifierConstraint,
} from '../../common/safe-text.constraint';

export const USER_NOTE_LABELS = [
  'note',
  'warning',
  'spam',
  'abuse',
  'good_contributor',
] as const;
export type UserNoteLabel = (typeof USER_NOTE_LABELS)[number];

export const USER_NOTE_CONTEXT_TYPES = ['post', 'comment', 'modmail'] as const;
export type UserNoteContextType = (typeof USER_NOTE_CONTEXT_TYPES)[number];

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateCommunityUserNoteDto {
  @ApiProperty({
    minLength: 1,
    maxLength: 2000,
    description: 'Plain-text moderator note about the user.',
  })
  @Transform(trim)
  @IsString()
  @Length(1, 2000)
  @Validate(PlainTextConstraint)
  body!: string;

  @ApiPropertyOptional({
    enum: USER_NOTE_LABELS,
    default: 'note',
    description: 'Categorisation label for the note.',
  })
  @ValidateIf((input: CreateCommunityUserNoteDto) => input.label !== undefined)
  @IsIn(USER_NOTE_LABELS)
  label: UserNoteLabel = 'note';

  @ApiPropertyOptional({
    enum: USER_NOTE_CONTEXT_TYPES,
    description:
      'Optional context type (post, comment, or modmail). Must be paired with context_id.',
  })
  @ValidateIf(
    (input: CreateCommunityUserNoteDto) =>
      input.context_type !== undefined || input.context_id !== undefined,
  )
  @IsIn(USER_NOTE_CONTEXT_TYPES)
  context_type?: UserNoteContextType;

  @ApiPropertyOptional({
    minLength: 1,
    maxLength: 36,
    description:
      'Optional ID of the post, comment, or modmail thread in this community. Must be paired with context_type.',
  })
  @ValidateIf(
    (input: CreateCommunityUserNoteDto) =>
      input.context_id !== undefined || input.context_type !== undefined,
  )
  @Transform(trim)
  @IsString()
  @Length(1, 36)
  @Validate(SafeIdentifierConstraint)
  context_id?: string;
}

export class ListCommunityUserNotesDto {
  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: 10000,
    default: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  page = 1;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: 100,
    default: 20,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}
