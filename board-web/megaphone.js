/*
  大喇叭：老师发一句话，5 秒内整屏盖住其他内容、居中显示。
  只负责画——"发"在老师端，数据由宿主通过 BOARD_APPLY 带进来（state.flash）。
*/
(function () {
  "use strict";

  var host = null;
  var textNode = null;
  var hideTimer = null;

  function ensure() {
    if (host) return host;
    host = document.createElement("div");
    host.className = "megaphone";
    host.id = "megaphone";
    host.hidden = true;
    host.setAttribute("role", "status");
    host.setAttribute("aria-live", "assertive");
    textNode = document.createElement("p");
    textNode.className = "megaphone-text";
    host.appendChild(textNode);
    document.body.appendChild(host);
    return host;
  }

  function hide() {
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    if (!host) return;
    host.classList.remove("is-on");
    host.hidden = true;
    textNode.textContent = "";
  }

  function show(text, until) {
    ensure();
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    textNode.textContent = text;
    host.hidden = false;
    /* 先 hidden=false 再加类：不然 display:none 下拿不到过渡 */
    requestAnimationFrame(function () { host.classList.add("is-on"); });
    var left = Math.max(0, until - Date.now());
    hideTimer = setTimeout(hide, left);
  }

  /* 宿主每次 BOARD_APPLY 都会调它：带 flash 就显示，没带就说明这条已经过期 */
  window.BOARD_FLASH = function (flash) {
    if (!flash || !flash.text) { hide(); return false; }
    var until = flash.until ? new Date(flash.until).getTime() : 0;
    if (!until || isNaN(until) || until <= Date.now()) { hide(); return false; }
    show(flash.text, until);
    return true;
  };

  window.addEventListener("beforeunload", function () {
    if (hideTimer) clearTimeout(hideTimer);
  });
})();
