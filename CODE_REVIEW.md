# Phase 0 코드 리뷰

리뷰 기준은 `feat-0-foundation`의 `c071161` 커밋과 `main` 사이의 변경분이다. P1 1건, P2 4건, P3 1건을 확인했다.

## P1 · 월간 한도가 KST 매월 2일에 갱신됨

`kstMonthRange()`는 월간 집계 구간을 매월 2일 자정부터 계산한다. 인메모리 SQLite에서 11월 한도를 소진하자 KST 12월 1일 00:00의 새 예약이 `over_monthly_limit`으로 거절됐고, 12월 2일 00:00에 승인됐다.

**수정 방향** — 달력 월 기준으로 매월 1일 00:00 KST에 갱신한다. 설계 문서의 시각 설명과 예시를 맞추고, 월말 마지막 밀리초부터 다음 달 첫 밀리초까지 관문의 예약 결정을 검증한다.

[월 구간 계산](src/core/window.ts#L11) · [예약 판정](src/gate/gate.ts#L52) · [한도 명세](docs/gate.md#한도)

## P2 · 같은 ID에 상충하는 답을 내도 정답으로 집계됨

파킹·대행·WHOIS 채점기는 ID별로 첫 번째 출력만 읽는다. 파킹 픽스처에서 모든 문서에 정답을 준 뒤, 같은 문서에 상충하는 `target_site` 판정을 추가해도 `correct: true`와 `falseTarget: 0`이 나왔다. 이 동작은 사례 정확도와 거짓 운영 판정 비율에 영향을 준다.

**수정 방향** — 채점 전에 응답의 ID가 입력과 정확히 일치하며 한 번씩만 등장하는지 확인한다. 중복·미등록 ID가 있을 때의 평가 결과를 명세에 정하고, 상충하는 중복 응답을 회귀 테스트에 추가한다.

[파킹 채점](src/eval/tasks/parking-classify.ts#L18) · [대행 채점](src/eval/tasks/privacy-classify.ts#L20) · [WHOIS 채점](src/eval/tasks/whois-pre-privacy.ts#L24) · [과제 명세](docs/eval/tasks.md)

## P2 · 읽어 온 근거 바이트의 해시를 확인하지 않음

저장소는 기록된 SHA-256으로 파일 경로를 계산하고, 읽어 온 바이트를 인용 검증에 사용한다. 파일이 손상되거나 잘못 복원되면 기존 `evidenceId`에 다른 내용의 인용이 연결될 수 있다.

**수정 방향** — 근거 바이트를 읽는 공통 경로에서 실제 SHA-256을 기록된 값과 비교한다. 불일치 시 손상을 명시적으로 보고하고 연결 저장을 중단한다.

[근거 파일 읽기](src/store/evidence-files.ts#L27) · [인용 검증을 위한 파일 읽기](src/store/sqlite-store.ts#L190)

## P2 · 감사 로그 끝부분의 유실을 탐지하지 못함

`verifyAuditChain()`은 남은 행의 이전 해시와 재계산한 해시를 순서대로 확인한다. 마지막 한 행이나 연속된 마지막 몇 행이 유실돼도 앞부분의 해시는 유효하므로 검증이 성공한다.

**수정 방향** — 마지막 시퀀스와 해시를 별도 기준값으로 기록하고 검증 시 대조한다. 기준값의 보관 위치는 우발적 유실만 감지할지, 고의적 변경까지 고려할지에 따라 정한다.

[감사 체인 검증](src/store/sqlite-store.ts#L241) · [감사 체인 명세](docs/pivot-model.md#이벤트와-감사-해시-체인)

## P2 · 경로가 붙은 도메인과 이메일이 정상 엔티티로 합쳐짐

형식 검사를 `domainToASCII` 호출 뒤에만 수행해 `site.example/extra`가 `site.example`로 정규화된다. 같은 함수를 사용하는 이메일도 `contact@site.example/extra`를 `contact@site.example`로 받아들인다. 두 변환을 확인했으며, 이 값들이 저장되면 잘못된 입력이 기존 엔티티에 합쳐질 수 있다.

**수정 방향** — 호스트를 변환하기 전에 경로 구분자가 포함된 입력을 거절한다. 도메인·네임서버·이메일에 같은 거절 규칙을 적용하고 기존 국제화 도메인 정규화를 회귀 테스트로 확인한다.

[도메인과 네임서버 정규화](src/core/normalize.ts#L19) · [이메일 정규화](src/core/normalize.ts#L73)

## P3 · 쿼리가 포함된 모델 URL의 요청 경로가 잘못됨

설정 검증은 `/v1?mode=test`로 끝나는 HTTP(S) URL을 허용한다. 클라이언트가 전체 문자열 끝에 `/chat/completions`를 붙이면 요청 경로는 `/v1`로 남고 쿼리가 `?mode=test/chat/completions`로 바뀐다. 가짜 `fetch`에서 이 요청 URL을 확인했다.

**수정 방향** — URL을 파싱해 `pathname` 끝에 `/chat/completions`를 추가하고 쿼리를 보존한다. 원격 전송 정책은 최종 요청 URL에 적용한다.

[모델 URL 검증](src/llm/config.ts#L5) · [요청 URL 구성](src/llm/client.ts#L58)

## 검증 범위

- `npm run lint`, `npm run build`, `npm test` 통과. 테스트 27개 파일, 303개.
- `npm run eval -- validate --cases eval/fixtures` 통과. 공개 픽스처 9건.
- 추가 실행 확인은 인메모리 SQLite, 공개 픽스처, 가짜 `fetch`로 진행했다. 근거 파일 무결성과 감사 로그 끝부분 유실은 코드 경로를 검토해 확인했다.
