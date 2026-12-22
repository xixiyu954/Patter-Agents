import { $ as clamp, F as px, I as isCSSVariableToken, J as SubscriptionManager, K as millisecondsToSeconds, L as cancelFrame, P as percent, R as frame, S as startValueAnimation, T as getTransformComposition, U as time, X as pipe, Y as progress, Z as noop, _ as addToScope, a as extractEventInfo, b as addValueToWillChange, c as addDomEvent, h as createBox, i as addPointerInfo, j as mixNumber, m as convertBoxToBoundingBox, n as Feature, o as isPrimaryPointer, p as convertBoundingBoxToBox, q as secondsToMilliseconds, r as isDragging, t as earlyPress, x as getVariableValue } from "./index-CugCbnOX.js";
import { i as roundBox, n as measurePageBox, o as calcLength, r as eachAxis, t as measureDocumentScroll } from "./measure-DgMROozu.js";
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/animation/interfaces/motion-value.mjs
/**
* Animate one value on a clock of its own.
*/
var animateMotionValue = (name, value, target, transition, element, isHandoff) => startValueAnimation(void 0, name, value, target, transition, getTransformComposition, element, false, isHandoff);
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/gestures/drag/measure-node.mjs
/**
* The document root of measurement-only nodes. Like the projection tree's
* root, it keeps its scroll until drag controls clear it to re-measure.
*/
var root = { updateScroll: () => {
	root.scroll || (root.scroll = { offset: measureDocumentScroll() });
} };
/**
* The part of a projection node that drag controls use: measuring the
* element's page box, for its layout and constraints. It never projects
* or joins a layout update until a full node replaces it, through
* `upgrade` (when domLayout or domMax loads after domDrag, or when
* animateLayout() first runs after drag()).
*
* Nodes made by drag() pass `pending`, the set animateLayout() upgrades.
*/
function createDragMeasureNode(visualElement, element, pending) {
	const listeners = {
		measure: new SubscriptionManager(),
		didUpdate: new SubscriptionManager()
	};
	let upgraded;
	let stopUpgraded = [];
	const node = {
		instance: element,
		root,
		path: [root],
		options: {},
		isMeasureOnly: true,
		setOptions: (options) => {
			node.options = {
				...node.options,
				...options
			};
			upgraded?.setOptions(options);
		},
		/**
		* Truthy like the full node's method, which HTMLVisualElement reads
		* (rather than calls) to default transform values.
		*/
		isProjecting: noop,
		applyProjectionStyles: noop,
		prepareFlush: noop,
		removeElementScroll: (box) => box,
		mount: (el) => {
			node.instance = el;
		},
		updateLayout: () => {
			const { instance } = node;
			if (!instance) return;
			/**
			* Measure without the element's transform, like the full node,
			* as drag sets x/y. Reading and restoring it in the same task
			* doesn't paint.
			*/
			const { style } = instance;
			const { transform } = style;
			const { transformTemplate } = visualElement.getProps();
			style.transform = transformTemplate ? transformTemplate({}, "") : "none";
			const layoutBox = measurePageBox(instance, root, visualElement.getTransformPagePoint());
			style.transform = transform;
			roundBox(layoutBox);
			node.layout = { layoutBox };
			listeners.measure.notify();
		},
		addEventListener: (name, handler) => upgraded ? upgraded.addEventListener(name, handler) : listeners[name]?.add(handler) || noop,
		/**
		* Hand over to a full node, and forward its events to listeners
		* added to this one. `release` is for a node drag() then owns, and
		* runs when this node is released.
		*/
		upgrade: ([next, release]) => {
			pending?.delete(node);
			upgraded = next;
			next.setOptions(node.options);
			if (node.isAnimationBlocked) next.isAnimationBlocked = true;
			stopUpgraded = ["measure", "didUpdate"].map((name) => next.addEventListener(name, (...args) => listeners[name].notify(...args)));
			release && stopUpgraded.push(release);
		},
		/**
		* Keep the VisualElement's reference, so a remount (e.g. in
		* StrictMode) mounts this node again.
		*/
		unmount: () => {
			node.instance = void 0;
		}
	};
	/**
	* Detach from the VisualElement too, so it doesn't later remount (or a
	* `motion` component's layout feature adopt) a node that can't do
	* either.
	*/
	const release = () => {
		pending?.delete(node);
		stopUpgraded.forEach((stop) => stop());
		node.unmount();
		if (visualElement.projection === node) visualElement.projection = void 0;
	};
	visualElement.projection = node;
	pending?.add(node);
	return [node, release];
}
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/events/add-pointer-event.mjs
function addPointerEvent(target, eventName, handler, options) {
	return addDomEvent(target, eventName, addPointerInfo(handler), options);
}
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/gestures/pan/PanSession.mjs
var overflowStyles = /*#__PURE__*/ new Set(["auto", "scroll"]);
var PanSession = class {
	constructor(event, handlers, { transformPagePoint, contextWindow, dragSnapToOrigin = false, distanceThreshold = 3, element, immediate } = {}) {
		this.handlers = {};
		/**
		* Scroll positions of scrollable ancestors and window.
		*/
		this.scrollPositions = /* @__PURE__ */ new Map();
		/**
		* Events without a pointerId (e.g. a MouseEvent passed to
		* dragControls.start) can't be matched, so they count as the same.
		*/
		this.isOtherPointer = ({ pointerId }) => this.pointerId != null && pointerId != null && pointerId !== this.pointerId;
		this.updatePoint = () => {
			if (!(this.lastMoveEvent && this.lastMoveEventInfo)) return;
			this.hasPendingMove = false;
			if (this.lastRawMoveEventInfo) this.lastMoveEventInfo = transformPoint(this.lastRawMoveEventInfo, this.transformPagePoint);
			const info = getPanInfo(this.lastMoveEventInfo, this.history);
			const isPanStarted = !!this.startEvent;
			const { point, offset } = info;
			if (!isPanStarted && !(Math.sqrt(offset.x ** 2 + offset.y ** 2) >= this.distanceThreshold)) return;
			this.history.push({
				...point,
				timestamp: time.now()
			});
			const { onStart, onMove } = this.handlers;
			if (!isPanStarted) {
				onStart?.(this.lastMoveEvent, info);
				this.startEvent = this.lastMoveEvent;
			}
			onMove?.(this.lastMoveEvent, info);
		};
		this.handlePointerMove = (event, info, preventSelection) => {
			if (this.isOtherPointer(event)) return;
			if (preventSelection) event.preventDefault();
			/**
			* This event's pageX/pageY already include any window scroll that
			* hasn't fired its scroll event yet. Settle it now, so that scroll
			* event doesn't add it to the new point a second time.
			*/
			this.handleScroll(window);
			this.lastMoveEvent = event;
			this.lastRawMoveEventInfo = info;
			this.lastMoveEventInfo = transformPoint(info, this.transformPagePoint);
			this.hasPendingMove = true;
			frame.update(this.updatePoint, true);
		};
		this.handlePointerUp = (event, info) => {
			if (this.isOtherPointer(event)) return;
			this.hasPendingMove && this.updatePoint();
			this.end();
			const { onEnd, onSessionEnd, resumeAnimation } = this.handlers;
			if (this.dragSnapToOrigin || !this.startEvent) resumeAnimation?.();
			if (!(this.lastMoveEvent && this.lastMoveEventInfo)) return;
			const panInfo = getPanInfo(event.type === "pointercancel" ? this.lastMoveEventInfo : transformPoint(info, this.transformPagePoint), this.history);
			this.startEvent && onEnd?.(event, panInfo);
			onSessionEnd?.(event, panInfo);
		};
		if (!isPrimaryPointer(event)) return;
		this.pointerId = event.pointerId;
		this.dragSnapToOrigin = dragSnapToOrigin;
		this.handlers = handlers;
		this.transformPagePoint = transformPagePoint;
		this.distanceThreshold = immediate ? 0 : distanceThreshold;
		const target = contextWindow || window;
		const info = extractEventInfo(event);
		const initialInfo = transformPoint(info, this.transformPagePoint);
		const { point } = initialInfo;
		/**
		* Stamp the origin with time.now(), not frameData.timestamp: when
		* the frameloop is idle, frameData.timestamp is from the last frame
		* that ran, which can be seconds old, and a fast flick from a
		* standstill would then report near-zero velocity. See #1747.
		*/
		this.history = [{
			...point,
			timestamp: time.now()
		}];
		const { onSessionStart } = handlers;
		onSessionStart && onSessionStart(event, getPanInfo(initialInfo, this.history));
		if (element) {
			let current = element.parentElement;
			while (current) {
				const style = getComputedStyle(current);
				if (overflowStyles.has(style.overflowX) || overflowStyles.has(style.overflowY)) this.scrollPositions.set(current, getScroll(current));
				current = current.parentElement;
			}
			this.scrollPositions.set(window, getScroll(window));
			this.removeScrollListeners = pipe(addDomEvent(window, "scroll", (event) => this.handleScroll(event.target), { capture: true }), addDomEvent(window, "scroll", () => this.handleScroll(window), {}));
		}
		const preventSelection = event.pointerType === "mouse" && this.scrollPositions.size > 1;
		const eventOptions = {
			passive: !preventSelection,
			capture: true
		};
		this.removeListeners = pipe(addPointerEvent(target, "pointermove", (event, info) => this.handlePointerMove(event, info, preventSelection), eventOptions), addPointerEvent(target, "pointerup", this.handlePointerUp, eventOptions), addPointerEvent(target, "pointercancel", this.handlePointerUp, eventOptions));
		if (immediate) {
			this.handlePointerMove(event, info);
			this.updatePoint();
		}
	}
	/**
	* Handle scroll compensation during drag.
	*
	* For element scroll: adjusts history origin since pageX/pageY doesn't change.
	* For window scroll: adjusts lastMoveEventInfo since pageX/pageY would change.
	*/
	handleScroll(target) {
		const initial = this.scrollPositions.get(target);
		if (!initial) return;
		const isWindow = target === window;
		const current = getScroll(target);
		const delta = {
			x: current.x - initial.x,
			y: current.y - initial.y
		};
		if (delta.x === 0 && delta.y === 0) return;
		if (isWindow) {
			if (this.lastMoveEventInfo) {
				this.lastMoveEventInfo.point.x += delta.x;
				this.lastMoveEventInfo.point.y += delta.y;
			}
		} else {
			this.history[0].x -= delta.x;
			this.history[0].y -= delta.y;
		}
		this.scrollPositions.set(target, current);
		frame.update(this.updatePoint, true);
	}
	updateHandlers(handlers) {
		this.handlers = handlers;
	}
	end() {
		this.removeListeners?.();
		this.removeScrollListeners?.();
		this.scrollPositions.clear();
		cancelFrame(this.updatePoint);
	}
};
var getScroll = (target) => target === window ? {
	x: window.scrollX,
	y: window.scrollY
} : {
	x: target.scrollLeft,
	y: target.scrollTop
};
function transformPoint(info, transformPagePoint) {
	return transformPagePoint ? { point: transformPagePoint(info.point) } : info;
}
function subtractPoint(a, b) {
	return {
		x: a.x - b.x,
		y: a.y - b.y
	};
}
function getPanInfo({ point }, history) {
	return {
		point,
		delta: subtractPoint(point, lastDevicePoint(history)),
		offset: subtractPoint(point, startDevicePoint(history)),
		velocity: getVelocity(history, .1)
	};
}
function startDevicePoint(history) {
	return history[0];
}
function lastDevicePoint(history) {
	return history[history.length - 1];
}
function getVelocity(history, timeDelta) {
	if (history.length < 2) return {
		x: 0,
		y: 0
	};
	let i = history.length - 1;
	let timestampedPoint;
	const lastPoint = lastDevicePoint(history);
	while (i >= 0) {
		timestampedPoint = history[i];
		if (lastPoint.timestamp - timestampedPoint.timestamp > secondsToMilliseconds(timeDelta)) break;
		i--;
	}
	/**
	* If the selected point is the pointer-down origin (history[0]),
	* there are better movement points available, and the time gap
	* is suspiciously large (>2x timeDelta), use the next point instead.
	* This prevents stale pointer-down points from diluting velocity
	* in hold-then-flick gestures.
	*/
	if (timestampedPoint === history[0] && history.length > 2 && lastPoint.timestamp - timestampedPoint.timestamp > secondsToMilliseconds(timeDelta) * 2) timestampedPoint = history[1];
	const seconds = millisecondsToSeconds(lastPoint.timestamp - timestampedPoint.timestamp);
	if (seconds === 0) return {
		x: 0,
		y: 0
	};
	const currentVelocity = {
		x: (lastPoint.x - timestampedPoint.x) / seconds,
		y: (lastPoint.y - timestampedPoint.y) / seconds
	};
	if (currentVelocity.x === 1e400) currentVelocity.x = 0;
	if (currentVelocity.y === 1e400) currentVelocity.y = 0;
	return currentVelocity;
}
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/gestures/press/utils/is-text-input.mjs
var textInputElements = /* @__PURE__ */ new Set([
	"INPUT",
	"SELECT",
	"TEXTAREA"
]);
/**
* Checks if an element has text selection or direct interaction behavior
* that should block drag gestures from starting.
*
* This specifically targets form controls where the user might want to select
* text or interact with the control (e.g., sliders, dropdowns).
*
* Buttons and links are NOT included because they don't have click-and-move
* actions of their own - they only respond to click events, so dragging
* should still work when initiated from these elements.
*/
function isElementTextInput(element) {
	return textInputElements.has(element.tagName) || element.isContentEditable === true;
}
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/gestures/drag/state/controls.mjs
/**
* The drag controls of each element that has them.
*
* This has its own file so code that only looks controls up, like
* Reorder.Board, doesn't share a module with the class that makes them.
* A bundler keeps a module whole, so it would put the class in the same
* chunk.
*/
var elementDragControls = /* @__PURE__ */ new WeakMap();
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/gestures/drag/state/set-active.mjs
function setDragLock(axis) {
	if (axis === "x" || axis === "y") {
		if (isDragging[axis]) return null;
		else {
			isDragging[axis] = true;
			return () => {
				isDragging[axis] = false;
			};
		}
	} else if (isDragging.x || isDragging.y) return null;
	else {
		isDragging.x = isDragging.y = true;
		return () => {
			isDragging.x = isDragging.y = false;
		};
	}
}
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/gestures/drag/utils/constraints.mjs
/**
* Apply constraints to a point. These constraints are both physical along an
* axis, and an elastic factor that determines how much to constrain the point
* by if it does lie outside the defined parameters.
*/
function applyConstraints(point, { min, max }, elastic) {
	if (min !== void 0 && point < min) point = elastic ? mixNumber(min, point, elastic.min) : Math.max(point, min);
	else if (max !== void 0 && point > max) point = elastic ? mixNumber(max, point, elastic.max) : Math.min(point, max);
	return point;
}
/**
* The constraints of an axis when they're defined relative to where the
* element is laid out, which is the space its x and y values are in. An
* edge that isn't defined is left out, as inertia takes one it isn't
* given from `dragTransition`.
*/
function calcRelativeAxisConstraints(min, max) {
	const constraints = {};
	if (min !== void 0) constraints.min = min;
	if (max !== void 0) constraints.max = max;
	return constraints;
}
/**
* Calculate viewport constraints when defined as another viewport-relative axis
*/
function calcViewportAxisConstraints(layoutAxis, constraintsAxis) {
	let min = constraintsAxis.min - layoutAxis.min;
	let max = constraintsAxis.max - layoutAxis.max;
	if (constraintsAxis.max - constraintsAxis.min < layoutAxis.max - layoutAxis.min) [min, max] = [max, min];
	return {
		min,
		max
	};
}
/**
* Calculate viewport constraints when defined as another viewport-relative box
*/
function calcViewportConstraints(layoutBox, constraintsBox) {
	return {
		x: calcViewportAxisConstraints(layoutBox.x, constraintsBox.x),
		y: calcViewportAxisConstraints(layoutBox.y, constraintsBox.y)
	};
}
/**
* Calculate a transform origin relative to the source axis, between 0-1, that results
* in an aesthetically pleasing scale/transform needed to project from source to target.
*/
function calcOrigin(source, target) {
	let origin = .5;
	const sourceLength = calcLength(source);
	const targetLength = calcLength(target);
	if (targetLength > sourceLength) origin = progress(target.min, target.max - sourceLength, source.min);
	else if (sourceLength > targetLength) origin = progress(source.min, source.max - targetLength, target.min);
	return clamp(0, 1, origin);
}
var defaultElastic = .35;
/**
* Accepts a dragElastic prop and returns resolved elastic values for each axis.
*/
function resolveDragElastic(dragElastic = defaultElastic) {
	if (dragElastic === false) dragElastic = 0;
	else if (dragElastic === true) dragElastic = defaultElastic;
	return {
		x: resolveAxisElastic(dragElastic, "left", "right"),
		y: resolveAxisElastic(dragElastic, "top", "bottom")
	};
}
function resolveAxisElastic(dragElastic, minLabel, maxLabel) {
	return {
		min: resolvePointElastic(dragElastic, minLabel),
		max: resolvePointElastic(dragElastic, maxLabel)
	};
}
function resolvePointElastic(dragElastic, label) {
	return typeof dragElastic === "number" ? dragElastic : dragElastic[label] || 0;
}
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/gestures/drag/VisualElementDragControls.mjs
/**
* Re-read the scroll of the projection's ancestors, and return that of the
* `layoutScroll` ones as a key that changes when any of them scroll.
*
* Clear the cached scroll first so `updateScroll` bypasses its
* per-animationId cache and re-reads the live value.
*/
function measureScroll(projection) {
	let key = "";
	for (const node of projection.path) {
		node.scroll = void 0;
		node.updateScroll();
		const { scroll } = node;
		if (node !== projection.root && scroll) key += scroll.offset.x + "," + scroll.offset.y + ",";
	}
	return key;
}
var BaseDragControls = class {
	constructor(visualElement, releaseAxis, readProps = () => visualElement.getProps()) {
		this.releaseAxis = releaseAxis;
		this.isDragging = false;
		this.currentDirection = null;
		/**
		* Where the drag started, which pointer offsets are added to. Public
		* so pinch() can restart a drag from where it leaves the element.
		*/
		this.originPoint = {
			x: 0,
			y: 0
		};
		/**
		* The permitted boundaries of travel, in pixels.
		*/
		this.constraints = false;
		/**
		* The per-axis resolved elastic values.
		*/
		this.elastic = createBox();
		/**
		* Start dragging from a press on the element, unless its props say
		* not to.
		*/
		this.press = (event) => {
			const element = this.visualElement.current;
			const { drag, dragListener = true } = this.getProps();
			const target = event.target;
			/**
			* Only block drag if clicking on a text input child element
			* (input, textarea, select, contenteditable) where users might
			* want to select text or interact with the control.
			*
			* Buttons and links don't block drag since they don't have
			* click-and-move actions of their own.
			*/
			const isClickingTextInputChild = target !== element && isElementTextInput(target);
			if (drag && dragListener && !isClickingTextInputChild) this.start(event);
		};
		this.visualElement = visualElement;
		this.readProps = readProps;
	}
	start(originEvent, options = {}) {
		/**
		* Don't start dragging if this component is exiting
		*/
		if (this.visualElement.presenceContext?.isPresent === false) return;
		const onSessionStart = (event) => {
			if (options.snapToCursor) this.snapToCursor(event);
			this.stopAnimation();
		};
		const onStart = (event, info) => {
			const { drag, dragConstraints, dragPropagation, onDragStart } = this.getProps();
			if (drag && !dragPropagation) {
				this.openDragLock?.();
				this.openDragLock = setDragLock(drag);
				if (!this.openDragLock) return;
			}
			this.latestPointerEvent = event;
			this.latestPanInfo = info;
			this.isDragging = true;
			this.currentDirection = null;
			const { projection } = this.visualElement;
			/**
			* A measure-only node (domDrag) isn't measured again when a
			* render moves the element, so measure it now. This also
			* measures ref constraints again, via its "measure" listener.
			*/
			if (projection?.isMeasureOnly) {
				measureScroll(projection);
				projection.updateLayout();
			}
			this.resolveConstraints();
			if (projection) {
				projection.isAnimationBlocked = true;
				projection.target = void 0;
			}
			/**
			* Record gesture origin and pointer offset
			*/
			eachAxis((axis) => {
				let current = this.getAxisMotionValue(axis).get() || 0;
				/**
				* If the MotionValue is a CSS variable, like "var(--y)",
				* resolve it so it can be converted to px below.
				*/
				if (isCSSVariableToken(current)) current = getVariableValue(current, this.visualElement.current) || 0;
				/**
				* If the MotionValue is a px or percentage value convert to px
				*/
				if (px.test(current)) current = parseFloat(current);
				else if (percent.test(current)) {
					const measuredAxis = projection?.layout?.layoutBox[axis];
					if (measuredAxis) current = calcLength(measuredAxis) * (parseFloat(current) / 100);
				}
				this.originPoint[axis] = current;
			});
			this.point = typeof dragConstraints === "function" && dragConstraints(this);
			if (onDragStart) frame.update(() => onDragStart(event, info), false, true);
			addValueToWillChange(this.visualElement, "transform");
			this.visualElement.animationState?.setActive("whileDrag", true);
		};
		const onMove = (event, info) => {
			this.latestPointerEvent = event;
			this.latestPanInfo = info;
			const { dragPropagation, dragDirectionLock, onDirectionLock, onDrag } = this.getProps();
			if (!dragPropagation && !this.openDragLock) return;
			const { offset } = info;
			if (dragDirectionLock && this.currentDirection === null) {
				this.currentDirection = getCurrentDirection(offset);
				/**
				* Wait for more movement until a direction is set. Once
				* it is, apply this move too: it can be the last before
				* release when the browser coalesces a fast gesture.
				*/
				if (this.currentDirection === null) return;
				onDirectionLock && onDirectionLock(this.currentDirection);
			}
			this.updateAxis("x", offset);
			this.updateAxis("y", offset);
			this.point && this.point.move();
			/**
			* Ideally we would leave the renderer to fire naturally at the end of
			* this frame but if the element is about to change layout as the result
			* of a re-render we want to ensure the browser can read the latest
			* bounding box to ensure the pointer and element don't fall out of sync.
			*/
			this.visualElement.render();
			/**
			* This must fire after the render call as it might trigger a state
			* change which itself might trigger a layout update.
			*/
			if (onDrag) frame.update(() => onDrag(event, info), false, true);
		};
		const onSessionEnd = (event, info) => {
			this.stop(event, info);
			this.latestPointerEvent = this.latestPanInfo = null;
		};
		const resumeAnimation = () => {
			const { dragSnapToOrigin: snap } = this.getProps();
			if (snap || this.constraints || this.point) this.startAnimation({
				x: 0,
				y: 0
			});
		};
		const { dragSnapToOrigin } = this.getProps();
		/**
		* A press by another pointer ends the current drag, as its
		* session ignores this pointer's moves and release.
		*/
		this.panSession && this.stop();
		this.panSession = new PanSession(originEvent, {
			onSessionStart,
			onStart,
			onMove,
			onSessionEnd,
			resumeAnimation
		}, {
			...options,
			transformPagePoint: this.visualElement.getTransformPagePoint(),
			dragSnapToOrigin,
			contextWindow: this.visualElement.current?.ownerDocument.defaultView,
			element: this.visualElement.current
		});
	}
	/**
	* @param dragAxes - The axes to animate on release, if not the `drag`
	* prop's, e.g. when drag was disabled mid-gesture.
	*/
	stop(event, panInfo, dragAxes) {
		const finalEvent = event || this.latestPointerEvent;
		const finalPanInfo = panInfo || this.latestPanInfo;
		const isDragging = this.isDragging;
		this.cancel();
		if (!isDragging || !finalPanInfo || !finalEvent) return;
		const { velocity } = finalPanInfo;
		this.startAnimation(velocity, dragAxes);
		const { onDragEnd } = this.getProps();
		if (onDragEnd) frame.postRender(() => onDragEnd(finalEvent, finalPanInfo));
	}
	cancel() {
		this.isDragging = false;
		const { projection, animationState } = this.visualElement;
		if (projection) projection.isAnimationBlocked = false;
		this.endPanSession();
		if (!this.getProps().dragPropagation && this.openDragLock) {
			this.openDragLock();
			this.openDragLock = null;
		}
		animationState?.setActive("whileDrag", false);
	}
	/**
	* Clean up the pan session without modifying other drag state.
	* This is used during unmount to ensure event listeners are removed
	* without affecting projection animations or drag locks.
	*/
	endPanSession() {
		this.panSession?.end();
		this.panSession = void 0;
	}
	updateAxis(axis, offset) {
		/**
		* Read drag per axis: a callback fired while updating the x axis
		* can synchronously re-render with new props.
		*/
		const { drag } = this.readProps();
		if (!offset || !shouldDrag(axis, drag, this.currentDirection)) return;
		const axisValue = this.getAxisMotionValue(axis);
		let next = this.originPoint[axis] + offset[axis];
		const constraints = this.constraints && this.constraints[axis];
		if (constraints) next = applyConstraints(next, constraints, this.elastic[axis]);
		this.point ? this.point[axis] = next : axisValue.set(next);
	}
	resolveConstraints() {
		const { dragConstraints, dragElastic } = this.getProps();
		if (isElementConstraints(dragConstraints)) {
			/**
			* Ref constraints are measured with the layout. Scrolling a
			* `layoutScroll` ancestor since can move the element relative
			* to them without a layout measurement, so measure them again
			* (#2024). Otherwise keep them: they and the layout can both
			* have moved on the page since, e.g. when content above grows.
			*/
			if (!this.constraints || this.scroll !== measureScroll(this.visualElement.projection)) this.constraints = this.resolveRefConstraints();
		} else if (dragConstraints && typeof dragConstraints === "object") {
			/**
			* Relative constraints are already in the space of the x/y
			* motion values.
			*/
			const { top, left, bottom, right } = dragConstraints;
			this.constraints = {
				x: calcRelativeAxisConstraints(left, right),
				y: calcRelativeAxisConstraints(top, bottom)
			};
		} else this.constraints = false;
		this.elastic = resolveDragElastic(dragElastic);
	}
	resolveRefConstraints() {
		const { dragConstraints: constraints, onMeasureDragConstraints } = this.getProps();
		if (!isElementConstraints(constraints)) return false;
		const constraintsElement = resolveConstraintsElement(constraints);
		const { projection } = this.visualElement;
		if (!projection || !projection.layout) return false;
		/**
		* Refresh the scroll offsets of the root and `layoutScroll`
		* ancestors so the constraint's viewport box translates to the
		* layout's coordinates. The scroll captured when the layout was
		* measured can be stale if they've scrolled since — e.g. via the
		* browser restoring scroll on refresh, or an ancestor layout effect
		* running after this element's mount (#2829).
		*/
		this.scroll = measureScroll(projection);
		const constraintsBox = measurePageBox(constraintsElement, projection.root, this.visualElement.getTransformPagePoint());
		/**
		* layoutBox removes the scroll of `layoutScroll` ancestors, so
		* remove it from the constraints box too.
		*/
		let measuredConstraints = calcViewportConstraints(projection.layout.layoutBox, projection.removeElementScroll(constraintsBox));
		/**
		* If there's an onMeasureDragConstraints listener we call it and
		* if different constraints are returned, set constraints to that
		*/
		if (onMeasureDragConstraints) {
			const userConstraints = onMeasureDragConstraints(convertBoxToBoundingBox(measuredConstraints));
			if (userConstraints) measuredConstraints = convertBoundingBoxToBox(userConstraints);
		}
		return measuredConstraints;
	}
	startAnimation(velocity, dragAxes) {
		const { drag, dragMomentum, dragElastic, dragTransition, dragSnapToOrigin, onDragTransitionEnd } = this.getProps();
		/**
		* Overdamp the boundary spring if `dragElastic` is disabled. There's still a frame
		* of spring animations so we should look into adding a disable spring option to `inertia`.
		* We could do something here where we affect the `bounceStiffness` and `bounceDamping`
		* using the value of `dragElastic`.
		*/
		const options = {
			bounceStiffness: dragElastic ? 200 : 1e6,
			bounceDamping: dragElastic ? 40 : 1e7,
			timeConstant: 750,
			restDelta: 1,
			restSpeed: 10,
			...dragTransition
		};
		const axisVelocity = (axis) => dragMomentum && !(this.point && dragSnapToOrigin) && shouldDrag(axis, dragAxes || drag, this.currentDirection) ? velocity[axis] : 0;
		if (this.point && !dragSnapToOrigin) return this.point.release({
			x: axisVelocity("x"),
			y: axisVelocity("y")
		}, options).then(onDragTransitionEnd);
		const constraints = this.constraints || {};
		const momentumAnimations = eachAxis((axis) => {
			if (!shouldDrag(axis, dragAxes || drag, this.currentDirection)) return;
			let transition = constraints[axis] || {};
			if (dragSnapToOrigin === true || dragSnapToOrigin === axis) transition = {
				min: 0,
				max: 0
			};
			const inertia = {
				type: "inertia",
				velocity: axisVelocity(axis),
				...options,
				...transition
			};
			const value = this.getAxisMotionValue(axis);
			addValueToWillChange(this.visualElement, axis);
			return this.releaseAxis(axis, value, inertia, this.visualElement);
		});
		return Promise.all(momentumAnimations).then(onDragTransitionEnd);
	}
	stopAnimation() {
		eachAxis((axis) => this.getAxisMotionValue(axis).stop());
	}
	/**
	* Drag works differently depending on which props are provided.
	*
	* - If _dragX and _dragY are provided, we output the gesture delta directly to those motion values.
	* - Otherwise, we apply the delta to the x/y motion values.
	*/
	getAxisMotionValue(axis) {
		const dragKey = `_drag${axis.toUpperCase()}`;
		const externalMotionValue = this.readProps()[dragKey];
		return externalMotionValue ? externalMotionValue : this.visualElement.getValue(axis, this.visualElement.latestValues[axis] ?? 0);
	}
	/**
	* Measure the live box - projection.layout may or may not include the
	* drag transform, depending on when it was measured.
	*/
	snapToCursor({ clientX, clientY }) {
		const { drag } = this.getProps();
		const point = {
			x: clientX,
			y: clientY
		};
		const cursor = this.visualElement.getTransformPagePoint()?.(point) || point;
		const box = this.visualElement.measureViewportBox();
		eachAxis((axis) => {
			if (!shouldDrag(axis, drag, this.currentDirection)) return;
			const axisValue = this.getAxisMotionValue(axis);
			const { min, max } = box[axis];
			axisValue.set((axisValue.get() || 0) + cursor[axis] - mixNumber(min, max, .5));
		});
	}
	/**
	* When the viewport resizes we want to check if the measured constraints
	* have changed and, if so, reposition the element within those new constraints
	* relative to where it was before the resize.
	*/
	scalePositionWithinConstraints() {
		if (!this.visualElement.current) return;
		const { drag, dragConstraints } = this.getProps();
		const { projection } = this.visualElement;
		if (!isElementConstraints(dragConstraints) || !projection || !this.constraints) return;
		/**
		* Stop current animations as there can be visual glitching if we try to do
		* this mid-animation
		*/
		this.stopAnimation();
		/**
		* Record the relative position of the dragged element relative to the
		* constraints box and save as a progress value.
		*/
		const constraints = this.constraints;
		const boxProgress = {
			x: 0,
			y: 0
		};
		eachAxis((axis) => {
			const latest = this.getAxisMotionValue(axis).get();
			boxProgress[axis] = calcOrigin({
				min: latest,
				max: latest
			}, constraints[axis]);
		});
		/**
		* Update the layout of this element and resolve the latest drag constraints
		*/
		const { transformTemplate } = this.visualElement.getProps();
		this.visualElement.current.style.transform = transformTemplate ? transformTemplate({}, "") : "none";
		projection.root?.updateScroll();
		projection.updateLayout();
		/**
		* Reset constraints so resolveConstraints() will recalculate them
		* with the freshly measured layout rather than returning the cached value.
		*/
		this.constraints = false;
		this.resolveConstraints();
		/**
		* For each axis, calculate the current progress of the layout axis
		* within the new constraints.
		*/
		eachAxis((axis) => {
			const axisValue = this.getAxisMotionValue(axis);
			/**
			* An element resting at its origin has no offset to preserve,
			* and re-projecting 0 into the new constraints would move it.
			*/
			if (!shouldDrag(axis, drag, null) || !axisValue.get()) return;
			/**
			* Calculate a new transform based on the previous box progress
			*/
			const { min, max } = this.constraints[axis];
			axisValue.set(mixNumber(min, max, boxProgress[axis]));
		});
		/**
		* Flush the updated transform to the DOM synchronously to prevent
		* a visual flash at the element's CSS layout position (0,0) when
		* the transform was stripped for measurement.
		*/
		this.visualElement.render();
	}
	addListeners() {
		if (!this.visualElement.current) return;
		elementDragControls.set(this.visualElement, this);
		const element = this.visualElement.current;
		/**
		* Attach a pointerdown event listener on this DOM element to initiate drag tracking.
		*/
		const stopPointerListener = addPointerEvent(element, "pointerdown", this.press);
		/**
		* If using ref-based constraints, observe both the draggable element
		* and the constraint container for size changes via ResizeObserver.
		* Setup is deferred because dragConstraints.current is null when
		* addListeners first runs (React hasn't committed the ref yet).
		*/
		let stopResizeObservers;
		const measureDragConstraints = () => {
			const { dragConstraints } = this.getProps();
			const constraintsElement = isElementConstraints(dragConstraints) && resolveConstraintsElement(dragConstraints);
			if (constraintsElement) {
				this.constraints = this.resolveRefConstraints();
				if (!stopResizeObservers) stopResizeObservers = startResizeObservers(element, constraintsElement, () => this.scalePositionWithinConstraints());
			}
		};
		const { projection } = this.visualElement;
		const stopMeasureLayoutListener = projection.addEventListener("measure", measureDragConstraints);
		if (!projection.layout) {
			projection.root?.updateScroll();
			projection.updateLayout();
		}
		frame.read(measureDragConstraints);
		/**
		* Attach a window resize listener to scale the draggable target within its defined
		* constraints as the window resizes.
		*/
		const stopResizeListener = addDomEvent(window, "resize", () => this.scalePositionWithinConstraints());
		/**
		* If the element's layout changes, calculate the delta and apply that to
		* the drag gesture's origin point.
		*/
		const stopLayoutUpdateListener = projection.addEventListener("didUpdate", (({ delta, hasLayoutChanged }) => {
			if (this.isDragging && hasLayoutChanged) {
				eachAxis((axis) => {
					/**
					* Only compensate axes this gesture drags. A
					* non-drag axis follows its layout instead, as
					* nothing would ever move it back (e.g. snapping
					* to origin only animates drag axes).
					*/
					if (!shouldDrag(axis, this.getProps().drag, this.currentDirection)) return;
					const motionValue = this.getAxisMotionValue(axis);
					this.originPoint[axis] += delta[axis].translate;
					motionValue.set(motionValue.get() + delta[axis].translate);
				});
				this.visualElement.render();
			}
		}));
		return () => {
			stopResizeListener();
			stopPointerListener();
			stopMeasureLayoutListener();
			stopLayoutUpdateListener();
			stopResizeObservers?.();
		};
	}
	getProps() {
		const props = this.readProps();
		const { dragElastic = defaultElastic, dragMomentum = true } = props;
		return {
			...props,
			dragElastic,
			dragMomentum
		};
	}
};
/**
* `dragConstraints` can be an element, or a ref (`{ current }`) to one.
*/
function isElementConstraints(constraints) {
	return !!constraints && typeof constraints === "object" && ("current" in constraints || "nodeType" in constraints);
}
var resolveConstraintsElement = (constraints) => "current" in constraints ? constraints.current : constraints;
function startResizeObservers(element, constraintsElement, onResize) {
	if (typeof ResizeObserver === "undefined") return noop;
	/**
	* An observer reports each element once when it starts to observe it.
	* Those reports aren't resizes.
	*/
	const initial = /* @__PURE__ */ new Set([element, constraintsElement]);
	const observer = new ResizeObserver((entries) => entries.forEach(({ target }) => initial.delete(target) || onResize()));
	initial.forEach((target) => observer.observe(target));
	return addToScope(() => observer.disconnect());
}
function shouldDrag(direction, drag, currentDirection) {
	return (drag === true || drag === direction) && (currentDirection === null || currentDirection === direction);
}
/**
* Based on an x/y offset determine the current drag direction. If both axis' offsets are lower
* than the provided threshold, return `null`.
*
* @param offset - The x/y offset from origin.
* @param lockThreshold - (Optional) - the minimum absolute offset before we can determine a drag direction.
*/
var getCurrentDirection = (offset, lockThreshold = 10) => Math.abs(offset.y) > lockThreshold ? "y" : Math.abs(offset.x) > lockThreshold ? "x" : null;
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/gestures/drag/component.mjs
/**
* A component shares its release animation with other property animations.
* Keep that dependency here so drag() can use a numeric driver on its own.
*/
var releaseAxis = (axis, value, transition, element) => value.start(animateMotionValue(axis, value, 0, transition, element, false));
var VisualElementDragControls = class extends BaseDragControls {
	constructor(visualElement, readProps) {
		super(visualElement, releaseAxis, readProps);
	}
};
// D:/反重力/antigravity/scratch/patter/node_modules/framer-motion/dist/es/gestures/drag/index.mjs
var DragGesture = class extends Feature {
	constructor(node) {
		super(node);
		this.removeGroupControls = noop;
		this.removeListeners = noop;
		this.controls = new VisualElementDragControls(node);
	}
	mount() {
		const { dragControls } = this.node.getProps();
		if (dragControls) this.removeGroupControls = dragControls.subscribe(this.controls);
		this.removeListeners = this.controls.addListeners() || noop;
		/**
		* A press on the element that's still held from before this
		* feature's code arrived.
		*/
		const { current } = this.node;
		if (earlyPress && current?.contains(earlyPress.target)) this.controls.press(earlyPress);
	}
	update() {
		const { dragControls, drag } = this.node.getProps();
		const { dragControls: prevDragControls, drag: prevDrag } = this.node.prevProps || {};
		if (dragControls !== prevDragControls) {
			this.removeGroupControls();
			if (dragControls) this.removeGroupControls = dragControls.subscribe(this.controls);
		}
		/**
		* If drag is disabled mid-gesture, for instance from onDrag, end the
		* gesture as if released. This must happen before this render's
		* layout change is processed, otherwise the element is still
		* animation-blocked, so it jumps to its new layout and keeps that
		* jump as a drag offset, which release wouldn't animate away as
		* drag is now disabled.
		*/
		if (prevDrag && !drag) this.controls.stop(void 0, void 0, prevDrag);
	}
	unmount() {
		this.removeGroupControls();
		this.removeListeners();
		/**
		* In React 19, during list reorder reconciliation, components may
		* briefly unmount and remount while the drag is still active. If we're
		* actively dragging, we should NOT end the pan session - it will
		* continue tracking pointer events via its window-level listeners.
		*
		* The pan session will be properly cleaned up when:
		* 1. The drag ends naturally (pointerup/pointercancel)
		* 2. The component is truly removed from the DOM
		*/
		if (!this.controls.isDragging) this.controls.endPanSession();
	}
};
// D:/反重力/antigravity/scratch/patter/node_modules/framer-motion/dist/es/gestures/pan/index.mjs
var asyncHandler = (handler) => (event, info) => {
	if (handler) frame.update(() => handler(event, info), false, true);
};
var PanGesture = class extends Feature {
	onPointerDown(pointerDownEvent) {
		this.session = new PanSession(pointerDownEvent, this.createPanHandlers(), {
			transformPagePoint: this.node.getTransformPagePoint(),
			contextWindow: this.node.current?.ownerDocument.defaultView
		});
	}
	createPanHandlers() {
		const { onPanSessionStart, onPanStart, onPan, onPanEnd } = this.node.getProps();
		return {
			onSessionStart: asyncHandler(onPanSessionStart),
			onStart: asyncHandler(onPanStart),
			onMove: asyncHandler(onPan),
			onEnd: (event, info) => {
				delete this.session;
				if (onPanEnd) frame.postRender(() => onPanEnd(event, info));
			}
		};
	}
	mount() {
		this.removePointerDownListener = addPointerEvent(this.node.current, "pointerdown", (event) => this.onPointerDown(event));
	}
	update() {
		this.session?.updateHandlers(this.createPanHandlers());
	}
	unmount() {
		this.removePointerDownListener();
		this.session?.end();
	}
};
// D:/反重力/antigravity/scratch/patter/node_modules/framer-motion/dist/es/motion/features/drag-measure.mjs
/**
* Pan and drag, without the layout projection system.
*/
var dragMeasure = /* @__PURE__ */ Object.assign({}, {
	pan: { Feature: PanGesture },
	drag: { Feature: DragGesture }
}, { drag: {
	Feature: DragGesture,
	ProjectionNode: { create(visualElement, props) {
		if (!visualElement.projection && (props.drag || props.dragControls)) createDragMeasureNode(visualElement, visualElement.current || void 0);
	} }
} });
export { dragMeasure };
