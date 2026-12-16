import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { HttpErrorResponse } from '@angular/common/http';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, debounceTime, EMPTY, merge, of, startWith, switchMap } from 'rxjs';
import { NgIcon } from '@ng-icons/core';
import { ToastService } from '@home/ui';
import { HouseholdEvents } from '@home/ui/realtime';
import { CounterApiService } from '../../../core/services/counter-api.service';
import { Counter, COUNTER_TITLE_MAX } from '../../../core/models/counter.model';

/**
 * The household's row counters, the most recently used first, and New counter. Reloads when
 * another device changes a counter or the event stream reconnects.
 */
@Component({
  selector: 'app-counter-list',
  imports: [ReactiveFormsModule, RouterLink, NgIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './counter-list.component.html',
})
export class CounterListComponent implements OnInit {
  private readonly api = inject(CounterApiService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly titleService = inject(Title);
  private readonly events = inject(HouseholdEvents);

  readonly titleMax = COUNTER_TITLE_MAX;

  // null while loading, then the counters ([] if the first load fails; a failed reload keeps the list).
  private readonly counters$ = merge(
    of(undefined),
    merge(this.events.on('counters'), this.events.resync).pipe(debounceTime(250)),
  ).pipe(
    switchMap((_, i) =>
      this.api.getCounters().pipe(catchError(() => (i === 0 ? of([] as Counter[]) : EMPTY))),
    ),
    startWith(null),
  );
  private readonly result = toSignal(this.counters$);

  readonly loading = computed(() => this.result() === null);
  readonly counters = computed(() => this.result() ?? []);

  readonly creating = signal(false);
  readonly saving = signal(false);
  readonly title = new FormControl('', {
    nonNullable: true,
    validators: [
      Validators.required,
      Validators.maxLength(COUNTER_TITLE_MAX),
      Validators.pattern(/\S/),
    ],
  });
  /** [formGroup] lets Angular handle submit; a bare <form> would reload the page. */
  readonly form = new FormGroup({ title: this.title });

  ngOnInit(): void {
    this.titleService.setTitle('Counters — Filet Crochet Grid');
  }

  startCreating(): void {
    this.title.reset('');
    this.creating.set(true);
  }

  cancelCreating(): void {
    this.creating.set(false);
  }

  titleInvalid(): boolean {
    return this.title.invalid && (this.title.dirty || this.title.touched);
  }

  /** Creates the counter at 0 and opens it. */
  create(): void {
    this.title.markAsTouched();
    if (this.title.invalid || this.saving()) return;
    this.saving.set(true);
    this.api.createCounter(this.title.value.trim()).subscribe({
      next: (counter) => {
        this.saving.set(false);
        this.creating.set(false);
        void this.router.navigate(['/counters', counter._id]);
      },
      error: (error: HttpErrorResponse) => {
        this.saving.set(false);
        const message =
          error.status === 409 && typeof error.error?.message === 'string'
            ? error.error.message
            : null;
        this.toast.error(
          message
            ? `${message}. Delete one to make room.`
            : 'Couldn’t create the counter. Try again.',
        );
      },
    });
  }
}
