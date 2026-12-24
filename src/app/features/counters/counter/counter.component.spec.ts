import { afterEach, beforeEach, describe, expect, it, MockInstance, vi } from 'vitest';
import { submit } from '@angular/forms/signals';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  TestRequest,
} from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { ToastService } from '@home/ui';
import { HouseholdChange, HouseholdEvents } from '@home/ui/realtime';
import { filter, Subject } from 'rxjs';
import { Counter } from '../../../core/models/counter.model';
import { CounterComponent } from './counter.component';

const BASE = '/filet-crochet-api/api/counters';

function counter(count: number, title = 'Blue scarf'): Counter {
  return {
    _id: 'c1',
    title,
    count,
    createdAt: '2026-12-15T10:00:00',
    updatedAt: '2026-12-15T10:00:00',
  };
}

/** Types into the form's input and submits it the way a browser does; true if the page would reload. */
function submitForm(root: HTMLElement, value: string): boolean {
  const input = root.querySelector('form input') as HTMLInputElement;
  input.value = value;
  input.dispatchEvent(new Event('input'));
  const submit = new Event('submit', { cancelable: true });
  root.querySelector('form')!.dispatchEvent(submit);
  return !submit.defaultPrevented;
}

describe('CounterComponent', () => {
  let fixture: ComponentFixture<CounterComponent>;
  let http: HttpTestingController;
  let toast: { success: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let changes: Subject<HouseholdChange>;
  let resync: Subject<void>;
  let router: Router;

  beforeEach(async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    toast = { success: vi.fn(), error: vi.fn() };
    changes = new Subject();
    resync = new Subject();
    await TestBed.configureTestingModule({
      imports: [CounterComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ToastService, useValue: toast },
        {
          provide: HouseholdEvents,
          useValue: {
            changes,
            resync,
            on: (resource: string) => changes.pipe(filter((c) => c.resource === resource)),
          },
        },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(CounterComponent);
    fixture.componentRef.setInput('id', 'c1');
    fixture.detectChanges();
    http.expectOne(`${BASE}/c1`).flush(counter(4));
    fixture.detectChanges();
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  const page = () => fixture.componentInstance;
  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';
  const button = (label: string) =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      `button[aria-label="${label}"]`,
    )!;
  const steps = (): TestRequest[] => http.match(`${BASE}/c1/step`);

  it('shows the title and the count', () => {
    expect(text()).toContain('Blue scarf');
    expect(text()).toContain('4');
    expect(text()).toContain('rows');
    // jsdom has no wake lock, so no promise that the screen stays on.
    expect(text()).not.toContain('Screen stays on');
  });

  it('counts a tap at once, before the server answers', () => {
    button('+1, add one row').click();
    fixture.detectChanges();
    expect(page().count()).toBe(5);
    const [step] = steps();
    expect(step.request.method).toBe('POST');
    expect(step.request.body).toEqual({ delta: 1 });
    step.flush(counter(5));
    expect(page().count()).toBe(5);
  });

  it('sends taps one after another and shows the server’s count once all are answered', () => {
    page().increment();
    page().increment();
    page().increment();
    expect(page().count()).toBe(7);

    // One request at a time, in order.
    let [first] = steps();
    expect(steps()).toHaveLength(0);
    first.flush(counter(5));
    expect(page().count()).toBe(7);
    [first] = steps();
    first.flush(counter(6));
    [first] = steps();
    // Another device tapped too: the server's count wins once nothing is waiting.
    first.flush(counter(8));
    expect(page().count()).toBe(8);
  });

  it('takes one away, and not below zero', () => {
    page().decrement();
    steps()[0].flush(counter(3));
    expect(page().count()).toBe(3);

    page().count.set(0);
    fixture.detectChanges();
    expect(button('−1, take one row away').disabled).toBe(true);
    page().decrement();
    expect(steps()).toHaveLength(0);
    expect(page().count()).toBe(0);
  });

  it('puts back the server’s count when a tap fails', () => {
    page().increment();
    page().increment();
    steps()[0].flush('down', { status: 503, statusText: 'Unavailable' });
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('Couldn’t save that count. Try again.');
    steps()[0].flush('down', { status: 503, statusText: 'Unavailable' });
    expect(toast.error).toHaveBeenCalledTimes(1);

    http.expectOne(`${BASE}/c1`).flush(counter(4));
    expect(page().count()).toBe(4);
  });

  it('goes back to the list when the counter was deleted elsewhere', () => {
    page().increment();
    steps()[0].flush(null, { status: 404, statusText: 'Not Found' });
    expect(toast.error).toHaveBeenCalledWith('This counter was deleted on another device.');
    expect(router.navigate).toHaveBeenCalledWith(['/counters']);
  });

  it('reloads when another device changes the count, but not while taps are on their way', () => {
    changes.next({ resource: 'counters', action: 'updated', id: 'c1' });
    vi.advanceTimersByTime(300);
    http.expectOne(`${BASE}/c1`).flush(counter(9));
    expect(page().count()).toBe(9);

    // Another counter's change is ignored.
    changes.next({ resource: 'counters', action: 'updated', id: 'c2' });
    vi.advanceTimersByTime(300);
    http.expectNone(`${BASE}/c1`);

    page().increment();
    changes.next({ resource: 'counters', action: 'updated', id: 'c1' });
    vi.advanceTimersByTime(300);
    http.expectNone(`${BASE}/c1`);
    steps()[0].flush(counter(11));
    expect(page().count()).toBe(11);

    resync.next();
    vi.advanceTimersByTime(300);
    http.expectOne(`${BASE}/c1`).flush(counter(11));
  });

  it('goes back to the list when another device deletes it', () => {
    changes.next({ resource: 'counters', action: 'deleted', id: 'c1' });
    expect(router.navigate).toHaveBeenCalledWith(['/counters']);
  });

  it('renames it and keeps the count being shown', async () => {
    page().increment();
    page().startRename();
    page().renameForm.title().value.set('  Red scarf ');
    const done = submit(page().renameForm);
    const rename = http.expectOne({ url: `${BASE}/c1`, method: 'PATCH' });
    expect(rename.request.body).toEqual({ title: 'Red scarf' });
    rename.flush(counter(4, 'Red scarf'));
    await done;
    fixture.detectChanges();
    expect(text()).toContain('Red scarf');
    expect(page().count()).toBe(5);
    steps()[0].flush(counter(5, 'Red scarf'));
  });

  it('renames from the form without reloading the page', async () => {
    page().startRename();
    fixture.detectChanges();
    expect(submitForm(fixture.nativeElement, 'Red scarf')).toBe(false);
    http.expectOne({ url: `${BASE}/c1`, method: 'PATCH' }).flush(counter(4, 'Red scarf'));
    await vi.waitFor(() => expect(page().renaming()).toBe(false));
  });

  it('refuses a blank title', () => {
    page().startRename();
    page().renameForm.title().value.set('   ');
    void submit(page().renameForm);
    http.expectNone({ url: `${BASE}/c1`, method: 'PATCH' });
    expect(page().titleInvalid()).toBe(true);
  });

  describe('reset', () => {
    let confirm: MockInstance<(message?: string) => boolean>;
    beforeEach(() => {
      confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    });
    afterEach(() => confirm.mockRestore());

    const setCounts = (): TestRequest[] => http.match({ url: `${BASE}/c1/count`, method: 'PUT' });
    const undo = () => toast.success.mock.calls.at(-1)![1].action.run();

    it('is in the ⋯ menu, between Rename and Delete', () => {
      button('More actions').click();
      fixture.detectChanges();
      const items = [
        ...(fixture.nativeElement as HTMLElement).querySelectorAll('[role="menuitem"]'),
      ].map((item) => item.textContent?.trim());
      expect(items).toEqual(['Rename', 'Reset count', 'Delete']);
    });

    it('can’t be chosen at zero', () => {
      page().count.set(0);
      button('More actions').click();
      fixture.detectChanges();
      const reset = [
        ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
          '[role="menuitem"]',
        ),
      ].find((item) => item.textContent?.includes('Reset'))!;
      expect(reset.disabled).toBe(true);
      page().reset();
      expect(confirm).not.toHaveBeenCalled();
      expect(setCounts()).toHaveLength(0);
    });

    it('asks first, showing the count, and does nothing when cancelled', () => {
      confirm.mockReturnValue(false);
      page().reset();
      expect(confirm).toHaveBeenCalledWith('Reset “Blue scarf” to 0? It’s on 4 rows now.');
      expect(setCounts()).toHaveLength(0);
      expect(page().count()).toBe(4);
    });

    it('sets the count to 0 and offers Undo once saved', () => {
      page().reset();
      expect(page().count()).toBe(0);
      const [reset] = setCounts();
      expect(reset.request.body).toEqual({ count: 0 });
      expect(toast.success).not.toHaveBeenCalled();
      reset.flush(counter(0));
      expect(toast.success).toHaveBeenCalledWith('“Blue scarf” reset to 0.', {
        action: { label: 'Undo', run: expect.any(Function) },
      });

      undo();
      expect(page().count()).toBe(4);
      const [back] = setCounts();
      expect(back.request.body).toEqual({ count: 4 });
      back.flush(counter(4));
      expect(page().count()).toBe(4);
    });

    it('goes in line after taps already sent', () => {
      page().increment();
      page().reset();
      expect(confirm).toHaveBeenCalledWith('Reset “Blue scarf” to 0? It’s on 5 rows now.');
      expect(setCounts()).toHaveLength(0);
      steps()[0].flush(counter(5));
      expect(page().count()).toBe(0);
      setCounts()[0].flush(counter(0));
      expect(page().count()).toBe(0);

      undo();
      setCounts()[0].flush(counter(5));
      expect(page().count()).toBe(5);
    });

    it('offers no Undo when the reset fails, and shows the server’s count', () => {
      page().reset();
      setCounts()[0].flush('down', { status: 503, statusText: 'Unavailable' });
      expect(toast.success).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledWith('Couldn’t save that count. Try again.');
      http.expectOne(`${BASE}/c1`).flush(counter(4));
      expect(page().count()).toBe(4);
    });

    it('still undoes after leaving the page', () => {
      page().reset();
      setCounts()[0].flush(counter(0));
      fixture.destroy();
      undo();
      const [back] = setCounts();
      expect(back.request.body).toEqual({ count: 4 });
      back.flush(counter(4));
      expect(toast.success).toHaveBeenLastCalledWith('“Blue scarf” is back on 4.');
    });
  });

  it('deletes it after asking', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    page().delete();
    http.expectNone({ url: `${BASE}/c1`, method: 'DELETE' });

    confirm.mockReturnValue(true);
    page().delete();
    http
      .expectOne({ url: `${BASE}/c1`, method: 'DELETE' })
      .flush(null, { status: 204, statusText: 'No Content' });
    expect(toast.success).toHaveBeenCalledWith('Counter deleted.');
    expect(router.navigate).toHaveBeenCalledWith(['/counters']);
    confirm.mockRestore();
  });
});

describe('CounterComponent, for a counter that is gone', () => {
  it('says so', async () => {
    await TestBed.configureTestingModule({
      imports: [CounterComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn() } },
        {
          provide: HouseholdEvents,
          useValue: { changes: new Subject(), resync: new Subject(), on: () => new Subject() },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(CounterComponent);
    fixture.componentRef.setInput('id', 'gone');
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne(`${BASE}/gone`)
      .flush(null, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('This counter isn’t here any more.');
  });
});
