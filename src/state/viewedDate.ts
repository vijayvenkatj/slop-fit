let viewed = '';

export function setViewedDate(date: string): void {
  viewed = date;
}

export function getViewedDate(fallback: string): string {
  return viewed || fallback;
}
