import { Routes } from '@angular/router';
import { PostPage } from './post-page';

// The page sets the title of the post once it has loaded.
export const postsRoutes: Routes = [
  { path: ':id', title: 'Post | Avenx.js Community', component: PostPage },
];
