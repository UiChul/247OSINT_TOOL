# 로컬 LLM 판단 평가 (phase 0)

목적: project1 의 스크립트가 틀린 판단을 로컬 LLM 이 맞히는지, 24/7 로 돌릴 만한 속도가 나는지 잰다. 이 결과가 `docs/eval/run.md` **통과 기준**을 넘거나 사용자가 결정해야 phase 1(수집 루프)을 시작한다.

| 과제 | project1 원인 | 묻는 것 |
|---|---|---|
| `ads_own_pubid` | B1 | ads.txt 판매자 ID 들 속에서 사이트 자체 AdSense ID 만 고르기 |
| `whois_pre_privacy` | A1 | WHOIS 이력에서 비공개 전 기록을 찾고 그때의 등록자 값 읽기 |
| `privacy_classify` | B2, B3 | 등록 정보 값을 운영자 값·대행 공용값·대행 고객 번호 등으로 나누기 |
| `parking_classify` | B4, C5 | 보존 사본이 대상 서비스인지, 파킹·매물·다른 사이트인지 나누기 |

## 문서 구성

구현 step 이 필요한 문서만 읽도록 나눴다. 각 step 은 **읽어야 할 파일** 에 적힌 문서만 읽는다.

| 문서 | 내용 | step |
|---|---|---|
| `docs/eval/cases.md` | 사례 파일 형식, 사례 검증(`validate`), 민감도, 픽스처 | 5 eval-cases |
| `docs/eval/tasks.md` | 프롬프트 원문, 출력 스키마, 채점 | 6 eval-tasks |
| `docs/eval/run.md` | 결과 종류, 실행, 지표, 통과 기준, CLI, 보고서 | 7 eval-runner |

## 실행 위치

설계·구현(Codex)·`npm test` 는 이 워크스테이션에서, 실제 평가(`run --cases eval/private`)는 llama-server 가 있는 LLM 워크스테이션에서 한다 (`docs/ADR.md` ADR-012). 저장소는 git 으로 옮기고, git 에서 제외된 `eval/private/` 는 git 밖으로 따로 옮긴다. LLM 워크스테이션의 llama-server 는 `127.0.0.1` 에만 열어 두므로 로컬 엔드포인트 규칙(`docs/llm.md` **원격 전송 차단**)을 바꾸지 않는다.

## 케이스 준비

실제 평가 사례는 `eval/private/<task>/<id>.json` 에 둔다. 이 폴더는 git 에서 제외된다. 테스트·픽스처·문서에 값을 옮기지 않는다.

| 과제 | 원본 (project1 `data/live/evidence/`) | 준비 규칙 |
|---|---|---|
| `ads_own_pubid` | Wayback `id_` 사본의 ads.txt, 메인 페이지 HTML | 문서 2개 이상(ads.txt 전체 + 메인 HTML). HTML 이 길면 `<head>` 와 광고 스크립트 주변만 남겨도 되지만 다른 pub ID 가 든 부분은 지우지 않는다 |
| `whois_pre_privacy` | DomainTools WHOIS History 응답 | 기록마다 문서 하나. `text` 는 기록의 `whois.record` 원문, `label` 은 `record <date>`. **`is_private` 값은 넣지 않는다** (모델이 내용으로 판단해야 한다). 문서 순서를 날짜순이 아니게 섞는다 |
| `privacy_classify` | 위 WHOIS 기록 | 기록 하나를 문서로, 등록자·관리자·기술 연락처의 이름·조직·이메일·주소 값을 `items` 로 |
| `parking_classify` | Wayback 사본 메인 페이지 (시기별) | 사본마다 문서 하나, `label` 은 `snapshot <YYYY-MM-DD>`. HTML 은 텍스트만 남겨도 된다 |

- 기대값은 사람이 정한다. 사람이 손으로 조사해 결론을 낸 보고서처럼 확인된 결론이 있으면 그것을 따른다.
- `source` 칸에 project1 근거 ID 를 적어 다시 찾을 수 있게 한다.
- 과제마다 10건 이상을 목표로 한다. 모자라면 보고서에 `자료 부족` 이 나오고, 진행 여부는 사용자가 정한다.
