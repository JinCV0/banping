/*
  大屏页右侧检查器：选中一块磁贴，就在这儿改它的内容。
  外观（标题/字号/翻页）仍留在画布下方那一行，避免两处控件抢焦点。
*/
(function () {
  "use strict";

  var NAMES = {
    homework: "作业",
    timetable: "课表",
    todo: "待办",
    notice: "通知",
    duty: "值日",
    quote: "寄语",
    countdown: "倒计时",
    rollcall: "点名",
  };

  var host = null;

  function el(tag, cls, text) { return FORM.el(tag, cls, text); }

  function blockName(tile) {
    return NAMES[tile.block] || tile.block;
  }

  function positionText(tile) {
    var cols = tile.w > 1 ? tile.x + "–" + (tile.x + tile.w - 1) : String(tile.x);
    var rows = tile.h > 1 ? tile.y + "–" + (tile.y + tile.h - 1) : String(tile.y);
    return "第 " + cols + " 列 · 第 " + rows + " 行";
  }

  function head(tile) {
    var wrap = el("div", "inspect-head");
    wrap.appendChild(el("h2", "inspect-title", blockName(tile)));
    wrap.appendChild(el("span", "inspect-size", tile.w + "×" + tile.h));
    var close = el("button", "inspect-close", "×");
    close.type = "button";
    close.title = "取消选中";
    close.setAttribute("aria-label", "取消选中");
    close.addEventListener("click", function () { LAYOUT.select(null); });
    wrap.appendChild(close);
    return wrap;
  }

  function section(title, nodes) {
    var wrap = el("section", "inspect-sec");
    wrap.appendChild(el("h3", "inspect-label", title));
    nodes.forEach(function (node) { if (node) wrap.appendChild(node); });
    return wrap;
  }

  function hint(text) {
    return el("p", "inspect-hint", text);
  }

  function contentNodes(tile) {
    if (tile.block === "timetable") {
      return [
        hint("课表按周排，在图里更好改。"),
        FORM.button("去「课表」编辑", function () { LAYOUT.jump("timetable"); }, { ghost: false }),
      ];
    }
    if (!window.TODAY || !TODAY.editor) return [hint("这块暂时只能在「今日」页里改。")];
    var nodes = TODAY.editor(tile.block);
    if (!nodes || !nodes.length) {
      return [hint("这块没有可填的内容，位置和字号在下面调。")];
    }
    var box = el("div", "inspect-fields");
    nodes.forEach(function (node) { box.appendChild(node); });
    return [box];
  }

  function build(tile) {
    host.textContent = "";
    if (!tile) {
      host.appendChild(el("p", "inspect-empty", "点左边任意一块磁贴，这里就能改它的内容。"));
      return;
    }

    host.appendChild(head(tile));
    host.appendChild(section("内容", contentNodes(tile)));
    host.appendChild(section("位置", [hint(positionText(tile) + "。拖它或在右下角拉大小。")]));
    host.appendChild(section("这块", [
      FORM.button("删除这块", function () { LAYOUT.remove(); }, { ghost: true }),
    ]));
  }

  function show(tile) {
    if (!host) return;
    build(tile || null);
    // 窄屏里检查器是底部抽屉：选中才弹出来，取消选中就收回去。
    host.classList.toggle("is-open", Boolean(tile));
  }

  function init(container) {
    host = container;
    if (!host) return;
    host.textContent = "";
    host.appendChild(el("p", "inspect-empty", "点左边任意一块磁贴，这里就能改它的内容。"));
  }

  window.INSPECTOR = { init: init, show: show };
})();
