/*
  班级页的两块"人/设备"：任课老师（登录码）与教室大屏（配对/解除）。
  只有班主任能管理；任课老师进来看到一句说明就够了。
*/
(function () {
  "use strict";

  var data = null;

  function el(tag, cls, text) { return FORM.el(tag, cls, text); }

  function reload(done) {
    API.request("/api/v1/me").then(function (me) {
      data = me;
      if (window.STATE) {
        STATE.user = me.user || STATE.user;
        STATE.license = me.license || STATE.license;
      }
      // 设备数变了，右栏概览的「大屏 N 台」要跟着变。
      if (window.OVERVIEW) OVERVIEW.render();
      if (done) done();
    }).catch(function () {
      if (done) done();
    });
  }


  // lastSeen 可能是毫秒时间戳，也可能已经是 ISO 串（老库/迁移过的数据），两种都认。
  function seenText(device) {
    if (!device.lastSeen) return "";
    var at = device.lastSeen;
    var date = typeof at === "number" ? new Date(at) : new Date(String(at).replace(" ", "T"));
    if (isNaN(date.getTime())) return "最近在线 " + String(at);
    function pad(n) { return (n < 10 ? "0" : "") + n; }
    return "最近在线 " + (date.getMonth() + 1) + "/" + pad(date.getDate()) + " " + pad(date.getHours()) + ":" + pad(date.getMinutes());
  }

  function revoke(device) {
    API.request("/api/v1/devices/revoke", { method: "POST", body: { deviceId: device.id } })
      .then(function () {
        window.APP.toast("已解除；那块大屏会重新显示配对码", "ok");
        reload(function () { window.APP.renderPane("class"); });
      })
      .catch(function (err) { window.APP.toast(err.message || "解除失败，请重试", "error"); });
  }

  // 解除是不可撤销的，二次确认放页面内（modal.js），说明清楚"旧屏立刻失效、可以再绑新屏"。
  function confirmRevoke(device) {
    var body = [
      el("p", "modal-lead", "解除后这块大屏会立刻失效并重新显示配对码，可以再绑新的大屏。"),
    ];
    if (device.screenCode) body.push(el("p", "modal-sub", "屏码 " + device.screenCode + (device.name ? " · " + device.name : "")));
    window.MODAL.open({
      title: "解除这块大屏？",
      nodes: body,
      dismissable: true,
      actions: [
        { text: "先不解除", primary: false },
        { text: "解除这块大屏", onClick: function () { revoke(device); } },
      ],
    });
  }

  function deviceRow(device) {
    var row = el("div", "list-row");
    var who = el("div");
    who.appendChild(el("div", "who-name", device.name || "教室大屏"));
    var seen = seenText(device);
    who.appendChild(el("div", "who-sub", seen || "还没连过"));
    row.appendChild(who);
    row.appendChild(el("span", "spacer"));

    if (device.screenCode) row.appendChild(el("span", "code", device.screenCode));
    else row.appendChild(el("span", "badge", "未配对"));

    row.appendChild(FORM.button("解除这块大屏", function () { confirmRevoke(device); }));
    return row;
  }

  function emptyDevices() {
    var box = el("div", "device-empty");
    box.appendChild(el("p", "device-empty-title", "还没有绑定大屏"));
    box.appendChild(el("p", "device-empty-sub", "在教室里打开大屏，右下角会出现配对码；手机打开 /pair.html?code=码，用班主任账号登录并确认绑定。"));
    return box;
  }

  function devicesCard() {
    var nodes = [];
    var list = (data && data.devices) || [];
    var count = Math.min(list.length, 1);

    var stats = el("p", "device-stats");
    stats.appendChild(el("span", "badge", count ? "已绑定 " + count + " 台 / 上限 1 台" : "未绑定 / 上限 1 台"));
    stats.appendChild(el("span", "device-stats-note", count ? "换大屏要先解除现在这块" : "一个班只能绑一块大屏"));
    nodes.push(stats);

    if (!list.length) {
      nodes.push(emptyDevices());
    } else {
      list.forEach(function (device) { nodes.push(deviceRow(device)); });
      // 绑定态的配对指引；空态那段已经把"去哪找配对码"讲完了，不再重复。
      nodes.push(FORM.hintLine("教室大屏打开 /board/，右下角会自动出现 6 位配对码和二维码；手机扫码（或打开 /pair.html?code=码），用班主任账号登录后确认即可。"));
    }
    return FORM.card({
      title: "教室大屏",
      desc: "一个班一块；换屏先解除，再绑新的",
      nodes: nodes,
    });
  }

  function devicesSection() {
    if (!STATE.isMember()) return devicesCard();
    return FORM.card({
      title: "教室大屏",
      desc: "只有班主任能管理",
      nodes: [FORM.hintLine("你是任课老师（" + STATE.mySubjectName() + "），这里由班主任管理。", true)],
    });
  }

  window.TEAM = {
    setData: function (me) { data = me; },
    data: function () { return data; },
    reload: reload,
    devicesSection: devicesSection,
  };
})();

