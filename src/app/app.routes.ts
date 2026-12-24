import { Routes } from '@angular/router';
import { HELP_ROUTE, SETTINGS_ROUTE, ShellRouteData } from '@home/ui';
import { authGuard } from './core/guards/auth.guard';
import { loginRedirectGuard } from './core/guards/login-redirect.guard';
import { unsavedChangesGuard } from './features/editor/guards/unsaved-changes.guard';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [loginRedirectGuard],
    loadComponent: () =>
      import('./features/auth/login/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'patterns',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/patterns/pattern-list/pattern-list.component').then(
        (m) => m.PatternListComponent,
      ),
  },
  {
    path: 'patterns/new',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/patterns/pattern-create/pattern-create.component').then(
        (m) => m.PatternCreateComponent,
      ),
  },
  {
    path: 'patterns/:id',
    canActivate: [authGuard],
    canDeactivate: [unsavedChangesGuard],
    // The grid scrolls itself under sticky row/column numbers; collapse the shell to give it room.
    data: { shellLayout: 'fill', shellCollapsed: true } satisfies ShellRouteData,
    loadComponent: () =>
      import('./features/editor/grid-editor/grid-editor.component').then(
        (m) => m.GridEditorComponent,
      ),
  },
  {
    path: 'counters',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/counters/counter-list/counter-list.component').then(
        (m) => m.CounterListComponent,
      ),
  },
  {
    path: 'counters/:id',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/counters/counter/counter.component').then((m) => m.CounterComponent),
  },
  SETTINGS_ROUTE,
  HELP_ROUTE,
  { path: '', redirectTo: 'patterns', pathMatch: 'full' },
  { path: '**', redirectTo: 'patterns' },
];
