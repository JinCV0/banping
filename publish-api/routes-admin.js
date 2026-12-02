// 后台管理接口：/api/v1/admin/*。全部要管理员会话，只有 login 例外。
// 路由表是精确路径匹配，所以班级用 ?code= 而不是路径段——加参数不用动路由层。
import { ApiError } from "./errors.js";
import { createClaimKey } from "./claim.js";
import { hashPassword } from "./auth.js";
import { audit, issueAdminSession, randomAdminPassword, verifyAdminLogin } from "./admin.js";

const DAY = 86_400_000;
const ONLINE_MS = 5 * 60 * 1000;

function num(value, fallback) {
  if (value === null || value === undefined || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function needCode(url) {
  const code = String(url.searchParams.get("code") || "").trim();
  if (!/^\d{8}$/.test(code)) throw new ApiError(400, "BAD_CODE", "班级码是 8 位数字");
  return code;
}

function findClass(store, code) {
  const klass = store.classes.byCode(code);
  if (!klass) throw new ApiError(404, "NO_CLASS", "没有这个班级");
  return klass;
}

function summarize(row, now) {
  const online = row.lastSeen && now - row.lastSeen < ONLINE_MS;
  return {
    code: row.code,
    name: row.name,
    ownerName: row.ownerName || "",
    people: row.people ?? 0,
    members: row.members ?? 0,
    devices: row.devices ?? 0,
    deviceOnline: Boolean(online),
    lastSeen: row.lastSeen || null,
    revision: row.revision ?? null,
    updatedAt: row.updatedAt || null,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt || null,
    expired: Boolean(row.expiresAt) && row.expiresAt <= now,
    claimed: Boolean(row.claimUid),
  };
}

export function adminRoutes({ config }) {
  const ttl = config.adminSessionTtlMs ?? 12 * 3_600_000;

  return [
    {
      method: "POST",
      path: "/api/v1/admin/login",
      auth: "none",
      async handler({ req, res, body, store, config, sendJson }) {
        const now = config.now();
        store.adminSessions.purgeExpired(now);
        const admin = verifyAdminLogin(store, body, req, now);
        const token = issueAdminSession(store, admin.id, ttl, now);
        audit(store, admin, "admin.login", {}, now);
        return sendJson(res, 200, { token, admin: { name: admin.name }, expiresInSec: Math.round(ttl / 1000) });
      },
    },
    {
      method: "POST",
      path: "/api/v1/admin/logout",
      auth: "admin",
      async handler({ res, store, admin, adminToken, sendJson }) {
        store.adminSessions.remove(adminToken);
        audit(store, admin, "admin.logout");
        return sendJson(res, 200, { ok: true });
      },
    },
    {
      method: "GET",
      path: "/api/v1/admin/me",
      auth: "admin",
      async handler({ res, admin, sendJson }) {
        return sendJson(res, 200, { admin: { name: admin.name, lastLoginAt: admin.last_login_at || null } });
      },
    },
    {
      method: "GET",
      path: "/api/v1/admin/stats",
      auth: "admin",
      async handler({ res, store, config, sendJson }) {
        const now = config.now();
        const rows = store.classes.listAll().map((row) => summarize(row, now));
        const stats = {
          classes: rows.length,
          expired: rows.filter((r) => r.expired).length,
          noDevice: rows.filter((r) => r.devices === 0).length,
          devicesOnline: rows.filter((r) => r.deviceOnline).length,
          people: rows.reduce((sum, r) => sum + r.people, 0),
          newThisWeek: rows.filter((r) => now - r.createdAt < 7 * DAY).length,
          publishedThisWeek: rows.filter((r) => r.updatedAt && now - r.updatedAt < 7 * DAY).length,
          claimKeysReady: Boolean(config.claimKeySecret),
          now,
          licenseDays: config.licenseDays,
        };
        return sendJson(res, 200, stats);
      },
    },
    {
      method: "GET",
      path: "/api/v1/admin/classes",
      auth: "admin",
      async handler({ res, url, store, config, sendJson }) {
        const now = config.now();
        const q = String(url.searchParams.get("q") || "").trim().toLowerCase();
        let rows = store.classes.listAll().map((row) => summarize(row, now));
        if (q) {
          rows = rows.filter((r) =>
            [r.code, r.name, r.ownerName].some((field) => String(field || "").toLowerCase().includes(q)),
          );
        }
        return sendJson(res, 200, { classes: rows, now });
      },
    },
    {
      method: "GET",
      path: "/api/v1/admin/class",
      auth: "admin",
      async handler({ res, url, store, config, sendJson }) {
        const now = config.now();
        const klass = findClass(store, needCode(url));
        const device = store.devices.byClass(klass.id);
        const snapshot = store.snapshots.get(klass.id);
        const owner = store.users.ownerOf(klass.id);
        return sendJson(res, 200, {
          class: summarize(
            {
              ...klass,
              ownerName: owner?.name || "",
              createdAt: klass.created_at,
              expiresAt: klass.expires_at,
              claimUid: klass.claim_uid,
              revision: snapshot?.revision ?? 0,
              updatedAt: snapshot?.updatedAt || null,
            },
            now,
          ),
          people: store.users.listByClass(klass.id).map((u) => ({
            name: u.name,
            role: u.role,
            subject: u.subject || "",
            createdAt: u.created_at,
            loginCode: u.login_code || "",
            lastUsedAt: u.last_used_at || null,
          })),
          device: device
            ? {
                id: device.id,
                name: device.name || "",
                screenCode: device.screen_code || "",
                createdAt: device.created_at,
                lastSeen: device.last_seen || null,
                online: Boolean(device.last_seen && now - device.last_seen < ONLINE_MS),
              }
            : null,
          snapshot: snapshot ? { revision: snapshot.revision, updatedAt: snapshot.updatedAt, updatedBy: snapshot.updatedBy } : null,
          sessions: store.sessions.countByClass(klass.id),
          audit: store.audit.byTarget(klass.code, 20).map((row) => ({
            at: row.at,
            adminName: row.admin_name,
            action: row.action,
            detail: row.detail,
          })),
        });
      },
    },
    {
      method: "POST",
      path: "/api/v1/admin/class/extend",
      auth: "admin",
      async handler({ res, body, store, config, admin, sendJson }) {
        const now = config.now();
        const klass = findClass(store, String(body.code || "").trim());
        const days = Math.round(num(body.days, 0));
        if (days < 1 || days > 3650) throw new ApiError(400, "BAD_DAYS", "天数要 1–3650");
        const base = klass.expires_at && klass.expires_at > now ? klass.expires_at : now;
        const next = base + days * DAY;
        store.classes.setExpiry(klass.id, next);
        audit(store, admin, "class.extend", { target: klass.code, detail: { days, from: klass.expires_at, to: next } }, now);
        return sendJson(res, 200, { ok: true, expiresAt: next });
      },
    },
    {
      method: "POST",
      path: "/api/v1/admin/class/reset-owner",
      auth: "admin",
      async handler({ res, body, store, config, admin, sendJson }) {
        const now = config.now();
        const klass = findClass(store, String(body.code || "").trim());
        const owner = store.users.ownerOf(klass.id);
        if (!owner) throw new ApiError(404, "NO_OWNER", "这个班没有班主任账号");
        const password = String(body.password || "").trim() || randomAdminPassword(10);
        if (password.length < 6) throw new ApiError(400, "WEAK_PASSWORD", "口令至少 6 位");
        const { salt, hash } = hashPassword(password);
        store.users.setPassword(owner.id, salt, hash);
        // 改口令 = 让这个班已经登录的设备之外的老师会话全部失效
        store.sessions.removeByClass(klass.id);
        audit(store, admin, "class.reset-owner", { target: klass.code, detail: { owner: owner.name } }, now);
        return sendJson(res, 200, { ok: true, ownerName: owner.name, password });
      },
    },
    {
      method: "POST",
      path: "/api/v1/admin/class/unbind",
      auth: "admin",
      async handler({ res, body, store, config, admin, sendJson }) {
        const now = config.now();
        const klass = findClass(store, String(body.code || "").trim());
        const device = store.devices.byClass(klass.id);
        if (!device) throw new ApiError(404, "NO_DEVICE", "这个班没有绑定大屏");
        store.transaction(() => {
          store.pairClaims.removeByClass(klass.id);
          store.devices.remove(device.id);
        });
        audit(store, admin, "class.unbind", { target: klass.code, detail: { screenCode: device.screen_code } }, now);
        return sendJson(res, 200, { ok: true });
      },
    },
    {
      method: "POST",
      path: "/api/v1/admin/class/delete",
      auth: "admin",
      async handler({ res, body, store, config, admin, sendJson }) {
        const now = config.now();
        const klass = findClass(store, String(body.code || "").trim());
        if (String(body.confirm || "").trim() !== klass.code) {
          throw new ApiError(400, "CONFIRM_MISMATCH", "要删班级，请把班级码原样再输一遍确认");
        }
        store.transaction(() => {
          store.sessions.removeByClass(klass.id);
          store.loginCodes.removeByClass(klass.id);
          store.pairClaims.removeByClass(klass.id);
          store.devices.removeByClass(klass.id);
          store.snapshots.remove(klass.id);
          store.users.removeByClass(klass.id);
          store.classes.remove(klass.id);
        });
        audit(store, admin, "class.delete", { target: klass.code, detail: { name: klass.name } }, now);
        return sendJson(res, 200, { ok: true, deleted: { code: klass.code, name: klass.name } });
      },
    },
    {
      method: "POST",
      path: "/api/v1/admin/claim-keys",
      auth: "admin",
      async handler({ res, body, store, config, admin, sendJson }) {
        const now = config.now();
        if (!config.claimKeySecret) {
          throw new ApiError(409, "CLAIM_DISABLED", "这台服务器没配 CLAIM_KEY_SECRET，发不了开通密钥");
        }
        const count = Math.round(num(body.count, 1));
        if (count < 1 || count > 50) throw new ApiError(400, "BAD_COUNT", "一次最多 50 把");
        const keys = Array.from({ length: count }, () => createClaimKey(config.claimKeySecret));
        audit(store, admin, "claim.generate", { detail: { count } }, now);
        return sendJson(res, 200, { keys });
      },
    },
    {
      method: "GET",
      path: "/api/v1/admin/audit",
      auth: "admin",
      async handler({ res, url, store, sendJson }) {
        const limit = Math.min(Math.max(Math.round(num(url.searchParams.get("limit"), 50)), 1), 200);
        return sendJson(res, 200, {
          entries: store.audit.recent(limit).map((row) => ({
            at: row.at,
            adminName: row.admin_name,
            action: row.action,
            target: row.target,
            detail: row.detail,
          })),
        });
      },
    },
  ];
}
