import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  Validate,
} from 'class-validator';
import { PlainTextConstraint } from '../../common/safe-text.constraint';

export const COMMUNITY_SORTS = ['new', 'name', 'members'] as const;
export type CommunitySort = (typeof COMMUNITY_SORTS)[number];

export class ListCommunitiesDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Validate(PlainTextConstraint)
  search?: string;

  /** new: newest first. name: alphabetical. members: most members first, private communities last. */
  @ApiPropertyOptional({ enum: COMMUNITY_SORTS, default: 'new' })
  @IsOptional()
  @IsIn(COMMUNITY_SORTS)
  sort?: CommunitySort;

  @ApiPropertyOptional({ type: 'integer' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  page?: number;

  @ApiPropertyOptional({ type: 'integer' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
