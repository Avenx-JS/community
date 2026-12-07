import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CommunitiesService } from './communities.service';
import { CommunitiesController } from './communities.controller';
import { CommunityBansController } from './community-bans.controller';
import { CommunityBanPolicyService } from './community-ban-policy.service';
import { CommunityBansService } from './community-bans.service';
import { CommunityModerationLogController } from './community-moderation-log.controller';
import { CommunityModerationLogService } from './community-moderation-log.service';
import { CommunityRemovalReasonsController } from './community-removal-reasons.controller';
import { CommunityRemovalReasonsService } from './community-removal-reasons.service';
import { CommunityRuleAcceptanceService } from './community-rule-acceptance.service';
import { CommunityRulesController } from './community-rules.controller';
import { CommunityRulesService } from './community-rules.service';
import { CommunityStatsService } from './community-stats.service';
import { CommunityUserNotesController } from './community-user-notes.controller';
import { CommunityUserNotesService } from './community-user-notes.service';
import { NotificationPreferencesService } from './notification-preferences.service';
import { SubscriptionsController } from './subscriptions.controller';
import { CommunityDiscoveryService } from './community-discovery.service';
import { CommunityFlairsService } from './community-flairs.service';
import { CommunityJoinRequestsService } from './community-join-requests.service';
import { CommunityModeratorInvitesService } from './community-moderator-invites.service';
import {
  CommunitySettingsController,
  OwnModeratorInvitesController,
  PostFlairController,
} from './community-settings.controller';
import { NameAvailabilityService } from '../common/name-availability.service';

@Module({
  imports: [AuthModule, DatabaseModule, NotificationsModule],
  providers: [
    CommunitiesService,
    NameAvailabilityService,
    CommunityBanPolicyService,
    CommunityBansService,
    CommunityDiscoveryService,
    CommunityFlairsService,
    CommunityJoinRequestsService,
    CommunityModeratorInvitesService,
    CommunityModerationLogService,
    CommunityRemovalReasonsService,
    CommunityRuleAcceptanceService,
    CommunityRulesService,
    CommunityStatsService,
    CommunityUserNotesService,
    NotificationPreferencesService,
  ],
  controllers: [
    CommunitiesController,
    CommunityBansController,
    CommunityModerationLogController,
    CommunityRemovalReasonsController,
    CommunityRulesController,
    CommunitySettingsController,
    CommunityUserNotesController,
    OwnModeratorInvitesController,
    PostFlairController,
    SubscriptionsController,
  ],
  exports: [
    CommunitiesService,
    CommunityBanPolicyService,
    CommunityModerationLogService,
    CommunityRemovalReasonsService,
    CommunityRuleAcceptanceService,
    CommunityUserNotesService,
  ],
})
export class CommunitiesModule {}
