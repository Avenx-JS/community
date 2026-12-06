import { ApiProperty } from '@nestjs/swagger';
import {
  CHECK_STATUSES,
  READINESS_STATUSES,
  type CheckStatus,
  type QueueCheck,
  type ReadinessReport,
  type ReadinessStatus,
  type TimedCheck,
} from './health.service';

const CHECK_STATUS_DESCRIPTION =
  '`ok`: reachable. `down`: unreachable, failed or timed out. `skipped`: not ' +
  'configured, the API runs on its in-memory fallbacks.';

export class TimedCheckResponse implements TimedCheck {
  @ApiProperty({ enum: CHECK_STATUSES, description: CHECK_STATUS_DESCRIPTION })
  status!: CheckStatus;

  @ApiProperty({
    type: 'integer',
    nullable: true,
    description:
      'Milliseconds the check took, up to the timeout. Null when the check was not run.',
  })
  latency_ms!: number | null;
}

export class QueueCheckResponse implements QueueCheck {
  @ApiProperty({ enum: CHECK_STATUSES, description: CHECK_STATUS_DESCRIPTION })
  status!: CheckStatus;
}

export class ReadinessChecksResponse implements Readonly<
  ReadinessReport['checks']
> {
  @ApiProperty({
    type: TimedCheckResponse,
    description: 'SELECT 1 on the connection pool. Required.',
  })
  mysql!: TimedCheckResponse;

  @ApiProperty({
    type: TimedCheckResponse,
    description:
      'PING on the shared client. Optional unless HEALTH_REDIS_REQUIRED=true.',
  })
  redis!: TimedCheckResponse;

  @ApiProperty({
    type: QueueCheckResponse,
    description:
      'A read on the email and data export BullMQ connections. Optional.',
  })
  queues!: QueueCheckResponse;
}

export class ReadinessResponse implements ReadinessReport {
  @ApiProperty({
    enum: READINESS_STATUSES,
    description:
      '`ok`: every check passed or was skipped. `degraded`: an optional ' +
      'dependency is down and the API runs on its fallbacks (HTTP 200). ' +
      '`down`: a required dependency is down, or the instance is shutting ' +
      'down (HTTP 503).',
  })
  status!: ReadinessStatus;

  @ApiProperty({ type: ReadinessChecksResponse })
  checks!: ReadinessChecksResponse;
}
