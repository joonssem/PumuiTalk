# 기술 스택과 개발 환경

| 영역 | 현재 상태 또는 후보 |
| --- | --- |
| OS | Windows 10.0.26300.9974 |
| Node.js / npm | v26.13.1 / 11.20.0 실행 확인 |
| Git | 2.56.1.windows.1 실행 확인 |
| 웹앱 | React 19.3.1, TypeScript 5.9.3, Vite 7.3.8 로컬 설치본 확인(2026-11-30). 로컬 개발은 루프백에서 실행 |
| 배포 | GitHub Pages 정적 웹앱(2026-12-01 결정). GitHub Actions(Node 26)가 `npm ci`·`npm test`·`npm run build` 후 `dist`만 게시(2026-12-02) |
| 테스트 | Node 내장 테스트 러너. 파서·도메인·저장·출력·정적 화면 테스트 및 별도 헤드리스 검증 |
| 데스크톱 | 보류(2026-12-01 웹 배포 전환). Tauri 2·Rust·WebView2는 후보였고 도구 체인은 설치하지 않았다 |
| SQLite·젠투 | 앱 연동 보류. 사용자 지정 경로의 읽기 전용 진단 스크립트만 유지 |
| 출력 | ExcelJS 4.4.0 로컬 설치·기본 XLSX/TSV 출력 구현. 학교 8열 양식 규칙과 실제 프로그램 검증은 남음. ExcelJS 하위 `uuid`에 중간 등급 감사 권고(아래) |
| 앱 저장 | 버전 있는 localStorage 초안·처리 완료 상태, 품의 관리 작업 파일(JSON v1) 저장·열기 |

위 설치 버전은 로컬 `node_modules`에서 확인한 값이며 향후 설치의 버전을 보장하지 않는다. 재현 설치는 저장된 lockfile을 따른다. 새 의존성을 도입할 때는 Node 호환성·공식 설치 절차·라이선스를 검토한다.

`npm audit --omit=dev`(2026-12-02)는 ExcelJS 4.4.0이 쓰는 `uuid@8.3.2`의 중간 등급 권고 GHSA-w5hq-g745-h8pq를 보고한다. 권고는 v3·v5·v6에 `buf` 인자를 넘길 때의 경계 검사 누락이다. ExcelJS는 조건부 서식 확장(`cf-rule-ext-xform.js`)에서만 `v4()`를 인자 없이 호출하고, 품의톡은 조건부 서식을 쓰지 않으므로 영향 경로가 없다고 판단했다. 제안된 `npm audit fix --force`는 ExcelJS 주 버전을 바꾸므로 적용하지 않았다. ExcelJS를 올리거나 조건부 서식을 쓰게 되면 다시 확인한다.

데스크톱 통합을 재개하면 Rust Windows 도구 체인, MSVC C++ 빌드 도구, Windows SDK 및 WebView2 Runtime을 확인한다. 부재가 확인된 구성요소는 설치 범위와 권한 요구를 확인한 뒤 적용한다.
