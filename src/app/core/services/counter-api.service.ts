import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { Counter } from '../models/counter.model';

/** The household's row counters. */
@Injectable({ providedIn: 'root' })
export class CounterApiService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/api/counters`;

  getCounters() {
    return this.http.get<Counter[]>(this.base);
  }

  getCounter(id: string) {
    return this.http.get<Counter>(`${this.base}/${id}`);
  }

  createCounter(title: string) {
    return this.http.post<Counter>(this.base, { title });
  }

  renameCounter(id: string, title: string) {
    return this.http.patch<Counter>(`${this.base}/${id}`, { title });
  }

  /** Adds 1 or takes 1 away on the server, which never goes below zero. */
  step(id: string, delta: 1 | -1) {
    return this.http.post<Counter>(`${this.base}/${id}/step`, { delta });
  }

  /** Sets the count outright: 0 resets the counter, and the old count undoes a reset. */
  setCount(id: string, count: number) {
    return this.http.put<Counter>(`${this.base}/${id}/count`, { count });
  }

  deleteCounter(id: string) {
    return this.http.delete<void>(`${this.base}/${id}`);
  }
}
