Panel Lab — Cloud 실행 묶음

현재 결과는 예시 응답 기반 HTML 프로토타입입니다. 실제 Gemini 호출과 실서버 배포는 포함하지 않습니다. API 키가 필요하지 않습니다.

Cloud에서 이 ZIP을 풀고 해당 폴더에서 다음을 실행합니다.
python3 -m http.server 3000 --bind 0.0.0.0 --directory public

먼저 Cloud 환경의 HTTP 포트 설정과 실행 중인 서비스를 확인하세요. 3000이 이미 사용 중이면 기존 서비스를 종료하지 말고 비어 있는 허용 HTTP 포트를 사용합니다. Cloud HTTP 미리보기로 접속합니다. 로컬 컴퓨터의 127.0.0.1 링크로는 Cloud 앱에 접속할 수 없습니다.

public/index.html은 기존 panel-lab.html과 동일한 단일 파일입니다. 별도 패키지 설치가 없습니다. 제품 입력·50명 조회·리포트·JSON 입출력을 시험할 수 있습니다.
