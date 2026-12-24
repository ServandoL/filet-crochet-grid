import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import {
  form,
  FormField,
  FormRoot,
  maxLength,
  pattern,
  required,
} from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { HttpErrorResponse } from '@angular/common/http';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  catchError,
  debounceTime,
  EMPTY,
  firstValueFrom,
  merge,
  of,
  startWith,
  switchMap,
} from 'rxjs';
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
  imports: [FormRoot, FormField, RouterLink, NgIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './counter-list.component.html',
})
export class CounterListComponent implements OnInit {
  private readonly api = inject(CounterApiService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly titleService = inject(Title);
  private readonly events = inject(HouseholdEvents);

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
  private readonly model = signal({ title: '' });
  /** [formRoot] submits through create() and stops the browser reloading the page. */
  readonly form = form(
    this.model,
    (p) => {
      required(p.title);
      maxLength(p.title, COUNTER_TITLE_MAX);
      pattern(p.title, /\S/);
    },
    { submission: { action: () => this.create() } },
  );
  readonly titleInvalid = computed(() => {
    const title = this.form.title();
    return title.invalid() && (title.dirty() || title.touched());
  });

  ngOnInit(): void {
    this.titleService.setTitle('Counters — Filet Crochet Grid');
  }

  startCreating(): void {
    this.form().reset({ title: '' });
    this.creating.set(true);
  }

  cancelCreating(): void {
    this.creating.set(false);
  }

  /** Creates the counter at 0 and opens it. Runs only once the title is valid. */
  private async create(): Promise<void> {
    try {
      const counter = await firstValueFrom(this.api.createCounter(this.model().title.trim()));
      this.creating.set(false);
      void this.router.navigate(['/counters', counter._id]);
    } catch (error) {
      const message =
        error instanceof HttpErrorResponse &&
        error.status === 409 &&
        typeof error.error?.message === 'string'
          ? error.error.message
          : null;
      this.toast.error(
        message ? `${message}. Delete one to make room.` : 'Couldn’t create the counter. Try again.',
      );
    }
  }
}
