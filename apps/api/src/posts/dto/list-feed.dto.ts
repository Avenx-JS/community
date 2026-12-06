import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { PostListingQueryDto } from './post-listing-query.dto';

export const FEED_SOURCES = ['subscriptions', 'following', 'all'] as const;
export type FeedSource = (typeof FEED_SOURCES)[number];

// Query of GET /feed: the shared listing query, and which of the caller's
// relationships select the posts. The subscriber and follower is always the
// token's user, so no property can name another account.
export class ListFeedDto extends PostListingQueryDto {
  @ApiPropertyOptional({
    enum: FEED_SOURCES,
    default: 'subscriptions',
    description:
      'subscriptions (default): posts of the communities you subscribe to. ' +
      'following: posts by the accounts you follow, in any community you ' +
      'may read. all: both, each post once.',
  })
  @IsOptional()
  @IsIn(FEED_SOURCES)
  source?: FeedSource;
}
