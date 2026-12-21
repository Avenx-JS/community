import { Routes } from '@angular/router';
import { AuthorizeApp } from './authorize/authorize-app';
import { Home } from './home/home';

export const routes: Routes = [
  { path: '', component: Home, pathMatch: 'full' },
  { path: 'authorize/vscode', component: AuthorizeApp, title: 'Sign in to Avenx for VS Code' },
];
