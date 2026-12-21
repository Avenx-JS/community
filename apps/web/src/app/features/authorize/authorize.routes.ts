import { Routes } from '@angular/router';
import { signedInOnly } from '../../core/auth/guards';

export const authorizeRoutes: Routes = [
  // A guest goes through the login, which brings them back with the query.
  {
    path: 'vscode',
    title: 'Sign in to Avenx for VS Code | Avenx.js Community',
    canActivate: [signedInOnly],
    loadComponent: () => import('./authorize-app').then((m) => m.AuthorizeApp),
  },
];
