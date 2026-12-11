export function getArgentinaDateParts(refDate: Date = new Date()): {
  year: number;
  month: number; // 1-12
  day: number;
  monthStr: string; // YYYY-MM
  dateStr: string; // YYYY-MM-DD
} {
  const dateStr = refDate.toLocaleDateString('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
  });
  const [y, m, d] = dateStr.split('-').map(Number);
  return {
    year: y,
    month: m,
    day: d,
    monthStr: `${y}-${String(m).padStart(2, '0')}`,
    dateStr,
  };
}

export function parseToUtcNoon(dString?: string | null): Date {
  let dateStr = '';

  if (!dString) {
    // Current date in Argentina timezone
    dateStr = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
  } else if (dString.includes('T')) {
    // Has time component, extract just the YYYY-MM-DD part
    dateStr = new Date(dString).toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
  } else {
    // Plain YYYY-MM-DD string
    dateStr = dString;
  }

  return new Date(`${dateStr}T12:00:00.000Z`);
}
