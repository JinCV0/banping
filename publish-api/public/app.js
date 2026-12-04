/*
  装配层：登录判定 → 拉看板 → 三个 tab 的渲染 → 保存/冲突 → 退出。
  这里不放任何业务字段的编辑逻辑（那在 today/schedule/settings/team 里），
  只负责"什么时候画哪一屏"和"保存时怎么跟服务端对齐 revision"。
*/
(function () {
  "use strict";

  var activeTab = "today";
  var saving = false;
  var toastTimer = null;

  function $(id) { return document.getElementById(id); }

  /*
    更新通知弹窗：班主任登录后弹一次（任课老师没有布局权，不给看）。
    两个出口：「知道了」= 这一版不再提；「今日不再提醒」= 今天不再提。
    只记本机 localStorage，不占服务端字段。
  */
  var NOTICE_KEY = "bsp.notice.fs-3";
  var NOTICE_SNOOZE_KEY = "bsp.notice.fs-3.snooze";

  function noticeSeen() {
    try { return Boolean(localStorage.getItem(NOTICE_KEY)); } catch (err) { return true; }
  }

  function todayKey() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, "0");
    var day = String(d.getDate()).padStart(2, "0");
    return d.getFullYear() + "-" + m + "-" + day;
  }

  function noticeSnoozedToday() {
    try { return localStorage.getItem(NOTICE_SNOOZE_KEY) === todayKey(); } catch (err) { return false; }
  }

  function markNoticeSeen() {
    try { localStorage.setItem(NOTICE_KEY, "1"); } catch (err) { /* 隐私模式忽略 */ }
  }

  function markNoticeSnooze() {
    try { localStorage.setItem(NOTICE_SNOOZE_KEY, todayKey()); } catch (err) { /* 隐私模式忽略 */ }
  }

  function currentNotice() {
    var modal = $("notice-modal");
    return modal && !modal.hidden ? modal : null;
  }

  function hideNotice() {
    var modal = $("notice-modal");
    if (modal) modal.hidden = true;
  }

  function paintNotice() {
    var modal = $("notice-modal");
    if (!modal) return;
    var due = Boolean(STATE.user) && !STATE.isMember() && !noticeSeen() && !noticeSnoozedToday();
    modal.hidden = !due;
    if (due) {
      var ok = $("notice-ok");
      if (ok) requestAnimationFrame(function () { ok.focus(); });
    }
  }

  function bindNotice() {
    var ok = $("notice-ok");
    var close = $("notice-x");
    var snooze = $("notice-snooze");
    if (ok) ok.addEventListener("click", function () { markNoticeSeen(); hideNotice(); });
    if (close) close.addEventListener("click", function () { markNoticeSeen(); hideNotice(); });
    if (snooze) snooze.addEventListener("click", function () { markNoticeSnooze(); hideNotice(); });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && currentNotice()) { markNoticeSeen(); hideNotice(); }
    });
  }

  function toast(text, kind) {
    var node = $("toast");
    if (!node) return;
    node.hidden = false;
    node.textContent = text || "";
    node.className = "toast" + (kind ? " is-" + kind : "");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { node.hidden = true; }, 2800);
  }

  function setSaveMsg(text, kind) {
    var node = $("save-msg");
    if (!node) return;
    node.textContent = text || "";
    node.className = "save-msg" + (kind ? " is-" + kind : "");
  }

  function paintDirty() {
    var wrap = $("dirty");
    var text = $("dirty-text");
    if (!wrap || !text) return;
    wrap.className = "dirty" + (STATE.dirty ? " is-dirty" : "");
    text.textContent = STATE.dirty ? "有未发布的修改" : "已同步";
    var btn = $("save-btn");
    if (btn) btn.disabled = saving || !STATE.state;
  }

  function paintWho() {
    var who = $("who");
    if (!who || !STATE.user) return;
    var user = STATE.user;
    var klass = user.class ? user.class.name : "";
    if (STATE.isMember()) {
      who.textContent = klass + " · " + user.name + " · " + (STATE.mySubjectName() || "任课") + "（只改自己这一科）";
    } else {
      who.textContent = klass + " · " + user.name + " · 班主任";
    }
  }

  function renderPane(name) {
    var container = $("pane-" + name);
    if (!container || !STATE.state) return;
    if (name === "today" && window.TODAY) TODAY.render(container);
    if (name === "schedule" && window.SCHEDULE) SCHEDULE.render(container);
    if (name === "class" && window.SETTINGS) SETTINGS.render(container);
    if (name === "share" && window.SHARE) SHARE.render(container);
    if (name === "layout" && window.LAYOUT) LAYOUT.render(container);
  }

  function switchTab(name) {
    // 任课老师没有分享权：地址栏里带 share 退回今日；大屏是只读预览，给他看。
    if (name === "share" && STATE.isMember()) name = "today";
    // 班主任的内容编辑都搬到「大屏」右栏了，不再有「今日」这一屏。
    if (name === "today" && !STATE.isMember()) name = "layout";
    activeTab = name;
    document.body.dataset.tab = name;
    if (window.history && history.replaceState) {
      try { history.replaceState(null, "", "?tab=" + name); } catch (err) { /* file:// 之类忽略 */ }
    }
    Array.prototype.forEach.call(document.querySelectorAll("#main-tabs .seg-btn"), function (btn) {
      btn.classList.toggle("is-on", btn.dataset.tab === name);
    });
    Array.prototype.forEach.call(document.querySelectorAll(".tabpane"), function (pane) {
      pane.hidden = pane.dataset.pane !== name;
    });
    renderPane(name);
  }

  /* 大喇叭：发一句 ≤15 字的话，大屏整屏盖住 5 秒。只走一次 POST，不碰看板状态 */
  function openMegaphone() {
    // 更新通知弹窗（z-index 更高）会挡在上面：发喇叭前先把它收掉
    var noticeCover = $("notice-ok");
    if (noticeCover && !$("notice-modal").hidden) noticeCover.click();

    var input = FORM.el("input", "megaphone-input");
    input.type = "text";
    input.maxLength = 15;
    input.placeholder = "要广播的话（15 字以内）";
    input.setAttribute("aria-label", "广播内容");
    setTimeout(function () { input.focus(); }, 30);

    function send() {
      var text = input.value.trim();
      if (!text) { input.focus(); return; }
      MODAL.close();
      API.request("/api/v1/board/megaphone", { method: "POST", body: { text: text } })
        .then(function () { APP.toast("已广播到大屏"); })
        .catch(function (err) {
          APP.toast((err && err.message) || "广播没发出去", true);
        });
    }

    input.addEventListener("keydown", function (event) {
      if (event.key === "Enter") { event.preventDefault(); send(); }
    });

    MODAL.open({
      title: "大喇叭",
      nodes: [input],
      actions: [
        { text: "取消", primary: false },
        { text: "发送", onClick: send },
      ],
    });
  }

  async function refreshFromServer(message) {
    await STATE.load();
    renderPane(activeTab);
    paintDirty();
    PREVIEW.flush();
    if (window.OVERVIEW) OVERVIEW.render();
    if (message) setSaveMsg(message, "warn");
  }

  // 重新拉 /me：绑定大屏、改名、加老师之后都要让顶栏/概览/大屏卡跟上。
  async function refreshMe() {
    var me = await API.request("/api/v1/me");
    STATE.user = me.user || STATE.user;
    if (window.TEAM) TEAM.setData(me);
    paintWho();
    renderPane(activeTab);
    if (window.OVERVIEW) OVERVIEW.render();
    if (window.GATE) GATE.paintHint();
    return me;
  }

  function logout() {
    API.setToken("");
    STATE.reset();
    if (window.TEAM) TEAM.setData(null);
    hideNotice();
    LOGIN.show();
  }

  function memberCheck() {
    if (!STATE.isMember()) return true;
    var id = STATE.mySubjectId();
    var name = STATE.mySubjectName();
    var entry = (STATE.state.today.homework || []).filter(function (item) {
      return item.subject === id;
    })[0];
    if (!entry || !entry.items.length) {
      setSaveMsg("先给「" + name + "」填至少一条作业再发布", "warn");
      return false;
    }
    return true;
  }

  async function save() {
    if (saving || !STATE.state) return;
    if (!memberCheck()) return;
    saving = true;
    paintDirty();
    setSaveMsg("正在发布…");
    try {
      var res = await STATE.save();
      setSaveMsg("已发布 · revision " + STATE.revision + " · " + (res && res.pushed ? "已推送到大屏" : "已保存"), "ok");
      toast("已发布", "ok");
      PREVIEW.flush();
    } catch (err) {
      if (err.status === 409) {
        try {
          await refreshFromServer("看板已被更新，已刷新到最新版本；请确认后重新发布");
          toast("看板已被更新，已刷新", "error");
        } catch (again) {
          setSaveMsg(again.message || "刷新失败", "warn");
        }
      } else {
        var detail = err.details && err.details.length ? String(err.details[0]) : err.message;
        setSaveMsg(detail || "发布失败", "warn");
        toast(detail || "发布失败", "error");
      }
    } finally {
      saving = false;
      paintDirty();
    }
  }

  function bindChrome() {
    Array.prototype.forEach.call(document.querySelectorAll("#main-tabs .seg-btn"), function (btn) {
      btn.addEventListener("click", function () { switchTab(btn.dataset.tab); });
    });

    bindNotice();

    $("save-btn").addEventListener("click", save);

    $("logout").addEventListener("click", logout);

    var megaphoneBtn = $("megaphone-btn");
    if (megaphoneBtn) megaphoneBtn.addEventListener("click", openMegaphone);

    var toggle = $("preview-toggle");
    if (toggle) {
      toggle.addEventListener("click", function () {
        var open = document.body.classList.toggle("preview-open");
        toggle.textContent = open ? "收起" : "预览";
      });
    }
    var close = $("preview-close");
    if (close) {
      close.addEventListener("click", function () {
        document.body.classList.remove("preview-open");
        if (toggle) toggle.textContent = "预览";
      });
    }

    document.addEventListener("keydown", function (event) {
      if ((event.ctrlKey || event.metaKey) && event.key === "s") {
        event.preventDefault();
        save();
      }
    });

    STATE.subscribe(function (kind) {
      if (kind === "dirty" || kind === "saved") paintDirty();
      if (kind === "change") PREVIEW.schedule();
      if (kind === "change" || kind === "saved") {
        if (window.OVERVIEW) OVERVIEW.render();
      }
    });
  }

  async function boot(user) {
    STATE.user = user;
    var me = null;
    try {
      me = await API.request("/api/v1/me");
      STATE.user = me.user || user;
      STATE.license = me.license || null;
      if (window.TEAM) TEAM.setData(me);
      await STATE.load();
    } catch (err) {
      if (err.status === 401) {
        LOGIN.show();
        LOGIN.message("登录已过期，请重新登录", "error");
        return;
      }
      LOGIN.show();
      LOGIN.message(err.message || "加载看板失败", "error");
      return;
    }
    LOGIN.hide();
    document.body.classList.toggle("is-member", STATE.isMember());
    paintWho();
    paintNotice();
    var btn = $("save-btn");
    if (btn) btn.textContent = STATE.isMember() ? "保存我这一科" : "保存并发布";
    // 任课老师只留「大屏 / 作业」两屏；班主任是「课表 / 班级 / 分享 / 大屏」。
    var layoutTab = $("tab-layout");
    if (layoutTab) layoutTab.hidden = false;
    var shareTab = $("tab-share");
    if (shareTab) shareTab.hidden = STATE.isMember();
    var scheduleTab = $("tab-schedule");
    if (scheduleTab) scheduleTab.hidden = STATE.isMember();
    var classTab = $("tab-class");
    if (classTab) classTab.hidden = STATE.isMember();
    // 班主任的「今日」内容已搬进大屏右栏，这一屏只留给任课老师。
    var todayTab = $("tab-today");
    if (todayTab) {
      todayTab.hidden = !STATE.isMember();
      if (STATE.isMember()) todayTab.textContent = "作业";
    }
    // 班主任登录后直接落在大屏页：这里才是日常要动的地方。
    if (!STATE.isMember() && !/[?&]tab=/.test(window.location.search || "")) activeTab = "layout";
    switchTab(activeTab);
    // 其余几屏也先按当前身份画一遍：任课老师登录后，切过去之前隐藏的旧 DOM 也不该留着可编辑控件。
    ["today", "schedule", "class", "share", "layout"].forEach(function (name) {
      if (name === activeTab) return;
      if ((name === "layout" || name === "share") && STATE.isMember()) return;
      if (name === "today" && !STATE.isMember()) return;
      renderPane(name);
    });
    paintDirty();
    setSaveMsg(STATE.revision ? "当前 revision " + STATE.revision : "第一次发布：保存后会出现在大屏上");
    PREVIEW.flush();
    if (window.OVERVIEW) OVERVIEW.render();
    // 班主任没绑大屏就直接拦路；member 不弹，/me 失败上面已经提前 return 了。
    if (window.GATE) GATE.check(me);
  }

  function initialTab() {
    // 地址栏支持 ?tab=…，不认识的组合回落到今日。
    var match = /[?&]tab=(today|schedule|class|share|layout)/.exec(window.location.search || "");
    var name = match ? match[1] : "today";
    return name;
  }

  async function start() {
    activeTab = initialTab();
    PREVIEW.init();
    if (window.INSPECTOR) INSPECTOR.init($("inspector"));
    LOGIN.init(function (user) { boot(user); });
    bindChrome();

    if (!API.token()) {
      LOGIN.show();
      return;
    }
    try {
      var me = await API.request("/api/v1/me");
      boot(me.user);
    } catch (err) {
      API.setToken("");
      LOGIN.show();
      if (err.status !== 401) LOGIN.message(err.message || "登录状态失效", "error");
    }
  }

  window.APP = {
    toast: toast,
    renderPane: renderPane,
    paintWho: paintWho,
    switchTab: switchTab,
    refreshMe: refreshMe,
    logout: logout,
    boot: boot,
    start: start,
  };

  document.addEventListener("DOMContentLoaded", start);
})();






