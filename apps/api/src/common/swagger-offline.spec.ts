import { describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module';
import { MYSQL_POOL } from '../auth/auth.service';
import { createOpenApiDocument } from './swagger';
import { createOfflineOpenApiDocument } from './swagger-offline';

describe('createOfflineOpenApiDocument', () => {
  it('equals the document of the running API', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MYSQL_POOL)
      .useValue({})
      .compile();
    const app = moduleRef.createNestApplication();
    await app.init();
    const served = createOpenApiDocument(app);
    await app.close();

    const offline = await createOfflineOpenApiDocument();

    expect(Object.keys(offline.paths).length).toBeGreaterThan(100);
    expect(offline).toEqual(served);
  });
});
