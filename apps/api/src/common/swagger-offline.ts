import { NestFactory } from '@nestjs/core';
import type { OpenAPIObject } from '@nestjs/swagger';
import { AppModule } from '../app.module';
import { createOpenApiDocument } from './swagger';

// The document of GET /docs/openapi.json without a running API. Preview mode
// instantiates no provider, so it needs no database, Redis or configuration.
export async function createOfflineOpenApiDocument(): Promise<OpenAPIObject> {
  const app = await NestFactory.create(AppModule, {
    preview: true,
    logger: ['error'],
    abortOnError: false,
  });
  return createOpenApiDocument(app);
}
