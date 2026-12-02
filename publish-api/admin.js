// 后台管理员的身份层：建号、验口令、发/收会话、登录限流。
// 与老师（sessions）和设备（devices.token）两套身份完全隔离：这里只碰 admins / admin_sessions。
import { randomBytes } from "node:crypto";
import { ApiError } from "./errors.js";
import { hashPassword, verifyPassword, bearerToken } from "./auth.js";
import { newId, newToken } from "./ids.js";

export const ADMIN_NAME_MIN = 2;
export const ADMIN_NAME_MAX = 24;
export const ADMIN_PASSWORD_MIN = 10;

/** 建一个管理员。口令凭空生成，只有这一次返回值里能看到明文。 */
export function createAdmin(store, { name, password, now = Date.now() } = {}) {
  const clean = String(name || "").trim();
  if (clean.length < ADMIN_NAME_MIN || clean.length > ADMIN_NAME_MAX) {
    throw new ApiError(400, "BAD_ADMIN_NAME", `管理员名字要 ${ADMIN_NAME_MIN}–${ADMIN_NAME_MAX} 个字`);
  }
  if (store.admins.byName(clean)) {
    throw new ApiError(409, "ADMIN_EXISTS", `已经有叫「${clean}」的管理员了`);
  }
  const pass = password || randomAdminPassword();
  if (pass.length < ADMIN_PASSWORD_MIN) {
    throw new ApiError(400, "WEAK_PASSWORD", `口令至少 ${ADMIN_PASSWORD_MIN} 位`);
  }
  const { salt, hash } = hashPassword(pass);
  const id = newId("adm");
  store.admins.create({ id, name: clean, salt, hash, createdAt: now });
  return { id, name: clean, password: pass };
}

/** 重置口令：旧口令立刻失效，返回新的明文（只此一次） */
export function resetAdminPassword(store, id, password) {
  const admin = store.admins.byId(id);
  if (!admin) throw new ApiError(404, "NO_ADMIN", "没有这个管理员");
  const pass = password || randomAdminPassword();
  if (pass.length < ADMIN_PASSWORD_MIN) throw new ApiError(400, "WEAK_PASSWORD", `口令至少 ${ADMIN_PASSWORD_MIN} 位`);
  const { salt, hash } = hashPassword(pass);
  store.admins.setPassword(id, salt, hash);
  store.adminSessions.removeByAdmin(id); // 改口令 = 踢掉所有已登录的后台会话
  return { id, name: admin.name, password: pass };
}

/** 停用/启用：停用时把会话一起清掉 */
export function setAdminDisabled(store, id, disabled, now = Date.now()) {
  const admin = store.admins.byId(id);
  if (!admin) throw new ApiError(404, "NO_ADMIN", "没有这个管理员");
  store.admins.setDisabled(id, disabled ? now : null);
  if (disabled) store.adminSessions.removeByAdmin(id);
  return { id, name: admin.name, disabled };
}

export function removeAdmin(store, id) {
  const admin = store.admins.byId(id);
  if (!admin) throw new ApiError(404, "NO_ADMIN", "没有这个管理员");
  store.adminSessions.removeByAdmin(id);
  store.admins.remove(id);
  return { id, name: admin.name };
}

/** 32 个字符、去掉易混字符，抄写和输入都稳 */
export function randomAdminPassword(length = 16) {
  const alphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i += 1) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

// 登录限流：按「名字 + 来源 IP」数失败次数，超过就锁一会儿。
// 内存里存就够：单实例部署，重启清零不算漏洞（锁的是暴力猜，不是持久封禁）。
const FAILS = new Map();
const WINDOW_MS = 10 * 60 * 1000;

function clientKey(name, req) {
  const ip = (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket?.remoteAddress || "?";
  return `${name}|${ip}`;
}

export function noteLoginFail(name, req, now = Date.now()) {
  const key = clientKey(name, req);
  const row = FAILS.get(key);
  if (!row || now - row.first > WINDOW_MS) {
    FAILS.set(key, { first: now, count: 1 });
    return;
  }
  row.count += 1;
}

export function clearLoginFails(name, req) {
  FAILS.delete(clientKey(name, req));
}

export function loginLocked(name, req, now = Date.now(), limit = 5) {
  const row = FAILS.get(clientKey(name, req));
  if (!row) return 0;
  if (now - row.first > WINDOW_MS) {
    FAILS.delete(clientKey(name, req));
    return 0;
  }
  return row.count >= limit ? Math.ceil((WINDOW_MS - (now - row.first)) / 1000) : 0;
}

export function resetLoginFails() {
  FAILS.clear();
}

/** 校验口令，成功返回管理员行；失败抛 401（不区分"没这个人"和"口令错"） */
export function verifyAdminLogin(store, { name, password }, req, now = Date.now()) {
  const clean = String(name || "").trim();
  const locked = loginLocked(clean, req, now);
  if (locked) {
    throw new ApiError(429, "LOGIN_LOCKED", `口令错太多次，${Math.ceil(locked / 60)} 分钟后再试`);
  }
  const admin = store.admins.byName(clean);
  const ok = admin && !admin.disabled_at && admin.hash && verifyPassword(String(password || ""), admin.salt, admin.hash);
  if (!ok) {
    noteLoginFail(clean, req, now);
    throw new ApiError(401, "BAD_CREDENTIALS", "名字或口令不对");
  }
  clearLoginFails(clean, req);
  store.admins.touchLogin(admin.id, now);
  return admin;
}

export function issueAdminSession(store, adminId, ttlMs, now = Date.now()) {
  const token = newToken();
  store.adminSessions.create({ token, adminId, createdAt: now, expiresAt: now + ttlMs });
  return token;
}

/** 路由层用：任何带 Bearer 的请求都试一下是不是管理员；停用的直接当没登录 */
export function resolveAdmin(store, req, now = Date.now()) {
  const token = bearerToken(req);
  if (!token) return null;
  const admin = store.adminSessions.adminByToken(token, now);
  if (!admin || admin.disabled_at) return null;
  return { admin, token };
}

/** 审计：写操作一律留痕（不阻塞主流程，失败只打日志） */
export function audit(store, admin, action, { target = null, detail = null } = {}, now = Date.now()) {
  try {
    store.audit.add({
      at: now,
      adminId: admin?.id ?? null,
      adminName: admin?.name ?? null,
      action,
      target,
      detail: detail ? JSON.stringify(detail) : null,
    });
  } catch (error) {
    console.error("[publish-api] 审计写入失败:", action, error?.message || error);
  }
}
