import { Routes } from '@angular/router';

export const accountRoutes: Routes = [
  {
    path: 'restricted',
    title: 'Restricted account | Avenx.js Community',
    loadComponent: () => import('./restricted').then((m) => m.Restricted),
  },
  {
    path: 'confirm-email',
    title: 'Confirm your email address | Avenx.js Community',
    loadComponent: () => import('./confirm-email').then((m) => m.ConfirmEmail),
  },
];
