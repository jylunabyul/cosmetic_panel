Panel Lab

실행: Node.js 24에서 npm start
검증: npm test
배포: DEPLOY.md의 Railway 설정 참고

버전 1: /dashboard — 대시보드와 리포트
버전 2: /chat — 리포트 질문·답변, 통계와 그래프, CSV/SVG 저장
챗봇은 서버의 GEMINI_API 환경변수를 사용합니다. 키를 HTML에 넣지 마세요.

제품 브리프, 합성 패널 50명, 리포트 및 JSON 입출력을 지원합니다.
N8N_WEBHOOK_URL을 설정하지 않으면 명시적으로 표시된 데모 데이터를 사용합니다.
실제 분석은 서버에서 n8n의 완료 결과 JSON을 받아 표시합니다.
실제 n8n 연동과 Railway 배포는 로그인 및 운영 환경변수 설정 후 검증해야 합니다.
