const seoulClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function approvalExportFilename(date: Date): string {
  const { year, month, day, hour, minute, second } = Object.fromEntries(
    seoulClock.formatToParts(date).map(({ type, value }) => [type, value]),
  );
  return `품의톡_품의자료_${year}${month}${day}_${hour}${minute}${second}.xlsx`;
}
