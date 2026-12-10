import { MediaResponse } from '../media/media.responses';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { COMMUNITY_VISIBILITIES } from '../common/community-visibility';
import {
  COMMUNITY_POST_TYPES,
  type CommunityPostType,
} from './dto/update-community.dto';
import type { CommunityVisibility } from '../common/community-visibility';
import type {
  CommunityCreatorDto,
  CommunityDetailDto,
  CommunityDto,
  CommunityListDto,
  CommunityMemberDto,
  CommunityMemberListDto,
  CommunityModeratorDto,
  CommunityModeratorListDto,
  SubscriptionDto,
  SubscriptionListDto,
  SubscriptionStatusDto,
} from './communities.service';
import type {
  CommunityBanDto,
  CommunityBanList,
} from './community-bans.service';
import type { CommunityRuleItem } from './community-rules-hash';
import type {
  CommunityRulesDto,
  CommunityRuleVersionDto,
  CommunityRuleVersionListDto,
  RuleAcceptanceDto,
} from './community-rules.service';
import {
  COMMUNITY_MODERATION_ACTIONS,
  COMMUNITY_MODERATION_TARGETS,
  type CommunityModerationAction,
  type CommunityModerationActionItem,
  type CommunityModerationActionList,
  type CommunityModerationTarget,
} from './community-moderation-log.service';
import type { CommunityStatsDto } from './community-stats.service';
import type { NotificationPreferencesDto } from './notification-preferences.service';
import type {
  CommunityRemovalReasonDto,
  CommunityRemovalReasonListDto,
} from './community-removal-reasons.service';
import type {
  CommunityUserNoteDto,
  CommunityUserNoteListDto,
  ModNotesSummaryDto,
} from './community-user-notes.service';
import {
  USER_NOTE_CONTEXT_TYPES,
  USER_NOTE_LABELS,
  type UserNoteContextType,
  type UserNoteLabel,
} from './dto/community-user-note.dto';

export class CommunityResponse implements CommunityDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  creator_id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ format: 'date-time' })
  created_at!: string;

  @ApiProperty({
    enum: COMMUNITY_VISIBILITIES,
    description:
      'public: anyone reads and joins. restricted: anyone reads, members ' +
      'post, joining is by request. private: content, moderators and stats ' +
      'for members only, joining is by request.',
  })
  visibility!: CommunityVisibility;

  @ApiProperty({
    description:
      'Not safe for work: its posts appear in cross-community listings only ' +
      'for viewers whose show_nsfw preference is on.',
  })
  nsfw!: boolean;

  @ApiProperty({
    enum: COMMUNITY_POST_TYPES,
    isArray: true,
    description: 'The post types POST /posts accepts in this community.',
  })
  allowed_post_types!: CommunityPostType[];
}

export class CommunityDetailResponse
  extends CommunityResponse
  implements CommunityDetailDto
{
  @ApiProperty({
    type: MediaResponse,
    nullable: true,
    description:
      'Set with PUT /communities/{name}/icon, 256×256 WebP; null when unset.',
  })
  icon!: MediaResponse | null;

  @ApiProperty({
    type: MediaResponse,
    nullable: true,
    description:
      'Set with PUT /communities/{name}/banner, 1536×384 WebP; null when unset.',
  })
  banner!: MediaResponse | null;
}

export class CommunityListResponse implements CommunityListDto {
  @ApiProperty({ type: [CommunityResponse] })
  items!: CommunityResponse[];

  @ApiProperty({ type: 'integer' })
  page!: number;

  @ApiProperty({ type: 'integer' })
  limit!: number;

  @ApiProperty({ type: 'integer' })
  total!: number;
}

export class SubscribedCommunityResponse {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;
}

export class SubscriptionResponse implements SubscriptionDto {
  @ApiProperty({ type: SubscribedCommunityResponse })
  community!: SubscribedCommunityResponse;

  @ApiProperty({ format: 'date-time' })
  subscribed_at!: string;
}

export class SubscriptionListResponse implements SubscriptionListDto {
  @ApiProperty({ type: [SubscriptionResponse] })
  items!: SubscriptionResponse[];

  @ApiProperty({ type: 'integer' })
  page!: number;

  @ApiProperty({ type: 'integer' })
  limit!: number;

  @ApiProperty({ type: 'integer' })
  total!: number;
}

export class NotificationPreferencesResponse implements NotificationPreferencesDto {
  @ApiProperty({
    description:
      'Effective setting; true unless muted. Delivers only while subscribed.',
  })
  new_posts!: boolean;

  @ApiProperty({
    description: 'Membership, which defines whether anything is delivered.',
  })
  subscribed!: boolean;
}

export class SubscriptionStatusResponse implements SubscriptionStatusDto {
  @ApiProperty()
  subscribed!: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  subscribed_at!: string | null;
}

export class CommunityRuleItemResponse implements CommunityRuleItem {
  @ApiProperty({
    type: 'integer',
    description: 'One-based; the item index in the published request.',
  })
  position!: number;

