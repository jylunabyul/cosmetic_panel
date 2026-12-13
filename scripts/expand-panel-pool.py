"""Expand from original NVIDIA profiles; never duplicate or invent source identities."""
import argparse
import hashlib
import json
import random
import re
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HTML = ROOT / "public/index.html"
DATASET = "nvidia/Nemotron-Personas-Korea"


def read_rows(path):
    value = json.loads(path.read_text())
    if isinstance(value, list):
        return value
    return [r.get("row", r) for r in value["rows"]]


def fetch_rows():
    rows = []
    revisions = set()
    for offset in range(0, 2000, 100):
        query = urllib.parse.urlencode(dict(dataset=DATASET, config="default", split="train", offset=offset, length=100))
        with urllib.request.urlopen("https://datasets-server.huggingface.co/rows?" + query, timeout=40) as response:
            value = json.load(response)
        rows.extend(r["row"] for r in value["rows"])
        if value.get("dataset_git_revision"):
            revisions.add(value["dataset_git_revision"])
        if not value["rows"]:
            break
    if len(revisions) > 1:
        raise ValueError("Dataset revision changed during download; retry from a stable revision.")
    return rows, sorted(revisions)


def expand(rows, original, source_note):
    # Keep all original IDs/UUIDs and ordering so historical reports remain valid.
    legacy = original.get("legacy_panels") or json.loads(json.dumps(original["panels"][:50]))
    panels = []
    seen = set()
    candidates = []
    fields = ["uuid", "first_name", "middle_name", "last_name", "sex", "age", "occupation", "region", "district", "income_bracket", "economic_activity_status", "family_type", "persona", "professional_persona", "finance_persona", "hobbies_and_interests"]
    for row in rows:
        uid = row.get("uuid")
        if not isinstance(uid, str) or not uid or uid in seen:
            continue
        if not isinstance(row.get("age"), (int, float)) or not 18 <= row["age"] <= 100:
            continue
        required = ["sex", "occupation", "district", "persona"]
        if any(not isinstance(row.get(k), str) or not row[k] for k in required):
            continue
        if row["sex"] not in ["여자", "남자"]:
            continue
        seen.add(uid)
        candidates.append(row.copy())
    if len(candidates) < 1000:
        raise ValueError(f"Need 1000 official unique adult profiles; found {len(candidates)}. Repository was not changed.")
    random.Random(42).shuffle(candidates)
    for source in candidates[:1000]:
        uid = source["uuid"]
        number = int(hashlib.sha256(uid.encode()).hexdigest(), 16)
        income = next((group for group, values in original.get("income_groups", {}).items() if source.get("income_bracket") in values), "미분류")
        panels.append({
            "persona_id": f"P{len(panels)+1:04d}", "source_uuid": uid,
            "name": ((source.get("last_name") or "") + (source.get("middle_name") or "") + (source.get("first_name") or "")) or f"패널 {len(panels)+1:04d}",
            "source_profile": {**source, "region": source.get("region") or str(source.get("district", "")).split("-")[0]},
            "provenance": {"kind": "nvidia_source", "dataset": DATASET, "revision": source_note.get("revision_before"), "license": "cc-by-4.0", "source_url": "https://huggingface.co/datasets/"+DATASET, "record_sha256": hashlib.sha256(json.dumps(source,ensure_ascii=False,sort_keys=True).encode()).hexdigest(), "normalization_note": "이름 미제공 시 패널 번호 표시. region은 district의 광역지역에서 유도. 소득 등 누락 원본 속성은 추정하지 않음."},
            "selection": {"age_band": int(source["age"]) // 10 * 10, "geography": "수도권" if (source.get("region") or source.get("district", "").split("-")[0]) in ["서울", "경기", "인천"] else "비수도권", "income_group": income, "life_group": "미분류", "life_group_note": "별도 생활단계 추정 없음"},
            "simulation_assumptions": {
                "label": "추가 시뮬레이션 가정 — NVIDIA 원본 정보 아님",
                "skin_type": ["건성", "지성", "복합성", "중성"][number % 4],
                "sensitivity": ["민감성 우려 있음", "민감성 우려 미설정"][(number // 4) % 2],
                "monthly_beauty_budget_krw": [20000, 40000, 60000, 100000][(number // 8) % 4],
                "purchase_channel": ["온라인 종합몰", "브랜드 공식몰", "오프라인 매장"][(number // 32) % 3],
                "use_frequency": ["매일 기본 관리", "매일 여러 단계 관리", "필요할 때 기본 관리"][(number // 96) % 3],
            },
        })
    assert len(panels) == len({p["source_uuid"] for p in panels}) == 1000
    return {
        "panel_version": "ko-cosmetics-nemotron-official-1000-v1", "pool_size": 1000,
        "source": DATASET, "source_url": "https://huggingface.co/datasets/" + DATASET,
        "legacy_panel_version": "ko-cosmetics-50-v1", "legacy_count": 50, "legacy_panels": legacy,
        "source_provenance": {"archived_legacy_count":50,"official_hf_count":1000,**source_note}, "seed": 42, "source_attribution": "NVIDIA · Nemotron-Personas-Korea (CC BY 4.0)",
        "sampling_note": "공식 NVIDIA Nemotron-Personas-Korea에서 확인한 고유 성인 프로필 1000명. 기존 50명은 과거 리포트 조회용 별도 보관이며 활성 풀에 포함하지 않음. 이름·소득 등 원본 미제공 항목은 생성하지 않음. 전체 인구를 대표하는 확률표본이 아님. 실행 시 타깃 조건에 맞는 후보에서 무작위 비복원 추출.",
        "income_groups": original.get("income_groups", {}), "panels": panels,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, help="Locally supplied NVIDIA dataset JSON rows")
    parser.add_argument("--fetch", action="store_true", help="Download the official Hugging Face dataset rows")
    args = parser.parse_args()
    if not args.input and not args.fetch:
        parser.error("Provide --input or --fetch. No synthetic source profiles are fabricated.")
    html = HTML.read_text()
    match = re.search(r'(<script[^>]*id="panel-data"[^>]*>)(.*?)(</script>)', html, re.S)
    original = json.loads(match[2])
    if args.input:
        raw = args.input.read_bytes()
        rows, provenance = read_rows(args.input), {"input_sha256": hashlib.sha256(raw).hexdigest(), "dataset": DATASET}
        sidecar=args.input.parent / "provenance.json"
        if sidecar.exists():provenance.update(json.loads(sidecar.read_text()))
    else:
        rows, revisions = fetch_rows()
        provenance = {"dataset": DATASET, "dataset_git_revisions": revisions, "downloaded_rows": len(rows), "split": "train", "offset": 0}
    pool = expand(rows, original, provenance)
    encoded = json.dumps(pool, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    HTML.write_text(html[:match.start(2)] + encoded + html[match.end(2):])
    print("Updated source pool to 1,000 unique NVIDIA profiles. Rebuild Pages/n8n and run tests before publishing.")


if __name__ == "__main__":
    main()
