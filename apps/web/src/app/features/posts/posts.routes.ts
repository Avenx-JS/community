import { Routes } from '@angular/router';
import { signedInOnly } from '../../core/auth/guards';
import { PostPage } from './post-page';

// The page sets the title of the post once it has loaded.
export const postsRoutes: Routes = [
  { path: ':id', title: 'Post | Avenx.js Community', component: PostPage },
];

export const createPostRoutes: Routes = [
  {
    path: '',
    title: 'Create a post | Avenx.js Community',
    canActivate: [signedInOnly],
    loadComponent: () => import('./create-post').then((m) => m.CreatePost),
  },
];