  @ApiProperty()
  title!: string;

  @ApiProperty({ type: String, nullable: true })
  body!: string | null;
}

export class CommunityRulesResponse implements CommunityRulesDto {
  @ApiProperty({
    type: 'integer',
    nullable: true,
    description: 'Null when the community has never published rules.',
  })
  version!: number | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  published_at!: string | null;

  @ApiProperty({ type: [CommunityRuleItemResponse] })
  items!: CommunityRuleItemResponse[];
}

export class CommunityRuleVersionResponse implements CommunityRuleVersionDto {
  @ApiProperty({ type: 'integer' })
  version!: number;

  @ApiProperty({ format: 'date-time' })
  published_at!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Null when the publishing account has been deleted.',
  })
  published_by_username!: string | null;

  @ApiProperty({ type: 'integer' })
  rule_count!: number;
}

export class CommunityRuleVersionListResponse implements CommunityRuleVersionListDto {
  @ApiProperty({ type: [CommunityRuleVersionResponse] })
  items!: CommunityRuleVersionResponse[];

  @ApiProperty({ type: 'integer' })
  page!: number;

  @ApiProperty({ type: 'integer' })
  limit!: number;

  @ApiProperty({ type: 'integer' })
  total!: number;
}

export class CommunityRuleAcceptanceResponse implements RuleAcceptanceDto {
  @ApiProperty({
    type: 'integer',
    nullable: true,
    description: 'Null when the community has no published rules.',
  })
  current_version!: number | null;

  @ApiProperty({
    type: 'integer',
    nullable: true,
    description: 'Highest version you have accepted, which may be older.',
  })
  accepted_version!: number | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When you accepted accepted_version.',
  })
  accepted_at!: string | null;

  @ApiProperty({
    description: 'True until you accept the current version.',
  })
  acceptance_required!: boolean;
}

export class CommunityModerationActionResponse implements CommunityModerationActionItem {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: COMMUNITY_MODERATION_ACTIONS })
  action!: CommunityModerationAction;

  @ApiProperty({
    description: 'Snapshot kept after the actor account is deleted.',
  })
  actor_username!: string;

  @ApiProperty({ enum: COMMUNITY_MODERATION_TARGETS })
  target_type!: CommunityModerationTarget;

  @ApiProperty({
    description: 'Raw id; the target may no longer exist.',
  })
  target_id!: string;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    nullable: true,
    description:
      'Allowlisted, action-specific details; never a post or comment body.',
  })
  metadata!: Record<string, unknown> | null;

  @ApiProperty({ format: 'date-time' })
  created_at!: string;
}

export class CommunityModerationActionListResponse implements CommunityModerationActionList {
  @ApiProperty({ type: [CommunityModerationActionResponse] })
  items!: CommunityModerationActionResponse[];

  @ApiProperty({ type: 'integer' })
  page!: number;

  @ApiProperty({ type: 'integer' })
  limit!: number;

  @ApiProperty({ type: 'integer' })
  total!: number;
}

// People lists: usernames and display names only, never ids.

export class CommunityCreatorResponse implements CommunityCreatorDto {
  @ApiProperty()
  username!: string;

  @ApiProperty({ type: String, nullable: true })
  display_name!: string | null;

  @ApiProperty({ enum: ['creator'] })
  role!: 'creator';

  @ApiProperty({
    format: 'date-time',
    description: 'When the community was created.',
  })
  since!: string;
}

export class CommunityModeratorResponse implements CommunityModeratorDto {
  @ApiProperty()
  username!: string;

  @ApiProperty({ type: String, nullable: true })
  display_name!: string | null;

  @ApiProperty({ enum: ['moderator'] })
  role!: 'moderator';

  @ApiProperty({ format: 'date-time', description: 'When appointed.' })
  since!: string;
}

export class CommunityModeratorListResponse implements CommunityModeratorListDto {
  @ApiProperty({
    type: CommunityCreatorResponse,
    nullable: true,
    description:
      'Returned on every page and not counted in total. Null only if the ' +
      "creator's account was deleted, which the API does not allow while " +
      'the community exists.',
  })
  creator!: CommunityCreatorResponse | null;

  @ApiProperty({
    type: [CommunityModeratorResponse],
    description: 'Appointed moderators, oldest appointment first.',
  })
  items!: CommunityModeratorResponse[];

  @ApiProperty({ type: 'integer' })
  page!: number;

  @ApiProperty({ type: 'integer' })
  limit!: number;

  @ApiProperty({
    type: 'integer',
    description: 'Appointed moderators; excludes the creator.',
  })
  total!: number;
}

export class CommunityMemberResponse implements CommunityMemberDto {
  @ApiProperty()
  username!: string;

  @ApiProperty({ type: String, nullable: true })
  display_name!: string | null;

  @ApiProperty({ format: 'date-time' })
  subscribed_at!: string;

