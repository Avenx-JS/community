import {
  EMAIL_UNVERIFIED_FORBIDDEN_DOC,
  RequireVerifiedEmail,
} from '../auth/require-verified-email.decorator';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import {
  OptionalAuthGuard,
  type OptionallyAuthenticatedRequest,
} from '../auth/optional-auth.guard';
import {
  ApiAuthenticated,
  ApiErrorResponses,
  ApiRouteParam,
} from '../common/openapi';
import {
  CommunityDetailResponse,
  CommunityListResponse,
  CommunityMemberListResponse,
  CommunityModeratorListResponse,
  CommunityResponse,
  CommunityStatsResponse,
  NotificationPreferencesResponse,
  SubscriptionStatusResponse,
} from './communities.responses';
import { CommunitiesService } from './communities.service';
import { CommunityStatsService } from './community-stats.service';
import { CommunityDiscoveryService } from './community-discovery.service';
import { DiscoveryQueryDto } from './dto/community-discovery.dto';
import { DiscoveredCommunityListResponse } from './community-settings.responses';
import { NotificationPreferencesService } from './notification-preferences.service';
import { CreateCommunityDto } from './dto/create-community.dto';
import { DeleteCommunityDto } from './dto/delete-community.dto';
import { ListCommunitiesDto } from './dto/list-communities.dto';
import { ListCommunityMembersDto } from './dto/list-community-members.dto';
import { ListCommunityModeratorsDto } from './dto/list-community-moderators.dto';
import { ManageModeratorDto } from './dto/manage-moderator.dto';
import { TransferCommunityDto } from './dto/transfer-community.dto';
import { UpdateCommunityDto } from './dto/update-community.dto';
import { UpdateNotificationPreferencesDto } from './dto/update-notification-preferences.dto';
import { NoQueryParamsGuard } from '../common/no-query-params.guard';
import { SafeRouteParamPipe } from '../common/safe-route-param.pipe';
import { COMMUNITY_BANNED_FORBIDDEN_DOC } from './community-ban-policy.service';
import { NameAvailabilityService } from '../common/name-availability.service';
import {
  CommunityNameAvailabilityQueryDto,
  NameAvailabilityResponse,
} from '../common/name-availability.dto';

@ApiTags('communities')
@Controller('communities')
export class CommunitiesController {
  constructor(
    private readonly nameAvailability: NameAvailabilityService,
    private readonly communitiesService: CommunitiesService,
    private readonly notificationPreferencesService: NotificationPreferencesService,
    private readonly communityStatsService: CommunityStatsService,
    private readonly discovery: CommunityDiscoveryService,
  ) {}

  @Get()
  @UseGuards(OptionalAuthGuard)
  @ApiOperation({
    summary: 'List communities',
    description:
      'Newest first by default, then by ID descending; sort chooses another ' +
      'order. Private communities are listed ' +
      '(name and description are public); nsfw ones only for a caller ' +
      'whose show_nsfw preference is on. An invalid token reads as anonymous.',
  })
  @ApiOkResponse({ type: CommunityListResponse })
  @ApiErrorResponses({ 400: 'Invalid query parameters.' })
  findAll(
    @Query() query: ListCommunitiesDto,
    @Req() request?: OptionallyAuthenticatedRequest,
  ) {
    return this.communitiesService.findAll(query, request?.user?.id);
  }

  // Before GET :name, as trending and recommended are; all three are
  // reserved community names (common/reserved-names.ts).
  @Get('name-available')
  @UseGuards(AuthGuard)
  @ApiOperation({
    summary: 'Check whether a community name is available',
    description:
      'For the create-community form, while the user types. Always 200 ' +
      'with { available, reason? }: reason is taken (compared ' +
      'case-insensitively), invalid (by the rules of POST /communities, ' +
      'never a 400) or reserved (name-available, trending, recommended: ' +
      'route names). A deleted or suspended community keeps its name: it ' +
      'stays taken. Logged-in users only, as creating is, and rate-limited ' +
      'per account (API_COMMUNITY_NAME_AVAILABLE_ACCOUNT_*, 30 a minute).',
  })
  @ApiAuthenticated()
  @ApiOkResponse({ type: NameAvailabilityResponse })
  @ApiErrorResponses({ 400: 'A query parameter other than name.' })
  nameAvailable(@Query() query: CommunityNameAvailabilityQueryDto) {
    return this.nameAvailability.communityName(query.name);
  }

