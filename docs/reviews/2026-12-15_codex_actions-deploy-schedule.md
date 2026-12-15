# GitHub Actions 배포 실패와 예약 지연 — Codex 보고서 (2026-12-15)

- 의뢰 — 총괄 Claude, GitHub Actions 배포 실패 원인과 예약 실행 지연 대책 분석
- 기준 — 빠따넷 로컬 `main`의 `624a5410c`와 2026-12-15에 조회한 GitHub Actions 및 원격 `main`. 작업 시작 때 `AGENTS.md`, `README.md`, `docs/improvements.md`에 기존 변경이 있었고 `docs/PROGRESS.md`는 미추적 상태였다.

## 3줄 요약

1. 12-13 배포는 파일 조회·배포 생성 뒤 10분 시간 초과, 12-14 배포는 업로드 성공 직후 파일 조회 결과 0건으로 실패했다. 두 데이터 커밋은 원격 `main`에 들어갔다.
2. 실패·성공 모두 배포 대상은 약 3.2만 파일·`475M`, 업로드본은 약 81.5 MB였다. 두 오류가 크기 한도에 걸렸다는 근거는 없으며, 배포 단계만 복구할 경로와 Node 24 액션 갱신을 권고한다.
3. 12-09~14의 12건은 예약 순서 추정 기준 10시간 28분~16시간 55분 늦었다. 이 구간 실행끼리 시간은 겹치지 않았다. 한국 09:00·14:00에 요청을 보내려면 외부 스케줄러의 `workflow_dispatch`가 적합하다.

## 판정

| # | 항목 | 판정 | 근거 | 확인 방법 |
|---|---|---|---|---|
| 1 | 12-13 배포 | 문제 있음 | 업로드 완료, 파일 1건 조회, 배포 생성 뒤 상태 조회를 반복하다 시간 초과 및 취소 | Actions 전체·실패 로그 |
| 2 | 12-14 배포 | 문제 있음 | 업로드 완료 0.55초 뒤 파일 0건으로 조회. 이후 API에는 같은 파일 ID가 존재 | Actions 전체·실패 로그, 아티팩트 API |
| 3 | 데이터 반영 | 문제 없음 | 두 실행 모두 데이터 커밋 및 `HEAD -> main` 푸시. 12-14 21:55 UTC 실패의 커밋이 조회 당시 원격 `main`의 끝 | Actions 로그, Git 기록, `git ls-remote` |
| 4 | 예약 실행 | 문제 있음 | 40건 중 예약 37건. 12-09~14의 지연은 10시간 28분~16시간 55분, 해당 실행의 전체 처리 시간은 4분 33초~14분 59초 | Actions 실행 목록과 겹침 구간의 작업 시각 |
| 5 | Node 20 경고 | 문제 있음 | 구버전 액션이 Node 24로 강제 실행됨. 같은 버전으로 배포가 성공한 실행도 있음 | Actions 로그, 공식 액션 정의 |

## 발견한 문제

### 1. 배포 실패 두 건의 직접 원인과 영향 — 높음

재현 없이 조회하려면 아래 실행의 `gh run view <ID> --log`와 `--log-failed`를 사용한다. 모든 날짜와 시각은 UTC다.

