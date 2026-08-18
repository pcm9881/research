/**
 * 최소 JSON Schema 검증기.
 *
 * LLM 출력을 무조건 신뢰하는 파이프라인은 언젠가 반드시 깨집니다.
 * 다만 우리가 쓰는 스키마는 단순해서 ajv 를 끌어올 필요가 없습니다.
 * 지원: type, required, properties, items, enum, minLength, minItems,
 *      maxItems, additionalProperties(무시), nullable
 *
 * 반환: { ok, errors: string[] }  — 어느 경로가 왜 틀렸는지까지 알려줍니다.
 */
export function validate(value, schema, pathStr = '$') {
  const errors = [];
  check(value, schema, pathStr, errors);
  return { ok: errors.length === 0, errors };
}

function typeOf(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (Number.isInteger(v)) return 'integer';
  return typeof v;
}

function check(v, s, p, errors) {
  if (!s) return;

  if (s.nullable && v === null) return;

  if (s.type) {
    const types = Array.isArray(s.type) ? s.type : [s.type];
    const actual = typeOf(v);
    const ok = types.some((t) => (t === 'number' ? actual === 'number' || actual === 'integer' : t === actual));
    if (!ok) {
      errors.push(`${p}: ${types.join('|')} 이어야 하는데 ${actual}`);
      return; // 타입이 틀리면 하위 검사는 무의미
    }
  }

  if (s.enum && !s.enum.includes(v)) {
    errors.push(`${p}: ${JSON.stringify(v)} 는 허용값(${s.enum.join(', ')}) 이 아님`);
  }

  if (typeof v === 'string') {
    if (s.minLength != null && v.trim().length < s.minLength) {
      errors.push(`${p}: 최소 ${s.minLength}자 필요 (현재 ${v.trim().length})`);
    }
  }

  if (Array.isArray(v)) {
    if (s.minItems != null && v.length < s.minItems) errors.push(`${p}: 최소 ${s.minItems}개 필요 (현재 ${v.length})`);
    if (s.maxItems != null && v.length > s.maxItems) errors.push(`${p}: 최대 ${s.maxItems}개 (현재 ${v.length})`);
    if (s.items) v.forEach((el, i) => check(el, s.items, `${p}[${i}]`, errors));
  }

  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const key of s.required ?? []) {
      const val = v[key];
      if (val === undefined || val === null || (typeof val === 'string' && val.trim() === '')) {
        errors.push(`${p}.${key}: 필수 필드 누락`);
      }
    }
    for (const [key, sub] of Object.entries(s.properties ?? {})) {
      if (v[key] !== undefined) check(v[key], sub, `${p}.${key}`, errors);
    }
  }
}

/**
 * 배열 항목 단위로 걸러내기. 전체를 실패시키는 대신 깨진 항목만 버립니다.
 * "항목 하나 때문에 오늘 다이제스트가 안 나가는" 상황을 막습니다.
 */
export function filterValid(items, itemSchema) {
  const kept = [];
  const dropped = [];
  for (const [i, item] of items.entries()) {
    const { ok, errors } = validate(item, itemSchema, `items[${i}]`);
    if (ok) kept.push(item);
    else dropped.push({ index: i, errors });
  }
  return { kept, dropped };
}