  // Before GET :name, so that "trending" and "recommended" are routes, not
  // community names.
  @Get('trending')
  @UseGuards(OptionalAuthGuard)
  @ApiOperation({
    summary: 'List trending communities',
    description:
      'Communities with posts in the last 24 hours or members gained in ' +
      'the last 7 days, most posts first, then most new members. Never ' +
      'private communities, nsfw ones only for a caller whose show_nsfw ' +
      "preference is on, never the caller's muted ones. An invalid token " +
      'reads as anonymous.',
  })
  @ApiOkResponse({ type: DiscoveredCommunityListResponse })
  @ApiErrorResponses({ 400: 'Invalid query parameters.' })
  trending(
    @Query() query: DiscoveryQueryDto,
    @Req() request?: OptionallyAuthenticatedRequest,
  ) {
    return this.discovery.trending(query, request?.user?.id);
  }

  @Get('recommended')
  @UseGuards(AuthGuard)
  @ApiOperation({
    summary: 'Recommend communities',
    description:
      "Communities the caller's fellow members also belong to, by how many " +
      'of them do, then the largest communities as a fallback. Never ' +
      'communities the caller belongs to, private ones, muted ones, or ' +
      'nsfw ones unless show_nsfw is on.',
  })
  @ApiAuthenticated()
  @ApiOkResponse({ type: DiscoveredCommunityListResponse })
  @ApiErrorResponses({ 400: 'Invalid query parameters.' })
  recommended(
    @Query() query: DiscoveryQueryDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.discovery.recommended(query, request.user.id);
  }

  @Post()
  @UseGuards(AuthGuard)
  @RequireVerifiedEmail()
  @ApiOperation({
    summary: 'Create a community',
    description:
      'The authenticated user becomes its creator. Requires a confirmed ' +
      'email address.',
  })
  @ApiAuthenticated({ forbidden: EMAIL_UNVERIFIED_FORBIDDEN_DOC })
  @ApiCreatedResponse({ type: CommunityResponse })
  @ApiErrorResponses({
    400: 'Invalid community data, or a reserved name (GET /communities/name-available tells beforehand).',
    409: 'Community name already exists.',
  })
  create(
    @Body() body: CreateCommunityDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.communitiesService.create(body, request.user.id);
  }

  @Get(':name')
  @ApiOperation({
    summary: 'Get a community by name',
    description:
      'With its icon and banner, each null when unset, and its settings ' +
      '(visibility, nsfw, allowed_post_types). Public for every ' +
      'visibility, so that a private community can be found and joined by ' +
      'request.',
  })
  @ApiRouteParam('name', 'communityName', 'Exact community name.')
  @ApiOkResponse({ type: CommunityDetailResponse })
  @ApiErrorResponses({
    400: 'Invalid community name.',
    404: 'Community not found.',
  })
  findOne(
    @Param('name', new SafeRouteParamPipe('communityName')) name: string,
  ) {
    return this.communitiesService.findOne(name);
  }

