// 配置只有一个来源：环境变量；没有就落到"本机能直接跑"的默认值。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BOARD_DIR = path.join(HERE, "..", "board-web");

const HOUR = 3600 * 1000;

/*
  大屏页面的"版本"：取 board-web 里会变的那几个文件的最新 mtime。
  大屏宿主只做数据热替换、不会自己刷新页面，所以 board.js 每 10 分钟拿这个值比对，
  变了就整页重载——不然线上换了 CSS/JS，常开着的屏会一直跑旧代码。
  不引 git、不读构建产物：部署是解包，mtime 就是这次部署的时间，够用且零依赖。
  目录缺失（比如只跑 API 的场景）就返回空串，页面那边会当作"拿不到版本"直接跳过。
*/
function boardVersionOf(dir) {
  const groups = ["", "core", "blocks"];
  let newest = 0;
  for (const group of groups) {
    const full = group ? path.join(dir, group) : dir;
    let names = [];
    try {
      names = fs.readdirSync(full);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!/\.(js|css|html|svg|json)$/i.test(name)) continue;
      try {
        const stat = fs.statSync(path.join(full, name));
        if (stat.mtimeMs > newest) newest = stat.mtimeMs;
      } catch {
        /* 读不到就不算，别让一个坏文件把整站拖垮 */
      }
    }
  }
  return newest ? String(Math.round(newest)) : "";
}

// 平台容器（Railway / Fly / Render / Cloud Run）里不设 HOST 时必须监听 0.0.0.0，
// 否则平台的健康检查从容器外连不上，部署看起来"起来了"却一直是 502。
const PLATFORM_ENV = ["RAILWAY_ENVIRONMENT", "FLY_APP_NAME", "RENDER", "K_SERVICE"];

function resolveHost(env) {
  if (env.HOST) return env.HOST;
  return PLATFORM_ENV.some((key) => env[key]) ? "0.0.0.0" : "127.0.0.1";
}

export function loadConfig(env = process.env) {
  const dbPath = env.DB_PATH || path.join(HERE, "data", "publish.db");
  // 内存库（冒烟测试）没有落盘目录，安装包目录就落到 data/ 下
  const dbDir = dbPath.startsWith(":") ? path.join(HERE, "data") : path.dirname(dbPath);
  return {
    host: resolveHost(env),
    port: Number(env.PORT || 8787),
    dbPath,
    // 安装包（msi）放在数据库旁边，线上是 /var/lib/class-board/downloads；不进 git，发版时人工上传
    downloadDir: env.DOWNLOAD_DIR || path.join(dbDir, "downloads"),
    // 开班级密钥的"规律种子"：服务器只存种子，校验 verifyClaimKey()，不存任何发出去的密钥。
    // 没配就谁也不能建班（防止公网被陌生人占号）。
    claimKeySecret: (env.CLAIM_KEY_SECRET || "").trim(),
    // 建班时给这个班写死的服务期（天），默认一年；密钥本身不带日期
    licenseDays: Math.max(1, Number(env.LICENSE_DAYS || 365) || 365),
    // "创建班级"页开通密钥输入框下面那句话。留空 = 不显示（自建实例的默认）。
    // 作者的官方实例填"去哪领密钥"，用来告诉试用的人密钥从哪来。
    inviteHint: (env.INVITE_HINT || "").trim(),
    // 大屏页面版本：board.js 用它判断"线上代码是不是换了"，换了就自己重载
    boardVersion: boardVersionOf(BOARD_DIR),
    // 老师端会话：默认一周，够一个教学周不用反复登录
    sessionTtlMs: Number(env.SESSION_TTL_HOURS || 168) * HOUR,
    // 后台管理员会话：默认 12 小时，一天一登，别在共用电脑上留太久
    adminSessionTtlMs: Number(env.ADMIN_SESSION_HOURS || 12) * HOUR,
    // 大屏配对认领（claim）的有效期：默认 10 分钟。
    // 方向是"大屏显示码、老师手机扫码"，所以这 10 分钟是给老师找手机、扫码、登录用的。
    pairTtlMs: Number(env.CLAIM_TTL_MINUTES || env.PAIR_TTL_MINUTES || 10) * 60 * 1000,
    // 配对码是公开接口：按 IP 限流，防止有人枚举 6 位码把别人的屏抢走
    claimRateLimit: Math.max(1, Number(env.CLAIM_RATE_LIMIT || 5) || 5),
    claimRateWindowMs: Number(env.CLAIM_RATE_WINDOW_MINUTES || 10) * 60 * 1000,
    // 全局挂起的认领上限：再多人同时开屏也只占这么多行，防内存/表膨胀
    claimPendingMax: Math.max(1, Number(env.CLAIM_PENDING_MAX || 2000) || 2000),
    // 单份看板数据上限：8 个板块的文本，64KB 已经远超真实用量
    maxBodyBytes: Number(env.MAX_BODY_KB || 64) * 1024,
    now: () => Date.now(),
  };
}
