// 后台前端：一个文件够用，没有框架。数据全走 /api/v1/admin/*，token 放在 sessionStorage。
(function () {
  const TOKEN_KEY = "cb_admin_token";
  const $ = (id) => document.getElementById(id);
  const esc = (text) => String(text ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

  const time = (ms) => (ms ? new Date(ms).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");
  const day = (ms) => (ms ? new Date(ms).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" }) : "—");

  let token = sessionStorage.getItem(TOKEN_KEY) || "";
  let classes = [];

  function setToken(next) {
    token = next || "";
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  }

  async function api(path, options = {}) {
    const res = await fetch(path, {
      method: options.method || "GET",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      setToken("");
      showLogin("登录过期了，重新登一下");
      throw new Error("unauthorized");
    }
    if (!res.ok) throw new Error(data?.error?.message || `请求失败（${res.status}）`);
    return data;
  }

  function toast(text) {
    const el = $("toast");
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("show"), 1800);
  }

  function showLogin(message) {
    $("app").hidden = true;
    $("login").hidden = false;
    drawer.open = false;
    $("login-msg").textContent = message || "";
    $("login-name").focus();
  }

  function showApp() {
    $("login").hidden = true;
    $("app").hidden = false;
  }

  // ---------- 登录 ----------
  $("login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    $("login-msg").textContent = "";
    $("login-submit").disabled = true;
    try {
      const data = await api("/api/v1/admin/login", {
        method: "POST",
        body: { name: $("login-name").value.trim(), password: $("login-password").value },
      });
      setToken(data.token);
      showApp();
      $("who").textContent = data.admin.name;
      await refresh();
    } catch (error) {
      $("login-msg").textContent = error.message === "unauthorized" ? "" : error.message;
    } finally {
      $("login-submit").disabled = false;
    }
  });

  $("logout").addEventListener("click", async () => {
    try { await api("/api/v1/admin/logout", { method: "POST" }); } catch { /* 会话没了也一样 */ }
    setToken("");
    showLogin();
  });

  // ---------- 列表 ----------
  async function refresh() {
    const q = $("q").value.trim();
    const [stats, list] = await Promise.all([
      api("/api/v1/admin/stats"),
      api(`/api/v1/admin/classes${q ? `?q=${encodeURIComponent(q)}` : ""}`),
    ]);
    renderStats(stats);
    classes = list.classes;
    renderRows(list.now);
  }

  function renderStats(s) {
    const items = [
      [s.classes, "班级"],
      [s.people, "老师账号"],
      [s.devicesOnline, "大屏在线"],
      [s.publishedThisWeek, "本周有发布"],
      [s.expired, "已到期"],
      [s.newThisWeek, "本周新建"],
    ];
    $("stats").innerHTML = items.map(([value, label]) => `<div class="stat"><b>${value}</b><span>${label}</span></div>`).join("");
  }

  function renderRows(now) {
    $("rows").innerHTML = classes.map((row) => {
      const expireTag = row.expiresAt
        ? row.expired
          ? `<span class="tag bad">已过期</span> ${day(row.expiresAt)}`
          : `${day(row.expiresAt)}`
        : "—";
      const deviceTag = row.devices
        ? row.deviceOnline
          ? `<span class="tag ok">在线</span>`
          : `<span class="tag off">离线</span>`
        : `<span class="tag warn">未绑定</span>`;
      return `<tr data-code="${esc(row.code)}">
        <td class="code">${esc(row.code)}</td>
        <td>${esc(row.name)}</td>
        <td>${esc(row.ownerName || "—")}</td>
        <td>${row.people}${row.members ? `<span style="color:#6d7b73"> (任课 ${row.members})</span>` : ""}</td>
        <td>${deviceTag}</td>
        <td>${expireTag}</td>
        <td>${row.updatedAt ? time(row.updatedAt) : "—"}</td>
      </tr>`;
    }).join("");
    $("empty").hidden = classes.length > 0;
  }

  $("q").addEventListener("input", () => { refresh().catch(() => {}); });
  $("reload").addEventListener("click", () => refresh().then(() => toast("已刷新")).catch((e) => toast(e.message)));
  $("rows").addEventListener("click", (event) => {
    const tr = event.target.closest("tr[data-code]");
    if (tr) openClass(tr.dataset.code);
  });

  // ---------- 抽屉 ----------
  const drawer = { el: $("drawer"), open: false };
  function setDrawer(open) {
    drawer.open = open;
    $("drawer").classList.toggle("open", open);
    $("drawer").setAttribute("aria-hidden", open ? "false" : "true");
  }
  $("drawer-close").addEventListener("click", () => setDrawer(false));
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") setDrawer(false); });

  async function openClass(code) {
    const data = await api(`/api/v1/admin/class?code=${encodeURIComponent(code)}`);
    const c = data.class;
    const people = data.people || [];
    const device = data.device;
    $("drawer-title").textContent = `${c.name} · ${c.code}`;
    $("drawer-body").innerHTML = `
      <div class="sect">
        <h3>概况</h3>
        <dl class="kv">
          <dt>班主任</dt><dd>${esc(c.ownerName || "—")}</dd>
          <dt>建班</dt><dd>${time(c.createdAt)}</dd>
          <dt>到期</dt><dd>${day(c.expiresAt)}${c.expired ? ' <span class="tag bad">已过期</span>' : ""}</dd>
          <dt>账号</dt><dd>${people.length} 个（任课 ${c.members}）</dd>
          <dt>最近发布</dt><dd>${c.updatedAt ? `${time(c.updatedAt)}（r${c.revision}）` : "还没发布过"}</dd>
          <dt>在线会话</dt><dd>${data.sessions}</dd>
        </dl>
      </div>

      <div class="sect">
        <h3>账号</h3>
        <ul class="people">
          ${people.map((p) => `<li><span>${esc(p.name)}${p.subject ? ` · ${esc(p.subject)}` : ""}</span><span class="role">${p.role === "owner" ? "班主任" : "任课老师"}${p.loginCode ? ` · 码 ${esc(p.loginCode)}` : ""}</span></li>`).join("") || "<li>没有账号</li>"}
        </ul>
      </div>

      <div class="sect">
        <h3>教室大屏</h3>
        ${device
          ? `<dl class="kv">
              <dt>屏码</dt><dd class="code">${esc(device.screenCode || "—")}</dd>
              <dt>名字</dt><dd>${esc(device.name || "—")}</dd>
              <dt>状态</dt><dd>${device.online ? '<span class="tag ok">在线</span>' : '<span class="tag off">离线</span>'} 最后心跳 ${time(device.lastSeen)}</dd>
            </dl>`
          : '<p class="hint">还没绑定大屏。</p>'}
      </div>

      <div class="sect">
        <h3>操作</h3>
        <div class="acts">
          <button class="btn ghost" type="button" data-act="extend" data-days="90">续 90 天</button>
          <button class="btn ghost" type="button" data-act="extend" data-days="365">续 1 年</button>
          <button class="btn ghost" type="button" data-act="reset">重置班主任口令</button>
          ${device ? '<button class="btn ghost" type="button" data-act="unbind">解绑大屏</button>' : ""}
          <button class="btn danger" type="button" data-act="delete">删除班级</button>
        </div>
        <p class="hint">这些操作都会记一条审计，出问题能查到是谁、什么时候做的。</p>
      </div>

      <div class="sect">
        <h3>最近操作</h3>
        <ul class="people">
          ${(data.audit || []).map((a) => `<li><span>${esc(a.action)}</span><span class="role">${esc(a.adminName || "")} · ${time(a.at)}</span></li>`).join("") || "<li>没有记录</li>"}
        </ul>
      </div>`;
    setDrawer(true);
  }

  $("drawer-body").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-act]");
    if (!button) return;
    const code = $("drawer-title").textContent.split(" · ")[1];
    const act = button.dataset.act;
    button.disabled = true;
    try {
      if (act === "extend") {
        const days = Number(button.dataset.days);
        const data = await api("/api/v1/admin/class/extend", { method: "POST", body: { code, days } });
        toast(`已续到 ${day(data.expiresAt)}`);
      } else if (act === "reset") {
        if (!confirm("重置后旧口令立刻失效，这个班已登录的老师需要重新登录。继续？")) return;
        const data = await api("/api/v1/admin/class/reset-owner", { method: "POST", body: { code } });
        await navigator.clipboard?.writeText(data.password).catch(() => {});
        prompt(`${data.ownerName} 的新口令（已复制，只显示这一次）：`, data.password);
      } else if (act === "unbind") {
        if (!confirm("解绑后这台大屏会退出本班，需要重新扫码绑定。继续？")) return;
        await api("/api/v1/admin/class/unbind", { method: "POST", body: { code } });
        toast("已解绑");
      } else if (act === "delete") {
        const typed = prompt(`删除「${code}」不可撤销：班级、账号、大屏、看板数据全部删掉。\n要删就把班级码再输一遍：`);
        if (typed === null) return;
        const data = await api("/api/v1/admin/class/delete", { method: "POST", body: { code, confirm: typed.trim() } });
        toast(`已删除 ${data.deleted.name}`);
        setDrawer(false);
      }
      if (act !== "delete") await openClass(code);
      await refresh();
    } catch (error) {
      if (error.message !== "unauthorized") toast(error.message);
    } finally {
      button.disabled = false;
    }
  });

  // ---------- 发开通密钥 ----------
  $("open-keys").addEventListener("click", async () => {
    const input = prompt("要发几把开通密钥？（1–50）", "1");
    if (input === null) return;
    const count = Number(input);
    if (!Number.isInteger(count) || count < 1 || count > 50) return toast("数量要 1–50");
    try {
      const data = await api("/api/v1/admin/claim-keys", { method: "POST", body: { count } });
      const text = data.keys.join("\n");
      await navigator.clipboard?.writeText(text).catch(() => {});
      prompt(`新密钥（已复制，服务器不存明文，发出去就找不回）：`, text);
      toast(`发了 ${data.keys.length} 把密钥`);
    } catch (error) {
      if (error.message !== "unauthorized") toast(error.message);
    }
  });

  // ---------- 启动 ----------
  (async function boot() {
    if (!token) {
      showLogin();
      return;
    }
    try {
      const me = await api("/api/v1/admin/me");
      showApp();
      $("who").textContent = me.admin.name;
      await refresh();
    } catch (error) {
      if (error.message !== "unauthorized") showLogin(error.message);
    }
  })();
})();
