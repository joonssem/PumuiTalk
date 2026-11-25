import React, { useId } from 'react';
import { isRequestDepartment, requestDepartments } from '../../../domain/purchase/request-department.ts';
import type { RequestDepartment } from '../../../domain/purchase/request-department.ts';

export type RequestDepartmentFieldProps = {
  value: RequestDepartment | null;
  onChange: (value: RequestDepartment | null) => void;
};

export function RequestDepartmentField({ value, onChange }: RequestDepartmentFieldProps) {
  const id = useId();
  const helpId = id + "-help";
  return <div className="field request-department-field">
    <label htmlFor={id}>요청 부서(선택)</label>
    <select id={id} aria-describedby={helpId} value={value ?? ''} onChange={event => {
      const choice = event.currentTarget.value;
      if (choice === '') onChange(null);
      else if (isRequestDepartment(choice)) onChange(choice);
    }}>
      <option value="">표시 안 함</option>
      {Object.entries(requestDepartments).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
    </select>
    <small id={helpId}>학년·부서만 선택할 수 있습니다. 이름이나 연락처는 입력하거나 보내지 않습니다. 선택하면 부서명과 코드가 메시지에 포함되고, 선택하지 않으면 포함되지 않습니다.</small>
  </div>;
}
