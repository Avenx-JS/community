import { Routes } from '@angular/router';
import { UserProfile } from './user-profile';

// The page sets its title from the loaded profile.
export const usersRoutes: Routes = [
  { path: ':username', title: 'Profile | Avenx.js Community', component: UserProfile },
];
