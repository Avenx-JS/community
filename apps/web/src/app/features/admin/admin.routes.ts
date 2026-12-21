import { Routes } from '@angular/router';
import { signedInOnly } from '../../core/auth/guards';
import { Admin } from './admin';

export const adminRoutes: Routes = [
  {
    path: '',
    title: 'Administration | Avenx.js Community',
    canActivate: [signedInOnly],
    component: Admin,
  },
];
