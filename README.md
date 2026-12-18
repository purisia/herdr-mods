# herdr-mods

purisia의 [Herdr](https://herdr.dev) 데스크톱 앱 mod 모음.

## 설치

각 mod 폴더 안의 `mods/<이름>/` 폴더를 Herdr 앱 홈의 `mods/` 아래에 복사한다.

| OS | Herdr 앱 홈 |
|---|---|
| Windows | `%USERPROFILE%\.config\herdr-app` |
| macOS · Linux | `~/.config/herdr-app` |

또는 Herdr 안의 에이전트에게 mod 폴더 주소(예: `https://github.com/purisia/herdr-mods/tree/main/agent-resume`)를 주고 "이 mod 추가해줘"라고 하면 `RECIPE.md`를 읽고 설치한다.

설치 후 확인:

```
herdr-app check <Herdr 앱 홈>/mods/<이름>
```

## mod 목록

| mod | 설명 |
|---|---|
| [agent-resume](agent-resume/) | Herdr에 열린 에이전트 세션(ID·제목)을 5분마다 저장하고, 재부팅 후 오른쪽 위 "세션 복구" 버튼으로 다시 연다. 직접 종료한 세션은 목록에서 빠진다 |

## mod 추가하기

1. `<mod 이름>/` 폴더에 Herdr 앱 홈과 같은 구조로 `mods/<이름>/`(필요하면 `layouts/`, `keys.json`)를 넣는다.
2. 같은 폴더에 `README.md`, `RECIPE.md`(처음부터 다시 만드는 설명서), `preview.png`를 넣는다.
3. 위 표에 한 줄 추가한다.

저장소 토픽 `herdr-mod`가 붙어 있어 [herdr.dev 갤러리](https://herdr.dev/gallery/?type=mods)에 표시된다.

## 라이선스

[Apache-2.0](LICENSE). Herdr 기본 mod를 고쳐 만든 파일은 각 mod 폴더의 `NOTICE`에 적어 둔다.
