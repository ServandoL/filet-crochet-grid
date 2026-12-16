import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  HostListener,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { catchError, concatMap, debounceTime, filter, map, merge, of, Subject } from 'rxjs';
import { keepScreenAwake, ToastService } from '@home/ui';
import { HouseholdChange, HouseholdEvents } from '@home/ui/realtime';
import { CounterApiService } from '../../../core/services/counter-api.service';
import { Counter, COUNTER_TITLE_MAX } from '../../../core/models/counter.model';

type StepResult = { ok: true; counter: Counter } | { ok: false; status: number };

/**
 * One row counter, for counting with the phone beside the work: a large +1 in thumb's reach, a
 * smaller −1 set apart from it, and the screen kept on.
 *
 * A tap changes the number at once. Taps go to the server one after another, so none is lost or
 * reordered; the server's count is shown once none is waiting. A failed tap puts the server's
 * count back. Another device's change reloads the counter, unless taps are still being sent.
 */
@Component({
  selector: 'app-counter',
  imports: [ReactiveFormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './counter.component.html',
})
export class CounterComponent {
  private readonly api = inject(CounterApiService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly titleService = inject(Title);
  private readonly events = inject(HouseholdEvents);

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
  readonly titleMax = COUNTER_TITLE_MAX;
  readonly titleControl = new FormControl('', {
    nonNullable: true,
    validators: [
      Validators.required,
      Validators.maxLength(COUNTER_TITLE_MAX),
      Validators.pattern(/\S/),
    ],
  });
  /** [formGroup] lets Angular handle submit; a bare <form> would reload the page. */
  readonly renameForm = new FormGroup({ title: this.titleControl });

  private readonly menuRoot = viewChild<ElementRef<HTMLElement>>('menuRoot');
  private readonly taps = new Subject<1 | -1>();
  /** Taps sent and not yet answered. */
  private pending = 0;
  /** A tap failed in this run of taps: reload once they're all answered. */
  private failed = false;

  constructor() {
    effect(() => {
      const id = this.id();
      untracked(() => this.load(id));
    });

    this.taps
      .pipe(
        concatMap((delta) =>
          this.api.step(this.id(), delta).pipe(
            map((counter): StepResult => ({ ok: true, counter })),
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
    this.send(1);
  }

  decrement(): void {
    if (!this.counter() || this.count() <= 0) return;
    this.count.update((n) => n - 1);
    this.send(-1);
  }

  private send(delta: 1 | -1): void {
    this.pending++;
    this.taps.next(delta);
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
    this.titleControl.reset(this.counter()?.title ?? '');
    this.renaming.set(true);
  }

  cancelRename(): void {
    this.renaming.set(false);
  }

  titleInvalid(): boolean {
    return this.titleControl.invalid && (this.titleControl.dirty || this.titleControl.touched);
  }

  saveRename(): void {
    this.titleControl.markAsTouched();
    if (this.titleControl.invalid) return;
    this.api.renameCounter(this.id(), this.titleControl.value.trim()).subscribe({
      next: (renamed) => {
        // Keep the count being shown: taps may still be on their way.
        this.counter.update((c) => (c ? { ...c, title: renamed.title } : renamed));
        this.setPageTitle(renamed.title);
        this.renaming.set(false);
      },
      error: () => this.toast.error('Couldn’t rename the counter. Try again.'),
    });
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

  @HostListener('document:click', ['$event'])
  protected closeMenuOutside(event: MouseEvent): void {
    if (this.menuOpen() && !this.menuRoot()?.nativeElement.contains(event.target as Node))
      this.menuOpen.set(false);
  }

  @HostListener('document:keydown.escape')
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
