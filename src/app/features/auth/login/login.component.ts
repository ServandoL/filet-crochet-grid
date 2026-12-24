import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { email, form, FormField, FormRoot, required } from '@angular/forms/signals';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';

@Component({
  selector: 'app-login',
  imports: [FormRoot, FormField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './login.component.html',
})
export class LoginComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly titleService = inject(Title);

  private readonly model = signal({ email: '', password: '' });
  /** Submitting marks every field touched and calls logIn only when the form is valid. */
  readonly form = form(
    this.model,
    (p) => {
      required(p.email);
      email(p.email);
      required(p.password);
    },
    { submission: { action: () => this.logIn() } },
  );

  readonly apiError = signal<string | null>(null);

  ngOnInit(): void {
    this.titleService.setTitle('Log In — Filet Crochet Grid');
  }

  fieldInvalid(field: 'email' | 'password'): boolean {
    const state = this.form[field]();
    return state.invalid() && (state.dirty() || state.touched());
  }

  /** The form stays `submitting()` (button disabled) until the patterns page has opened. */
  private async logIn(): Promise<void> {
    this.apiError.set(null);
    const { email, password } = this.model();
    try {
      await firstValueFrom(this.auth.login(email, password));
      await this.router.navigate(['/patterns']);
    } catch (error) {
      const message = error instanceof HttpErrorResponse ? error.error?.message : null;
      this.apiError.set(typeof message === 'string' ? message : 'Invalid email or password.');
    }
  }
}
