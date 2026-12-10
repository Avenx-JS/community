import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsInt,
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

export const MAX_REMOVAL_REASONS_PER_COMMUNITY = 50;

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateCommunityRemovalReasonDto {
  @ApiProperty({
    minLength: 1,
    maxLength: 100,
    description: 'Short public title for this removal reason.',
  })
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  @Validate(SafeIdentifierConstraint)
  title!: string;

  @ApiProperty({
    minLength: 1,
    maxLength: 2000,
    description:
      'Default public message sent to the author when this reason is used.',
  })
  @Transform(trim)
  @IsString()
  @Length(1, 2000)
  @Validate(PlainTextConstraint)
  message!: string;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: 100,
    nullable: true,
    description:
      'Optional 1-based rule position in the current published community rules.',
  })
  @ValidateIf(
    (input: CreateCommunityRemovalReasonDto) =>
      input.rule_index !== undefined && input.rule_index !== null,
  )
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  rule_index?: number | null;
}

export class UpdateCommunityRemovalReasonDto {
  @ApiPropertyOptional({
    minLength: 1,
    maxLength: 100,
    description: 'Updated public title for this removal reason.',
  })
  @ValidateIf(
    (input: UpdateCommunityRemovalReasonDto) => input.title !== undefined,
  )
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  @Validate(SafeIdentifierConstraint)
  title?: string;

  @ApiPropertyOptional({
    minLength: 1,
    maxLength: 2000,
    description: 'Updated default public message for this removal reason.',
  })
  @ValidateIf(
    (input: UpdateCommunityRemovalReasonDto) => input.message !== undefined,
  )
  @Transform(trim)
  @IsString()
  @Length(1, 2000)
  @Validate(PlainTextConstraint)
  message?: string;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: 100,
    nullable: true,
    description:
      'Optional 1-based rule position in the current published community rules, or null to unlink.',
  })
  @ValidateIf(
    (input: UpdateCommunityRemovalReasonDto) =>
      input.rule_index !== undefined && input.rule_index !== null,
  )
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  rule_index?: number | null;
}

export class ReorderCommunityRemovalReasonsDto {
  @ApiProperty({
    type: [String],
    minItems: 1,
    maxItems: MAX_REMOVAL_REASONS_PER_COMMUNITY,
    description:
      'Complete ordered list of all active removal reason IDs in the community.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  @Length(1, 36, { each: true })
  @Validate(SafeIdentifierConstraint, { each: true })
  ids!: string[];
}
