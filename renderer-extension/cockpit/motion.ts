// Patter 6.1.3 「天青听雨」动效系统（JS 部分，CSS 见 suzhou-cockpit.css 末尾 6.1.3 层）
// 职责：
// 1. P6AmbientLayer —— 背景雨丝 / 水面涟漪 / 雾气光晕环境层（纯装饰，pointer-events:none，
//    位于 shell 内容之下；DESIGN.md §4.2 环境层与主体分离、禁止接收指针事件）。
// 2. useP6AmbientPause —— 窗口隐藏 / 失焦时给 <html> 加 .p6-motion-paused，
//    CSS 统一 animation-play-state:paused（DESIGN.md §8.3 隐藏暂停、恢复不补帧）。
// 3. P6RollingNumber —— KPI 数字滚动（rAF + easeOutCubic；reduced-motion / 隐藏时直接落定）。
// 全部只动 transform/opacity；不新增 IPC、不改任何业务状态。

function p6PrefersReducedMotion(): boolean {
  try {
    return typeof window !== "undefined"
      && typeof window.matchMedia === "function"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function createP6Motion(host: { React: HostReact67; jsx: HostJsx67; jsxs: HostJsx67; Fragment: unknown }) {
  const { React, jsx, jsxs } = host;

  // 窗口隐藏 / 失焦暂停：visibilitychange + blur/focus 维护 <html>.p6-motion-paused。
  function useP6AmbientPause(): void {
    React.useEffect(() => {
      if (typeof document === "undefined" || typeof window === "undefined") return;
      const root = document.documentElement;
      const sync = () => {
        const paused = document.hidden || (typeof document.hasFocus === "function" && !document.hasFocus());
        root.classList.toggle("p6-motion-paused", paused);
      };
      sync();
      document.addEventListener("visibilitychange", sync);
      window.addEventListener("blur", sync);
      window.addEventListener("focus", sync);
      return () => {
        document.removeEventListener("visibilitychange", sync);
        window.removeEventListener("blur", sync);
        window.removeEventListener("focus", sync);
        root.classList.remove("p6-motion-paused");
      };
    }, []);
  }

  // 环境层：两层斜雨丝（CSS 渐变平移）+ 18 根可见雨线 + 12 圈水面涟漪 + 雾气光晕。
  // 位置/延迟用确定性伪随机（种子公式），每次渲染一致，不闪跳。
  function P6AmbientLayer(): HostElement67 {
    const drops = Array.from({ length: 18 }, (_, i) => {
      const left = ((i * 53 + 17) % 100) + ((i * 7) % 10) / 10;
      const delay = -((i * 0.37) % 2.4);
      const dur = 1.15 + ((i * 13) % 10) / 14;
      const len = 54 + ((i * 29) % 70);
      return jsx("span", {
        className: "p6-rain-drop",
        style: {
          left: `${left}%`,
          height: `${len}px`,
          animationDelay: `${delay.toFixed(2)}s`,
          animationDuration: `${dur.toFixed(2)}s`
        }
      }, `drop-${i}`);
    });
    const ripples = Array.from({ length: 12 }, (_, i) => {
      const left = 4 + ((i * 37 + 11) % 92);
      const top = 58 + ((i * 23) % 38);
      const delay = -((i * 0.83) % 5.2);
      const size = 46 + ((i * 31) % 90);
      return jsx("span", {
        className: "p6-ambient-ripple",
        style: {
          left: `${left}%`,
          top: `${top}%`,
          width: `${size}px`,
          height: `${Math.round(size * 0.36)}px`,
          animationDelay: `${delay.toFixed(2)}s`
        }
      }, `ripple-${i}`);
    });
    return jsxs("div", {
      className: "p6-ambient",
      "aria-hidden": true,
      children: [
        jsx("div", { className: "p6-ambient__mist" }),
        jsx("div", { className: "p6-ambient__rain p6-ambient__rain--far" }),
        jsx("div", { className: "p6-ambient__rain p6-ambient__rain--near" }),
        ...drops,
        ...ripples,
        jsx("div", { className: "p6-ambient__waterline" })
      ]
    });
  }

  // 数字滚动：值变化时从旧值滚到新值（700ms easeOutCubic）；首次有值从 0 起滚。
  // reduced-motion / 页面隐藏 / 非有限值时直接显示终值，绝不显示伪造中间态为真实数据
  // 之外的停留——动画结束必落终值，轮询同值不重滚。
  function P6RollingNumber(props: {
    value: number | null | undefined;
    format: (n: number) => string;
    className?: string;
  }): HostElement67 {
    const target = typeof props.value === "number" && Number.isFinite(props.value) ? props.value : null;
    const [shown, setShown] = React.useState<number | null>(null);
    const fromRef = React.useRef(0);
    const rafRef = React.useRef(0);

    React.useEffect(() => {
      if (target === null) {
        setShown(null);
        return;
      }
      const from = fromRef.current;
      if (from === target || p6PrefersReducedMotion()
        || (typeof document !== "undefined" && document.hidden)
        || typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
        fromRef.current = target;
        setShown(target);
        return;
      }
      const start = performance.now();
      const DURATION = 700;
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / DURATION);
        const eased = 1 - Math.pow(1 - t, 3);
        const current = from + (target - from) * eased;
        setShown(current);
        if (t < 1) {
          rafRef.current = window.requestAnimationFrame(tick);
        } else {
          fromRef.current = target;
          setShown(target);
        }
      };
      rafRef.current = window.requestAnimationFrame(tick);
      return () => {
        if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
        fromRef.current = target;
      };
    }, [target]);

    return jsx("span", {
      className: props.className ? `p6-rolling-num ${props.className}` : "p6-rolling-num",
      children: shown === null ? props.format(target ?? NaN) : props.format(shown)
    });
  }

  // M12 卡片焦散：委托 pointermove（rAF 节流）写 --mx/--my，CSS ::before 径向高光跟随。
  function useP6CardCaustic(): void {
    React.useEffect(() => {
      if (typeof document === "undefined" || p6PrefersReducedMotion()) return;
      let raf = 0;
      let pending: { card: HTMLElement; x: number; y: number } | null = null;
      const onMove = (event: PointerEvent) => {
        const target = event.target as HTMLElement | null;
        const card = target?.closest?.(".p6-card") as HTMLElement | null;
        if (!card) return;
        const rect = card.getBoundingClientRect();
        pending = { card, x: event.clientX - rect.left, y: event.clientY - rect.top };
        if (!raf) {
          raf = window.requestAnimationFrame(() => {
            raf = 0;
            if (pending) {
              pending.card.style.setProperty("--mx", `${pending.x}px`);
              pending.card.style.setProperty("--my", `${pending.y}px`);
              pending = null;
            }
          });
        }
      };
      document.addEventListener("pointermove", onMove, { passive: true });
      return () => {
        document.removeEventListener("pointermove", onMove);
        if (raf) window.cancelAnimationFrame(raf);
        window.clearTimeout(raf);
      };
    }, []);
  }

  // M02/M10/M17/M19 统一 Canvas 调度：四条外围灵脉光包 + thinking 凝雨涡旋 + 五分支脉冲。
  // FPS 预算 full≤24 / light≤12 / essential·static·suspended=0（只绘一帧静态灵脉）；
  // dt 积分（120Hz 屏不加速）、DPR 上限 1.5、端口/节点坐标缓存（resize + 1.5s 刷新，
  // 禁每帧查布局）、光包用预渲染精灵（禁 shadowBlur）、隐藏/失焦由等级 suspended 停 rAF。
  function P6ConduitCanvas(props: {
    visualState: P6VisualState;
    motionLevel: string;
    phaseIndex: number;
  }): HostElement67 {
    const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
    const stateRef = React.useRef(props);
    stateRef.current = props;

    React.useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas || typeof window === "undefined") return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const shell = canvas.parentElement;
      if (!shell) return;

      const FPS: Record<string, number> = { full: 24, light: 12, essential: 0, static: 0, suspended: 0 };
      let raf = 0;
      let lastFrame = 0;
      let lastTick = performance.now();
      let spawnAcc = 0;
      let pulseAcc = 0;
      let disposed = false;

      interface Pt { x: number; y: number }
      interface Curve { from: Pt; ctrl: Pt; to: Pt }
      let center: Pt | null = null;
      let gateRadius = 120;
      let curves: Curve[] = [];
      let nodePts: Pt[] = [];

      const packets: Array<{ curve: number; t: number }> = [];
      const pulses: Array<{ node: number; t: number }> = [];
      const droplets = Array.from({ length: 42 }, (_, i) => ({
        angle: (i / 42) * Math.PI * 2 + (i % 7) * 0.31,
        radius: 0.42 + ((i * 37) % 60) / 100,
        speed: 1.3 + ((i * 23) % 23) / 10,
        size: 1.1 + ((i * 13) % 10) / 6
      }));

      // 光包精灵（预渲染径向渐变，避免每帧 shadowBlur / createRadialGradient）
      const sprite = document.createElement("canvas");
      sprite.width = 28; sprite.height = 28;
      const sctx = sprite.getContext("2d");
      if (sctx) {
        const grad = sctx.createRadialGradient(14, 14, 0, 14, 14, 14);
        grad.addColorStop(0, "rgba(255,255,255,0.95)");
        grad.addColorStop(0.35, "rgba(59,148,141,0.75)");
        grad.addColorStop(1, "rgba(44,122,116,0)");
        sctx.fillStyle = grad;
        sctx.fillRect(0, 0, 28, 28);
      }

      const resize = () => {
        const dpr = Math.min(1.5, window.devicePixelRatio || 1);
        const w = shell.clientWidth;
        const h = shell.clientHeight;
        canvas.width = Math.max(1, Math.round(w * dpr));
        canvas.height = Math.max(1, Math.round(h * dpr));
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      };

      const refreshGeometry = () => {
        const shellRect = shell.getBoundingClientRect();
        const rel = (r: DOMRect): Pt => ({
          x: r.left - shellRect.left + r.width / 2,
          y: r.top - shellRect.top + r.height / 2
        });
        const gate = shell.querySelector(".p6-moongate-svg");
        if (!gate) { center = null; curves = []; nodePts = []; return; }
        const gateRect = gate.getBoundingClientRect();
        center = rel(gateRect);
        gateRadius = gateRect.width / 2;
        const left = shell.querySelector(".p6-col-left");
        const right = shell.querySelector(".p6-col-right");
        const ports: Pt[] = [];
        if (left) {
          const r = left.getBoundingClientRect();
          ports.push({ x: r.right - shellRect.left, y: r.top - shellRect.top + r.height * 0.3 });
          ports.push({ x: r.right - shellRect.left, y: r.top - shellRect.top + r.height * 0.72 });
        }
        if (right) {
          const r = right.getBoundingClientRect();
          ports.push({ x: r.left - shellRect.left, y: r.top - shellRect.top + r.height * 0.3 });
          ports.push({ x: r.left - shellRect.left, y: r.top - shellRect.top + r.height * 0.72 });
        }
        curves = ports.map((from) => {
          const dx = center!.x - from.x;
          const dy = center!.y - from.y;
          const dist = Math.hypot(dx, dy) || 1;
          const to = {
            x: center!.x - (dx / dist) * gateRadius * 0.92,
            y: center!.y - (dy / dist) * gateRadius * 0.92
          };
          return {
            from,
            to,
            ctrl: {
              x: (from.x + to.x) / 2,
              y: Math.min(from.y, to.y) - Math.abs(to.x - from.x) * 0.16
            }
          };
        });
        nodePts = Array.from(shell.querySelectorAll(".p6-node")).map((n) =>
          rel(n.getBoundingClientRect()));
      };

      const quad = (c: Curve, t: number): Pt => {
        const u = 1 - t;
        return {
          x: u * u * c.from.x + 2 * u * t * c.ctrl.x + t * t * c.to.x,
          y: u * u * c.from.y + 2 * u * t * c.ctrl.y + t * t * c.to.y
        };
      };

      const draw = (dt: number) => {
        const { visualState, motionLevel } = stateRef.current;
        const thinking = visualState === "thinking";
        ctx.clearRect(0, 0, shell.clientWidth, shell.clientHeight);
        if (!center || curves.length === 0) return;

        // 灵脉曲线（常显，thinking 加深加粗）
        ctx.lineWidth = thinking ? 1.85 : 1.25;
        ctx.strokeStyle = thinking ? "rgba(44,122,116,0.5)" : "rgba(44,122,116,0.28)";
        for (const curve of curves) {
          ctx.beginPath();
          ctx.moveTo(curve.from.x, curve.from.y);
          ctx.quadraticCurveTo(curve.ctrl.x, curve.ctrl.y, curve.to.x, curve.to.y);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(curve.from.x, curve.from.y, 2.6, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(44,122,116,0.55)";
          ctx.fill();
        }

        if (dt <= 0) return; // 静态帧：只画灵脉

        // 光包：生成率 idle 1.8/s、thinking 7/s；走行 idle 1.4s、thinking 0.64s
        spawnAcc += dt * (thinking ? 7 : 1.8);
        while (spawnAcc >= 1 && packets.length < 40) {
          spawnAcc -= 1;
          packets.push({ curve: Math.floor(Math.random() * curves.length), t: 0 });
        }
        const travel = thinking ? 0.64 : 1.4;
        for (let i = packets.length - 1; i >= 0; i--) {
          const packet = packets[i];
          packet.t += dt / travel;
          if (packet.t >= 1 || !curves[packet.curve]) { packets.splice(i, 1); continue; }
          const p = quad(curves[packet.curve], packet.t);
          const size = thinking ? 24 : 18;
          ctx.globalAlpha = Math.sin(packet.t * Math.PI) * 0.9;
          ctx.drawImage(sprite, p.x - size / 2, p.y - size / 2, size, size);
        }
        ctx.globalAlpha = 1;

        // 五分支脉冲：核心 → 节点，0.6s；激活分支加密
        if (thinking && nodePts.length > 0) {
          pulseAcc += dt * 7;
          while (pulseAcc >= 1 && pulses.length < 30) {
            pulseAcc -= 1;
            const active = Math.max(0, Math.min(nodePts.length - 1, stateRef.current.phaseIndex));
            const node = Math.random() < 0.62 ? active : Math.floor(Math.random() * nodePts.length);
            pulses.push({ node, t: 0 });
          }
          for (let i = pulses.length - 1; i >= 0; i--) {
            const pulse = pulses[i];
            pulse.t += dt / 0.6;
            const target = nodePts[pulse.node];
            if (pulse.t >= 1 || !target) { pulses.splice(i, 1); continue; }
            const ctrl = {
              x: (center.x + target.x) / 2,
              y: (center.y + target.y) / 2 - 18
            };
            const p = quad({ from: center, ctrl, to: target }, pulse.t);
            ctx.globalAlpha = Math.sin(pulse.t * Math.PI);
            ctx.drawImage(sprite, p.x - 9, p.y - 9, 18, 18);
          }
          ctx.globalAlpha = 1;
        } else {
          pulses.length = 0;
        }

        // 凝雨涡旋：thinking 时水滴绕核心螺旋（full 42 / light 20）
        if (thinking) {
          const count = motionLevel === "full" ? 42 : 20;
          ctx.fillStyle = "rgba(44,122,116,0.6)";
          for (let i = 0; i < count; i++) {
            const drop = droplets[i];
            drop.angle += drop.speed * dt;
            const wobble = Math.sin(drop.angle * 2.3 + i) * 10;
            const r = gateRadius * drop.radius + wobble;
            const x = center.x + Math.cos(drop.angle) * r;
            const y = center.y + Math.sin(drop.angle) * r * 0.88;
            ctx.beginPath();
            ctx.arc(x, y, drop.size, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      };

      const loop = (now: number) => {
        if (disposed) return;
        const fps = FPS[stateRef.current.motionLevel] ?? 12;
        if (fps <= 0) {
          // essential/static/suspended：0 FPS，不跑 rAF，低频轮询等待等级恢复
          raf = window.setTimeout(() => loop(performance.now()), 500) as unknown as number;
          lastTick = now;
          return;
        }
        raf = window.requestAnimationFrame(loop);
        if (now - lastFrame < 1000 / fps) return;
        const dt = Math.min(0.1, (now - lastTick) / 1000);
        lastFrame = now;
        lastTick = now;
        draw(dt);
      };

      resize();
      refreshGeometry();
      draw(0);
      raf = window.requestAnimationFrame(loop);
      const ro = typeof ResizeObserver === "function"
        ? new ResizeObserver(() => { resize(); refreshGeometry(); draw(0); })
        : null;
      ro?.observe(shell);
      const geoTimer = window.setInterval(refreshGeometry, 1500);
      return () => {
        disposed = true;
        window.cancelAnimationFrame(raf);
        window.clearTimeout(raf);
        window.clearInterval(geoTimer);
        ro?.disconnect();
      };
    }, []);

    return jsx("canvas", {
      ref: canvasRef,
      className: "p6-conduit-canvas",
      "aria-hidden": true
    });
  }

  return { P6AmbientLayer, P6RollingNumber, useP6AmbientPause, useP6CardCaustic, P6ConduitCanvas };
}
