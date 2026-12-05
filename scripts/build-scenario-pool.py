"""Add explicitly labeled synthetic scenarios; these are NOT extra NVIDIA source rows."""
import hashlib
import json
import random
import re
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def build_pool(original):
    rng = random.Random(20261205)
    panels = json.loads(json.dumps(original["panels"][:50]))
    for person in panels:
        person["provenance"] = {"kind": "nvidia_source", "note": "기존 NVIDIA NGC 합성 프로필"}
    surnames = "김 이 박 최 정 강 조 윤 장 임 한 오 서 신 권 황 안 송 전 홍 유 고 문 양 손 배 백 허 남 심".split()
    given = "서연 서윤 지우 하윤 하은 지유 수아 지아 민서 유나 예린 소윤 채원 예은 다은 수빈 지원 예원 시은 윤서 민준 서준 도윤 예준 시우 주원 하준 지호 준우 준서 건우 현우 우진 선우 도현 민재 연우 유준 정우 시윤".split()
    names = [(last, first) for last in surnames for first in given]
    rng.shuffle(names)
    districts = {"서울": ["마포구", "강서구", "노원구"], "경기": ["수원시", "성남시", "고양시"], "인천": ["연수구", "부평구"], "부산": ["부산진구", "해운대구"], "대구": ["수성구", "달서구"], "대전": ["유성구", "서구"], "광주": ["북구", "서구"], "울산": ["남구", "중구"], "세종": ["세종시"], "강원": ["춘천시", "원주시"], "충청북": ["청주시", "충주시"], "충청남": ["천안시", "아산시"], "전북": ["전주시", "익산시"], "전라남": ["순천시", "목포시"], "경상북": ["포항시", "구미시"], "경상남": ["창원시", "진주시"], "제주": ["제주시", "서귀포시"]}
    jobs = ["사무직", "개발자", "디자이너", "판매직", "서비스직", "교사", "간호사", "연구원", "자영업자", "생산직", "공공기관 직원", "물류 종사자", "프리랜서", "기술직"]
    hobbies = ["독서", "등산", "러닝", "요리", "영화 감상", "자전거", "사진 촬영", "산책", "공예", "음악 감상", "수영", "정원 가꾸기"]
    priorities = ["가격 대비 가치", "사용 편의", "성분 설명", "제품 정보의 신뢰성", "간결한 관리 루틴", "휴대 편의", "구매 전 비교 정보"]
    incomes = [x for values in original["income_groups"].values() for x in values]
    for i in range(950):
        age = 20 + i % 50
        sex = ["여자", "남자"][(i // 50) % 2]
        region = rng.choice(list(districts))
        district = region + "-" + rng.choice(districts[region])
        job = rng.choice((["대학생", "취업준비생"] + jobs[:4]) if age < 25 else (["은퇴자", "무직", "자영업자", "프리랜서"] if age >= 60 else jobs))
        income = "해당없음" if job in ["대학생", "취업준비생", "은퇴자", "무직"] else rng.choice(incomes)
        family = rng.choice(["혼자 거주", "가족과 거주", "배우자와 거주"])
        hobby, priority = rng.choice(hobbies), rng.choice(priorities)
        last, first = names[i]
        name = last + first
        uid = str(uuid.uuid5(uuid.NAMESPACE_URL, f"panel-lab/additional-synthetic/20261205/{i}"))
        budget = rng.choice([20000, 30000, 40000, 60000, 80000, 100000])
        source = {"uuid": uid, "first_name": first, "middle_name": None, "last_name": last, "sex": sex, "age": age, "occupation": job, "region": region, "district": district, "income_bracket": income, "economic_activity_status": "미취업" if job in ["대학생", "취업준비생", "은퇴자", "무직"] else "취업", "family_type": family,
            "persona": f"{name}은 {district}에서 {family}하는 {age}세 {job} 소비자 시나리오다. 여가에는 {hobby}를 즐기며 구매 전 {priority}를 확인하는 것으로 설정했다. 별도로 생성한 합성 프로필이며 NVIDIA 원본 인물이 아니다.",
            "professional_persona": f"{job} 생활과 개인 일정을 함께 고려하며 일상용 제품을 비교하는 합성 시나리오다.",
            "finance_persona": f"제품 구매 시 {priority}를 우선 비교한다. 소득 구간과 생활상은 시뮬레이션용 설정이며 실제 개인의 금융 정보가 아니다.",
            "hobbies_and_interests": f"{hobby}와 일상 관리에 관심을 갖는 것으로 설정했다."}
        group = next((k for k, values in original["income_groups"].items() if income in values), "미분류")
        panels.append({"persona_id": f"P{i+51:04d}", "source_uuid": uid, "name": name, "source_profile": source,
            "provenance": {"kind": "additional_synthetic", "note": "Panel Lab 별도 합성 시나리오 · NVIDIA 원본 아님", "generator": "build-scenario-pool.py", "seed": 20261205},
            "selection": {"age_band": age // 10 * 10, "geography": "수도권" if region in ["서울", "경기", "인천"] else "비수도권", "income_group": group, "life_group": "추가 합성 시나리오", "life_group_note": "생성된 설정이며 원본 통계가 아님"},
            "simulation_assumptions": {"label": "별도 합성 프로필 및 화장품 시나리오 — NVIDIA 원본 아님", "skin_type": rng.choice(["건성", "지성", "복합성", "중성"]), "sensitivity": rng.choice(["민감성 우려 있음", "민감성 우려 미설정"]), "monthly_beauty_budget_krw": budget, "purchase_channel": rng.choice(["온라인 종합몰", "브랜드 공식몰", "오프라인 매장"]), "use_frequency": rng.choice(["매일 기본 관리", "매일 여러 단계 관리", "필요할 때 기본 관리"])}})
    assert len(panels) == len({p["source_uuid"] for p in panels}) == len({p["persona_id"] for p in panels}) == 1000
    return {"panel_version": "ko-cosmetics-mixed-pool-1000-v2", "pool_size": 1000, "source": "mixed-synthetic-scenarios", "source_url": "https://catalog.ngc.nvidia.com/orgs/nvidia/nemotron-personas/resources/nemotron-personas-dataset-ko_kr/0.0.1", "legacy_panel_version": "ko-cosmetics-50-v1", "legacy_count": 50,
        "source_provenance": [{"kind": "nvidia_source", "count": 50, "note": "기존 NVIDIA NGC 합성 프로필 보존"}, {"kind": "additional_synthetic", "count": 950, "note": "별도 생성한 합성 소비자 시나리오이며 NVIDIA 원본이 아님", "seed": 20261205}],
        "sampling_note": "NVIDIA 원본 기반 50명 + 별도 합성 시나리오 950명. 실제 인구를 대표하지 않음. 타깃 조건에 맞는 후보에서 비복원 무작위 추출.", "income_groups": original["income_groups"], "panels": panels}


if __name__ == "__main__":
    path = ROOT / "public/index.html"
    html = path.read_text()
    match = re.search(r'(<script[^>]*id="panel-data"[^>]*>)(.*?)(</script>)', html, re.S)
    pool = build_pool(json.loads(match[2]))
    encoded = json.dumps(pool, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    path.write_text(html[:match.start(2)] + encoded + html[match.end(2):])
    print("Pool: 1,000 unique IDs; 50 preserved NVIDIA profiles + 950 explicitly labeled additional synthetic scenarios.")
