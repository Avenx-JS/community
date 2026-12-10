import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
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
  ApiAuthenticated,
  ApiErrorResponses,
  ApiRouteParam,
} from '../common/openapi';
import { SafeRouteParamPipe } from '../common/safe-route-param.pipe';
import {
  CommunityUserNoteListResponse,
  CommunityUserNoteResponse,
} from './communities.responses';
import { CommunityUserNotesService } from './community-user-notes.service';
import {
  CreateCommunityUserNoteDto,
  ListCommunityUserNotesDto,
} from './dto/community-user-note.dto';

const MODERATORS_ONLY =
  'The caller is not the community creator or one of its moderators.';

// Moderator-only notes on accounts within one community.
// Never visible to the subject user or exported in /users/me/export.
@ApiTags('community-user-notes')
@Controller('communities')
@UseGuards(AuthGuard)
export class CommunityUserNotesController {
  constructor(private readonly notes: CommunityUserNotesService) {}

  @Get(':name/users/:username/notes')
  @ApiOperation({
    summary: 'List moderator notes for a user in a community',
    description:
      'Creator and moderators only: notes are never visible to the subject ' +
      'user or other communities, and are excluded from /users/me/export. ' +
      'Paged, newest first.',
  })
  @ApiAuthenticated({ forbidden: MODERATORS_ONLY })
  @ApiRouteParam('name', 'communityName', 'Exact community name.')
  @ApiRouteParam('username', 'username', 'Target user username.')
  @ApiOkResponse({ type: CommunityUserNoteListResponse })
  @ApiErrorResponses({
    400: 'Invalid route or query parameters.',
    404: 'Community or user not found.',
  })
  list(
    @Param('name', new SafeRouteParamPipe('communityName')) name: string,
    @Param('username', new SafeRouteParamPipe('username')) username: string,
    @Query() query: ListCommunityUserNotesDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.notes.list(name, username, request.user.id, query);
  }

  @Post(':name/users/:username/notes')
  @ApiOperation({
    summary: 'Add a moderator note on a user in a community',
    description:
      'Creator and moderators only. Optionally links to a post, comment, ' +
      'or modmail thread belonging to the same community. Logged as user_note_added.',
  })
  @ApiAuthenticated({ forbidden: MODERATORS_ONLY })
  @ApiRouteParam('name', 'communityName', 'Exact community name.')
  @ApiRouteParam('username', 'username', 'Target user username.')
  @ApiCreatedResponse({ type: CommunityUserNoteResponse })
  @ApiErrorResponses({
    400: 'Invalid body, unpaired context, or context not in this community.',
    404: 'Community or user not found.',
  })
  create(
    @Param('name', new SafeRouteParamPipe('communityName')) name: string,
    @Param('username', new SafeRouteParamPipe('username')) username: string,
    @Body() body: CreateCommunityUserNoteDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.notes.create(name, username, request.user.id, body);
  }

  @Delete(':name/users/:username/notes/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete a moderator note on a user',
    description:
      'Creator and moderators only. Soft-deletes the note; any current ' +
      'moderator of the community can delete a note. Logged as user_note_deleted.',
  })
  @ApiAuthenticated({ forbidden: MODERATORS_ONLY })
  @ApiRouteParam('name', 'communityName', 'Exact community name.')
  @ApiRouteParam('username', 'username', 'Target user username.')
  @ApiRouteParam('id', 'id', 'Note identifier.')
  @ApiNoContentResponse({ description: 'Note deleted.' })
  @ApiErrorResponses({
    400: 'Invalid route parameters.',
    404: 'Community, user, or note not found.',
  })
  remove(
    @Param('name', new SafeRouteParamPipe('communityName')) name: string,
    @Param('username', new SafeRouteParamPipe('username')) username: string,
    @Param('id', new SafeRouteParamPipe('id')) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.notes.remove(name, username, id, request.user.id);
  }
}
