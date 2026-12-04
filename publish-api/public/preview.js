/*
  实时预览：桌面端右侧常驻的 16:9 就是 /board/index.html。
  「大屏」页也挂一份同样的 iframe 当底图（磁贴热区盖在上面），所以这里支持多个画布：
  每个都只走 window.BOARD_APPLY(nextState) 热替换，绝不 reload —— 重载会闪白。
  改一个字 350ms 后再推，避免逐键抖动。
*/
(function () {
  "use strict";

  var frames = [];
  var self = null; // 右侧预览栏那一块（有状态标签）
  var label = null;
  var timer = null;
  var ready = false;

  function setLabel(text) {
    if (label) label.textContent = text;
  }

  function stamp() {
    var d = new Date();
    var pad = window.STATE.util.pad;
    return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
  }

  function applyTo(frame) {
    if (!frame || !window.STATE || !window.STATE.state) return false;
    var win = frame.contentWindow;
    if (!win) return false;
    var apply = win.BOARD_APPLY;
    if (typeof apply !== "function") return false;
    try {
      apply(window.STATE.clean());
      return true;
    } catch (err) {
      return false;
    }
  }

  function push() {
    var ok = false;
    frames.forEach(function (frame) { ok = applyTo(frame) || ok; });
    if (self) {
      if (ok) {
        ready = true;
        fit();
        setLabel("已同步 " + stamp());
      } else {
        setLabel("预览加载中…");
      }
    }
    if (ok) fit();
  }

  function schedule() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () {
      timer = null;
      push();
    }, 350);
  }

  function flush() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    push();
  }

  // 预览是 1920×1080 的真实渲染，再整体缩到容器宽度（按 16:9 等比），
  // 这样小窗里看到的排版跟教室那块屏一模一样，不会把磁贴挤成一条。
  function fitOne(frame) {
    if (!frame) return;
    var box = frame.parentElement;
    if (!box || !box.clientWidth) return;
    frame.style.transform = "scale(" + box.clientWidth / 1920 + ")";
  }

  function fit() {
    frames.forEach(fitOne);
  }

  function attach(frame) {
    if (!frame || frames.indexOf(frame) !== -1) return;
    frames.push(frame);
    frame.addEventListener("load", function () {
      ready = false;
      flush();
    });
    if (window.STATE && window.STATE.state) flush();
  }

  function init() {
    self = document.getElementById("preview");
    label = document.getElementById("preview-state");
    if (!self) return;

    attach(self);
    fit();
    window.addEventListener("resize", fit);
    // 右栏可能一开始是隐藏的（窄屏弹层），宽度为 0 时 fit 会跳过；等它有了宽度再量一次
    if (window.ResizeObserver && self.parentElement) {
      new ResizeObserver(fit).observe(self.parentElement);
    }

    if (!window.STATE || !window.STATE.state) setLabel("预览待发布");
  }

  window.PREVIEW = {
    init: init,
    attach: attach,
    schedule: schedule,
    flush: flush,
    isReady: function () { return ready; },
  };
})();
