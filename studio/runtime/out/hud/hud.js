"use strict";
// Stage 5 HUD renderer: renders only the serializable state projection
// pushed from the main process; pause/emergency-stop go through the
// minimal HUD preload (sender verified in main). Text is set via
// textContent only — state strings are never interpreted as HTML.
(function () {
  var root = document.getElementById("hud");
  var dot = document.getElementById("dot");
  var label = document.getElementById("label");
  var mode = document.getElementById("mode");
  var target = document.getElementById("target");
  var message = document.getElementById("message");
  var pauseBtn = document.getElementById("pause");
  var stopBtn = document.getElementById("stop");
  function render(state) {
    if (!state || state.visible !== true) { root.hidden = true; return; }
    root.hidden = false;
    var stopped = state.status === "emergency_stopped";
    var paused = state.status === "paused";
    dot.className = "dot" + (stopped ? " stopped" : paused ? " paused" : "");
    label.textContent = String(state.stepLabel || "工作站运行中");
    mode.textContent = String(state.mode || "");
    target.textContent = state.targetApp ? String(state.targetApp) : "";
    message.textContent = String(state.message || "");
    pauseBtn.textContent = paused ? "继续" : "暂停";
    pauseBtn.disabled = stopped;
  }
  pauseBtn.addEventListener("click", function () { window.patterHud.togglePause(); });
  stopBtn.addEventListener("click", function () { window.patterHud.emergencyStop(); });
  window.patterHud.onState(render);
  window.patterHud.getState().then(render).catch(function () {});
})();
