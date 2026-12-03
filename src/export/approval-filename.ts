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

function seoulStamp(date: Date): string {
  const { year, month, day, hour, minute, second } = Object.fromEntries(
    seoulClock.formatToParts(date).map(({ type, value }) => [type, value]),
  );
  return `${year}${month}${day}_${hour}${minute}${second}`;
}

export function approvalExportFilename(date: Date): string {
  return `품의톡_품의자료_${seoulStamp(date)}.xlsx`;
}

/** 에듀파인 품목내역 양식 파일 이름. */
export function edufineItemsFilename(date: Date): string {
  return `품의톡_에듀파인품목내역_${seoulStamp(date)}.xlsx`;
}
