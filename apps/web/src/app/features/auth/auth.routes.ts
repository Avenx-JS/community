import { Routes } from '@angular/router';
import { guestOnly } from '../../core/auth/guards';

export const authRoutes: Routes = [
  {
    path: 'login',
    title: 'Sign in | Avenx.js Community',
    canActivate: [guestOnly],
    loadComponent: () => import('./login').then((m) => m.Login),
  },
  {
    path: 'register',
    title: 'Create an account | Avenx.js Community',
    canActivate: [guestOnly],
    loadComponent: () => import('./register').then((m) => m.Register),
  },
  // Open to everyone: a signed-in user can have forgotten the password too.
  {
    path: 'forgot-password',
    title: 'Forgotten password | Avenx.js Community',
    loadComponent: () => import('./forgot-password').then((m) => m.ForgotPassword),
  },
  {
    path: 'reset-password',
    title: 'Choose a new password | Avenx.js Community',
    loadComponent: () => import('./reset-password').then((m) => m.ResetPassword),
  },
];
