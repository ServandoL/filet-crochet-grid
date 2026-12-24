import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { form, FormField, FormRoot, maxLength, pattern, required } from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';
import { Title } from '@angular/platform-browser';
import {
  catchError,
  concatMap,
  debounceTime,
  filter,
  firstValueFrom,
  map,
  merge,
  of,
  Subject,
} from 'rxjs';
import { keepScreenAwake, ToastService } from '@home/ui';
import { HouseholdChange, HouseholdEvents } from '@home/ui/realtime';
import { CounterApiService } from '../../../core/services/counter-api.service';
import { Counter, COUNTER_TITLE_MAX } from '../../../core/models/counter.model';

/** What goes to the server, in order: a tap, or a count set outright (reset, or its undo). */
type CountChange = { step: 1 | -1 } | { set: number; saved?: () => void };
type StepResult = { ok: true; counter: Counter } | { ok: false; status: number };

/**
 * One row counter, for counting with the phone beside the work: a large +1 in thumb's reach, a
 * smaller −1 set apart from it, and the screen kept on.
 *
 * A tap changes the number at once. Taps go to the server one after another, so none is lost or
 * reordered; the server's count is shown once none is waiting. A failed tap puts the server's
 * count back. Another device's change reloads the counter, unless taps are still being sent.
 *
 * Reset sits in the ⋯ menu, away from the counting buttons, and asks first. It goes in line with
 * the taps, so a tap sent before it can't land after it, and once saved it offers Undo, which sets
 * the old count back.
 */
