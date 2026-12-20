# Box

- `routine/`: 오늘의 루틴 웹앱 (단일 `index.html`, 빌드 없음). GitHub Pages로 배포: https://jeoongw.github.io/Box/routine/
- `daily/`: 하루 한 앱 루틴. 예약 작업이 매일 09시 제작, 13·17·21시 개선, 22시 직전 확인 리포트를 이 세션에서 실행한다. 절차는 `daily/PLAYBOOK.md`, 앱 목록은 `daily/apps.json`(갤러리 `daily/index.html`이 읽음), 사용자 의견은 `daily/FEEDBACK.md`. 디자인 방법론은 프로젝트 스킬 `.claude/skills/refero-design`(버전은 `skills-lock.json`). 갤러리: https://jeoongw.github.io/Box/daily/
- 텔레그램 알림: `.github/workflows/routine-telegram.yml`이 5분마다 `.github/scripts/routine-telegram.mjs`를 실행. 앱이 봇 대화방에 고정해 둔 루틴 목록 메시지를 읽어 보냄 (목록 형식은 앱의 `tgText`와 스크립트의 `parse`가 맞물림). 저장소 Secret `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` 필요.

## 작업 방식 (사용자 지시)

- 변경을 마치면 묻지 말고 PR을 만들고 바로 병합한다 (`gh api`로 생성 → `pulls/{n}/merge`).
- 병합 후 사용자에게는 결과물 링크(위 Pages 주소 등)와 PR 링크만 짧게 알린다.
- 병합 전에 브라우저 검증 등 확인을 먼저 하고, 실패하면 병합하지 않고 알린다.
