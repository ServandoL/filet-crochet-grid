import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { form, FormField, FormRoot, min, required, validate } from '@angular/forms/signals';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { PatternApiService } from '../../../core/services/pattern-api.service';

/** Rows and columns are null while their inputs are empty. */
interface NewPattern {
  name: string;
  rows: number | null;
  cols: number | null;
}

@Component({
  selector: 'app-pattern-create',
  imports: [FormRoot, FormField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pattern-create.component.html',
})
export class PatternCreateComponent {
  private readonly api = inject(PatternApiService);
  private readonly router = inject(Router);

  private readonly model = signal<NewPattern>({ name: '', rows: 20, cols: 30 });
  /** Submitting marks every field touched and calls createPattern only when the form is valid. */
  readonly form = form(
    this.model,
    (p) => {
      required(p.name);
      for (const size of [p.rows, p.cols]) {
        required(size);
        min(size, 1);
        validate(size, ({ value }) => {
          const n = value();
          return n === null || Number.isInteger(n) ? undefined : { kind: 'integer' };
        });
      }
    },
    { submission: { action: () => this.createPattern() } },
  );

  readonly apiError = signal<string | null>(null);

  fieldInvalid(field: keyof NewPattern): boolean {
    const state = this.form[field]();
    return state.invalid() && (state.dirty() || state.touched());
  }

  onCancel(): void {
    void this.router.navigate(['/patterns']);
  }

  /** The form stays `submitting()` (button disabled) until the editor has opened. */
  private async createPattern(): Promise<void> {
    const { name, rows, cols } = this.model();
    if (rows === null || cols === null) return;
    this.apiError.set(null);
    try {
      const pattern = await firstValueFrom(this.api.createPattern({ name, rows, cols }));
      await this.router.navigate(['/patterns', pattern._id], { queryParams: { mode: 'edit' } });
    } catch (err) {
      const message = err instanceof HttpErrorResponse ? err.error?.message : null;
      this.apiError.set(
        typeof message === 'string' ? message : 'Could not create pattern. Try again.',
      );
    }
  }
}
