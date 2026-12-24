import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { submit } from '@angular/forms/signals';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { provideIcons } from '@ng-icons/core';
import { heroHashtagSolid, heroPlusSolid } from '@ng-icons/heroicons/solid';
import { ToastService } from '@home/ui';
import { HouseholdChange, HouseholdEvents } from '@home/ui/realtime';
import { filter, Subject } from 'rxjs';
import { Counter } from '../../../core/models/counter.model';
import { CounterListComponent } from './counter-list.component';

const BASE = '/filet-crochet-api/api/counters';

function counter(id: string, title: string, count: number): Counter {
  return {
    _id: id,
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

describe('CounterListComponent', () => {
  let fixture: ComponentFixture<CounterListComponent>;
  let http: HttpTestingController;
  let toast: { success: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let changes: Subject<HouseholdChange>;
  let router: Router;

  beforeEach(async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    toast = { success: vi.fn(), error: vi.fn() };
    changes = new Subject();
    await TestBed.configureTestingModule({
      imports: [CounterListComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideIcons({ heroHashtagSolid, heroPlusSolid }),
        { provide: ToastService, useValue: toast },
        {
          provide: HouseholdEvents,
          useValue: {
            changes,
            resync: new Subject(),
            on: (resource: string) => changes.pipe(filter((c) => c.resource === resource)),
          },
        },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(CounterListComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  function load(counters: Counter[]) {
    http.expectOne(BASE).flush(counters);
    fixture.detectChanges();
  }

  it('lists the counters with their counts', () => {
    load([counter('c1', 'Blue scarf', 12), counter('c2', 'Hat', 1)]);
    const links = [...(fixture.nativeElement as HTMLElement).querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/counters/c1', '/counters/c2']);
    expect(links[0].textContent).toContain('Blue scarf');
    expect(links[0].textContent).toContain('12 rows');
    expect(links[1].textContent).toContain('1 row');
  });

  it('invites a first counter when there are none', () => {
    load([]);
    expect(text()).toContain('No counters yet.');
  });

  it('reloads when another device changes a counter', () => {
    load([counter('c1', 'Blue scarf', 12)]);
    changes.next({ resource: 'counters', action: 'updated', id: 'c1' });
    vi.advanceTimersByTime(300);
    load([counter('c1', 'Blue scarf', 13)]);
    expect(text()).toContain('13');
  });

  it('creates a counter and opens it', async () => {
    load([]);
    const list = fixture.componentInstance;
    list.startCreating();
    list.form.title().value.set('  Mittens ');
    const done = submit(list.form);
    const create = http.expectOne({ url: BASE, method: 'POST' });
    expect(create.request.body).toEqual({ title: 'Mittens' });
    create.flush(counter('c9', 'Mittens', 0));
    await done;
    expect(router.navigate).toHaveBeenCalledWith(['/counters', 'c9']);
  });

  it('creates a counter from the form without reloading the page', async () => {
    load([]);
    fixture.componentInstance.startCreating();
    fixture.detectChanges();
    expect(submitForm(fixture.nativeElement, 'Mittens')).toBe(false);
    http.expectOne({ url: BASE, method: 'POST' }).flush(counter('c9', 'Mittens', 0));
    await vi.waitFor(() => expect(router.navigate).toHaveBeenCalledWith(['/counters', 'c9']));
  });

  it('refuses a blank or too long title', () => {
    load([]);
    const list = fixture.componentInstance;
    list.startCreating();
    list.form.title().value.set('   ');
    void submit(list.form);
    list.form.title().value.set('x'.repeat(81));
    void submit(list.form);
    http.expectNone({ url: BASE, method: 'POST' });
    expect(list.titleInvalid()).toBe(true);
  });

  it('says when the household has too many counters', async () => {
    load([]);
    const list = fixture.componentInstance;
    list.startCreating();
    list.form.title().value.set('One more');
    const done = submit(list.form);
    http
      .expectOne({ url: BASE, method: 'POST' })
      .flush(
        { message: 'A household can have at most 200 counters' },
        { status: 409, statusText: 'Conflict' },
      );
    await done;
    expect(toast.error).toHaveBeenCalledWith(
      'A household can have at most 200 counters. Delete one to make room.',
    );
    expect(list.creating()).toBe(true);
  });
});
