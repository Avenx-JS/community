import { Routes } from '@angular/router';
import { signedInOnly } from '../../core/auth/guards';

export const notificationsRoutes: Routes = [
  {
    path: '',
    title: 'Notifications | Avenx.js Community',
    canActivate: [signedInOnly],
    loadComponent: () => import('./notifications-page').then((m) => m.NotificationsPage),
  },
];