@Component({
  selector: 'app-counter',
  imports: [FormRoot, FormField, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './counter.component.html',
  host: {
    '(document:click)': 'closeMenuOutside($event)',
    '(document:keydown.escape)': 'closeMenu()',
  },
})
export class CounterComponent {
  private readonly api = inject(CounterApiService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly titleService = inject(Title);
  private readonly events = inject(HouseholdEvents);
  private destroyed = false;

  /** The counter's id, from the route. */
  readonly id = input.required<string>();

  readonly awake = keepScreenAwake();
  readonly counter = signal<Counter | null>(null);
  readonly missing = signal(false);
  /** The count as shown: the server's, plus taps it hasn't answered yet. */
  readonly count = signal(0);
  readonly rowsLabel = computed(() => (this.count() === 1 ? 'row' : 'rows'));

  readonly menuOpen = signal(false);
  readonly renaming = signal(false);
  private readonly renameModel = signal({ title: '' });
  /** [formRoot] submits through saveRename() and stops the browser reloading the page. */
  readonly renameForm = form(
    this.renameModel,
    (p) => {
      required(p.title);
      maxLength(p.title, COUNTER_TITLE_MAX);
      pattern(p.title, /\S/);
    },
    { submission: { action: () => this.saveRename() } },
  );
  readonly titleInvalid = computed(() => {
    const title = this.renameForm.title();
    return title.invalid() && (title.dirty() || title.touched());
  });

  private readonly menuRoot = viewChild<ElementRef<HTMLElement>>('menuRoot');
  private readonly taps = new Subject<CountChange>();
  /** Taps (and resets) sent and not yet answered. */
  private pending = 0;
  /** A tap failed in this run of taps: reload once they're all answered. */
  private failed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));

    effect(() => {
      const id = this.id();
      untracked(() => this.load(id));
    });

    this.taps
      .pipe(
        concatMap((change) =>
          ('step' in change
            ? this.api.step(this.id(), change.step)
            : this.api.setCount(this.id(), change.set)
          ).pipe(
            map((counter): StepResult => {
              if ('set' in change) change.saved?.();
              return { ok: true, counter };
            }),
            catchError((error: HttpErrorResponse) =>
              of<StepResult>({ ok: false, status: error.status }),
            ),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((result) => this.answered(result));

    const mine = filter((change: HouseholdChange) => change.id === this.id());
    this.events
      .on('counters')
      .pipe(mine, takeUntilDestroyed())
      .subscribe((change) => {
        if (change.action === 'deleted') this.gone('This counter was deleted on another device.');
      });
    merge(
      this.events.on('counters').pipe(
        mine,
        filter((c) => c.action === 'updated'),
      ),
      this.events.resync,
    )
      .pipe(debounceTime(250), takeUntilDestroyed())
      .subscribe(() => {
        if (this.pending === 0) this.load(this.id());
      });
  }

  // ---- counting ------------------------------------------------------------------------

  increment(): void {
    if (!this.counter()) return;
    this.count.update((n) => n + 1);
    this.send({ step: 1 });
  }

  decrement(): void {
    if (!this.counter() || this.count() <= 0) return;
    this.count.update((n) => n - 1);
    this.send({ step: -1 });
  }

  /** Asks, then sets the count to 0; once saved, a toast offers to put the old count back. */
  reset(): void {
    this.menuOpen.set(false);
    const c = this.counter();
    const previous = this.count();
    if (!c || previous === 0) return;
    const rows = previous === 1 ? '1 row' : `${previous} rows`;
    if (!window.confirm(`Reset “${c.title}” to 0? It’s on ${rows} now.`)) return;
    const id = c._id;
    this.count.set(0);
    this.send({
      set: 0,
      saved: () =>
        this.toast.success(`“${c.title}” reset to 0.`, {
          action: { label: 'Undo', run: () => this.undoReset(id, c.title, previous) },
        }),
    });
  }

  /**
   * Puts the count from before a reset back. From this counter's page it goes in line with the
   * taps; once the page is left (the toast can outlive it), straight to the server.
   */
  private undoReset(id: string, title: string, previous: number): void {
    if (this.destroyed || id !== this.id()) {
      this.api.setCount(id, previous).subscribe({
        next: () => this.toast.success(`“${title}” is back on ${previous}.`),
        error: () => this.toast.error('Couldn’t undo the reset. Try again.'),
      });
      return;
    }
    this.count.set(previous);
    this.send({ set: previous });
  }

  private send(change: CountChange): void {
    this.pending++;
    this.taps.next(change);
  }

  private answered(result: StepResult): void {
    this.pending--;
    if (result.ok) {
      this.counter.set(result.counter);
    } else if (result.status === 404) {
      this.gone('This counter was deleted on another device.');
      return;
    } else if (!this.failed) {
      this.failed = true;
      this.toast.error('Couldn’t save that count. Try again.');
    }
    if (this.pending > 0) return;
    if (this.failed) {
      this.failed = false;
      this.load(this.id());
    } else if (result.ok) {
      this.count.set(result.counter.count);
    }
  }

  // ---- rename and delete ---------------------------------------------------------------

  toggleMenu(): void {
    this.menuOpen.update((open) => !open);
  }

  startRename(): void {
    this.menuOpen.set(false);
    this.renameForm().reset({ title: this.counter()?.title ?? '' });
    this.renaming.set(true);
  }

  cancelRename(): void {
    this.renaming.set(false);
  }

  /** Runs only once the title is valid. */
  private async saveRename(): Promise<void> {
    try {
      const renamed = await firstValueFrom(
        this.api.renameCounter(this.id(), this.renameModel().title.trim()),
      );
      // Keep the count being shown: taps may still be on their way.
      this.counter.update((c) => (c ? { ...c, title: renamed.title } : renamed));
      this.setPageTitle(renamed.title);
      this.renaming.set(false);
    } catch {
      this.toast.error('Couldn’t rename the counter. Try again.');
    }
  }

  delete(): void {
    this.menuOpen.set(false);
    const c = this.counter();
    if (!c || !window.confirm(`Delete “${c.title}”? Its count can’t be brought back.`)) return;
    this.api.deleteCounter(c._id).subscribe({
      next: () => {
        this.toast.success('Counter deleted.');
        void this.router.navigate(['/counters']);
      },
      error: () => this.toast.error('Couldn’t delete the counter. Try again.'),
    });
  }

  protected closeMenuOutside(event: MouseEvent): void {
    if (this.menuOpen() && !this.menuRoot()?.nativeElement.contains(event.target as Node))
      this.menuOpen.set(false);
  }

  protected closeMenu(): void {
    this.menuOpen.set(false);
  }

  // ---- loading -------------------------------------------------------------------------

  private load(id: string): void {
    this.api.getCounter(id).subscribe({
      next: (counter) => {
        this.missing.set(false);
        this.counter.set(counter);
        // Taps sent since asking will bring a newer count.
        if (this.pending === 0) this.count.set(counter.count);
        this.setPageTitle(counter.title);
      },
      error: (error: HttpErrorResponse) => {
        if (error.status === 404) this.missing.set(true);
        else if (!this.counter()) this.toast.error('Couldn’t load the counter. Try again.');
      },
    });
  }

  private gone(message: string): void {
    this.toast.error(message);
    void this.router.navigate(['/counters']);
  }

  private setPageTitle(title: string): void {
    this.titleService.setTitle(`${title} — Counters`);
  }
}
