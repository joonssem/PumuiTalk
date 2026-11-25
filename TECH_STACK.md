# 기술 스택과 개발 환경

| 영역 | 현재 상태 또는 후보 |
| --- | --- |
| OS | Windows 10.0.26300.9974 |
| Node.js / npm | v26.13.1 / 11.20.0 실행 확인 |
| Git | 2.56.1.windows.1 실행 확인 |
| 웹 프로토타입 | React, TypeScript, Vite 후보. 도입 전 선택한 버전의 Node 호환성 확인 |
| 테스트 | Vitest 후보. 브라우저와 분리된 파서·도메인 테스트 우선 |
| 데스크톱 | Tauri 2, Rust, WebView2 후보. 현재 셸에서 rustc·cargo·cl.exe·msbuild.exe 탐색 실패. 설치 여부는 별도 확인 필요 |
| SQLite | Rust 읽기 전용 라이브러리 후보. SQLite URI, WAL 연결과 오류 처리 검증 필요 |
| 출력 | ExcelJS 또는 동등한 XLSX 라이브러리 후보. 문자열 안전성과 원화 숫자 서식 검증 필요 |
| 앱 저장 | 버전이 있는 로컬 JSON |

Phase 1 착수 시 React/TypeScript/Vite/Vitest 중 적용 범위를 확정하고 Node 호환성, 공식 설치 절차, 라이선스와 유지보수 상태를 검토한다. 선택된 npm 패키지 설치에는 레지스트리 접속이 필요하다.

데스크톱 통합 시 Rust Windows 도구 체인, MSVC C++ 빌드 도구, Windows SDK 및 WebView2 Runtime을 확인한다. 부재가 확인된 구성요소는 설치 범위와 권한 요구를 확인한 뒤 적용한다. 이번 세션에서는 패키지 설치와 시스템 설정 변경을 수행하지 않았다.
