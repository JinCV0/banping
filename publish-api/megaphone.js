// 大喇叭：老师发一句 15 字以内的话，大屏整屏盖住 5 秒。
// 只放内存——它是"现在就要喊"的东西：不落库、不进快照、重启就没了，
// 也不碰 revision（否则老师保存时会被乐观锁误判成冲突）。
const TEXT_MAX = 15;
const TTL_MS = 5 * 1000;
const COOLDOWN_MS = 10 * 1000;

export function createMegaphones({ ttlMs = TTL_MS, cooldownMs = COOLDOWN_MS, now = Date.now } = {}) {
  const activeByClass = new Map(); // classId -> { text, until, at }
  const lastAt = new Map(); // classId -> 上次发送时刻（冷却用）

  // 仍在有效期内的那条；过期的顺手清掉
  function active(classId) {
    const item = activeByClass.get(classId);
    if (!item) return null;
    if (item.until <= now()) {
      activeByClass.delete(classId);
      return null;
    }
    return item;
  }

  function post(classId, raw) {
    const text = String(raw ?? "").replace(/\s+/g, " ").trim();
    const chars = Array.from(text);
    if (!chars.length) return { ok: false, code: "EMPTY", message: "先写要广播的内容" };
    if (chars.length > TEXT_MAX) return { ok: false, code: "TOO_LONG", message: "最多 " + TEXT_MAX + " 个字" };

    const at = now();
    const last = lastAt.get(classId) ?? 0;
    if (at - last < cooldownMs) {
      return { ok: false, code: "COOLDOWN", message: "刚广播过，过几秒再发" };
    }
    lastAt.set(classId, at);
    const item = { text, until: at + ttlMs, at };
    activeByClass.set(classId, item);
    return { ok: true, text, until: item.until };
  }

  return { post, active, textMax: TEXT_MAX, ttlMs, cooldownMs };
}
