/*
  布局页签：12×8 磁贴画布。
  - 拖磁贴 = 改位置；拉右下角 = 改大小；× = 删；底部「+ 添加磁贴」从 v3 的 8 种 block 里选。
  - 放下时吸格；越界夹回；和已有磁贴重叠就弹回原处并给一条短提示。
  - 所有改动只写 STATE.state.layout.tiles 再 STATE.touch()，保存仍走底部「保存并发布」。
*/
(function () {
  "use strict";

  var COLS = 12;
  var ROWS = 8;
  var root = null;
  var stage = null;
  var presets = null;

  /*
    逐块字号：7 档 ≈1.11 倍等比，1 = 自动（跟版面档位走）。
    只调这一个倍率，字号本身、内边距、越界收紧全在渲染层算（board-web/board.css）。
  */
  var FS_STEPS = [0.8, 0.9, 1, 1.11, 1.23, 1.37, 1.5];
  /*
    每类磁贴能调到多少，不是"能调就都放开"：
    作业/课表/待办/通知/值日是密集文字，113% 以上就开始互相挤；
    倒计时/点名本来就是大字卡，缩到 100% 以下反倒失去重点；
    寄语允许略大，但再大会顶到卡片边。
    档位之外的值（老数据/手改的 JSON）照样渲染，只是编辑器里调不过去。
  */
  var FS_LIMITS = {
    homework: [0.9, 1.11],
    timetable: [0.9, 1.11],
    todo: [0.9, 1.11],
    notice: [0.9, 1.11],
    duty: [0.9, 1.11],
    rollcall: [1, 1.5],
    countdown: [1, 1.5],
    quote: [0.9, 1.23],
  };
  var selectedId = null;
  var fsBar = null;
  var fsLabel = null;

  /* 预置布局来自服务端（和建班时写进快照的是同一份），只取一次 */
  function loadPresets(done) {
    if (presets) return done(presets);
    API.request("/api/v1/board/presets")
      .then(function (res) {
        presets = res.layouts || [];
        done(presets);
      })
      .catch(function () { done([]); });
  }

  function applyPreset(preset) {
    STATE.state.layout = {
      cols: COLS,
      rows: ROWS,
      tiles: preset.tiles.map(function (tile) {
        return { id: tile.id, block: tile.block, x: tile.x, y: tile.y, w: tile.w, h: tile.h };
      }),
    };
    STATE.touch();
    render(root);
    APP.toast("已套用「" + preset.name + "」");
  }

  function askPreset(preset) {
    if (!tiles().length) return applyPreset(preset);
    MODAL.open({
      title: "套用「" + preset.name + "」？",
      nodes: [
        FORM.el("p", "modal-text", preset.desc || ""),
        FORM.el("p", "modal-text", "现在的 " + tiles().length + " 块磁贴会被换掉——只是摆放变了，内容还在。"),
      ],
      actions: [
        { text: "先不换", primary: false },
        { text: "套用这套", onClick: function () { applyPreset(preset); } },
      ],
    });
  }

  function presetRow() {
    var row = FORM.el("div", "preset-row");
    row.appendChild(FORM.el("span", "preset-label", "预置布局"));
    var list = FORM.el("div", "preset-list");
    row.appendChild(list);
    loadPresets(function (items) {
      items.forEach(function (preset) {
        var btn = FORM.el("button", "preset-btn");
        btn.type = "button";
        btn.title = preset.desc || "";
        btn.appendChild(FORM.el("span", "preset-name", preset.name));
        btn.addEventListener("click", function () { askPreset(preset); });
        list.appendChild(btn);
      });
    });
    return row;
  }

  function tiles() {
    return (STATE.state.layout && STATE.state.layout.tiles) || [];
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function catalog() {
    return window.MODEL3 ? MODEL3.blocks() : [];
  }

  function overlaps(probe, skipId) {
    return tiles().some(function (tile) {
      if (tile.id === skipId) return false;
      return probe.x < tile.x + tile.w && tile.x < probe.x + probe.w &&
        probe.y < tile.y + tile.h && tile.y < probe.y + probe.h;
    });
  }

  // 位置/大小都按百分比写，画布比例一变，磁贴跟着缩，不会错位。
  function paint(node, tile) {
    node.style.left = ((tile.x - 1) / COLS * 100) + "%";
    node.style.top = ((tile.y - 1) / ROWS * 100) + "%";
    node.style.width = (tile.w / COLS * 100) + "%";
    node.style.height = (tile.h / ROWS * 100) + "%";
    var size = node.querySelector(".tile-size");
    if (size) {
      var fs = fsOfTile(tile);
      size.textContent = tile.w + "×" + tile.h + (fs === 1 ? "" : " · " + pctText(fs));
    }
  }

  function cells(rect) {
    return { w: rect.width / COLS, h: rect.height / ROWS };
  }

  function dragEnd(node, tile, probe) {
    if (overlaps(probe, tile.id)) {
      paint(node, tile);
      APP.toast("和别的磁贴重叠了，已弹回原位");
      return;
    }
    tile.x = probe.x;
    tile.y = probe.y;
    tile.w = probe.w;
    tile.h = probe.h;
    paint(node, tile);
    STATE.touch();
  }

  // 拖动：pointerdown 记起点，pointermove 只改预览，pointerup 再决定提交还是回弹。
  // 原地没动的 pointerup 当作"选中"，用来看/改这块的字号。
  function beginDrag(event, tile, node) {
    if (STATE.isMember() || event.target.closest("button, .tile-resize")) return;
    var rect = stage.getBoundingClientRect();
    var cell = cells(rect);
    var start = { x: event.clientX, y: event.clientY };
    var probe = { x: tile.x, y: tile.y, w: tile.w, h: tile.h };
    var moved = false;
    node.setPointerCapture(event.pointerId);
    node.classList.add("is-dragging");

    function move(ev) {
      if (Math.abs(ev.clientX - start.x) > 3 || Math.abs(ev.clientY - start.y) > 3) moved = true;
      if (!moved) return;
      probe.x = clamp(tile.x + Math.round((ev.clientX - start.x) / cell.w), 1, COLS - tile.w + 1);
      probe.y = clamp(tile.y + Math.round((ev.clientY - start.y) / cell.h), 1, ROWS - tile.h + 1);
      paint(node, probe);
    }
    function up() {
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerup", up);
      node.removeEventListener("pointercancel", up);
      node.classList.remove("is-dragging");
      if (!moved) {
        paint(node, tile);
        selectTile(tile.id);
        return;
      }
      dragEnd(node, tile, probe);
    }
    node.addEventListener("pointermove", move);
    node.addEventListener("pointerup", up);
    node.addEventListener("pointercancel", up);
  }

  function beginResize(event, tile, node) {
    if (STATE.isMember()) return;
    event.stopPropagation();
    var rect = stage.getBoundingClientRect();
    var cell = cells(rect);
    var start = { x: event.clientX, y: event.clientY };
    var probe = { x: tile.x, y: tile.y, w: tile.w, h: tile.h };
    node.setPointerCapture(event.pointerId);
    node.classList.add("is-resizing");

    function move(ev) {
      probe.w = clamp(tile.w + Math.round((ev.clientX - start.x) / cell.w), 1, COLS - tile.x + 1);
      probe.h = clamp(tile.h + Math.round((ev.clientY - start.y) / cell.h), 1, ROWS - tile.y + 1);
      paint(node, probe);
    }
    function up() {
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerup", up);
      node.removeEventListener("pointercancel", up);
      node.classList.remove("is-resizing");
      dragEnd(node, tile, probe);
    }
    node.addEventListener("pointermove", move);
    node.addEventListener("pointerup", up);
    node.addEventListener("pointercancel", up);
  }

  function removeTile(id) {
    var list = tiles();
    var index = list.map(function (t) { return t.id; }).indexOf(id);
    if (index < 0) return;
    list.splice(index, 1);
    if (selectedId === id) selectedId = null;
    STATE.touch();
    render(root);
  }

  /* 内容清空：只动这块对应的数据，别的板块原样保留。课表没有"清空"语义，返回 false。 */
  function clearBlockContent(block) {
    var state = STATE.state;
    if (!state) return false;
    if (block === "homework") { if (state.today) state.today.homework = []; }
    else if (block === "todo") { if (state.today) state.today.todo = []; }
    else if (block === "notice") { if (state.today) delete state.today.notice; }
    else if (block === "duty") { if (state.today) delete state.today.duty; }
    else if (block === "quote") { if (state.today) delete state.today.quote; }
    else if (block === "rollcall") { if (state.today) delete state.today.call; }
    else if (block === "countdown") { delete state.countdown; }
    else return false;
    return true;
  }

  /*
    删除磁贴有两层意思，必须让老师自己选：
    只从版面上拿掉（内容留着，以后加回来还在），或者连内容一起清掉。
    以前的 × 一声不响就删，内容去哪了没人知道。
  */
  function confirmRemove() {
    var item = currentTile();
    if (!item) return;
    var title = (window.MODEL3 && MODEL3.blockTitle(item.block)) || item.block;
    var actions = [
      { text: "取消", primary: false },
      {
        text: "从大屏移除",
        onClick: function () {
          APP.toast("已移除，内容还留着；在「添加磁贴」里加回来就能看到");
          removeTile(item.id);
        },
      },
    ];
    if (item.block !== "timetable") {
      actions.push({
        text: "移除并清空内容",
        primary: false,
        onClick: function () {
          clearBlockContent(item.block);
          removeTile(item.id);
          APP.toast("已移除，这块的内容也清空了");
        },
      });
    }
    MODAL.open({
      title: "移除「" + title + "」？",
      nodes: [
        FORM.el("p", "modal-sub", "「从大屏移除」只是把这块从版面上拿掉，内容还在，以后加回来照样显示。"),
        FORM.el("p", "modal-sub", "「移除并清空内容」会连带删掉这块里的数据，保存并发布后大屏上就没有了，删了找不回。"),
      ],
      dismissable: true,
      actions: actions,
    });
  }

  /* 检查器里点「去课表编辑」：周表在窄栏里排不开，只能回课表页改。 */
  function jump(block) {
    if (block === "timetable" && window.APP) APP.switchTab("schedule");
  }

  /* 看板日期不是某一块磁贴的内容，放在工具栏上，和配色同一行。 */
  function dateRow() {
    var wrap = FORM.el("div", "tile-date");
    var input = FORM.el("input");
    input.type = "date";
    input.id = "board-date";
    input.value = (STATE.state.today && STATE.state.today.date) || STATE.util.todayISO();
    var hint = FORM.el("span", "tile-date-hint", "");
    function paintHint() {
      var today = STATE.util.todayISO();
      hint.textContent = input.value === today
        ? "就是今天"
        : "不是今天：大屏标题会写成「" + STATE.util.formatCN(input.value) + " 作业」";
    }
    input.addEventListener("change", function () {
      STATE.state.today.date = input.value || STATE.util.todayISO();
      if (!input.value) input.value = STATE.state.today.date;
      paintHint();
      STATE.touch();
    });
    paintHint();
    wrap.appendChild(FORM.el("span", "tile-date-label", "看板日期"));
    wrap.appendChild(input);
    wrap.appendChild(hint);
    return wrap;
  }

  /*
    画布上的磁贴画的是"这块长什么样"，不是"标题 + 一句说明"：
    一排排完全相同的说明框，老师拖之前根本分不清哪块是清单、哪块是时间轴。
    这里只画骨架（不给真实数据），真内容在右边预览里。
  */
  function skeleton(block) {
    var wrap = FORM.el("div", "tile-sk tile-sk-" + block);
    var i;

    function line(extra) {
      return FORM.el("i", "sk-line" + (extra ? " " + extra : ""));
    }

    if (block === "homework") {
      for (i = 0; i < 5; i++) {
        var row = FORM.el("div", "sk-row");
        row.appendChild(FORM.el("i", "sk-chip" + (i ? " is-alt" : "")));
        var col = FORM.el("div", "sk-col");
        col.appendChild(line());
        col.appendChild(line("is-short"));
        row.appendChild(col);
        wrap.appendChild(row);
      }
      return wrap;
    }

    if (block === "timetable") {
      for (i = 0; i < 6; i++) {
        var tt = FORM.el("div", "sk-row sk-tt" + (i === 2 ? " is-now" : ""));
        tt.appendChild(FORM.el("i", "sk-time"));
        tt.appendChild(FORM.el("i", "sk-dot"));
        tt.appendChild(line(i === 5 ? "is-short" : ""));
        wrap.appendChild(tt);
      }
      return wrap;
    }

    if (block === "todo") {
      for (i = 0; i < 3; i++) {
        var item = FORM.el("div", "sk-row sk-todo");
        item.appendChild(FORM.el("i", "sk-num"));
        item.appendChild(line(i === 2 ? "is-short" : ""));
        wrap.appendChild(item);
      }
      return wrap;
    }

    if (block === "duty") {
      for (i = 0; i < 3; i++) wrap.appendChild(FORM.el("i", "sk-pill"));
      return wrap;
    }

    if (block === "notice") {
      wrap.appendChild(line());
      wrap.appendChild(line("is-short"));
      wrap.appendChild(FORM.el("i", "sk-sign"));
      return wrap;
    }

    if (block === "countdown") {
      wrap.appendChild(FORM.el("i", "sk-label"));
      wrap.appendChild(FORM.el("i", "sk-big", "99"));
      wrap.appendChild(FORM.el("i", "sk-date"));
      return wrap;
    }

    if (block === "rollcall") {
      wrap.appendChild(FORM.el("i", "sk-label"));
      wrap.appendChild(FORM.el("i", "sk-name", "名字"));
      wrap.appendChild(FORM.el("i", "sk-date"));
      return wrap;
    }

    if (block === "quote") {
      wrap.appendChild(FORM.el("i", "sk-quote", "“"));
      wrap.appendChild(line());
      wrap.appendChild(line("is-short"));
      return wrap;
    }

    return wrap;
  }

  /* ---------- 逐块字号 ---------- */

  function stepOf(value) {
    /* 找到当前倍率在档位表里的位置；没有/不合法 = 自动（1） */
    for (var i = 0; i < FS_STEPS.length; i += 1) {
      if (Math.abs(FS_STEPS[i] - value) < 0.001) return i;
    }
    return -1;
  }

  function fsOfTile(item) {
    var i = stepOf(item && item.fs);
    return i < 0 ? 1 : FS_STEPS[i];
  }

  function fsRange(item) {
    var block = item && item.block;
    var range = FS_LIMITS[block] || [0.8, 1.5];
    /* 倒计时/点名是大字卡，但格子只给 2 列时再放大就会把「天」挤出卡片，
       所以按实际格宽收紧上限——不拦着大格子放大。 */
    if ((block === "countdown" || block === "rollcall") && item && item.w <= 2) {
      return [range[0], 1.23];
    }
    return range;
  }

  function stepsFor(item) {
    var range = fsRange(item);
    return FS_STEPS.filter(function (value) {
      return value >= range[0] - 0.001 && value <= range[1] + 0.001;
    });
  }

  function rangeText(item) {
    var range = fsRange(item);
    return pctText(range[0]) + "–" + pctText(range[1]);
  }

  function pctText(value) {
    return Math.round(value * 100) + "%";
  }

  function applyFs(node, item) {
    var fs = fsOfTile(item);
    if (fs === 1) {
      node.style.removeProperty("--tile-scale");
      node.removeAttribute("data-fs");
    } else {
      node.style.setProperty("--tile-scale", String(fs));
      node.setAttribute("data-fs", pctText(fs));
    }
    var size = node.querySelector(".tile-size");
    if (size) size.textContent = item.w + "×" + item.h + (fs === 1 ? "" : " · " + pctText(fs));
  }

  function markSelected() {
    if (!stage) return;
    var nodes = stage.querySelectorAll(".tile");
    Array.prototype.forEach.call(nodes, function (node) {
      node.classList.toggle("is-selected", node.dataset.id === selectedId);
    });
    var item = currentTile();
    var dec = fsBar ? fsBar.querySelector('[data-fs-step="-1"]') : null;
    var inc = fsBar ? fsBar.querySelector('[data-fs-step="1"]') : null;
    var auto = fsBar ? fsBar.querySelector('[data-fs-reset]') : null;
    if (fsLabel) {
      var allowed = item ? stepsFor(item) : [];
      if (!item) fsLabel.textContent = "先点一块磁贴";
      else if (fsOfTile(item) === 1) fsLabel.textContent = "字号：自动（可调 " + rangeText(item) + "）";
      else if (allowed.indexOf(fsOfTile(item)) < 0)
        fsLabel.textContent = "字号：" + pctText(fsOfTile(item)) + "（超出这块的建议范围 " + rangeText(item) + "）";
      else fsLabel.textContent = "字号：" + pctText(fsOfTile(item)) + "（" + rangeText(item) + "）";
    }
    if (dec && inc && auto) {
      var list = item ? stepsFor(item) : [];
      var at = list.indexOf(item ? fsOfTile(item) : 1);
      dec.disabled = !item || at === 0;
      inc.disabled = !item || at < 0 || at >= list.length - 1;
      auto.disabled = !item || fsOfTile(item) === 1;
    }
    if (fsBar) fsBar.classList.toggle("is-ready", Boolean(item));
    if (window.INSPECTOR) INSPECTOR.show(item);
  }

  function selectTile(id) {
    selectedId = id;
    markSelected();
  }

  function currentTile() {
    return tiles().filter(function (t) { return t.id === selectedId; })[0] || null;
  }

  function setFs(value) {
    var item = currentTile();
    if (!item) return;
    if (value === 1) delete item.fs;
    else item.fs = value;
    var node = stage ? stage.querySelector('.tile[data-id="' + item.id + '"]') : null;
    if (node) applyFs(node, item);
    markSelected();
    STATE.touch();
  }

  function stepFs(delta) {
    var item = currentTile();
    if (!item) return;
    var list = stepsFor(item);
    var at = list.indexOf(fsOfTile(item));
    if (at < 0) {
      /* 存量值不在允许范围（常见于后来把格子改窄了）：往下先落到上限，往上不动 */
      if (delta < 0) setFs(list[list.length - 1]);
      return;
    }
    var next = Math.min(list.length - 1, Math.max(0, at + delta));
    setFs(list[next]);
  }

  function fsRow() {
    fsBar = FORM.el("div", "tile-fs-bar");
    fsLabel = FORM.el("span", "tile-fs-label", "先点一块磁贴");
    var dec = FORM.button("字小一点", function () { stepFs(-1); });
    var inc = FORM.button("字大一点", function () { stepFs(1); });
    var auto = FORM.button("恢复自动", function () { setFs(1); });
    dec.dataset.fsStep = "-1";
    inc.dataset.fsStep = "1";
    auto.dataset.fsReset = "1";
    fsBar.appendChild(fsLabel);
    fsBar.appendChild(dec);
    fsBar.appendChild(inc);
    fsBar.appendChild(auto);
    return fsBar;
  }

  /* 配色放版面上：换色一眼能看见，不用跑回「班级」页再回来 */
  function themeRow() {
    var themes = window.BOARD_THEMES || {};
    var row = FORM.el("div", "tile-themes");
    row.appendChild(FORM.el("span", "tile-themes-label", "配色"));
    var current = STATE.state.theme || {};
    Object.keys(themes).forEach(function (key) {
      var theme = themes[key];
      var on = current.bg === theme.bg && current.panel === theme.panel;
      var btn = FORM.el("button", "theme-chip" + (on ? " is-on" : ""));
      btn.type = "button";
      btn.title = theme.name || key;
      var dots = FORM.el("span", "theme-dots");
      [theme.bg, theme.panel, theme.accent].forEach(function (color) {
        var dot = FORM.el("i");
        dot.style.background = color;
        dots.appendChild(dot);
      });
      btn.appendChild(dots);
      btn.appendChild(FORM.el("span", null, theme.name || key));
      btn.addEventListener("click", function () {
        STATE.state.theme = {
          bg: theme.bg, panel: theme.panel, panelInner: theme.panelInner,
          accent: theme.accent, text: theme.text, muted: theme.muted,
        };
        STATE.touch();
        render(root);
      });
      row.appendChild(btn);
    });
    return row;
  }

  function tileNode(item) {
    var node = FORM.el("div", "tile");
    node.dataset.id = item.id;
    node.dataset.block = item.block;
    node.style.gridArea = item.y + " / " + item.x + " / span " + item.h + " / span " + item.w;
    if (item.id === selectedId) node.classList.add("is-selected");

    var head = FORM.el("div", "tile-head");
    head.appendChild(FORM.el("span", "tile-title", window.MODEL3 ? MODEL3.blockTitle(item.block) : item.block));
    head.appendChild(FORM.el("span", "tile-size", item.w + "×" + item.h));
    if (!STATE.isMember()) {
      var close = FORM.el("button", "tile-x", "×");
      close.type = "button";
      close.title = "移除这块磁贴";
      close.addEventListener("click", function () {
        selectTile(item.id);
        confirmRemove();
      });
      head.appendChild(close);
    }
    node.appendChild(head);

    var body = FORM.el("div", "tile-body");
    var meta = catalog().filter(function (b) { return b.block === item.block; })[0];
    body.appendChild(skeleton(item.block));
    /* 说明文字挪进悬停提示：版面上只留形状，不铺一行字 */
    if (meta && meta.desc) body.title = meta.desc;
    node.appendChild(body);

    if (!STATE.isMember()) {
      var handle = FORM.el("div", "tile-resize");
      handle.title = "拖动改大小";
      handle.addEventListener("pointerdown", function (ev) { beginResize(ev, item, node); });
      node.appendChild(handle);
      node.addEventListener("pointerdown", function (ev) { beginDrag(ev, item, node); });
    }
    paint(node, item);
    applyFs(node, item);
    return node;
  }

  function uniqueId(block) {
    var used = {};
    tiles().forEach(function (tile) { used[tile.id] = true; });
    if (!used[block]) return block;
    var n = 2;
    while (used[block + "-" + n]) n += 1;
    return block + "-" + n;
  }

  function firstFreeSpot(meta) {
    for (var y = 1; y <= ROWS - meta.h + 1; y += 1) {
      for (var x = 1; x <= COLS - meta.w + 1; x += 1) {
        var probe = { x: x, y: y, w: meta.w, h: meta.h };
        if (!overlaps(probe, "")) return probe;
      }
    }
    return null;
  }

  function placeTile(block) {
    var meta = catalog().filter(function (b) { return b.block === block; })[0];
    if (!meta) return;
    var spot = firstFreeSpot(meta);
    if (!spot) {
      APP.toast("12×8 已经放满了，先删一块再添加");
      return;
    }
    tiles().push({
      id: uniqueId(block), block: block,
      x: spot.x, y: spot.y, w: meta.w, h: meta.h,
    });
    /* 加完就选中：老师下一步十有八九是调它，不用再点一次 */
    selectedId = tiles()[tiles().length - 1].id;
    STATE.touch();
    render(root);
  }

  function picker() {
    var list = FORM.el("div", "tile-picks");
    catalog().forEach(function (meta) {
      var row = FORM.el("button", "tile-pick");
      row.type = "button";
      row.appendChild(FORM.el("span", "tile-pick-title", meta.title));
      row.appendChild(FORM.el("span", "tile-pick-size", meta.w + "×" + meta.h));
      row.appendChild(FORM.el("span", "tile-pick-desc", meta.desc || ""));
      row.addEventListener("click", function () {
        MODAL.close();
        placeTile(meta.block);
      });
      list.appendChild(row);
    });
    MODAL.open({
      title: "添加磁贴",
      nodes: [FORM.el("p", "modal-sub", "选了就放进画布上第一个空位，再拖到你想要的地方。"), list],
      dismissable: true,
      actions: [{ text: "取消", primary: false }],
    });
  }

  function render(container) {
    root = container;
    root.textContent = "";
    if (!STATE.state) return;
    if (!STATE.state.layout) STATE.state.layout = MODEL3.cleanLayout(null);

    var add = FORM.button("+ 添加磁贴", picker, { ghost: false });
    if (STATE.isMember()) return;
    var card = FORM.card({
      title: "大屏",
      desc: "12 × 8 网格。点一块磁贴，右栏改它的内容；拖它改位置，拉右下角改大小。",
      actions: [add],
    });

    stage = FORM.el("div", "tile-stage");
    var canvas = FORM.el("div", "tile-canvas");
    tiles().forEach(function (item) { canvas.appendChild(tileNode(item)); });
    stage.appendChild(canvas);
    card.appendChild(presetRow());
    card.appendChild(themeRow());
    card.appendChild(dateRow());
    card.appendChild(stage);
    card.appendChild(fsRow());
    markSelected();
    card.appendChild(
      FORM.hintLine("大屏按 16:9 显示；磁贴装不下时渲染层会自己缩字/翻页。改完点「保存并发布」，大屏几秒内就跟着变。")
    );
    root.appendChild(card);
  }

  window.LAYOUT = {
    render: render,
    select: selectTile,
    remove: confirmRemove,
    jump: jump,
    selected: function () { return currentTile(); },
  };
})();

