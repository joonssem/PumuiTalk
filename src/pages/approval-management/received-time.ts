// 품의 관리 화면의 수신 시각을 한국 표준시 'YYYY-MM-DD 오전 hh:mm'으로 표기한다.
// 내보내기 파일의 수신 시각(정렬용 24시간제)은 src/export/approval-data.ts가 따로 정한다.
const kst = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export const UNKNOWN_RECEIVED_TIME = '미확인';

export function formatReceivedTime(value: string | null | undefined): string {
  const text = value?.trim();
  if (!text) return UNKNOWN_RECEIVED_TIME;
  const time = Date.parse(text);
  if (Number.isNaN(time)) return UNKNOWN_RECEIVED_TIME;
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    kst.formatToParts(new Date(time)).find(entry => entry.type === type)?.value ?? '';
  const hour = Number(part('hour'));
  const hour12 = String(hour % 12 === 0 ? 12 : hour % 12).padStart(2, '0');
  return `${part('year')}-${part('month')}-${part('day')} ${hour < 12 ? '오전' : '오후'} ${hour12}:${part('minute')}`;
}
