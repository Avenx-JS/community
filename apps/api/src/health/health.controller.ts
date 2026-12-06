import { Controller, Get, Header, HttpStatus, Res } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { ReadinessResponse } from './health.responses';
import { HealthService, ReadinessReport } from './health.service';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get('ready')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Readiness check',
    description:
      'Whether this instance can serve requests: MySQL, Redis and the ' +
      'BullMQ queues, checked in parallel with a timeout each ' +
      '(HEALTH_CHECK_TIMEOUT_MS) and the result reused for ' +
      'HEALTH_CHECK_CACHE_MS. Like `GET /health`, exempt from API rate ' +
      'limiting. The body holds statuses and latencies only.',
  })
  @ApiOkResponse({
    type: ReadinessResponse,
    description: 'Ready: status is `ok` or `degraded`.',
  })
  @ApiServiceUnavailableResponse({
    type: ReadinessResponse,
    description:
      'Not ready: a required dependency is down, or the instance is shutting down.',
  })
  async getReadiness(
    @Res({ passthrough: true }) response: Response,
  ): Promise<ReadinessReport> {
    const report = await this.health.readiness();
    if (report.status === 'down') {
      response.status(HttpStatus.SERVICE_UNAVAILABLE);
    }
    return report;
  }
}
