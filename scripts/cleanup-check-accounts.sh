#!/usr/bin/env bash
# 점검용 계정 정리 — 시연 점검·QA가 만든 계정과 그 대화·토큰 기록을 로컬 DB에서 지운다.
#
#   scripts/cleanup-check-accounts.sh           # 지울 대상 수만 보여 준다 (변경 없음)
#   scripts/cleanup-check-accounts.sh --apply   # 한 트랜잭션에서 지운다
#
# 대상: example.com 도메인의 점검 계정 접두어(demo-check-·demo-ui-·demo-exp-·qa-·rl-).
# 관리자 시드 계정과 그 밖의 계정은 건드리지 않는다.
# app 스키마 외래 키에 ON DELETE CASCADE가 없으므로 자식 테이블부터 지운다(db-design app 스키마).
# backend가 prod 프로필이면 실행하지 않는다. 종료 코드: 0 = 성공, 1 = 실패, 2 = 사용법 오류.
set -euo pipefail

APPLY=0
case "${1:-}" in
  "") ;;
  --apply) APPLY=1 ;;
  *) echo "사용법: $0 [--apply]" >&2; exit 2 ;;
esac

PROJECT="${COMPOSE_PROJECT_NAME:-contextq}"
DB="docker compose -p $PROJECT exec -T postgres sh -c"
PSQL='psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At'

profile="$(docker compose -p "$PROJECT" exec -T backend printenv SPRING_PROFILES_ACTIVE 2>/dev/null || true)"
if [[ "$profile" == *prod* ]]; then
  echo "backend 프로필이 prod라 실행하지 않습니다." >&2
  exit 1
fi

# 점검 계정 집합 — 아래 모든 문장이 같은 조건을 쓴다
TARGETS="SELECT id FROM app.users WHERE email LIKE ANY (ARRAY[
  'demo-check-%@example.com', 'demo-ui-%@example.com', 'demo-exp-%@example.com',
  'qa-%@example.com', 'rl-%@example.com'])"

COUNT_SQL="
SELECT 'users ' || count(*) FROM app.users WHERE id IN ($TARGETS);
SELECT 'conversations ' || count(*) FROM app.conversations WHERE user_id IN ($TARGETS);
SELECT 'messages ' || count(*) FROM app.messages WHERE conversation_id IN
  (SELECT id FROM app.conversations WHERE user_id IN ($TARGETS));
SELECT 'token_families ' || count(*) FROM app.token_families WHERE user_id IN ($TARGETS);"

echo "== 지울 대상 =="
$DB "$PSQL" <<<"$COUNT_SQL"

if [[ $APPLY -eq 0 ]]; then
  echo "변경하지 않았습니다. 지우려면 --apply를 붙이세요."
  exit 0
fi

DELETE_SQL="
BEGIN;
DELETE FROM app.refresh_tokens WHERE family_id IN
  (SELECT id FROM app.token_families WHERE user_id IN ($TARGETS));
DELETE FROM app.token_families WHERE user_id IN ($TARGETS);
DELETE FROM app.message_sources WHERE message_id IN
  (SELECT m.id FROM app.messages m JOIN app.conversations c ON c.id = m.conversation_id
   WHERE c.user_id IN ($TARGETS));
DELETE FROM app.messages WHERE conversation_id IN
  (SELECT id FROM app.conversations WHERE user_id IN ($TARGETS));
DELETE FROM app.conversations WHERE user_id IN ($TARGETS);
DELETE FROM app.users WHERE id IN ($TARGETS);
COMMIT;"

$DB "$PSQL" <<<"$DELETE_SQL" >/dev/null
echo "== 정리 후 =="
$DB "$PSQL" <<<"$COUNT_SQL"
