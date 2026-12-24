import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { Pattern } from '../../../core/models/pattern.model';
import { PatternCreateComponent } from './pattern-create.component';

const BASE = '/filet-crochet-api/api/patterns';

function pattern(name: string, rows: number, cols: number): Pattern {
  return {
    _id: 'p9',
    name,
    rows,
    cols,
    cells: [],
    createdAt: '2026-12-23T10:00:00',
    updatedAt: '2026-12-23T10:00:00',
  };
}

describe('PatternCreateComponent', () => {
  let fixture: ComponentFixture<PatternCreateComponent>;
  let http: HttpTestingController;
  let router: Router;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PatternCreateComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(PatternCreateComponent);
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  const root = () => fixture.nativeElement as HTMLElement;
  const text = () => root().textContent ?? '';

  function type(id: string, value: string) {
    const input = root().querySelector(`#${id}`) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  /** Submits the form the way a browser does; true if the page would reload. */
  function submitForm(): boolean {
    const submit = new Event('submit', { cancelable: true });
    root().querySelector('form')!.dispatchEvent(submit);
    fixture.detectChanges();
    return !submit.defaultPrevented;
  }

  it('creates the pattern from the form and opens it to edit, without reloading the page', async () => {
    type('name', 'Rose border');
    type('rows', '12');
    expect(submitForm()).toBe(false);
    const create = http.expectOne({ url: BASE, method: 'POST' });
    expect(create.request.body).toEqual(
      expect.objectContaining({ name: 'Rose border', rows: 12, cols: 30, cells: [] }),
    );
    create.flush(pattern('Rose border', 12, 30));
    await vi.waitFor(() =>
      expect(router.navigate).toHaveBeenCalledWith(['/patterns', 'p9'], {
        queryParams: { mode: 'edit' },
      }),
    );
  });

  it('refuses a missing name and sizes that are not positive whole numbers', () => {
    type('rows', '0');
    type('cols', '2.5');
    submitForm();
    http.expectNone({ url: BASE, method: 'POST' });
    expect(text()).toContain('Name is required.');
    expect(root().querySelector('#rows-error')?.textContent).toContain(
      'Must be a positive whole number.',
    );
    expect(root().querySelector('#cols-error')?.textContent).toContain(
      'Must be a positive whole number.',
    );
  });

  it('says a size is required when its input is empty', () => {
    type('name', 'Rose border');
    type('rows', '');
    submitForm();
    http.expectNone({ url: BASE, method: 'POST' });
    expect(root().querySelector('#rows-error')?.textContent).toContain('Required.');
    expect(root().querySelector('#cols-error')).toBeNull();
  });

  it('shows the API’s message when creating fails, and can be sent again', async () => {
    type('name', 'Rose border');
    submitForm();
    http
      .expectOne({ url: BASE, method: 'POST' })
      .flush({ message: 'Pattern name cannot be blank' }, { status: 400, statusText: 'Bad Request' });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text()).toContain('Pattern name cannot be blank');
    });
    submitForm();
    http.expectOne({ url: BASE, method: 'POST' }).flush(pattern('Rose border', 20, 30));
    await vi.waitFor(() => expect(router.navigate).toHaveBeenCalled());
  });
});
