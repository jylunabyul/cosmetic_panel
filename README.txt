Panel Lab

배포 구조: GitHub Pages 프런트 + n8n 백엔드
버전 1: index.html — 대시보드와 리포트
버전 2: chat.html — 질문·답변, 그래프·통계, CSV/SVG 저장

정적 빌드: npm run build:pages
정적 게시: node scripts/publish-pages.mjs
n8n 워크플로 생성: npm run build:n8n
검증: npm test
상세 배포/인증 설정: DEPLOY.md

Gemini 키는 n8n에서만 사용합니다. 프런트에는 Gemini 키를 넣지 마세요.
샘플과 JSON 조회는 백엔드 없이 가능합니다. 실제 실행은 n8n 활성화와 접속 토큰이 필요합니다.

소비자 풀: 1,000명 (기존 NVIDIA 기반 50명 + 별도 합성 시나리오 950명)
추가 950명은 NVIDIA 원본 데이터가 아닙니다.
타깃 조건에 맞는 후보에서 회당 1~50명 비복원 무작위 추출, 기본 50명.
추출 시드·선택 ID·후보 수·출처 구성은 리포트에 기록됩니다.
