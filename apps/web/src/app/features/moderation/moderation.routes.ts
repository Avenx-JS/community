import { Routes } from '@angular/router';
import { signedInOnly } from '../../core/auth/guards';
import { Moderation } from './moderation';

export const moderationRoutes: Routes = [
  {
    path: '',
    title: 'Moderation | Avenx.js Community',
    canActivate: [signedInOnly],
    component: Moderation,
  },
];
