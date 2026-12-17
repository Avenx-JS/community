import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createOfflineOpenApiDocument } from './common/swagger-offline';

// npm run openapi: writes the OpenAPI document for client generation. Runs on
// the compiled code, because the DTO schemas come from the compiler plugin of
// nest-cli.json.
const FILE = join(__dirname, 'openapi.json');

async function main() {
  const document = await createOfflineOpenApiDocument();
  writeFileSync(FILE, `${JSON.stringify(document, null, 2)}\n`);
}

void main();