  @Patch(':name')
  @UseGuards(AuthGuard)
  @ApiOperation({
    summary: 'Edit a community',
    description:
      'Editable: description (an empty string clears it), visibility ' +
      '(public, restricted, private), nsfw and allowed_post_types (at least ' +
      'one of text, link, media). Every change takes effect on the next ' +
      'request: making a community private hides its content, moderators ' +
      'and stats from non-members at once. name is the route key and ' +
      'published identity and cannot be changed; rules are published ' +
      'through PUT /communities/:name/rules. Records a community_updated ' +
      'moderation-log entry naming the changed fields, and the new ' +
      'visibility when it changed.',
  })
  @ApiAuthenticated({
    forbidden: 'Only the community creator may edit the community.',
  })
  @ApiRouteParam('name', 'communityName', 'Exact community name.')
  @ApiOkResponse({ type: CommunityResponse })
  @ApiErrorResponses({
    400: 'Invalid community name, empty body, unknown property (including name and rules), or an invalid field value.',
    404: 'Community not found.',
  })
  update(
    @Param('name', new SafeRouteParamPipe('communityName')) name: string,
    @Body() body: UpdateCommunityDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.communitiesService.update(name, body, request.user.id);
  }

  // DELETE with a confirmation body, as DELETE /users/me takes: a client or
  // proxy that drops DELETE bodies gets a 400 and deletes nothing.
  @Delete(':name')
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete a community',
    description:
      'Requires the community name in the body as confirmation. A soft ' +
      'delete: the community disappears from every read, but no post, ' +
      'comment, subscription, moderator or rule is destroyed. There is no ' +
      'restore route. Records a community_deleted moderation-log entry.',
  })
  @ApiAuthenticated({
    forbidden: 'Only the community creator may delete the community.',
  })
  @ApiRouteParam('name', 'communityName', 'Exact community name.')
  @ApiNoContentResponse({ description: 'The community is deleted.' })
  @ApiErrorResponses({
    400: 'Invalid community name, a missing or mismatched confirmation name, or an unknown property.',
    404: 'Community not found, already deleted, or suspended.',
  })
  remove(
    @Param('name', new SafeRouteParamPipe('communityName')) name: string,
    @Body() body: DeleteCommunityDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    return this.communitiesService.remove(name, body.name, request.user.id);
  }

  // POST, not PATCH creator_id: a transfer is an act with its own checks,
  // log entry and notification, not a field edit.
  @Post(':name/transfer')
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Transfer ownership of a community',
    description:
      'Makes one of the community’s current moderators its creator. Only ' +
      'the creator may transfer, and must repeat the community name in ' +
      'confirm_name. The new owner must be a moderator now: ownership never ' +
      'goes to someone who did not accept the moderator invitation. The ' +
      'former owner stays on as a moderator (the new owner may remove them); ' +
      'the new owner’s own moderator entry is dropped, since the creator ' +
      'holds every moderator power. Records an ownership_transferred ' +
      'moderation-log entry and notifies the new owner ' +
      '(community_ownership_transferred). Afterwards this community no ' +
      'longer blocks the former owner’s account deletion.',
  })
  @ApiAuthenticated({
    forbidden: 'Only the community creator may transfer the community.',
  })
  @ApiRouteParam('name', 'communityName', 'Exact community name.')
  @ApiNoContentResponse({ description: 'Ownership is transferred.' })
  @ApiErrorResponses({
    400: 'Invalid community name or username, a missing or mismatched confirm_name, an unknown property, or the caller as the new owner.',
    404: 'Community not found, deleted or suspended; or the new owner is unknown or deleted.',
    409: 'The new owner is not a moderator of the community, is suspended or banned from the platform, or is banned from the community.',
  })
  transfer(
    @Param('name', new SafeRouteParamPipe('communityName')) name: string,
    @Body() body: TransferCommunityDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    return this.communitiesService.transferOwnership(
      name,
      body,
      request.user.id,
    );
  }

  // Public: the figures a community advertises about itself. No time range:
  // an open range would make a public route an arbitrary aggregation service
  // over the whole content history; /admin/analytics is where ranges live.
  @Get(':name/stats')
  @UseGuards(NoQueryParamsGuard, OptionalAuthGuard)
  @ApiOperation({
    summary: 'Get community statistics',
    description:
      'Public, except for a private community: members only. Point-in-time ' +
      'counts plus fixed 7-day activity windows on the database clock; ' +
      'takes no query parameters. Counts only.',
  })
  @ApiRouteParam('name', 'communityName', 'Exact community name.')
  @ApiOkResponse({ type: CommunityStatsResponse })
  @ApiErrorResponses({
    400: 'Invalid community name, or any query parameter.',
    403: `The community is private and the caller is not a member (\`{ "reason": "private_community" }\`).`,
    404: 'Community not found.',
  })
  getStats(
    @Param('name', new SafeRouteParamPipe('communityName')) name: string,
    @Req() request?: OptionallyAuthenticatedRequest,
  ) {
    return this.communityStatsService.get(name, request?.user?.id);
  }

  @Post(':name/subscribe')
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Subscribe to a community',
    description:
      'Idempotent. Public communities only: a restricted or private one is ' +
      'joined through POST /communities/{name}/join-requests (its creator ' +
      'and moderators may subscribe directly). Refused for an account ' +
      'banned from the community; leaving (DELETE) never is.',
  })
  @ApiAuthenticated({
    forbidden: `The caller has not accepted the community's current rules, or the community is joined by request (\`{ "reason": "join_request_required" }\`). ${COMMUNITY_BANNED_FORBIDDEN_DOC}`,
  })
  @ApiRouteParam('name', 'communityName', 'Exact community name.')
  @ApiNoContentResponse({ description: 'The user is subscribed.' })
  @ApiErrorResponses({
    400: 'Invalid community name.',
    404: 'Community not found.',
  })
  subscribe(
    @Param('name', new SafeRouteParamPipe('communityName')) name: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    return this.communitiesService.subscribe(name, request.user.id);
  }

  @Get(':name/subscription')
  @UseGuards(AuthGuard)
  @ApiOperation({
    summary: 'Get your subscription to a community',
    description:
      'Answers 200 with subscribed: false when not subscribed; 404 is ' +
      'reserved for an unknown community.',
  })
  @ApiAuthenticated()
  @ApiRouteParam('name', 'communityName', 'Exact community name.')
  @ApiOkResponse({ type: SubscriptionStatusResponse })
  @ApiErrorResponses({
    400: 'Invalid community name.',
    404: 'Community not found.',
  })
  findSubscription(
    @Param('name', new SafeRouteParamPipe('communityName')) name: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.communitiesService.getSubscription(name, request.user.id);
  }

  @Get(':name/notification-preferences')
  @UseGuards(AuthGuard)
  @ApiOperation({
    summary: 'Get your notification preferences for a community',
    description:
      'Returns the effective settings; a community you never configured ' +
      'reports the defaults. Notifications are delivered only while ' +
      'subscribed.',
  })
  @ApiAuthenticated()
  @ApiRouteParam('name', 'communityName', 'Exact community name.')
  @ApiOkResponse({ type: NotificationPreferencesResponse })
  @ApiErrorResponses({
    400: 'Invalid community name.',
    404: 'Community not found.',
  })
  getNotificationPreferences(
    @Param('name', new SafeRouteParamPipe('communityName')) name: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.notificationPreferencesService.get(name, request.user.id);
  }

  @Put(':name/notification-preferences')
  @UseGuards(AuthGuard)
  @ApiOperation({
    summary: 'Replace your notification preferences for a community',
    description:
      'Idempotent. Allowed without membership: the setting is stored but ' +
      'has no effect until you subscribe.',
  })
  @ApiAuthenticated()
  @ApiRouteParam('name', 'communityName', 'Exact community name.')
  @ApiOkResponse({ type: NotificationPreferencesResponse })
  @ApiErrorResponses({
    400: 'Invalid community name or preference data.',
    404: 'Community not found.',
  })
  updateNotificationPreferences(
    @Param('name', new SafeRouteParamPipe('communityName')) name: string,
    @Body() body: UpdateNotificationPreferencesDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.notificationPreferencesService.update(
      name,
      request.user.id,
      body,
    );
  }

  @Delete(':name/subscribe')
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Unsubscribe from a community',
    description: 'Idempotent.',
  })
  @ApiAuthenticated()
  @ApiRouteParam('name', 'communityName', 'Exact community name.')
  @ApiNoContentResponse({ description: 'The user is not subscribed.' })
  @ApiErrorResponses({
    400: 'Invalid community name.',
    404: 'Community not found.',
  })
  unsubscribe(
    @Param('name', new SafeRouteParamPipe('communityName')) name: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    return this.communitiesService.unsubscribe(name, request.user.id);
  }

  // Public governance information: who removed a post, whom to ask. A public
  // list is also a target list, but an unnameable moderator is worse, and
  // their actions are attributable through the moderation log.
  @Get(':name/moderators')
  @UseGuards(OptionalAuthGuard)
  @ApiOperation({
    summary: 'List the people who run a community',
    description:
      'Public, except for a private community: members only. The creator ' +
      'is a separate top-level object on every page; ' +
      'items, total and paging cover appointed moderators only, oldest ' +
      'appointment first. Deleted accounts are omitted.',
  })
  @ApiRouteParam('name', 'communityName', 'Exact community name.')
  @ApiOkResponse({ type: CommunityModeratorListResponse })
  @ApiErrorResponses({
    400: 'Invalid community name or query parameters.',
    403: `The community is private and the caller is not a member (\`{ "reason": "private_community" }\`).`,
    404: 'Community not found.',
  })
  listModerators(
    @Param('name', new SafeRouteParamPipe('communityName')) name: string,
    @Query() query: ListCommunityModeratorsDto,
    @Req() request?: OptionallyAuthenticatedRequest,
  ) {
    return this.communitiesService.listModerators(
      name,
      query,
      request?.user?.id,
    );
  }

  // A roster is a bulk extract of who belongs where, so only the people who
  // moderate the community may read it. The global read rate limits apply;
  // with limit capped at 100 no dedicated bucket is needed.
  @Get(':name/members')
  @UseGuards(AuthGuard)
  @ApiOperation({
    summary: 'List the members of a community',
    description:
      'Only the community creator and its moderators; platform ' +
      'administrators are not granted access. Lists subscriptions, newest ' +
      'first by default. An unknown community answers 404 before any 403.',
  })
  @ApiAuthenticated({
    forbidden:
      'Only the community creator or a moderator may list its members.',
  })
  @ApiRouteParam('name', 'communityName', 'Exact community name.')
  @ApiOkResponse({ type: CommunityMemberListResponse })
  @ApiErrorResponses({
    400: 'Invalid community name or query parameters.',
    404: 'Community not found.',
  })
  listMembers(
    @Param('name', new SafeRouteParamPipe('communityName')) name: string,
    @Query() query: ListCommunityMembersDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.communitiesService.listMembers(name, request.user.id, query);
  }

  @Delete(':name/moderators')
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Remove a moderator',
    description:
      'Only the community creator may remove. Idempotent; a removal is ' +
      'logged as moderator_removed. Moderators are added only by accepting ' +
      'an invitation (POST /communities/{name}/moderators/invites). A ' +
      'moderator steps down on their own with DELETE ' +
      '/communities/{name}/moderators/me.',
  })
  @ApiAuthenticated({ forbidden: 'The caller is not the community creator.' })
  @ApiRouteParam('name', 'communityName', 'Exact community name.')
  @ApiNoContentResponse({ description: 'The user is not a moderator.' })
  @ApiErrorResponses({
    400: 'Invalid community name or username.',
    404: 'Community not found.',
  })
  removeModerator(
    @Param('name', new SafeRouteParamPipe('communityName')) name: string,
    @Body() body: ManageModeratorDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    return this.communitiesService.removeModerator(
      name,
      body.username,
      request.user.id,
    );
  }
}
