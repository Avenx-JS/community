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
  ApiAuthenticated,
  ApiErrorResponses,
  ApiRouteParam,
} from '../common/openapi';
import { SafeRouteParamPipe } from '../common/safe-route-param.pipe';
import {
  CommunityRemovalReasonListResponse,
  CommunityRemovalReasonResponse,
} from './communities.responses';
import { CommunityRemovalReasonsService } from './community-removal-reasons.service';
import {
  CreateCommunityRemovalReasonDto,
  ReorderCommunityRemovalReasonsDto,
  UpdateCommunityRemovalReasonDto,
} from './dto/community-removal-reason.dto';

const MODERATORS_ONLY =
  'The caller is not the community creator or one of its moderators.';

// Predefined removal reasons for a community. Used by moderators when removing
// posts and comments so authors receive consistent, rule-linked explanations.
@ApiTags('community-removal-reasons')
@Controller('communities')
@UseGuards(AuthGuard)
export class CommunityRemovalReasonsController {
  constructor(private readonly reasons: CommunityRemovalReasonsService) {}

  @Get(':name/removal-reasons')
  @ApiOperation({
    summary: 'List predefined removal reasons for a community',
    description: 'Creator and moderators only. Ordered by position ascending.',
  })
  @ApiAuthenticated({ forbidden: MODERATORS_ONLY })
  @ApiRouteParam('name', 'communityName', 'Exact community name.')
  @ApiOkResponse({ type: CommunityRemovalReasonListResponse })
  @ApiErrorResponses({
    400: 'Invalid community name.',
    404: 'Community not found.',
  })
  list(
    @Param('name', new SafeRouteParamPipe('communityName')) name: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.reasons.list(name, request.user.id);
  }

  @Post(':name/removal-reasons')
  @ApiOperation({
    summary: 'Create a predefined removal reason',
    description:
      'Creator and moderators only. Maximum 50 active reasons per community. ' +
      'Optionally links to a rule in the current published rules version.',
  })
  @ApiAuthenticated({ forbidden: MODERATORS_ONLY })
  @ApiRouteParam('name', 'communityName', 'Exact community name.')
  @ApiCreatedResponse({ type: CommunityRemovalReasonResponse })
  @ApiErrorResponses({
    400: 'Invalid body or rule_index not in current published rules.',
    404: 'Community not found.',
    409: 'Community has reached the maximum number of active removal reasons.',
  })
  create(
    @Param('name', new SafeRouteParamPipe('communityName')) name: string,
    @Body() body: CreateCommunityRemovalReasonDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.reasons.create(name, request.user.id, body);
  }

  @Put(':name/removal-reasons/order')
  @ApiOperation({
    summary: 'Reorder predefined removal reasons',
    description:
      'Creator and moderators only. Accepts the complete list of active ' +
      'removal reason IDs in the desired order.',
  })
  @ApiAuthenticated({ forbidden: MODERATORS_ONLY })
  @ApiRouteParam('name', 'communityName', 'Exact community name.')
  @ApiOkResponse({ type: CommunityRemovalReasonListResponse })
  @ApiErrorResponses({
    400: 'Invalid IDs or list does not match all active removal reasons.',
    404: 'Community not found.',
  })
  reorder(
    @Param('name', new SafeRouteParamPipe('communityName')) name: string,
    @Body() body: ReorderCommunityRemovalReasonsDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.reasons.reorder(name, request.user.id, body.ids);
  }

  @Patch(':name/removal-reasons/:id')
  @ApiOperation({
    summary: 'Update a predefined removal reason',
    description:
      'Creator and moderators only. Pass rule_index: null to unlink from a rule.',
  })
  @ApiAuthenticated({ forbidden: MODERATORS_ONLY })
  @ApiRouteParam('name', 'communityName', 'Exact community name.')
  @ApiRouteParam('id', 'id', 'Removal reason identifier.')
  @ApiOkResponse({ type: CommunityRemovalReasonResponse })
  @ApiErrorResponses({
    400: 'Invalid body, no fields to update, or invalid rule_index.',
    404: 'Community or removal reason not found.',
  })
  update(
    @Param('name', new SafeRouteParamPipe('communityName')) name: string,
    @Param('id', new SafeRouteParamPipe('id')) id: string,
    @Body() body: UpdateCommunityRemovalReasonDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.reasons.update(name, id, request.user.id, body);
  }

  @Delete(':name/removal-reasons/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete a predefined removal reason',
    description:
      'Creator and moderators only. Soft-deletes the reason so historical ' +
      'content removals keep their reference.',
  })
  @ApiAuthenticated({ forbidden: MODERATORS_ONLY })
  @ApiRouteParam('name', 'communityName', 'Exact community name.')
  @ApiRouteParam('id', 'id', 'Removal reason identifier.')
  @ApiNoContentResponse({ description: 'Removal reason deleted.' })
  @ApiErrorResponses({
    400: 'Invalid route parameters.',
    404: 'Community or removal reason not found.',
  })
  remove(
    @Param('name', new SafeRouteParamPipe('communityName')) name: string,
    @Param('id', new SafeRouteParamPipe('id')) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.reasons.remove(name, id, request.user.id);
  }
}
