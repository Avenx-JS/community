import { Routes } from '@angular/router';
import { signedInOnly } from '../../core/auth/guards';

export const accountRoutes: Routes = [
  {
    path: 'restricted',
    title: 'Restricted account | Avenx.js Community',
    canActivate: [signedInOnly],
    loadComponent: () => import('./restricted').then((m) => m.Restricted),
  },
  {
    path: 'confirm-email',
    title: 'Confirm your email address | Avenx.js Community',
    canActivate: [signedInOnly],
    loadComponent: () => import('./confirm-email').then((m) => m.ConfirmEmail),
  },
];
