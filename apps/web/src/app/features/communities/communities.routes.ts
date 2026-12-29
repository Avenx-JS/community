import { Routes } from '@angular/router';
import { signedInOnly } from '../../core/auth/guards';
import { CommunityPage } from './community-page';
import { CreateCommunity } from './create-community';
import { Directory } from './directory';

export const communitiesRoutes: Routes = [
  { path: '', title: 'Communities | Avenx.js Community', component: Directory },
  // The page sets its title from the loaded community.
  { path: ':name', title: 'Community | Avenx.js Community', component: CommunityPage },
];

export const createCommunityRoutes: Routes = [
  {
    path: '',
    title: 'Create a community | Avenx.js Community',
    canActivate: [signedInOnly],
    component: CreateCommunity,
  },
];
