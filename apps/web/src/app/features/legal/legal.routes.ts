import { Routes } from '@angular/router';

export const privacyRoutes: Routes = [
  {
    path: '',
    title: 'Privacy policy | Avenx.js Community',
    loadComponent: () => import('./privacy-policy').then((m) => m.PrivacyPolicy),
  },
];

export const termsRoutes: Routes = [
  {
    path: '',
    title: 'Terms of use | Avenx.js Community',
    loadComponent: () => import('./terms-of-use').then((m) => m.TermsOfUse),
  },
];
