#!/usr/bin/env node
/*
  后台管理员的命令行：建号、改口令、停用、删除。
  口令默认随机生成并打印一次（不落盘、不入库明文），要自己定就加 --password。
  管理员账号只存在服务的数据库里，所以要先指到同一个库：
    DB_PATH=/var/lib/class-board/publish.db node publish-api/tools/admin.mjs list
  用法：
    node publish-api/tools/admin.mjs add 张三
    node publish-api/tools/admin.mjs add 张三 --password 'xxx'
    node publish-api/tools/admin.mjs list
    node publish-api/tools/admin.mjs reset 张三
    node publish-api/tools/admin.mjs disable 张三
    node publish-api/tools/admin.mjs enable 张三
    node publish-api/tools/admin.mjs delete 张三
*/
import { loadConfig } from "../config.js";
import { openStore } from "../store.js";
import { createAdmin, removeAdmin, resetAdminPassword, setAdminDisabled } from "../admin.js";

const [, , command, nameArg, ...rest] = process.argv;
const flag = (key) => {
  const i = rest.indexOf(`--${key}`);
  return i >= 0 ? rest[i + 1] : null;
};

function usage(code = 0) {
  console.log(
    [
      "用法：node publish-api/tools/admin.mjs <命令> [名字] [--password 口令]",
      "",
      "  add <名字>        建管理员（口令随机生成并打印一次）",
      "  list              列出所有管理员",
      "  reset <名字>      重置口令（已登录的后台会话全部失效）",
      "  disable <名字>    停用（同时踢掉会话）",
      "  enable <名字>     重新启用",
      "  delete <名字>     删除管理员",
      "",
      "库不在默认位置时先设 DB_PATH（线上：/var/lib/class-board/publish.db）",
    ].join("\n"),
  );
  process.exit(code);
}

const config = loadConfig();
const store = openStore(config.dbPath);

try {
  if (!command || command === "-h" || command === "--help") usage();

  if (command === "list") {
    const rows = store.admins.list();
    if (!rows.length) {
      console.log("还没有管理员。用 `node publish-api/tools/admin.mjs add 你的名字` 建一个。");
    } else {
      for (const row of rows) {
        const last = row.lastLoginAt ? new Date(row.lastLoginAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false }) : "从未登录";
        console.log(`${row.disabledAt ? "停用" : "正常"}  ${row.name}  最近登录 ${last}`);
      }
    }
  } else if (command === "add") {
    if (!nameArg) usage(1);
    const created = createAdmin(store, { name: nameArg, password: flag("password") || undefined });
    console.log(`已创建管理员「${created.name}」`);
    console.log(`口令（只显示这一次）：${created.password}`);
    console.log("登录地址：<你的站点>/admin");
  } else {
    if (!nameArg) usage(1);
    const admin = store.admins.byName(nameArg);
    if (!admin) {
      console.error(`没有叫「${nameArg}」的管理员`);
      process.exit(1);
    }
    if (command === "reset") {
      const next = resetAdminPassword(store, admin.id, flag("password") || undefined);
      console.log(`已重置「${next.name}」的口令（只显示这一次）：${next.password}`);
    } else if (command === "disable") {
      setAdminDisabled(store, admin.id, true);
      console.log(`已停用「${admin.name}」，已登录的后台会话已踢掉`);
    } else if (command === "enable") {
      setAdminDisabled(store, admin.id, false);
      console.log(`已启用「${admin.name}」`);
    } else if (command === "delete") {
      removeAdmin(store, admin.id);
      console.log(`已删除「${admin.name}」`);
    } else {
      usage(1);
    }
  }
} catch (error) {
  console.error(error?.message || error);
  process.exit(1);
} finally {
  store.close();
}
