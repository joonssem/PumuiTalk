export const requestDepartments = {
  'grade-1': '1학년',
  'grade-2': '2학년',
  'grade-3': '3학년',
  'grade-4': '4학년',
  'grade-5': '5학년',
  'grade-6': '6학년',
  'academic-affairs': '교무부',
  'research': '연구부',
  'science': '과학부',
  'technology': '정보부',
  'library': '도서관',
  'administration': '행정실',
} as const;

export type RequestDepartment = keyof typeof requestDepartments;

export function isRequestDepartment(value: unknown): value is RequestDepartment {
  return typeof value === 'string' && Object.hasOwn(requestDepartments, value);
}

export function requestDepartmentLabel(value: unknown): string {
  if (isRequestDepartment(value)) return requestDepartments[value];
  // 고르지 않은 경우(값 없음)는 보내는 화면과 같은 '표시 안 함', 목록 밖 값은 신뢰하지 않고 '확인 필요'로 구분한다.
  return value === null || value === undefined || value === '' ? '표시 안 함' : '확인 필요';
}
