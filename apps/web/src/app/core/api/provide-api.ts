import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { EnvironmentProviders, makeEnvironmentProviders } from '@angular/core';
import { apiErrorInterceptor } from '../errors/api-error.interceptor';
import { provideApiConfiguration } from './generated/api-configuration';

// The generated client below /api: nginx and the development server strip the
// prefix (README.md, "Talking to the API").
export function provideApi(): EnvironmentProviders {
  return makeEnvironmentProviders([
    provideHttpClient(withInterceptors([apiErrorInterceptor])),
    provideApiConfiguration('/api'),
  ]);
}
