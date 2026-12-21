import { ApplicationConfig, ErrorHandler, mergeApplicationConfig } from '@angular/core';
import { provideServerRendering, withRoutes } from '@angular/ssr';
import { appConfig } from './app.config';
import { serverRoutes } from './app.routes.server';
import { provideInternalApi } from './core/rendering/internal-api';
import { ServerErrorHandler } from './core/rendering/server-error-handler';

export const serverConfig: ApplicationConfig = mergeApplicationConfig(appConfig, {
  providers: [
    provideServerRendering(withRoutes(serverRoutes)),
    provideInternalApi(),
    { provide: ErrorHandler, useClass: ServerErrorHandler },
  ],
});