  @ApiProperty()
  is_moderator!: boolean;
}

export class CommunityMemberListResponse implements CommunityMemberListDto {
  @ApiProperty({ type: [CommunityMemberResponse] })
  items!: CommunityMemberResponse[];

  @ApiProperty({ type: 'integer' })
  page!: number;

  @ApiProperty({ type: 'integer' })
  limit!: number;

  @ApiProperty({ type: 'integer' })
  total!: number;
}

export class CommunityStatsResponse implements CommunityStatsDto {
  @ApiProperty({
    type: 'integer',
    description:
      'Subscription rows of live accounts; equals the member list total. ' +
      'The creator counts only if subscribed.',
  })
  member_count!: number;

  @ApiProperty({
    type: 'integer',
    description:
      'Appointed moderators of live accounts, excluding the creator; equals ' +
      'the moderator list total.',
  })
  moderator_count!: number;

  @ApiProperty({ type: 'integer' })
  post_count!: number;

  @ApiProperty({
    type: 'integer',
    description: "Comments, including replies, on the community's posts.",
  })
  comment_count!: number;

  @ApiProperty({ format: 'date-time' })
  created_at!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Newest post; null when the community has none.',
  })
  last_post_at!: string | null;

  @ApiProperty({
    type: 'integer',
    description: 'Posts created in the last 7 days on the database clock.',
  })
  posts_last_7_days!: number;

  @ApiProperty({
    type: 'integer',
    description: 'Comments created in the last 7 days on the database clock.',
  })
  comments_last_7_days!: number;
}

// A community ban as its moderators see it. Never public.
export class ModNotesSummaryResponse implements ModNotesSummaryDto {
  @ApiProperty({ type: 'integer' })
  count!: number;

  @ApiProperty({
    enum: USER_NOTE_LABELS,
    nullable: true,
    description: 'Label of the newest note, or null when count is 0.',
  })
  latest_label!: UserNoteLabel | null;
}

export class CommunityBanResponse implements CommunityBanDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The banned account; null once that account was deleted.',
  })
  username!: string | null;

  @ApiProperty()
  reason!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Null once the banning moderator account was deleted.',
  })
  created_by_username!: string | null;

  @ApiProperty({ format: 'date-time' })
  created_at!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Null for a permanent ban.',
  })
  expires_at!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lifted_at!: string | null;

  @ApiProperty({ type: String, nullable: true })
  lifted_by_username!: string | null;

  @ApiProperty({ type: String, nullable: true })
  lift_reason!: string | null;

  @ApiProperty({
    description: 'In force now: not lifted, and permanent or not yet expired.',
  })
  active!: boolean;

  @ApiPropertyOptional({
    type: () => ModNotesSummaryResponse,
    description: 'Moderator-only summary of user notes in this community.',
  })
  mod_notes?: ModNotesSummaryResponse;
}

export class CommunityUserNoteResponse implements CommunityUserNoteDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ type: String, nullable: true })
  username!: string | null;

  @ApiProperty({ type: String, nullable: true })
  author_username!: string | null;

  @ApiProperty()
  body!: string;

  @ApiProperty({ enum: USER_NOTE_LABELS })
  label!: UserNoteLabel;

  @ApiProperty({ enum: USER_NOTE_CONTEXT_TYPES, nullable: true })
  context_type!: UserNoteContextType | null;

  @ApiProperty({ type: String, nullable: true })
  context_id!: string | null;

  @ApiProperty({ format: 'date-time' })
  created_at!: string;
}

export class CommunityUserNoteListResponse implements CommunityUserNoteListDto {
  @ApiProperty({ type: [CommunityUserNoteResponse] })
  items!: CommunityUserNoteResponse[];

  @ApiProperty({ type: 'integer' })
  page!: number;

  @ApiProperty({ type: 'integer' })
  limit!: number;

  @ApiProperty({ type: 'integer' })
  total!: number;
}

export class CommunityRemovalReasonResponse implements CommunityRemovalReasonDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  message!: string;

  @ApiProperty({ type: 'integer', nullable: true })
  rule_index!: number | null;

  @ApiProperty({ type: 'integer' })
  position!: number;

  @ApiProperty({ format: 'date-time' })
  created_at!: string;

  @ApiProperty({ format: 'date-time' })
  updated_at!: string;
}

export class CommunityRemovalReasonListResponse implements CommunityRemovalReasonListDto {
  @ApiProperty({ type: [CommunityRemovalReasonResponse] })
  items!: CommunityRemovalReasonResponse[];
}

export class CommunityBanListResponse implements CommunityBanList {
  @ApiProperty({ type: [CommunityBanResponse] })
  items!: CommunityBanResponse[];

  @ApiProperty({ type: 'integer' })
  page!: number;

  @ApiProperty({ type: 'integer' })
  limit!: number;

  @ApiProperty({ type: 'integer' })
  total!: number;
}
