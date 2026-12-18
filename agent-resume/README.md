# agent-resume

Herdr에서 돌리던 에이전트 세션을 재부팅 후 다시 여는 mod.

![에이전트 세션 복구](preview.png)

Herdr는 재부팅하면 터미널을 원래 폴더의 빈 셸로만 되살린다. Claude Code처럼 아직 OSC 7577을 보내지 않는 에이전트는 대화가 이어지지 않는다. 이 mod는 Herdr 안에서 세션 ID를 직접 기억했다가 `claude --resume <세션 ID>`로 다시 연다.

## 하는 일

- **5분마다 저장:** Herdr 스페이스에 열려 있는 에이전트 세션의 ID, 제목, 폴더, 위치를 저장한다. 앱을 켤 때도 한 번 저장한다.
- **직접 종료한 세션은 뺀다:** 에이전트를 끝내거나 탭을 닫으면 다음 저장에서 목록에서 빠진다.
- **재부팅 후 복구:** 앱을 열면 재부팅 전 세션이 "복구 대기"로 바뀌고 복구 창이 한 번 뜬다.
  - **모두 복구** 또는 세션별 **복구**를 누르면 되살아난 터미널에서 이어서 연다. 터미널이 없으면 같은 스페이스에 새 탭을 연다.
  - 필요 없는 세션은 **제외**한다.
- **오른쪽 위 "세션 복구" 버튼**과 명령 팔레트의 "에이전트 세션 복구"로 언제든 연다.

## 구성

| 폴더 | 역할 |
|---|---|
| `mods/agent-resume/` | 복구 창(`main.js`)과 저장·복구 로직(`store.js`) |
| `mods/tabs-resume/` | Herdr 기본 `tabs`(0.1.18) 복제본. "세션 복구" 버튼을 넣고 5분 저장을 돌린다 |

저장 파일: `<Herdr 앱 홈>/data/agent-resume/snapshot.json`

## 설치

1. `mods/agent-resume/`과 `mods/tabs-resume/`을 `<Herdr 앱 홈>/mods/`에 복사한다.
2. `<Herdr 앱 홈>/layouts/main.json`(쓰는 레이아웃)에서 `"id": "tabs"` 블록의 `"mod": "tabs"`를 `"mod": "tabs-resume"`으로 바꾼다.
3. `herdr-app check`로 두 mod를 확인한다.

되돌리기: 2번을 `"tabs"`로 돌리거나 명령 팔레트에서 **Reset layout**을 실행한다.

## 지원 에이전트

- **Claude Code:** `~/.claude/sessions/<pid>.json`에서 세션 ID와 제목을 읽는다.
- **다른 에이전트:** `store.js`의 `AGENTS`에 항목 하나를 추가한다(`find`: 세션 ID 찾기, `resume`: 재개 명령). `store.js`는 두 mod 폴더에 똑같이 들어 있어야 한다. mod끼리는 다른 폴더의 파일을 불러올 수 없기 때문이다.

## 주의

- **실행하는 것:** `hc`(Herdr core)와 `cmd`(저장 폴더 생성). `~/.claude/sessions/`를 읽는다. 네트워크는 쓰지 않는다.
- **재부팅 판단:** Windows 부팅 시각이 아니라 herdr-core의 터미널 holder ID로 판단한다. Windows 빠른 시작은 종료 후 켜도 부팅 시각을 바꾸지 않기 때문이다.
- **5분 공백:** 재부팅 직전 5분 안에 새로 연 세션은 빠질 수 있다.
- **`tabs-resume`은 복제본이다:** Herdr가 기본 `tabs`를 업데이트해도 자동으로 따라가지 않는다.
- 지금은 Windows(PowerShell 셸)에서 확인했다. 복구할 때 `Set-Location …; & '<exe>' --resume <id>`를 셸에 입력한다.
