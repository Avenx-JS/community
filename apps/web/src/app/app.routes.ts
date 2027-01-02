import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    // Without 'full' the empty path matches every URL, and the home chunk
    // would load on unknown ones too.
    pathMatch: 'full',
    loadChildren: () => import('./features/home/home.routes').then((m) => m.homeRoutes),
  },
  {
    path: 'communities',
    loadChildren: () =>
      import('./features/communities/communities.routes').then((m) => m.communitiesRoutes),
  },
  {
    // Not below /communities: any name there belongs to a community.
    path: 'create-community',
    loadChildren: () =>
      import('./features/communities/communities.routes').then((m) => m.createCommunityRoutes),
  },
  {
    path: 'posts',
    loadChildren: () => import('./features/posts/posts.routes').then((m) => m.postsRoutes),
  },
  {
    // Not below /posts: any segment there belongs to a post ID.
    path: 'create-post',
    loadChildren: () => import('./features/posts/posts.routes').then((m) => m.createPostRoutes),
  },
  {
    path: 'search',
    loadChildren: () => import('./features/search/search.routes').then((m) => m.searchRoutes),
  },
  {
    path: 'users',
    loadChildren: () => import('./features/users/users.routes').then((m) => m.usersRoutes),
  },
  {
    path: 'auth',
    loadChildren: () => import('./features/auth/auth.routes').then((m) => m.authRoutes),
  },
  {
    path: 'account',
    loadChildren: () => import('./features/account/account.routes').then((m) => m.accountRoutes),
  },
  {
    path: 'notifications',
    loadChildren: () =>
      import('./features/notifications/notifications.routes').then((m) => m.notificationsRoutes),
  },
  {
    path: 'moderation',
    loadChildren: () =>
      import('./features/moderation/moderation.routes').then((m) => m.moderationRoutes),
  },
  {
    // Signing a native app in (the Avenx VS Code extension).
    path: 'authorize',
    loadChildren: () =>
      import('./features/authorize/authorize.routes').then((m) => m.authorizeRoutes),
  },
  {
    path: 'admin',
    loadChildren: () => import('./features/admin/admin.routes').then((m) => m.adminRoutes),
  },
  // Public, and linked on every page (layout/footer.ts).
  {
    path: 'privacy',
    loadChildren: () => import('./features/legal/legal.routes').then((m) => m.privacyRoutes),
  },
  {
    path: 'terms',
    loadChildren: () => import('./features/legal/legal.routes').then((m) => m.termsRoutes),
  },
  // Must stay last: it matches everything.
  {
    path: '**',
    title: 'Page not found | Avenx.js Community',
    loadComponent: () => import('./features/not-found/not-found').then((m) => m.NotFound),
  },
];