| 실행 | 사이트 파일 모으기 | 업로드 최종 크기와 파일 ID | 배포 결과 | 데이터 커밋 |
|---|---|---|---|---|
| [49109660614](https://github.com/raysmc517/bbaddanet/actions/runs/49109660614), 12-13 12:29 | 32,019개 · 475M | 81,539,636 B · 16674363158 | 파일 1건, 배포 성공 | `a7ed4f3c` 푸시 |
| [49154705680](https://github.com/raysmc517/bbaddanet/actions/runs/49154705680), 12-13 19:40 | 32,019개 · 475M | 81,543,445 B · 16693710541 | 파일 1건, 19:45:25 배포 생성, 19:55:29 `Timeout reached, aborting!`, 취소 확인 | `36fdcf12` 푸시 |
| [49294406172](https://github.com/raysmc517/bbaddanet/actions/runs/49294406172), 12-14 13:13 | 32,020개 · 475M | 81,541,283 B · 16756425071 | 파일 1건, 배포 성공. 별도로 주간 수집 일부 실패 경고 | `716958be` 푸시 |
| [49402511734](https://github.com/raysmc517/bbaddanet/actions/runs/49402511734), 12-14 21:55 | 32,020개 · 475M | 81,545,630 B · 16815021883 | 21:59:45.306 업로드 완료, 21:59:45.855 파일 0건, 배포 생성 전 실패 | `98901a20` 푸시 |

- 네 건 모두 업로드를 완료했다. 로그에서 크기 한도 경고는 확인되지 않았다. `475M`은 `du -sh`의 디스크 사용량이고, 최종 업로드 크기는 압축된 전송 파일 크기다. 참고로 로컬 `HEAD`의 Git 파일 크기에 [포장 단계](../../.github/workflows/update.yml#L177)와 같은 파일 선별 규칙을 적용하면 `.nojekyll` 생성 전 32,003개, 424,436,497바이트다. 저장소 전체와 게시 대상의 파일 수는 다르다.
- GitHub 공식 한도는 **원본 저장소 권장 1 GB, 게시 사이트 최대 1 GB, 배포 10분**이다. Pages의 아티팩트 규격은 내부 tar 1 GB 미만을 권장하며 10 GB를 비공식 절대 상한으로 명시한다. 관측한 475M과 동일 규모의 성공 사례를 보면 용량 제한이 두 실패의 직접 원인일 가능성은 낮다. 3.2만 개 파일이 GitHub 내부 처리 시간에 얼마나 영향을 주는지는 확인 못 했다. [GitHub Pages 한도](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits), [아티팩트 규격](https://github.com/actions/upload-pages-artifact#artifact-validation)
- 12-14 실패의 `Found 0 artifact(s)`는 조회 시점의 응답이다. 이후 조회에서는 같은 실행에 같은 ID의 `github-pages`가 1건 있었고 만료 전이었다. 업로드 직후 조회에 반영되는 시차나 일시적 서비스 응답 문제가 가능한 설명이다. 12-13은 파일 조회까지 성공했고 배포 결과를 기다리는 구간에서 시간 초과됐다. 당시 GitHub Status의 12-13 19:13~21:00 UTC 공지는 Webhooks 장애로 분류됐고, 두 오류와의 인과관계는 확인 못 했다. [GitHub Status 이력](https://www.githubstatus.com/history)
- 구조적으로 [워크플로 146~167행, 173~194행](../../.github/workflows/update.yml#L146)은 데이터를 먼저 푸시하고 배포를 한 번 시도한다. 봇의 기본 `GITHUB_TOKEN` 푸시는 별도 `push` 실행을 만들지 않는다. 이후 정상 실행은 배포 단계에서 최신 `main`을 체크아웃하므로 누락된 게시를 따라잡는다. 실제로 12-13 실패의 `36fdcf12`는 12-14 성공 배포에 앞서 `main`에 들어갔고, 그 성공 실행은 `716958be`까지 푸시했다. 12-14 늦은 실패의 `98901a20`은 조사 시점에 원격 `main`이었으며 이후 성공 배포는 목록에서 확인 못 했다. Pages 로그의 `Created deployment for …`는 실행이 시작된 SHA를 가리킨다. 실제 포장 대상은 deploy의 checkout 로그가 보여주는 `main` SHA로 확인해야 한다. [GitHub 토큰의 이벤트 처리](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow), [deploy-pages의 실행 SHA 사용](https://github.com/actions/deploy-pages/blob/v4/src/internal/context.js)

### 2. 예약과 실행 시간 — 높음

[워크플로 13~19행](../../.github/workflows/update.yml#L13)의 UTC 00:00·05:00은 한국 09:00·14:00이다. 실행 목록에는 개별 cron 값이 없으므로 같은 UTC 날짜에 시작한 두 실행을 시간순으로 두 예약에 대응시켰다. 아래 예약 시각과 지연은 이 대응을 적용한 **추정값**이다. UTC 05:00 이전에 두 건이 등록되거나 하루 한 건·세 건이 잡힌 12-02~04의 5건은 개별 예약을 확인 못 해 지연 집계에서 뺐다. 중복·날짜를 넘긴 지연·누락 여부는 이 목록만으로 구분할 수 없다. 2026-11-19 커밋 `57a50750e` 이후 두 cron 정의가 유지된 것은 Git 이력에서 확인했다.

- 표의 등록과 소요는 각각 `createdAt`과 `updatedAt - startedAt` 기준이다. 40건 모두 `createdAt = startedAt`였으므로 이 필드만으로 러너 대기를 계산할 수 없다. 37건 소요는 최소 **4분 33초**, 중앙값 **5분 4초**, 최대 **16분 34초**다. 예약을 대응시킨 32건의 등록 지연은 **6시간 29분~18시간 24분**이다.
- 예약 37건과 push 3건의 등록~종료 구간에서 유일한 겹침은 12-04의 두 건이었다. 첫 실행 `47236509585`의 배포 작업이 00:35:12에 끝났고, 00:29:11에 등록된 두 번째 실행 `47236556928`의 수집 작업은 00:35:16에 시작했다. 두 번째 실행의 등록 후 작업 시작까지 약 6분 걸린 순서는 [concurrency 설정](../../.github/workflows/update.yml#L26)과 일치한다. 12-09~14의 수 시간 지연은 이미 워크플로 등록 시점에 관측됐고, 표본에선 앞선 실행이 몇 시간 동안 예약을 막은 기록이 없다. GitHub는 정각 부하로 예약 이벤트가 늦거나 누락될 수 있다고 명시한다. 각 실행 지연의 정확한 서버 내부 원인은 확인 못 했다. [GitHub 예약 이벤트](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule), [동시 실행 규칙](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)

| UTC 날짜 | 실행 | 추정 예약 UTC | 등록 UTC | 등록 지연 | 전체 소요 | 결과 |
|---|---|---|---|---|---|---|
| 12-14 | [49294406172](https://github.com/raysmc517/bbaddanet/actions/runs/49294406172) | 00:00 | 13:13:06 | 13:13:06 | 00:13:35 | 성공 |
| 12-14 | [49402511734](https://github.com/raysmc517/bbaddanet/actions/runs/49402511734) | 05:00 | 21:55:04 | 16:55:04 | 00:04:45 | 실패 |
| 12-13 | [49109660614](https://github.com/raysmc517/bbaddanet/actions/runs/49109660614) | 00:00 | 12:29:43 | 12:29:43 | 00:04:33 | 성공 |
| 12-13 | [49154705680](https://github.com/raysmc517/bbaddanet/actions/runs/49154705680) | 05:00 | 19:40:33 | 14:40:33 | 00:14:59 | 실패 |
| 12-12 | [48983861692](https://github.com/raysmc517/bbaddanet/actions/runs/48983861692) | 00:00 | 14:10:43 | 14:10:43 | 00:04:37 | 성공 |
| 12-12 | [49021686156](https://github.com/raysmc517/bbaddanet/actions/runs/49021686156) | 05:00 | 20:21:02 | 15:21:02 | 00:05:07 | 성공 |
| 12-11 | [48800823731](https://github.com/raysmc517/bbaddanet/actions/runs/48800823731) | 00:00 | 14:17:52 | 14:17:52 | 00:05:11 | 성공 |
| 12-11 | [48881346991](https://github.com/raysmc517/bbaddanet/actions/runs/48881346991) | 05:00 | 21:39:09 | 16:39:09 | 00:04:56 | 성공 |
| 12-10 | [48560165150](https://github.com/raysmc517/bbaddanet/actions/runs/48560165150) | 00:00 | 13:47:18 | 13:47:18 | 00:05:03 | 성공 |
| 12-10 | [48640819866](https://github.com/raysmc517/bbaddanet/actions/runs/48640819866) | 05:00 | 20:30:52 | 15:30:52 | 00:06:31 | 성공 |
| 12-09 | [48281409988](https://github.com/raysmc517/bbaddanet/actions/runs/48281409988) | 00:00 | 10:28:07 | 10:28:07 | 00:05:07 | 성공 |
| 12-09 | [48376340867](https://github.com/raysmc517/bbaddanet/actions/runs/48376340867) | 05:00 | 18:38:46 | 13:38:46 | 00:05:49 | 성공 |
| 12-08 | [48039142416](https://github.com/raysmc517/bbaddanet/actions/runs/48039142416) | 00:00 | 10:23:08 | 10:23:08 | 00:05:57 | 성공 |
| 12-08 | [48102438308](https://github.com/raysmc517/bbaddanet/actions/runs/48102438308) | 05:00 | 16:09:42 | 11:09:42 | 00:04:57 | 성공 |
| 12-07 | [47769306072](https://github.com/raysmc517/bbaddanet/actions/runs/47769306072) | 00:00 | 07:07:40 | 07:07:40 | 00:12:18 | 성공 |
| 12-07 | [47868246813](https://github.com/raysmc517/bbaddanet/actions/runs/47868246813) | 05:00 | 16:35:03 | 11:35:03 | 00:04:46 | 실패 |
| 12-06 | [47618901438](https://github.com/raysmc517/bbaddanet/actions/runs/47618901438) | 00:00 | 06:38:16 | 06:38:16 | 00:05:03 | 성공 |
| 12-06 | [47658977557](https://github.com/raysmc517/bbaddanet/actions/runs/47658977557) | 05:00 | 14:07:42 | 09:07:42 | 00:05:04 | 성공 |
| 12-05 | [47490961965](https://github.com/raysmc517/bbaddanet/actions/runs/47490961965) | 00:00 | 06:50:02 | 06:50:02 | 00:04:56 | 성공 |
| 12-05 | [47527806009](https://github.com/raysmc517/bbaddanet/actions/runs/47527806009) | 05:00 | 13:57:35 | 08:57:35 | 00:05:00 | 성공 |
| 12-04 | [47236509585](https://github.com/raysmc517/bbaddanet/actions/runs/47236509585) | 미확인 | 00:28:42 | — | 00:06:31 | 성공 |
| 12-04 | [47236556928](https://github.com/raysmc517/bbaddanet/actions/runs/47236556928) | 미확인 | 00:29:11 | — | 00:16:34 | 성공 |
| 12-04 | [47275773031](https://github.com/raysmc517/bbaddanet/actions/runs/47275773031) | 미확인 | 05:41:52 | — | 00:05:02 | 성공 |
| 12-03 | [47035937670](https://github.com/raysmc517/bbaddanet/actions/runs/47035937670) | 미확인 | 04:31:53 | — | 00:05:07 | 성공 |
| 12-02 | [46967694853](https://github.com/raysmc517/bbaddanet/actions/runs/46967694853) | 미확인 | 20:50:02 | — | 00:05:05 | 실패 |
| 12-01 | [46675044392](https://github.com/raysmc517/bbaddanet/actions/runs/46675044392) | 00:00 | 15:06:04 | 15:06:04 | 00:05:11 | 성공 |
| 12-01 | [46769385324](https://github.com/raysmc517/bbaddanet/actions/runs/46769385324) | 05:00 | 23:24:02 | 18:24:02 | 00:06:18 | 성공 |
| 11-30 | [46371568668](https://github.com/raysmc517/bbaddanet/actions/runs/46371568668) | 00:00 | 07:09:22 | 07:09:22 | 00:13:32 | 성공 |
| 11-30 | [46462361124](https://github.com/raysmc517/bbaddanet/actions/runs/46462361124) | 05:00 | 16:28:52 | 11:28:52 | 00:05:19 | 성공 |
| 11-29 | [46233663907](https://github.com/raysmc517/bbaddanet/actions/runs/46233663907) | 00:00 | 06:28:59 | 06:28:59 | 00:04:49 | 성공 |
| 11-29 | [46269982156](https://github.com/raysmc517/bbaddanet/actions/runs/46269982156) | 05:00 | 13:55:08 | 08:55:08 | 00:04:58 | 성공 |
| 11-28 | [46119105043](https://github.com/raysmc517/bbaddanet/actions/runs/46119105043) | 00:00 | 06:59:31 | 06:59:31 | 00:04:46 | 실패 |
| 11-28 | [46151487575](https://github.com/raysmc517/bbaddanet/actions/runs/46151487575) | 05:00 | 13:49:03 | 08:49:03 | 00:04:47 | 성공 |
| 11-27 | [45959011507](https://github.com/raysmc517/bbaddanet/actions/runs/45959011507) | 00:00 | 07:31:12 | 07:31:12 | 00:04:54 | 성공 |
| 11-27 | [46017350008](https://github.com/raysmc517/bbaddanet/actions/runs/46017350008) | 05:00 | 14:35:48 | 09:35:48 | 00:05:00 | 성공 |
| 11-26 | [45776260111](https://github.com/raysmc517/bbaddanet/actions/runs/45776260111) | 00:00 | 07:33:54 | 07:33:54 | 00:05:15 | 성공 |
| 11-26 | [45841262557](https://github.com/raysmc517/bbaddanet/actions/runs/45841262557) | 05:00 | 14:39:45 | 09:39:45 | 00:04:50 | 성공 |

## 실행한 명령과 결과

- `git status --short`, `git log -7 --oneline`, `git log -12 -p -G 'cron:' -- .github/workflows/update.yml`로 작업 트리와 cron 변경 이력을 확인했다.
- `gh run list --workflow update.yml --limit 40 --json createdAt,event,conclusion,databaseId,startedAt,updatedAt,headSha`로 예약 37건 및 push 3건을 확인했다.
- `gh run view <ID> --log`는 비교한 4건, `gh run view <ID> --log-failed`는 실패 2건에 사용했다. `gh run view <ID> --json jobs,attempt`로 4건과 12-04 겹침 2건의 작업 시작·종료 및 첫 실행 여부를 확인했다.
- `gh api 'repos/raysmc517/bbaddanet/actions/runs/<ID>/artifacts'`로 조회 시점의 아티팩트 존재와 만료를 확인했다. `git ls-remote origin refs/heads/main`은 `98901a201dbdf97af936a3da124d2bf7a83c808c`를 반환했다. `gh api 'repos/raysmc517/bbaddanet/git/commits/<SHA>'`로 `98901a20`의 부모 `716958be`, 그 부모 `624a5410c`를 확인했다.
- `gh api 'repos/actions/<액션>/releases/latest'`와 `gh api 'repos/actions/<액션>/contents/action.yml?ref=<태그>'`로 아래 릴리스와 런타임을 확인했다. 첫 샌드박스 네트워크 조회는 소켓 접근 권한으로 실패했고 읽기 전용 권한으로 다시 조회했다.
- `git diff --check`와 `git diff --no-index --check -- NUL docs/reviews/2026-12-15_codex_actions-deploy-schedule.md`에서 공백 오류가 없었고, 실행 표의 예약 행 37건을 확인했다. 이번 작업의 저장소 변경은 보고서 한 파일이다.

## 확인하지 못한 것

- 두 실패의 GitHub 내부 원인, 용량과 처리 시간의 인과관계, 개별 cron 이벤트의 정확한 예약 식별 및 누락 수.
- 사용자 브라우저에서 12-14 늦은 갱신이 실제 보인 시각. 후속 성공 배포와 대책의 효과는 운영 기록으로 확인해야 한다.
- 액션 버전 교체, 재시도, 외부 스케줄러를 적용한 실제 실행 결과.

## 권고

### 바로 할 것 — 승인 후 배포 복구와 재발 대비

1. 실패한 실행의 **Re-run failed jobs**로 `deploy`만 다시 실행하는 경로를 우선 사용한다. 승인 후 CLI 예시는 `gh run rerun 49402511734 --failed`다. 이 워크플로는 배포 작업에서 최신 `main`으로 다시 포장·업로드하므로, 당시 스냅샷 그대로의 재현이 필요하면 배포 checkout SHA를 함께 확인해야 한다. GitHub는 원 실행에서 최대 30일까지 재실행을 허용하며, 이 workflow의 Pages 업로드 기본 보관 기간은 1일이다. 만료된 아티팩트도 deploy 작업 전체를 다시 돌리면 새로 포장한다. [워크플로 재실행](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs), [현재 적용된 업로드 액션 입력](https://github.com/actions/upload-pages-artifact/blob/v3/action.yml)
2. [업로드와 배포 사이](../../.github/workflows/update.yml#L189)에 업로드 단계 `id: upload`를 주고, `steps.upload.outputs.artifact_id`가 현재 실행의 아티팩트 목록 API에서 보일 때까지 5초·10초·20초 간격으로 확인하는 방안을 검토한다. 배포 단계에서 사용하는 Actions 내부 조회와 REST의 가시성이 같다는 보장은 없으므로, 보완하려면 배포 단계 실패를 한 번 더 시도하고 최종 실패는 워크플로 실패로 남긴다. 예를 들어 첫 배포에 `continue-on-error: true`를 주고 `steps.deployment.outcome == 'failure'`일 때만 다음 배포를 수행하며, 환경 URL은 성공한 단계 출력을 사용한다. 배포 생성 이후 시간 초과의 경우 연속 배포 요청을 피하도록 취소 상태를 확인하거나 실패 작업 재실행 경로를 사용한다. `deploy-pages@v5`도 파일 조회 0건에서 즉시 오류를 내며 최대 대기 시간은 여전히 10분이다. 액션 버전 교체와 재시도 효과는 따로 측정한다. [v5 파일 조회](https://github.com/actions/deploy-pages/blob/v5/src/internal/api-client.js), [v5 배포 대기](https://github.com/actions/deploy-pages/blob/v5/src/internal/deployment.js)
3. 복구를 자주 한다면 [수동 실행 입력과 update 조건](../../.github/workflows/update.yml#L13)에 `deploy_only` 불리언 입력을 추가하고, 참일 때 update를 건너뛰는 방안을 검토한다. deploy는 이미 `needs.update.result == 'skipped'`를 처리한다. 동일 concurrency 그룹을 유지하고 배포 checkout SHA, 파일 수, 논리 바이트, 아티팩트 ID, 업로드 완료 시각, 배포 완료 시각을 남기면 다음 실패 구간과 실제 게시 시점을 비교할 수 있다.

### 사용자 결정이 필요한 것 — 한국 시간 09:00·14:00 목표

| 후보 | 효과와 한계 | 비용·보안 | 변경 위치 |
|---|---|---|---|
| GitHub cron의 정각 피하기 | 예를 들어 UTC `17 0 * * *`, `17 5 * * *`이면 한국 09:17·14:17에 예약된다. GitHub 문서가 정각 회피를 안내하지만 실제 개선량을 확인해야 하고 이 예시는 목표보다 17분 늦게 요청한다. `47 23 * * *`, `47 4 * * *`는 한국 08:47·13:47로 13분 앞서 요청하되 일찍 수집할 수 있다. | 추가 외부 서비스·토큰 없음. 하루 두 번 유지 | [cron과 주간 수집 조건](../../.github/workflows/update.yml#L13) |
| GitHub cron을 앞당기고 보조 예약 추가 | 예를 들어 한국 08:47·13:47에 먼저 요청하고 09:17·14:17에 보조 실행을 두면 한 번 빠질 때 기회가 늘어난다. 공통 스케줄러에 의존하므로 지연이 함께 발생할 수 있다. 현재 코드는 실행마다 수집하므로 하루 네 번이 된다. 09시·14시 각 회차에서 배포 성공 여부를 확인해 중복 실행을 막아야 하며, 수집 완료만 성공으로 간주하면 배포 실패가 가려진다. | 표준 러너는 공개 저장소에서 무료. 외부 토큰은 없으나 MLB 요청과 업로드 저장량, 동시 실행 대기가 증가 | [cron, update 조건, concurrency](../../.github/workflows/update.yml#L13) |
| **외부 스케줄러에서 `workflow_dispatch`** | Cloudflare Workers Cron Triggers의 UTC 00:00·05:00에서 Actions API 호출. GitHub의 `schedule` 이벤트를 거치지 않고 이미 정의된 수동 실행 진입점으로 요청한다. API 응답은 접수 결과이므로 러너 대기와 배포 완료 시각은 따로 측정한다. | Cloudflare 무료 플랜의 계정당 Cron Trigger 5개 중 2개 사용. 단일 저장소로 제한한 fine-grained PAT의 `Actions: write`를 Worker Secret에 보관하고 만료·교체를 관리. 대안은 같은 권한으로 범위를 제한한 GitHub App의 설치 토큰이며, 서명용 개인 키는 Secret에 보관. | Worker의 `scheduled()`에서 `POST /repos/raysmc517/bbaddanet/actions/workflows/update.yml/dispatches`, 본문 `{"ref":"main"}`. 적용 시 GitHub cron 중복과 주간 수집 분기 정리 |
| 외부 스케줄러에서 `repository_dispatch` | 동일한 외부 예약에서 기본 브랜치에 사용자 정의 이벤트 전송. 전용 이벤트 키와 회차를 전달할 수 있다. | Worker 비용은 동일. fine-grained PAT 또는 GitHub App에 `Contents: write`가 필요해 저장소 내용을 변경할 수 있는 권한이 외부에 추가됨. | `POST /repos/raysmc517/bbaddanet/dispatches`에 `event_type` 전달, workflow의 `on.repository_dispatch.types`에 해당 유형 등록 |
| Windows 작업 스케줄러 | PC가 켜져 있고 네트워크·인증이 살아 있으면 같은 시각에 `workflow_dispatch` 가능. 절전·전원 종료·로그오프와 실패 복구 설정에 의존한다. | 추가 서비스 이용료 없음. 자격 증명은 Windows의 계정 범위 보관소에 두고 토큰을 작업 인수·파일에 평문으로 저장하지 않는다. | Windows 작업 두 개와 같은 GitHub API, 주간 수집 분기 정리 |

공식 근거는 [GitHub schedule](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule), [workflow_dispatch API](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event), [repository_dispatch API](https://docs.github.com/en/rest/repos/repos#create-a-repository-dispatch-event), [공개 저장소 러너 요금](https://docs.github.com/en/billing/concepts/product-billing/github-actions), [Cloudflare Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/), [Cloudflare 무료 한도](https://developers.cloudflare.com/workers/platform/limits/), [Cloudflare Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)에서 확인했다.

- 현재 [주간 수집 107행](../../.github/workflows/update.yml#L107)은 러너의 실제 UTC 요일이 월요일이고 `github.event.schedule != '0 5 * * *'`이면 실행한다. cron 문자열을 바꾸거나 dispatch로 전환하면 월요일 양쪽 회차에서 실행될 수 있다. 외부 예약 사용 시 `workflow_dispatch.inputs`로 예약 회차와 예정 시각을 전달하고 **예정 한국 날짜가 월요일인 09시 회차**에만 주간 수집을 허용하는 식으로 의도를 명시한다. 수동 실행의 주간 수집 여부도 입력으로 구분할 수 있다.
- 목표가 **09시·14시에 실행 요청**이면 외부 `workflow_dispatch`를 우선 권고한다. 무료 플랜에서 요청 시각, GitHub 등록, 실제 수집 시작, Pages 게시 완료를 기록하고 1~2주간 비교한다. 목표가 **09시·14시까지 게시 완료**이면 관측한 처리 시간과 필요한 MLB 데이터의 준비 시각을 함께 보고 요청을 앞당기는 간격을 정한다. 외부 예약 재시도는 응답이 유실됐을 때 중복 실행할 수 있으므로 최근 실행이나 반환된 실행 ID를 먼저 확인한다. 기존 concurrency는 실행 중인 작업을 보호하지만 대기 실행의 중복이나 교체를 막아주지는 않는다.

### 나중에 할 것 — Node.js 20 경고 제거와 용량 추적

로그에 찍힌 액션의 확인된 교체 후보는 아래와 같다. GitHub 공식 안내는 2026-06-16부터 기본 Node 24, 2026-09-23에 Node 20 제거 일정을 명시한다. 실제 12월 로그는 구버전 액션도 이미 Node 24에서 실행했음을 보여준다. 따라서 이 변경만으로 이번 두 실패가 해결된다고 판단할 근거는 없다. [GitHub 공지](https://github.blog/changelog/2025-09-19-deprecation-of-node-20-on-github-actions-runners/)

| 위치 | 현재 | 검토할 대상과 확인 내용 |
|---|---|---|
| [36·173행](../../.github/workflows/update.yml#L36) | `actions/checkout@v4` | `@v7.0.1` Node 24. Node 24로 옮기는 최소 메이저는 `v5`. 업그레이드 뒤 데이터 커밋 단계에서 Git 인증과 푸시를 확인한다. [v7.0.1 정의](https://github.com/actions/checkout/blob/v7.0.1/action.yml) |
| [40행](../../.github/workflows/update.yml#L40) | `actions/setup-python@v5` | `@v7.1.0` Node 24. 최소 메이저는 `v6`. Python 3.13과 pip 캐시 확인. [v7.1.0 정의](https://github.com/actions/setup-python/blob/v7.1.0/action.yml) |
| [187행](../../.github/workflows/update.yml#L187) | `actions/configure-pages@v5` | `@v6.0.0` Node 24. [v6.0.0 정의](https://github.com/actions/configure-pages/blob/v6.0.0/action.yml) |
| [189행](../../.github/workflows/update.yml#L189) | `actions/upload-pages-artifact@v3` | `@v5.0.0`은 내부 `upload-artifact@v7.0.0`이 Node 24. Pages 업로더 `v4`는 내부 `upload-artifact@v4.6.2`를 사용해 해당 경고가 남는다. 업그레이드 때 숨김 파일 포함 설정과 현재 `.nojekyll` 포함 여부를 함께 확인한다. [v5.0.0 정의](https://github.com/actions/upload-pages-artifact/blob/v5.0.0/action.yml), [v4 정의](https://github.com/actions/upload-pages-artifact/blob/v4/action.yml) |
| [194행](../../.github/workflows/update.yml#L194) | `actions/deploy-pages@v4` | `@v5.0.1` Node 24. [v5.0.1 정의](https://github.com/actions/deploy-pages/blob/v5.0.1/action.yml) |

시즌 개막 뒤에는 [PRD 15절](../../PRD.md#15-작업-방향-검토-2026-11-19)의 용량 항목과 함께 배포 논리 바이트, 압축 바이트, 배포 소요의 추세를 기록한다. 배포 한도에 접근하거나 시간 초과가 반복될 때 브라우저에서 쓰지 않는 원본·캐시를 추가로 제외할 수 있는지 파일별로 확인한다.
