/** A row counter: a project with a title and a count, shared by the household. */
export interface Counter {
  _id: string;
  title: string;
  count: number;
  createdAt: string;
  updatedAt: string;
}

/** Titles are 1 to 80 characters, as the API checks. */
export const COUNTER_TITLE_MAX = 80;
