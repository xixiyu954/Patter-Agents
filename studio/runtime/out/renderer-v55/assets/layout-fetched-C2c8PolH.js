import { n as __toESM } from "./rolldown-runtime-C78Zp_UF.js";
import { $ as clamp, A as notifyLayoutAnimationStart, B as getSpringOptions, C as getValueTransition, D as compositorLayers, E as transformProps, F as px, G as circOut, H as calcGeneratorDuration, J as SubscriptionManager, L as cancelFrame, M as analyseComplexValue, N as buildTransformer, O as isRepainting, P as percent, Q as isObject, R as frame, S as startValueAnimation, U as time, V as spring, W as frameData, Y as progress, Z as noop, _ as addToScope, c as addDomEvent, d as microtask, et as addUniqueItem, g as createDelta, h as createBox, j as mixNumber, k as transformGroups, l as resolveMotionValue, nt as require_jsx_runtime, q as secondsToMilliseconds, rt as require_react, s as rootProjectionNode, tt as removeItem, u as scaleCorrectors, v as bindToScope, w as motionValue, y as getOptimisedAppearId, z as frameSteps } from "./index-CugCbnOX.js";
import { _ as hasDistortingTransform, a as calcBoxDelta, c as calcRelativePosition, d as applyTreeDeltas, f as scalePoint, g as has2DTranslate, h as angleTransforms, i as roundBox, l as isNear, m as translateAxis, o as calcLength, p as transformBox, r as eachAxis, s as calcRelativeBox, t as measureDocumentScroll, u as applyBoxDelta, v as hasScale, y as hasTransform } from "./measure-DgMROozu.js";
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/utils/is-svg-element.mjs
/**
* Checks if an element is an SVG element in a way
* that works across iframes
*/
function isSVGElement(element) {
	return isObject(element) && "ownerSVGElement" in element;
}
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/frameloop/flush-frame.mjs
/**
* Run what's scheduled on the update, preRender and render steps now, so
* the DOM is up to date without waiting for the next animation frame.
*/
function flushFrame() {
	const now = time.now();
	frameData.delta = clamp(0, 1e3 / 60, now - frameData.timestamp);
	frameData.timestamp = now;
	frameData.isProcessing = true;
	frameSteps.update.process(frameData);
	frameSteps.preRender.process(frameData);
	frameSteps.render.process(frameData);
	frameData.isProcessing = false;
}
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/stats/buffer.mjs
var statsBuffer = {
	value: null,
	addProjectionMetrics: null,
	countProjection: void 0
};
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/utils/delay.mjs
/**
* Timeout defined in ms
*/
function delay(callback, timeout) {
	const start = time.now();
	callback = bindToScope(callback);
	const checkElapsed = ({ timestamp }) => {
		const elapsed = timestamp - start;
		if (elapsed >= timeout) {
			cancelFrame(checkElapsed);
			callback(elapsed - timeout);
		}
	};
	frame.setup(checkElapsed, true);
	return addToScope(() => cancelFrame(checkElapsed));
}
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/utils/is-ref-object.mjs
function isRefObject(ref) {
	return ref && typeof ref === "object" && Object.prototype.hasOwnProperty.call(ref, "current");
}
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/utils/is-svg-svg-element.mjs
/**
* Checks if an element is specifically an SVGSVGElement (the root SVG element)
* in a way that works across iframes
*/
function isSVGSVGElement(element) {
	return isSVGElement(element) && element.tagName === "svg";
}
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/utils/border-radius.mjs
/**
* The four corner-radius longhands. Shared so the projection mixer, scale
* corrector, WAAPI px-value set and view-transition crop pass don't each carry
* their own copy. Order is irrelevant - every consumer mixes/corrects/animates
* each corner independently.
*/
var cornerRadiusProps = [
	"borderTopLeftRadius",
	"borderTopRightRadius",
	"borderBottomRightRadius",
	"borderBottomLeftRadius"
];
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/value/utils/as-number.mjs
var asNumber = (v) => typeof v === "number" ? v : parseFloat(v);
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/projection/animation/mix-values.mjs
var isPx = (value) => typeof value === "number" || px.test(value);
function mixValues(target, follow, lead, progress, shouldCrossfadeOpacity, isOnlyMember) {
	if (shouldCrossfadeOpacity) {
		target.opacity = mixNumber(0, lead.opacity ?? 1, easeCrossfadeIn(progress));
		target.opacityExit = mixNumber(follow.opacity ?? 1, 0, easeCrossfadeOut(progress));
	} else if (isOnlyMember) target.opacity = mixNumber(follow.opacity ?? 1, lead.opacity ?? 1, progress);
	/**
	* Mix border radius
	*/
	for (let i = 0; i < cornerRadiusProps.length; i++) {
		const borderLabel = cornerRadiusProps[i];
		let followRadius = getRadius(follow, borderLabel);
		let leadRadius = getRadius(lead, borderLabel);
		if (followRadius === void 0 && leadRadius === void 0) continue;
		followRadius || (followRadius = 0);
		leadRadius || (leadRadius = 0);
		if (followRadius === 0 || leadRadius === 0 || isPx(followRadius) === isPx(leadRadius)) {
			target[borderLabel] = Math.max(mixNumber(asNumber(followRadius), asNumber(leadRadius), progress), 0);
			if (percent.test(leadRadius) || percent.test(followRadius)) target[borderLabel] += "%";
		} else target[borderLabel] = leadRadius;
	}
	/**
	* Mix rotation and skew. These can't be projected, so mix them every
	* frame rather than leaving them frozen at the animation-start snapshot.
	*/
	for (let i = 0; i < angleTransforms.length; i++) {
		const key = angleTransforms[i];
		if (follow[key] || lead[key]) target[key] = mixNumber(follow[key] || 0, lead[key] || 0, progress);
	}
}
function getRadius(values, radiusName) {
	return values[radiusName] !== void 0 ? values[radiusName] : values.borderRadius;
}
var easeCrossfadeIn = /*@__PURE__*/ compress(0, .5, circOut);
var easeCrossfadeOut = /*@__PURE__*/ compress(.5, .95, noop);
function compress(min, max, easing) {
	return (p) => {
		if (p < min) return 0;
		if (p > max) return 1;
		return easing(progress(min, max, p));
	};
}
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/projection/animation/layout-velocity.mjs
/**
* A curved path ties x and y to one progress value, so it takes the part of
* the velocity along the straight line from start to end.
*/
var pointToProgressVelocity = (tx, ty, { x, y }) => {
	const lengthSquared = tx * tx + ty * ty;
	return lengthSquared < 1 ? 0 : -1e3 * (x * tx + y * ty) / lengthSquared;
};
/**
* With `mass: "auto"`, mass comes from the element's size: a 300px square
* has mass 1, bigger elements are heavier and slower (mass 0.25 to 2), and
* damping scales with mass so the spring keeps its bounce. The result is a
* physics spring.
*/
var resolveAutoMass = (t, size = 300) => {
	const mass = clamp(.25, 2, size / 300);
	const { stiffness, damping } = getSpringOptions({
		...t,
		duration: t.duration && secondsToMilliseconds(t.duration)
	});
	return {
		...t,
		stiffness,
		damping: damping * Math.sqrt(mass),
		mass
	};
};
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/projection/geometry/copy.mjs
/**
* Reset an axis to the provided origin box.
*
* This is a mutative operation.
*/
function copyAxisInto(axis, originAxis) {
	axis.min = originAxis.min;
	axis.max = originAxis.max;
}
/**
* Reset a box to the provided origin box.
*
* This is a mutative operation.
*/
function copyBoxInto(box, originBox) {
	copyAxisInto(box.x, originBox.x);
	copyAxisInto(box.y, originBox.y);
}
/**
* Reset a delta to the provided origin box.
*
* This is a mutative operation.
*/
function copyAxisDeltaInto(delta, originDelta) {
	delta.translate = originDelta.translate;
	delta.scale = originDelta.scale;
	delta.originPoint = originDelta.originPoint;
	delta.origin = originDelta.origin;
}
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/projection/geometry/delta-remove.mjs
/**
* Remove a delta from a point. This is essentially the steps of applyPointDelta in reverse
*/
function removePointDelta(point, translate, scale, originPoint, boxScale) {
	point -= translate;
	point = scalePoint(point, 1 / scale, originPoint);
	if (boxScale !== void 0) point = scalePoint(point, 1 / boxScale, originPoint);
	return point;
}
/**
* Remove a delta from an axis. This is essentially the steps of applyAxisDelta in reverse
*/
function removeAxisDelta(axis, translate = 0, scale = 1, origin = .5, boxScale, originAxis = axis, sourceAxis = axis) {
	if (percent.test(translate)) {
		translate = parseFloat(translate);
		translate = mixNumber(sourceAxis.min, sourceAxis.max, translate / 100) - sourceAxis.min;
	}
	if (typeof translate !== "number") return;
	let originPoint = mixNumber(originAxis.min, originAxis.max, origin);
	if (axis === originAxis) originPoint -= translate;
	axis.min = removePointDelta(axis.min, translate, scale, originPoint, boxScale);
	axis.max = removePointDelta(axis.max, translate, scale, originPoint, boxScale);
}
/**
* Remove a transforms from an axis. This is essentially the steps of applyAxisTransforms in reverse
* and acts as a bridge between motion values and removeAxisDelta
*/
function removeAxisTransforms(axis, transforms, [key, scaleKey, originKey], origin, sourceAxis) {
	removeAxisDelta(axis, transforms[key], transforms[scaleKey], transforms[originKey], transforms.scale, origin, sourceAxis);
}
/**
* The names of the motion values we want to apply as translation, scale and origin.
*/
var xKeys = [
	"x",
	"scaleX",
	"originX"
];
var yKeys = [
	"y",
	"scaleY",
	"originY"
];
/**
* Remove a transforms from an box. This is essentially the steps of applyAxisBox in reverse
* and acts as a bridge between motion values and removeAxisDelta
*/
function removeBoxTransforms(box, transforms, originBox, sourceBox) {
	removeAxisTransforms(box.x, transforms, xKeys, originBox?.x, sourceBox?.x);
	removeAxisTransforms(box.y, transforms, yKeys, originBox?.y, sourceBox?.y);
}
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/projection/geometry/utils.mjs
function isAxisDeltaZero(delta) {
	return delta.translate === 0 && delta.scale === 1;
}
function isDeltaZero(delta) {
	return isAxisDeltaZero(delta.x) && isAxisDeltaZero(delta.y);
}
function axisEquals(a, b) {
	return a.min === b.min && a.max === b.max;
}
function boxEquals(a, b) {
	return axisEquals(a.x, b.x) && axisEquals(a.y, b.y);
}
function axisEqualsRounded(a, b) {
	return Math.round(a.min) === Math.round(b.min) && Math.round(a.max) === Math.round(b.max);
}
function boxEqualsRounded(a, b) {
	return axisEqualsRounded(a.x, b.x) && axisEqualsRounded(a.y, b.y);
}
function aspectRatio(box) {
	return calcLength(box.x) / calcLength(box.y);
}
function axisDeltaEquals(a, b) {
	return a.translate === b.translate && a.scale === b.scale && a.originPoint === b.originPoint;
}
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/projection/shared/stack.mjs
var NodeStack = class {
	constructor() {
		this.members = [];
	}
	add(node) {
		addUniqueItem(this.members, node);
		for (let i = this.members.length - 1; i >= 0; i--) {
			const member = this.members[i];
			if (member === node || member === this.lead || member === this.prevLead) continue;
			const inst = member.instance;
			if ((!inst || inst.isConnected === false) && !member.snapshot) {
				removeItem(this.members, member);
				member.unmount();
			}
		}
		node.scheduleRender();
	}
	remove(node) {
		removeItem(this.members, node);
		if (node === this.prevLead) this.prevLead = void 0;
		if (node === this.lead) {
			const prevLead = this.members[this.members.length - 1];
			if (prevLead) this.promote(prevLead);
		}
	}
	relegate(node) {
		for (let i = this.members.indexOf(node) - 1; i >= 0; i--) {
			const member = this.members[i];
			if (member.isPresent !== false && member.instance?.isConnected !== false) {
				this.promote(member);
				return true;
			}
		}
		return false;
	}
	promote(node, preserveFollowOpacity) {
		const prevLead = this.lead;
		if (node === prevLead) return;
		this.prevLead = prevLead;
		this.lead = node;
		node.show();
		if (prevLead) {
			prevLead.updateSnapshot();
			node.scheduleRender();
			const { layoutDependency: prevDep } = prevLead.options;
			const { layoutDependency: nextDep } = node.options;
			if (prevDep === void 0 || prevDep !== nextDep) {
				node.resumeFrom = prevLead;
				if (preserveFollowOpacity) prevLead.preserveOpacity = true;
				if (prevLead.snapshot) {
					node.snapshot = prevLead.snapshot;
					node.snapshot.latestValues = prevLead.animationValues || prevLead.latestValues;
				}
				if (node.root?.isUpdating) node.isLayoutDirty = true;
			}
			if (node.options.crossfade === false) prevLead.hide();
		}
	}
	exitAnimationComplete() {
		this.members.forEach((member) => {
			member.options.onExitComplete?.();
			member.resumingFrom?.options.onExitComplete?.();
		});
	}
	scheduleRender() {
		this.members.forEach((member) => member.instance && member.scheduleRender(false));
	}
	removeLeadSnapshot() {
		if (this.lead?.snapshot) this.lead.snapshot = void 0;
	}
};
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/projection/styles/scale-border-radius.mjs
function pixelsToPercent(pixels, axis) {
	if (axis.max === axis.min) return 0;
	return pixels / (axis.max - axis.min) * 100;
}
/**
* We always correct borderRadius as a percentage rather than pixels to reduce paints.
* For example, if you are projecting a box that is 100px wide with a 10px borderRadius
* into a box that is 200px wide with a 20px borderRadius, that is actually a 10%
* borderRadius in both states. If we animate between the two in pixels that will trigger
* a paint each time. If we animate between the two in percentage we'll avoid a paint.
*/
var correctBorderRadius = { correct: (latest, node) => {
	if (!node.target) return latest;
	/**
	* If latest is a string, if it's a percentage we can return immediately as it's
	* going to be stretched appropriately. Otherwise, if it's a pixel, convert it to a number.
	*/
	if (typeof latest === "string") {
		if (px.test(latest)) latest = parseFloat(latest);
		else return latest;
	}
	return `${pixelsToPercent(latest, node.target.x)}% ${pixelsToPercent(latest, node.target.y)}%`;
} };
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/projection/styles/scale-box-shadow.mjs
/**
* The last shadow parsed. A shadow is usually static while its element's
* layout animates, so it's parsed once rather than every frame.
*/
var lastShadow;
var lastValues;
var lastTemplate;
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/projection/styles/default-scale-correctors.mjs
var defaultScaleCorrectors = {
	borderRadius: /* @__PURE__ */ Object.assign({}, correctBorderRadius, { applyTo: /* @__PURE__ */ cornerRadiusProps.slice() }),
	borderTopLeftRadius: correctBorderRadius,
	borderTopRightRadius: correctBorderRadius,
	borderBottomLeftRadius: correctBorderRadius,
	borderBottomRightRadius: correctBorderRadius,
	boxShadow: { correct: (latest, { treeScale, projectionDelta }) => {
		if (latest !== lastShadow) {
			const info = analyseComplexValue(latest);
			lastShadow = latest;
			lastValues = info.values;
			lastTemplate = buildTransformer(info);
		}
		if (lastValues.length > 5) return latest;
		const shadow = lastValues.slice();
		const template = lastTemplate;
		const offset = typeof shadow[0] !== "number" ? 1 : 0;
		const xScale = projectionDelta.x.scale * treeScale.x;
		const yScale = projectionDelta.y.scale * treeScale.y;
		shadow[0 + offset] /= xScale;
		shadow[1 + offset] /= yScale;
		/**
		* Ideally we'd correct x and y scales individually, but because blur and
		* spread apply to both we have to take a scale average and apply that instead.
		* We could potentially improve the outcome of this by incorporating the ratio between
		* the two scales.
		*/
		const averageScale = mixNumber(xScale, yScale, .5);
		if (typeof shadow[2 + offset] === "number") shadow[2 + offset] /= averageScale;
		if (typeof shadow[3 + offset] === "number") shadow[3 + offset] /= averageScale;
		return template(shadow);
	} }
};
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/projection/styles/transform.mjs
function buildProjectionTransform(delta, treeScale, latestTransform) {
	let transform = "";
	/**
	* The translations we use to calculate are always relative to the viewport coordinate space.
	* But when we apply scales, we also scale the coordinate space of an element and its children.
	* For instance if we have a treeScale (the culmination of all parent scales) of 0.5 and we need
	* to move an element 100 pixels, we actually need to move it 200 in within that scaled space.
	*/
	const xTranslate = delta.x.translate / treeScale.x;
	const yTranslate = delta.y.translate / treeScale.y;
	const zTranslate = latestTransform?.z || 0;
	if (zTranslate) transform = `translate3d(${xTranslate}px, ${yTranslate}px, ${zTranslate}px) `;
	else if (xTranslate || yTranslate) transform = `translate(${xTranslate}px, ${yTranslate}px) `;
	let angles = "";
	if (latestTransform) {
		const { transformPerspective } = latestTransform;
		if (transformPerspective) transform = `perspective(${transformPerspective}px) ${transform}`;
		for (let i = 0; i < angleTransforms.length; i++) {
			const key = angleTransforms[i];
			const value = latestTransform[key];
			if (value) angles += `${key}(${value}deg) `;
			if (!i && latestTransform.pathRotation) angles += `rotate(${latestTransform.pathRotation}deg) `;
		}
	}
	if (angles) {
		/**
		* Apply scale correction for the tree transform.
		* This will apply scale to the screen-orientated axes.
		*/
		if (treeScale.x !== 1 || treeScale.y !== 1) transform += `scale(${1 / treeScale.x}, ${1 / treeScale.y}) `;
		transform += angles;
		/**
		* Apply scale to match the size of the element to the size we want it.
		* This will apply scale to the element-orientated axes.
		*/
		const elementScaleX = delta.x.scale * treeScale.x;
		const elementScaleY = delta.y.scale * treeScale.y;
		if (elementScaleX !== 1 || elementScaleY !== 1) transform += `scale(${elementScaleX}, ${elementScaleY})`;
	} else if (delta.x.scale !== 1 || delta.y.scale !== 1)
 /**
	* With no rotation or skew between them, the tree scale correction
	* (1 / treeScale) and the element scale (delta.scale * treeScale)
	* combine into a single scale. A shorter transform is quicker for
	* the browser to parse, which matters when it's set every frame.
	*/
	transform += `scale(${delta.x.scale}, ${delta.y.scale})`;
	else if (!transform && (treeScale.x !== 1 || treeScale.y !== 1))
 /**
	* Inside a scaled tree the transform must never be "none", even when
	* this element's own delta is the identity: scale correction for
	* borderRadius and boxShadow is skipped for "none", and the element
	* would gain and lose its stacking context as the delta snaps.
	*/
	transform = "scale(1, 1)";
	return transform || "none";
}
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/projection/utils/compare-by-depth.mjs
var compareByDepth = (a, b) => a.depth - b.depth;
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/projection/utils/flat-tree.mjs
var FlatTree = class {
	constructor() {
		this.children = /* @__PURE__ */ new Set();
	}
	add(child) {
		this.children.add(child);
		this.sorted = void 0;
	}
	remove(child) {
		this.children.delete(child) && (this.sorted = void 0);
	}
	forEach(callback) {
		const { children } = this;
		const sorted = this.sorted || (this.sorted = [...children].sort(compareByDepth));
		/**
		* A child removed by an earlier callback isn't visited. The
		* list is only replaced when children change, so only then is
		* each one looked up.
		*/
		for (let i = 0; i < sorted.length; i++) {
			const child = sorted[i];
			(sorted === this.sorted || children.has(child)) && callback(child);
		}
	}
};
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/projection/node/state.mjs
/**
* This should only ever be modified on the client otherwise it'll
* persist through server requests. If we need instanced states we
* could lazy-init via root.
*/
var globalProjectionState = {
	/**
	* Global flag as to whether the tree has animated since the last time
	* we resized the window
	*/
	hasAnimatedSinceResize: true,
	/**
	* We set this to true once, on the first update. Any nodes added to the tree beyond that
	* update will be given a `data-projection-id` attribute.
	*/
	hasEverUpdated: false
};
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/projection/node/create-projection-node.mjs
/**
* We use 1000 as the animation target as 0-1000 maps better to pixels than 0-1
* which has a noticeable difference in spring animations
*/
var animationTarget = 1e3;
/**
* The most compositor layers Motion makes at once. A node that starts to
* move in a layout animation gets a layer through will-change: transform
* while the layers there already are, the elements with a WAAPI animation
* (see compositorLayers) and the nodes that start with it fit this budget.
* A layer is painted once and then only moved, where a node without one
* repaints every frame. Each layer also costs the main thread and the GPU a
* little, so past this the nodes that start move without one.
*
* A node keeps what it starts with until it stops, as adding or removing
* layers mid-animation costs a frame. A node whose animation stays far
* outside the viewport never gets a layer, and doesn't use the budget.
*
* It's will-change rather than translate3d as Chrome paints a translate3d
* layer again whenever its sub-pixel offset changes, and every node rather
* than only parents as a layer repaints when a child moves inside it.
*
* A computer gets a budget of 300: with a few hundred layers in view, Chrome
* spends more main-thread time making and committing them than the repaints
* would cost. Touch devices get 100, as a phone's GPU loses frames with a few
* hundred layers where a computer's doesn't.
*/
var layerBudget = () => window.matchMedia?.("(pointer: coarse)").matches ? 100 : 300;
var layers = 0;
var starting = [];
/**
* A scale-corrected value, like borderRadius or boxShadow, changes on every
* frame that the node's scale does. The node repaints on each of those
* frames, so a layer would only add its cost.
*/
var isCorrecting = (node) => {
	const { projectionDelta, treeScale } = node;
	if (projectionDelta.x.scale * treeScale.x !== 1 || projectionDelta.y.scale * treeScale.y !== 1) {
		const values = node.animationValues || node.latestValues;
		for (const key in scaleCorrectors) if (values[key] !== void 0) return true;
	}
};
/**
* Whether a node repaints on every frame, for a corrected value or for
* another style that animates on it (see repaintLimit).
*/
var repaints = (node) => isCorrecting(node) || isRepainting(node.instance);
/**
* A layoutRoot always projects, so a node moves while it has a target. One
* that keeps its place in its parent has no transform to write, so it
* doesn't start until it has one. A node with no delta draws no transform
* either: a shared element that closed mid-animation can keep its target
* after a measure clears its delta, with nothing dirty to rebuild it.
*/
var countLayer = (node) => {
	const { projectionDelta, treeScale } = node;
	if (!((node.relativeTarget || node.targetDelta) && node.layout && projectionDelta)) node.hasLayer = void 0;
	else if (node.hasLayer) repaints(node) ? node.hasLayer = false : layers++;
	else if (node.hasLayer === void 0 && (!isDeltaZero(projectionDelta) || treeScale.x !== 1 || treeScale.y !== 1)) repaints(node) ? node.hasLayer = false : starting.push(node);
};
/**
* Whether a node's boxes aren't where the page draws it: in a scrolling
* or fixed element, or moved by a transform.
*/
var hasOwnSpace = (node) => !!(node.scroll?.wasRoot || node.options.layoutScroll || hasTransform(node.latestValues));
/**
* Whether the boxes a node moves between, its target as it starts and its
* layout, come within a viewport of the viewport. A node with boxes the
* page doesn't draw as they are counts as in view.
*/
var isAxisInView = (from, to, scroll, size) => Math.max(from.max, to.max) > scroll - size && Math.min(from.min, to.min) < scroll + size * 2;
var isInView = (node, x, y, width, height) => !node.target || hasOwnSpace(node) || node.path.some((ancestor, i) => !!i && hasOwnSpace(ancestor)) || isAxisInView(node.target.x, node.layout.layoutBox.x, x, width) && isAxisInView(node.target.y, node.layout.layoutBox.y, y, height);
var id = 0;
/**
* Move accelerated transforms back to the main thread. The WAAPI animation
* hid startUpdate()'s reset of rotations, skews and z, and moving off it
* writes the whole transform back, so reset them again before this node
* is measured.
*/
var demoteTransforms = (node) => node.instance && transformGroups.get(node.instance)?.demote() && node.resetSkewAndRotation();
function cancelTreeOptimisedTransformAnimations(projectionNode) {
	projectionNode.hasCheckedOptimisedAppear = true;
	if (projectionNode.root === projectionNode) return;
	const { visualElement } = projectionNode.options;
	if (!visualElement) return;
	const appearId = getOptimisedAppearId(visualElement);
	if (window.MotionHasOptimisedAnimation(appearId, "transform")) {
		const { layout, layoutId } = projectionNode.options;
		window.MotionCancelOptimisedAnimation(appearId, "transform", frame, !(layout || layoutId));
	}
	const { parent } = projectionNode;
	if (parent && !parent.hasCheckedOptimisedAppear) cancelTreeOptimisedTransformAnimations(parent);
}
function getClosestProjectingNode(visualElement) {
	if (!visualElement) return void 0;
	/**
	* Skip drag's measure-only nodes: they aren't in the projection tree, so
	* a layout node can't be their child.
	*/
	return visualElement.options.allowProjection !== false && !visualElement.projection?.isMeasureOnly ? visualElement.projection : getClosestProjectingNode(visualElement.parent);
}
function createProjectionNode({ attachResizeListener, defaultParent, measureScroll, checkIsScrollRoot, resetTransform }) {
	/**
	* Correctors registered via addScaleCorrector before projection loaded
	* (e.g. with an async LazyMotion bundle) take precedence over the defaults.
	* Applied here rather than at module scope so bundlers can drop projection
	* when it's unused.
	*/
	Object.assign(scaleCorrectors, {
		...defaultScaleCorrectors,
		...scaleCorrectors
	});
	return class ProjectionNode {
		/**
		* Create the projection node of a `motion` component's VisualElement,
		* from its props. This runs while the component renders, before its
		* children. It's here rather than in the component so React
		* bundles only include it with the features that supply a
		* ProjectionNode. Vanilla bundles that use the projection node
		* (drag(), animateLayout()) include it too, as a class static
		* can't be tree-shaken.
		*/
		static create(visualElement, props, initialPromotionConfig) {
			const prevProjection = visualElement.projection;
			/**
			* Only a drag measure-only node can be replaced, e.g. when
			* domLayout or domMax loads after domDrag.
			*/
			if (prevProjection && !prevProjection.isMeasureOnly) return;
			const { layoutId, layout, drag, dragConstraints, layoutScroll, layoutRoot, layoutAnchor, layoutCrossfade } = props;
			const projection = visualElement.projection = new this(visualElement.latestValues, props["data-framer-portal-id"] ? void 0 : getClosestProjectingNode(visualElement.parent));
			projection.setOptions({
				layoutId,
				layout,
				alwaysMeasureLayout: !!drag || dragConstraints && isRefObject(dragConstraints),
				visualElement,
				/**
				* TODO: Update options in an effect. This could be tricky as it'll be too late
				* to update by the time layout animations run.
				* We also need to fix this safeToRemove by linking it up to the one returned by usePresence,
				* ensuring it gets called if there's no potential layout animations.
				*
				*/
				animationType: typeof layout === "string" ? layout : "both",
				initialPromotionConfig,
				crossfade: layoutCrossfade,
				layoutScroll,
				layoutRoot,
				layoutAnchor
			});
			if (prevProjection?.isMeasureOnly) prevProjection.upgrade?.([projection]);
			if (visualElement.current && !projection.instance) projection.mount(visualElement.current);
			/**
			* This node will take over from its layoutId's current lead, so snapshot
			* the lead now, while rendering. By the time the lead unmounts (or this
			* node mounts) React may already have committed DOM changes that come
			* before it in the tree, like a sibling changing height, and a snapshot
			* taken then starts the animation from a position never seen on screen.
			*
			* If React discards this render (e.g. it suspends), nothing else
			* completes the update, so check it after the next frame as an
			* unmounting node does.
			*/
			const lead = projection.getStack()?.lead;
			if (lead && !projection.root.isUpdateBlocked()) {
				lead.willUpdate();
				lead.scheduleCheckAfterUnmount();
			}
		}
		constructor(latestValues = {}, parent = defaultParent?.()) {
			/**
			* A unique ID generated for every projection node.
			*/
			this.id = id++;
			/**
			* An id that represents a unique session instigated by startUpdate.
			*/
			this.animationId = 0;
			this.animationCommitId = 0;
			/**
			* A Set containing all this component's children. This is used to iterate
			* through the children.
			*
			* TODO: This could be faster to iterate as a flat array stored on the root node.
			*/
			this.children = /* @__PURE__ */ new Set();
			/**
			* Options for the node. We use this to configure what kind of layout animations
			* we should perform (if any).
			*/
			this.options = {};
			/**
			* We use this to detect when its safe to shut down part of a projection tree.
			* We have to keep projecting children for scale correction and relative projection
			* until all their parents stop performing layout animations.
			*/
			this.isTreeAnimating = false;
			this.isAnimationBlocked = false;
			/**
			* Flag to true if we think this layout has been changed. We can't always know this,
			* currently we set it to true every time a component renders, or if it has a layoutDependency
			* if that has changed between renders. Additionally, components can be grouped by LayoutGroup
			* and if one node is dirtied, they all are.
			*/
			this.isLayoutDirty = false;
			/**
			* Flag to true if we think the projection calculations for this node needs
			* recalculating as a result of an updated transform or layout animation.
			*/
			this.isProjectionDirty = false;
			/**
			* Flag to true if the layout *or* transform has changed. This then gets propagated
			* throughout the projection tree, forcing any element below to recalculate on the next frame.
			*/
			this.isSharedProjectionDirty = false;
			/**
			* Flag transform dirty. This gets propagated throughout the whole tree but is only
			* respected by shared nodes.
			*/
			this.isTransformDirty = false;
			/**
			* Block layout updates for instant layout transitions throughout the tree.
			*/
			this.updateManuallyBlocked = false;
			this.updateBlockedByResize = false;
			/**
			* Set to true between the start of the first `willUpdate` call and the end of the `didUpdate`
			* call.
			*/
			this.isUpdating = false;
			/**
			* If this is an SVG element we currently disable projection transforms
			*/
			this.isSVG = false;
			/**
			* Flag to true (during promotion) if a node doing an instant layout transition needs to reset
			* its projection styles.
			*/
			this.needsReset = false;
			/**
			* Flags whether this node should have its transform reset prior to measuring.
			*/
			this.shouldResetTransform = false;
			/**
			* Store whether this node has been checked for optimised appear animations. As
			* effects fire bottom-up, and we want to look up the tree for appear animations,
			* this makes sure we only check each path once, stopping at nodes that
			* have already been checked.
			*/
			this.hasCheckedOptimisedAppear = false;
			/**
			* An object representing the calculated contextual/accumulated/tree scale.
			* This will be used to scale calculated projection transforms, as these are
			* calculated in screen-space but need to be scaled for elements to visually
			* make it to their calculated destinations.
			*
			* TODO: Lazy-init
			*/
			this.treeScale = {
				x: 1,
				y: 1
			};
			/**
			*
			*/
			this.eventHandlers = /* @__PURE__ */ new Map();
			this.hasTreeAnimated = false;
			this.updateScheduled = false;
			this.scheduleUpdate = () => this.update();
			this.projectionUpdateScheduled = false;
			this.checkUpdateFailed = () => {
				if (this.isUpdating) {
					this.isUpdating = false;
					this.clearAllSnapshots();
				}
			};
			/**
			* This is a multi-step process as shared nodes might be of different depths. Nodes
			* are sorted by depth order, so we need to resolve the entire tree before moving to
			* the next step.
			*/
			this.updateProjection = () => {
				this.projectionUpdateScheduled = false;
				this.nodes.forEach(propagateDirtyNodes);
				this.nodes.forEach(resolveTargetDelta);
				this.nodes.forEach(calcProjection);
				this.nodes.forEach(cleanDirtyNodes);
				/**
				* Give the nodes that start to move a layer each, if they fit
				* the layer budget.
				*/
				layers = compositorLayers;
				this.nodes.forEach(countLayer);
				if (starting.length) {
					const { x, y } = this.scroll?.offset || {
						x: 0,
						y: 0
					};
					const { innerWidth, innerHeight } = window;
					const inView = starting.filter((node) => node.hasLayer = isInView(node, x, y, innerWidth, innerHeight));
					layers + inView.length > layerBudget() && inView.forEach((node) => node.hasLayer = false);
					starting.length = 0;
				}
				/**
				* Record this frame's debug counts, if recordStats() is running.
				*/
				statsBuffer.countProjection?.();
			};
			/**
			* Frame calculations
			*/
			this.resolvedRelativeTargetAt = 0;
			this.hasProjected = false;
			/**
			* The visibility, opacity, pointerEvents and transformOrigin this
			* node last wrote, so unchanged ones aren't written again each
			* frame. Its element's node clears it before any other write
			* reaches the element, and a new instance starts it afresh.
			*/
			this.written = {};
			this.isVisible = true;
			this.animationProgress = 0;
			/**
			* Shared layout
			*/
			this.sharedNodes = /* @__PURE__ */ new Map();
			/**
			* Counts the changes to the root's sharedNodes, so each node can
			* keep the stack it found until they change.
			*/
			this.stacksChanged = 0;
			this.latestValues = latestValues;
			this.root = parent ? parent.root || parent : this;
			this.path = parent ? [...parent.path, parent] : [];
			this.parent = parent;
			this.depth = parent ? parent.depth + 1 : 0;
			for (let i = 0; i < this.path.length; i++) this.path[i].shouldResetTransform = true;
			if (this.root === this) this.nodes = new FlatTree();
		}
		addEventListener(name, handler) {
			if (!this.eventHandlers.has(name)) this.eventHandlers.set(name, new SubscriptionManager());
			return this.eventHandlers.get(name).add(handler);
		}
		notifyListeners(name, ...args) {
			this.eventHandlers.get(name)?.notify(...args);
		}
		hasListeners(name) {
			return this.eventHandlers.has(name);
		}
		/**
		* Lifecycles
		*/
		mount(instance) {
			if (this.instance) return;
			this.isSVG = isSVGElement(instance) && !isSVGSVGElement(instance);
			this.instance = instance;
			this.written = {};
			const { layoutId, layout, visualElement } = this.options;
			if (visualElement && !visualElement.current) visualElement.mount(instance);
			this.inTree ? this.root.nodes.add(this) : joinTree(this);
			this.parent?.children.add(this);
			if (this.root.hasTreeAnimated && (layout || layoutId)) this.isLayoutDirty = true;
			if (attachResizeListener) {
				let cancelDelay;
				let innerWidth = 0;
				const resizeUnblockUpdate = () => this.root.updateBlockedByResize = false;
				frame.read(() => {
					innerWidth = window.innerWidth;
				});
				attachResizeListener(instance, () => {
					const newInnerWidth = window.innerWidth;
					if (newInnerWidth === innerWidth) return;
					innerWidth = newInnerWidth;
					this.root.updateBlockedByResize = true;
					cancelDelay?.();
					cancelDelay = delay(resizeUnblockUpdate, 250);
					if (globalProjectionState.hasAnimatedSinceResize) {
						globalProjectionState.hasAnimatedSinceResize = false;
						this.nodes.forEach(finishAnimation);
					}
				});
			}
			if (layoutId) this.root.registerSharedNode(layoutId, this);
			this.addLayoutListener();
		}
		/**
		* Only register the layout animation handler if this node requires
		* layout animation. This is called on mount, and again whenever options
		* change, as `layout` or `layoutId` may be enabled after mount.
		*/
		addLayoutListener() {
			const { layoutId, layout, visualElement, animate } = this.options;
			if (!this.instance || this.hasLayoutListener || animate === false || !visualElement || !(layoutId || layout)) return;
			this.hasLayoutListener = true;
			this.addEventListener("didUpdate", ({ delta, hasLayoutChanged, hasRelativeLayoutChanged, layout: newLayout }) => {
				if (this.isAnimationBlocked) {
					this.target = void 0;
					this.relativeTarget = void 0;
					return;
				}
				const layoutTransition = this.options.transition || visualElement.getDefaultTransition() || defaultLayoutTransition;
				const { onLayoutAnimationStart, onLayoutAnimationComplete } = visualElement.getProps();
				/**
				* The target layout of the element might stay the same,
				* but its position relative to its parent has changed.
				*/
				const hasTargetChanged = !this.targetLayout || !boxEqualsRounded(this.targetLayout, newLayout);
				/**
				* If the layout hasn't seemed to have changed, it might be that the
				* element is visually in the same place in the document but its position
				* relative to its parent has indeed changed. So here we check for that.
				*/
				const hasOnlyRelativeTargetChanged = !hasLayoutChanged && hasRelativeLayoutChanged;
				if (this.options.layoutRoot || this.resumeFrom || hasOnlyRelativeTargetChanged || hasLayoutChanged && (hasTargetChanged || !this.currentAnimation)) {
					if (this.resumeFrom) {
						this.resumingFrom = this.resumeFrom;
						this.resumingFrom.resumingFrom = void 0;
					}
					const animationOptions = {
						...getValueTransition(layoutTransition, "layout"),
						onPlay: onLayoutAnimationStart,
						onComplete: onLayoutAnimationComplete
					};
					if (visualElement.shouldReduceMotion || this.options.layoutRoot) {
						animationOptions.delay = 0;
						animationOptions.type = false;
					}
					this.startAnimation(animationOptions);
					/**
					* Set animation origin after starting animation to avoid layout jump
					* caused by stopping previous layout animation
					*/
					this.setAnimationOrigin(delta, hasOnlyRelativeTargetChanged, animationOptions.path);
				} else {
					/**
					* If the layout hasn't changed and we have an animation that hasn't started yet,
					* finish it immediately. Otherwise it will be animating from a location
					* that was probably never committed to screen and look like a jumpy box.
					*/
					if (!hasLayoutChanged) finishAnimation(this);
					this.isLead() && this.options.onExitComplete?.();
				}
				this.targetLayout = newLayout;
			});
		}
		unmount() {
			this.options.layoutId && this.willUpdate(true, true);
			this.root.nodes.remove(this);
			this.getStack()?.remove(this);
			this.parent?.children.delete(this);
			this.instance = void 0;
			this.eventHandlers.clear();
			this.hasLayoutListener = false;
			cancelFrame(this.updateProjection);
		}
		blockUpdate() {
			this.updateManuallyBlocked = true;
		}
		unblockUpdate() {
			this.updateManuallyBlocked = false;
		}
		isUpdateBlocked() {
			return this.updateManuallyBlocked || this.updateBlockedByResize;
		}
		startUpdate(isUnmount) {
			if (this.isUpdateBlocked()) return;
			this.isUpdating = true;
			this.pageBoxes = /* @__PURE__ */ new Map();
			this.nodes?.forEach(resetSkewAndRotation);
			this.animationId++;
			/**
			* Before the DOM changes, and after the reset above. With this
			* update's animationId, so ancestors' scroll is read once.
			*
			* An update that starts in an unmount starts while React is
			* already changing the DOM, too late for this snapshot, so
			* dragged nodes use their last layout.
			*/
			isUnmount || this.nodes?.forEach(snapshotDragged);
		}
		getTransformTemplate() {
			const { visualElement } = this.options;
			return visualElement?.getProps().transformTemplate;
		}
		willUpdate(shouldNotifyListeners = true, isUnmount) {
			this.root.hasTreeAnimated = true;
			joinTree(this, true);
			if (this.root.isUpdateBlocked()) {
				this.options.onExitComplete?.();
				return;
			}
			/**
			* If we're running optimised appear animations then these must be
			* cancelled before measuring the DOM. This is so we can measure
			* the true layout of the element rather than the WAAPI animation
			* which will be unaffected by the resetSkewAndRotate step.
			*
			* Note: This is a DOM write. Worst case scenario is this is sandwiched
			* between other snapshot reads which will cause unnecessary style recalculations.
			* This has to happen here though, as we don't yet know which nodes will need
			* snapshots in startUpdate(), but we only want to cancel optimised animations
			* if a layout animation measurement is actually going to be affected by them.
			*/
			if (window.MotionCancelOptimisedAnimation && !this.hasCheckedOptimisedAppear) cancelTreeOptimisedTransformAnimations(this);
			!this.root.isUpdating && this.root.startUpdate(isUnmount);
			/**
			* An unmount updates while React is changing the DOM, so the
			* ancestors measured before it may have moved.
			*/
			if (isUnmount) this.root.pageBoxes = void 0;
			if (this.isLayoutDirty) return;
			/**
			* Accelerated transforms aren't reflected in latestValues or
			* removed by resetTransform, so move them back to the main
			* thread before this node, or its ancestors, are measured.
			*/
			demoteTransforms(this);
			this.isLayoutDirty = true;
			for (let i = 0; i < this.path.length; i++) {
				const node = this.path[i];
				prepareAncestor(node);
				if (node.options.layoutRoot) node.willUpdate(false);
				/**
				* Measure the nearest dragged ancestor before the DOM
				* changes, so this node can follow its layout change.
				*/
				if (node.isAnimationBlocked) {
					node.dragSnapshot || (node.dragSnapshot = node.measure());
					this.dragAncestor = node;
				}
			}
			const { layoutId, layout } = this.options;
			if (layoutId === void 0 && !layout) return;
			const transformTemplate = this.getTransformTemplate();
			this.prevTransformTemplateValue = transformTemplate ? transformTemplate(this.latestValues, "") : void 0;
			this.updateSnapshot();
			shouldNotifyListeners && this.notifyListeners("willUpdate");
		}
		update() {
			this.updateScheduled = false;
			/**
			* The snapshot pass is over, whichever way this update goes.
			*/
			this.pageBoxes = void 0;
			if (this.isUpdateBlocked()) {
				const wasBlockedByResize = this.updateBlockedByResize;
				this.unblockUpdate();
				this.updateBlockedByResize = false;
				this.clearAllSnapshots();
				/**
				* When blocked by resize, still measure layouts so
				* callbacks like onLayoutMeasure fire (e.g. Reorder).
				* Skip notifyLayoutUpdate to prevent animations.
				*/
				if (wasBlockedByResize) this.nodes.forEach(forceLayoutMeasure);
				this.nodes.forEach(clearMeasurements);
				return;
			}
			/**
			* If this is a repeat of didUpdate then ignore the animation.
			*/
			if (this.animationId <= this.animationCommitId) {
				this.nodes.forEach(clearIsLayoutDirty);
				return;
			}
			this.animationCommitId = this.animationId;
			if (!this.isUpdating) this.nodes.forEach(clearIsLayoutDirty);
			else {
				this.isUpdating = false;
				/**
				* Ensure animation-blocked nodes (e.g. during drag)
				* get measured even when memoized (willUpdate skipped).
				*/
				this.nodes.forEach(ensureDraggedNodesSnapshotted);
				this.nodes.forEach(syncRelativeLayout);
				/**
				* Write
				*/
				this.nodes.forEach(resetTransformStyle);
				/**
				* Read ==================
				*/
				this.pageBoxes = /* @__PURE__ */ new Map();
				this.nodes.forEach(updateLayout);
				this.pageBoxes = void 0;
				/**
				* Write
				*/
				this.nodes.forEach(notifyLayoutUpdate);
			}
			this.clearAllSnapshots();
			/**
			* Manually flush any pending updates. Ideally
			* we could leave this to the following requestAnimationFrame but this seems
			* to leave a flash of incorrectly styled content.
			*/
			flushFrame();
		}
		didUpdate() {
			if (!this.updateScheduled) {
				this.updateScheduled = true;
				microtask.read(this.scheduleUpdate);
			}
		}
		clearAllSnapshots() {
			this.pageBoxes = void 0;
			this.nodes.forEach(clearSnapshot);
			/**
			* A stack's last member can unmount while a replacement with the
			* same layoutId mounts in the same commit, so the stack (and its
			* lead) must outlive the unmount for the replacement to resume
			* from it. By now that handoff has happened, so stacks that are
			* still empty only retain unmounted nodes and can be released.
			*/
			this.sharedNodes.forEach((stack, layoutId) => stack.members.length ? stack.removeLeadSnapshot() : this.sharedNodes.delete(layoutId) && this.stacksChanged++);
		}
		scheduleUpdateProjection() {
			if (!this.projectionUpdateScheduled) {
				this.projectionUpdateScheduled = true;
				frame.preRender(this.updateProjection, false, true);
			}
		}
		scheduleCheckAfterUnmount() {
			/**
			* If the unmounting node is in a layoutGroup and did trigger a willUpdate,
			* we manually call didUpdate to give a chance to the siblings to animate.
			* Otherwise, cleanup all snapshots to prevents future nodes from reusing them.
			*/
			frame.postRender(() => {
				if (this.isLayoutDirty) this.root.didUpdate();
				else this.root.checkUpdateFailed();
			});
		}
		/**
		* Update measurements
		*/
		updateSnapshot() {
			if (this.snapshot || !this.instance) return;
			const snapshot = this.measure();
			const { x, y } = snapshot.measuredBox;
			this.snapshot = calcLength(x) || calcLength(y) ? snapshot : void 0;
			/**
			* Record how fast the element is moving when it's measured, so
			* the next layout animation can start at the same speed.
			*/
			if (this.snapshot) {
				const { visualElement } = this.options;
				/**
				* A paused or stopped animation hands on no velocity.
				*/
				const isRunning = this.currentAnimation?.state === "running";
				const edges = isRunning && this.animationEdges;
				/**
				* A child moving inside its parent hands on only its
				* velocity relative to the parent.
				*/
				if (isRunning && this.relativeTarget) this.snapshot.relativeVelocity = this.relativeVelocity?.slice() || [];
				/**
				* Worked out from the value's last two frames, as its own
				* getVelocity() reads 0 once the last frame is 30ms old,
				* which a slow frame or a long render before this snapshot
				* can pass. NaN before its second frame. In progress
				* (0-1000) per ms, which is edge px per second.
				*/
				const value = this.motionValue;
				const progress = edges && (value.current - value.prevFrameValue) / (value.updatedAt - value.prevUpdatedAt) || 0;
				const velocity = [
					0,
					1,
					2,
					3,
					4,
					5
				].map((i) => (i < 4 ? edges && (this.edgeValues ? this.edgeVelocity(i) : -edges[i] * progress) : visualElement?.getValue(i < 5 ? "x" : "y")?.getVelocity()) || 0);
				if (velocity.some(Boolean)) this.snapshot.velocity = velocity;
			}
		}
		updateLayout() {
			if (!this.instance) return;
			this.updateScroll();
			if (!(this.options.alwaysMeasureLayout && this.isLead()) && !this.isLayoutDirty) return;
			/**
			* When a node is mounted, it simply resumes from the prevLead's
			* snapshot instead of taking a new one, but the ancestors scroll
			* might have updated while the prevLead is unmounted. We need to
			* update the scroll again to make sure the layout we measure is
			* up to date.
			*/
			if (this.resumeFrom && !this.resumeFrom.instance) for (let i = 0; i < this.path.length; i++) this.path[i].updateScroll();
			const prevLayout = this.layout;
			this.layout = this.measure(false);
			if (!this.layoutCorrected) this.layoutCorrected = createBox();
			this.isLayoutDirty = false;
			this.projectionDelta = void 0;
			this.notifyListeners("measure", this.layout.layoutBox);
			const { visualElement } = this.options;
			visualElement?.notify("LayoutMeasure", this.layout.layoutBox, prevLayout?.layoutBox);
		}
		updateScroll(phase = "measure") {
			const { scroll, instance } = this;
			const { animationId } = this.root;
			if (this.options.layoutScroll && instance && !(scroll && scroll.animationId === animationId && scroll.phase === phase)) {
				const isRoot = checkIsScrollRoot(instance);
				this.scroll = {
					animationId,
					phase,
					isRoot,
					offset: measureScroll(instance),
					wasRoot: scroll ? scroll.isRoot : isRoot
				};
			}
		}
		resetTransform() {
			if (!resetTransform) return;
			const isResetRequested = this.isLayoutDirty || this.shouldResetTransform || this.options.alwaysMeasureLayout;
			isResetRequested && demoteTransforms(this);
			const hasProjection = this.projectionDelta && !isDeltaZero(this.projectionDelta);
			const transformTemplate = this.getTransformTemplate();
			const transformTemplateValue = transformTemplate ? transformTemplate(this.latestValues, "") : void 0;
			const transformTemplateHasChanged = transformTemplateValue !== this.prevTransformTemplateValue;
			if (isResetRequested && this.instance && (hasProjection || hasTransform(this.latestValues) || transformTemplateHasChanged)) {
				resetTransform(this.instance, transformTemplateValue);
				this.shouldResetTransform = false;
				this.scheduleRender();
			}
		}
		measure(removeTransform = true) {
			const pageBox = this.measurePageBox();
			let layoutBox = this.removeElementScroll(pageBox);
			/**
			* Measurements taken during the pre-render stage
			* still have transforms applied so we remove them
			* via calculation.
			*/
			if (removeTransform) layoutBox = this.removeTransform(layoutBox);
			roundBox(layoutBox);
			return {
				animationId: this.root.animationId,
				measuredBox: pageBox,
				layoutBox,
				latestValues: {},
				source: this.id
			};
		}
		measurePageBox() {
			const { visualElement } = this.options;
			if (!visualElement) return createBox();
			const box = visualElement.measureViewportBox();
			if (!(this.scroll?.wasRoot || this.path.some(checkNodeWasScrollRoot))) {
				const { scroll } = this.root;
				if (scroll) {
					translateAxis(box.x, scroll.offset.x);
					translateAxis(box.y, scroll.offset.y);
				}
			}
			return box;
		}
		removeElementScroll(box) {
			const boxWithoutScroll = createBox();
			copyBoxInto(boxWithoutScroll, box);
			if (this.scroll?.wasRoot) return boxWithoutScroll;
			/**
			* Performance TODO: Keep a cumulative scroll offset down the tree
			* rather than loop back up the path.
			*/
			for (let i = 0; i < this.path.length; i++) {
				const node = this.path[i];
				const { scroll, options } = node;
				if (node !== this.root && scroll && options.layoutScroll) {
					/**
					* If this is a new scroll root, we want to remove all previous scrolls
					* from the viewport box.
					*/
					if (scroll.wasRoot) copyBoxInto(boxWithoutScroll, box);
					translateAxis(boxWithoutScroll.x, scroll.offset.x);
					translateAxis(boxWithoutScroll.y, scroll.offset.y);
				}
			}
			return boxWithoutScroll;
		}
		applyTransform(box, transformOnly = false, output, skipOwnTransform, start = 0) {
			const withTransforms = output || createBox();
			copyBoxInto(withTransforms, box);
			for (let i = start; i < this.path.length; i++) {
				const node = this.path[i];
				if (!transformOnly && node.options.layoutScroll && node.scroll && node !== node.root) {
					translateAxis(withTransforms.x, -node.scroll.offset.x);
					translateAxis(withTransforms.y, -node.scroll.offset.y);
				}
				if (!hasTransform(node.latestValues)) continue;
				transformBox(withTransforms, node.latestValues, node.layout?.layoutBox);
			}
			if (!skipOwnTransform && hasTransform(this.latestValues)) transformBox(withTransforms, this.latestValues, this.layout?.layoutBox);
			return withTransforms;
		}
		removeTransform(box) {
			const boxWithoutTransform = createBox();
			copyBoxInto(boxWithoutTransform, box);
			for (let i = 0; i < this.path.length; i++) {
				const node = this.path[i];
				if (!hasTransform(node.latestValues)) continue;
				let sourceBox;
				if (node.instance) {
					hasScale(node.latestValues) && node.updateSnapshot();
					/**
					* In a measuring pass, nothing moves an ancestor
					* between its children's measurements, so it's
					* measured once for all of them.
					*/
					const { pageBoxes } = this.root;
					sourceBox = pageBoxes?.get(node);
					if (!sourceBox) {
						sourceBox = createBox();
						copyBoxInto(sourceBox, node.measurePageBox());
						pageBoxes?.set(node, sourceBox);
					}
				}
				removeBoxTransforms(boxWithoutTransform, node.latestValues, node.snapshot?.layoutBox, sourceBox);
			}
			if (hasTransform(this.latestValues)) removeBoxTransforms(boxWithoutTransform, this.latestValues);
			return boxWithoutTransform;
		}
		setTargetDelta(delta) {
			this.targetDelta = delta;
			this.root.scheduleUpdateProjection();
			this.isProjectionDirty = true;
		}
		setOptions(options) {
			this.options = {
				...this.options,
				...options
			};
			this.addLayoutListener();
			joinTree(this);
		}
		clearMeasurements() {
			this.scroll = void 0;
			this.layout = void 0;
			this.snapshot = void 0;
			this.prevTransformTemplateValue = void 0;
			this.targetDelta = void 0;
			this.target = void 0;
			this.isLayoutDirty = false;
		}
		forceRelativeParentToResolveTarget() {
			const { relativeParent } = this;
			/**
			* If the parent target isn't up-to-date, force it to update.
			* This is an unfortunate de-optimisation as it means any updating relative
			* projection will cause all the relative parents to recalculate back
			* up the tree.
			*/
			relativeParent && relativeParent.resolvedRelativeTargetAt !== frameData.timestamp && relativeParent.resolveTargetDelta(true);
		}
		resolveTargetDelta(forceRecalculation = false) {
			/**
			* Once the dirty status of nodes has been spread through the tree, we also
			* need to check if we have a shared node of a different depth that has itself
			* been dirtied.
			*/
			const lead = this.getLead();
			this.isProjectionDirty || (this.isProjectionDirty = lead.isProjectionDirty);
			this.isTransformDirty || (this.isTransformDirty = lead.isTransformDirty);
			this.isSharedProjectionDirty || (this.isSharedProjectionDirty = lead.isSharedProjectionDirty);
			const isShared = !!this.resumingFrom || this !== lead;
			if (!(forceRecalculation || isShared && this.isSharedProjectionDirty || this.isProjectionDirty || this.parent?.isProjectionDirty || this.attemptToResolveRelativeTarget || this.root.updateBlockedByResize)) return;
			const { layout, layoutId } = this.options;
			/**
			* If we have no layout, we can't perform projection, so early return
			*/
			if (!this.layout || !(layout || layoutId)) return;
			this.resolvedRelativeTargetAt = frameData.timestamp;
			const relativeParent = this.getClosestProjectingParent();
			/**
			* If we don't have a targetDelta but do have a layout, we can attempt to resolve
			* a relativeParent. This will allow a component to perform scale correction
			* even if no animation has started.
			*/
			if (!this.targetDelta && !this.relativeTarget) {
				if (this.options.layoutAnchor !== false && relativeParent?.layout) this.createRelativeTarget(relativeParent, this.layout.layoutBox, relativeParent.layout.layoutBox);
				else this.removeRelativeTarget();
			}
			/**
			* If we have no relative target or no target delta our target isn't valid
			* for this frame.
			*/
			if (!this.relativeTarget && !this.targetDelta) return;
			/**
			* Lazy-init target data structure
			*/
			if (!this.target) {
				this.target = createBox();
				this.targetWithTransforms = createBox();
			}
			/**
			* If we've got a relative box for this component, resolve it into a target relative to the parent.
			*/
			if (this.relativeTarget && this.relativeTargetOrigin && this.relativeParent?.target) {
				this.forceRelativeParentToResolveTarget();
				calcRelativeBox(this.target, this.relativeTarget, this.relativeParent.target, this.options.layoutAnchor || void 0);
			} else if (this.targetDelta) {
				if (this.resumingFrom)
 /**
				* Own transforms are applied later, in applyTransformsToTarget,
				* so only apply ancestor transforms here or they'd be doubled.
				*/
				this.applyTransform(this.layout.layoutBox, false, this.target, true);
				else copyBoxInto(this.target, this.layout.layoutBox);
				applyBoxDelta(this.target, this.targetDelta);
			} else
 /**
			* If no target, use own layout as target
			*/
			copyBoxInto(this.target, this.layout.layoutBox);
			/**
			* If we've been told to attempt to resolve a relative target, do so.
			*/
			if (this.attemptToResolveRelativeTarget) {
				this.attemptToResolveRelativeTarget = false;
				if (this.options.layoutAnchor !== false && relativeParent && (!relativeParent.resumingFrom === !this.resumingFrom || relativeParent.options.layoutRoot && !relativeParent.resumingFrom) && !relativeParent.options.layoutScroll && relativeParent.target && this.animationProgress !== 1) this.createRelativeTarget(relativeParent, this.target, relativeParent.target);
				else this.relativeParent = this.relativeTarget = void 0;
			}
			/**
			* Increase debug counter for resolved target deltas
			*/
			statsBuffer.countProjection?.(1);
		}
		getClosestProjectingParent() {
			if (!this.parent || hasScale(this.parent.latestValues) || has2DTranslate(this.parent.latestValues)) return;
			if (this.parent.isProjecting()) return this.parent;
			else return this.parent.getClosestProjectingParent();
		}
		isProjecting() {
			return !!((this.relativeTarget || this.targetDelta || this.options.layoutRoot) && this.layout);
		}
		createRelativeTarget(relativeParent, layout, parentLayout) {
			this.relativeParent = relativeParent;
			this.forceRelativeParentToResolveTarget();
			this.relativeTarget = createBox();
			this.relativeTargetOrigin = createBox();
			calcRelativePosition(this.relativeTargetOrigin, layout, parentLayout, this.options.layoutAnchor || void 0);
			copyBoxInto(this.relativeTarget, this.relativeTargetOrigin);
		}
		removeRelativeTarget() {
			this.relativeParent = this.relativeTarget = void 0;
		}
		/**
		* Before its element's node flushes: queue the keys the projection
		* can write over, if only the projection asked for the flush. If
		* anything else will be written to the element, forget what was
		* last written, so it's all written again.
		*/
		prepareFlush(node) {
			if (node.isProjectionPending) {
				node.isProjectionPending = false;
				node.isAllPending || node.queueAll(isProjectionStyle);
			}
			if (node.numPending || node.isAllPending) this.written = {};
		}
		calcProjection() {
			const lead = this.getLead();
			const isShared = !!this.resumingFrom || this !== lead;
			/**
			* We can't skip if:
			* - This is a normal layout animation and this node or its
			*   nearest projecting parent is dirty.
			* - This is a shared layout animation and this node's shared
			*   projection or transform is dirty.
			* - We have resolved the target this frame, as we must recalculate
			*   the projection to ensure it visually represents the internal
			*   calculations.
			*/
			if (!(this.isProjectionDirty || this.parent?.isProjectionDirty || isShared && (this.isSharedProjectionDirty || this.isTransformDirty) || this.resolvedRelativeTargetAt === frameData.timestamp)) return;
			const { layout, layoutId } = this.options;
			/**
			* If this section of the tree isn't animating we can
			* delete our target sources for the following frame.
			*/
			this.isTreeAnimating = !!(this.parent?.isTreeAnimating || this.currentAnimation || this.pendingAnimation);
			if (!this.isTreeAnimating) this.targetDelta = this.relativeTarget = void 0;
			if (!this.layout || !(layout || layoutId)) return;
			/**
			* Reset the corrected box with the latest values from box, as we're then going
			* to perform mutative operations on it.
			*/
			copyBoxInto(this.layoutCorrected, this.layout.layoutBox);
			/**
			* Record previous tree scales before updating.
			*/
			const prevTreeScaleX = this.treeScale.x;
			const prevTreeScaleY = this.treeScale.y;
			/**
			* Apply all the parent deltas to this box to produce the corrected box. This
			* is the layout box, as it will appear on screen as a result of the transforms of its parents.
			*
			* A shared target is usually in page space, so ancestor transforms are applied
			* too. But a target relative to a parent that isn't itself shared (like a
			* layoutRoot) is in that parent's layout space. So the transforms of the
			* parent and its ancestors, which move both elements alike, are skipped,
			* but those of other ancestors (between it and either element) apply.
			*/
			applyTreeDeltas(this.layoutCorrected, this.treeScale, this.path, isShared && (lead.relativeTarget && !lead.relativeParent.resumingFrom ? lead.relativeParent : true));
			/**
			* If this layer needs to perform scale correction but doesn't have a target,
			* use the layout as the target.
			*/
			if (lead.layout && !lead.target && (this.treeScale.x !== 1 || this.treeScale.y !== 1)) {
				lead.target = lead.layout.layoutBox;
				lead.targetWithTransforms = createBox();
			}
			const { target } = lead;
			if (!target) {
				/**
				* If we don't have a target to project into, but we were previously
				* projecting, we want to remove the stored transform and schedule
				* a render to ensure the elements reflect the removed transform.
				*/
				if (this.prevProjectionDelta) {
					this.createProjectionDeltas();
					this.scheduleRender();
				}
				return;
			}
			if (!this.projectionDelta || !this.prevProjectionDelta) this.createProjectionDeltas();
			else {
				copyAxisDeltaInto(this.prevProjectionDelta.x, this.projectionDelta.x);
				copyAxisDeltaInto(this.prevProjectionDelta.y, this.projectionDelta.y);
			}
			/**
			* Update the delta between the corrected box and the target box before user-set transforms were applied.
			* This will allow us to calculate the corrected borderRadius and boxShadow to compensate
			* for our layout reprojection, but still allow them to be scaled correctly by the user.
			* It might be that to simplify this we may want to accept that user-set scale is also corrected
			* and we wouldn't have to keep and calc both deltas, OR we could support a user setting
			* to allow people to choose whether these styles are corrected based on just the
			* layout reprojection or the final bounding box.
			*/
			calcBoxDelta(this.projectionDelta, this.layoutCorrected, target, this.latestValues);
			if (this.treeScale.x !== prevTreeScaleX || this.treeScale.y !== prevTreeScaleY || !axisDeltaEquals(this.projectionDelta.x, this.prevProjectionDelta.x) || !axisDeltaEquals(this.projectionDelta.y, this.prevProjectionDelta.y)) {
				this.hasProjected = true;
				this.scheduleRender();
				this.notifyListeners("projectionUpdate", target);
			}
			/**
			* Increase debug counter for recalculated projections
			*/
			statsBuffer.countProjection?.(2);
		}
		hide() {
			this.isVisible = false;
		}
		show() {
			this.isVisible = true;
		}
		scheduleRender(notifyAll = true) {
			/**
			* A flush of the projection and the keys it can write over,
			* not of every key. Before mount there's nothing to write to.
			*/
			const ve = this.options.visualElement;
			if (ve?.current) {
				ve.isProjectionPending = true;
				ve.requestFlush();
			}
			if (notifyAll) this.getStack()?.scheduleRender();
			if (this.resumingFrom && !this.resumingFrom.instance) this.resumingFrom = void 0;
		}
		createProjectionDeltas() {
			this.prevProjectionDelta = createDelta();
			this.projectionDelta = createDelta();
			this.projectionDeltaWithTransform = createDelta();
		}
		setAnimationOrigin(delta, hasOnlyRelativeTargetChanged = false, pathFn) {
			const snapshot = this.snapshot;
			const snapshotLatestValues = snapshot ? snapshot.latestValues : {};
			const mixedValues = { ...this.latestValues };
			const targetDelta = createDelta();
			if (!this.relativeParent?.options.layoutRoot) this.relativeTarget = this.relativeTargetOrigin = void 0;
			this.attemptToResolveRelativeTarget = !hasOnlyRelativeTargetChanged;
			const relativeLayout = createBox();
			const isSharedLayoutAnimation = snapshot?.source !== this.layout?.source;
			const stack = this.getStack();
			const isOnlyMember = !stack || stack.members.length <= 1;
			const shouldCrossfadeOpacity = isSharedLayoutAnimation && !isOnlyMember && this.options.crossfade !== false && !this.path.some(hasOpacityCrossfade);
			this.animationProgress = 0;
			let prevRelativeTarget;
			const interpolate = pathFn?.interpolateProjection(delta);
			const box = this.layout?.layoutBox;
			let edges = box && [
				box.x.min,
				box.x.max,
				box.y.min,
				box.y.max
			].map((edge, i) => {
				const { translate, scale, originPoint } = delta[i < 2 ? "x" : "y"];
				return (edge - originPoint) * (scale - 1) + translate;
			});
			/**
			* A zero-length layout axis has no finite edge offsets.
			*/
			if (!edges?.every(isFinite)) edges = void 0;
			this.animationEdges = edges;
			this.edgeValues = this.startVelocity = this.impulse = this.relativeVelocity = this.relativeStart = void 0;
			/**
			* A shared snapshot is measured with the old element's own
			* transforms (like x/y from drag), so it hands their velocity on
			* too. Otherwise those values keep animating themselves.
			*/
			const velocity = snapshot?.velocity;
			/**
			* A child that wasn't moving inside an animating parent before
			* moved in page space, so that is its relative velocity.
			*/
			const relative = snapshot?.relativeVelocity || velocity;
			if (relative?.slice(0, 4).some(Boolean) && this.getClosestProjectingParent()) this.relativeStart = relative;
			if (velocity && edges) {
				const v = velocity.slice(0, 4).map((edge, i) => edge + (isSharedLayoutAnimation ? velocity[4 + (i >> 1)] : 0));
				if (v.some(Boolean)) this.startVelocity = interpolate ? pointToProgressVelocity(delta.x.translate, delta.y.translate, {
					x: (v[0] + v[1]) / 2,
					y: (v[2] + v[3]) / 2
				}) : v;
			}
			this.mixTargetDelta = (latest) => {
				const progress = latest / 1e3;
				const point = interpolate?.(progress);
				const values = this.edgeValues;
				for (let i = 0; i < 2; i++) {
					const axis = i ? "y" : "x";
					values ? edgesToDelta(targetDelta[axis], delta[axis], this.layout.layoutBox[axis], values[i * 2], values[i * 2 + 1]) : mixAxisDeltaLinear(targetDelta[axis], delta[axis], progress);
				}
				if (point) {
					targetDelta.x.translate = point.x;
					targetDelta.y.translate = point.y;
				}
				this.setTargetDelta(targetDelta);
				if (this.relativeTarget && this.relativeTargetOrigin && this.layout && this.relativeParent?.layout) {
					calcRelativePosition(relativeLayout, this.layout.layoutBox, this.relativeParent.layout.layoutBox, this.options.layoutAnchor || void 0);
					const from = this.relativeTargetOrigin;
					const to = relativeLayout;
					/**
					* A child mixes its place in its parent by progress,
					* so a nested tree moves as one.
					*/
					mixBox(this.relativeTarget, from, to, progress);
					/**
					* Springs are linear, so the child's own velocity adds
					* the impulse response on top of the mix.
					*/
					/**
					* Only springs take velocity, so a tween skips this.
					*/
					if (this.isSpringLayout) {
						const box = this.relativeTarget;
						const impulse = this.impulse || 0;
						const start = this.relativeStart;
						const now = time.now();
						const dt = (now - this.relativeTime) / 1e3;
						this.relativeTime = now;
						const speeds = this.relativeVelocity || (this.relativeVelocity = [
							0,
							0,
							0,
							0
						]);
						for (let i = 0; i < 4; i++) {
							const axis = i < 2 ? "x" : "y";
							const edge = i & 1 ? "max" : "min";
							if (start) box[axis][edge] += start[i] * impulse;
							if (prevRelativeTarget && dt > 0) speeds[i] = (box[axis][edge] - prevRelativeTarget[axis][edge]) / dt;
						}
					}
					/**
					* If this is an unchanged relative target we can consider the
					* projection not dirty.
					*/
					if (prevRelativeTarget && boxEquals(this.relativeTarget, prevRelativeTarget)) this.isProjectionDirty = false;
					if (!prevRelativeTarget) prevRelativeTarget = createBox();
					copyBoxInto(prevRelativeTarget, this.relativeTarget);
				}
				if (isSharedLayoutAnimation) {
					this.animationValues = mixedValues;
					mixValues(mixedValues, snapshotLatestValues, this.latestValues, progress, shouldCrossfadeOpacity, isOnlyMember);
				}
				if (point?.rotate !== void 0) {
					if (!this.animationValues) this.animationValues = mixedValues;
					this.animationValues.pathRotation = point.rotate;
				}
				/**
				* setTargetDelta has scheduled the projection, which
				* schedules a render if it changes. Mixed values change
				* what's rendered without it.
				*/
				this.animationValues && this.scheduleRender();
				this.animationProgress = progress;
			};
			this.mixTargetDelta(this.options.layoutRoot ? 1e3 : 0);
		}
		startAnimation(options) {
			this.notifyListeners("animationStart");
			const isSpring = this.isSpringLayout = options.type === "spring";
			/**
			* The transition the node was given, which it's cleared of once
			* it's notified of its layout update.
			*/
			const { transition: clockKey } = this.options;
			this.currentAnimation?.stop();
			this.resumingFrom?.currentAnimation?.stop();
			if (this.resumingFrom) this.resumingFrom.edgeValues = void 0;
			this.pendingAnimation && cancelFrame(this.pendingAnimation);
			/**
			* Start the animation in the next frame to have a frame with progress 0,
			* where the target is the same as when the animation started, so we can
			* calculate the relative positions correctly for instant transitions.
			*/
			this.pendingAnimation = frame.update(() => {
				globalProjectionState.hasAnimatedSinceResize = true;
				this.motionValue || (this.motionValue = motionValue(0));
				this.motionValue.jump(0, false);
				/**
				* A duration spring ignores velocity, like in animate(), so
				* it ends on time.
				*/
				const velocity = this.startVelocity;
				this.startVelocity = void 0;
				let transition = options;
				let mainVelocity = 0;
				if (isSpring) {
					/**
					* With mass: "auto", mass comes from the element's own
					* size.
					*/
					if (options.mass === "auto") {
						const box = this.layout?.layoutBox;
						transition = resolveAutoMass(options, box && Math.sqrt(calcLength(box.x) * calcLength(box.y)));
					}
					/**
					* Only springs take a velocity. A tween keeps one
					* driver, so its controls (pause, time) reach it all.
					*/
					const relative = this.relativeStart;
					if ((velocity || relative) && !options.repeat) {
						if (typeof velocity === "number") mainVelocity = velocity;
						else {
							/**
							* Each edge (x min, x max, y min, y max) gets its
							* own spring in pixels, with its own start
							* velocity. An edge that doesn't move keeps
							* still, and a thrown element keeps its size.
							* One generator steps them all with the main
							* spring, so one animation drives them and its
							* controls reach them all.
							*/
							const edges = velocity && this.animationEdges;
							transition = {
								...transition,
								type: (o) => {
									const springs = [o.velocity, ...velocity || []].map((v, i) => spring({
										...o,
										keyframes: i ? [edges[i - 1], 0] : o.keyframes,
										velocity: v
									}));
									const count = springs.length;
									/**
									* The response to 1000 px/s, for a
									* child's velocity inside its parent.
									* Coarse rest thresholds, because a
									* small offset of it is far below 1px.
									*/
									relative && springs.push(spring({
										...o,
										keyframes: [0, 0],
										velocity: 1e3,
										restDelta: .5,
										restSpeed: 5
									}));
									let time = 0;
									const values = [];
									const generator = {
										calculatedDuration: null,
										next: (t) => {
											time = t;
											const state = springs[0].next(t);
											let done = state.done;
											for (let i = 1; i < springs.length; i++) {
												const { value, done: rest } = springs[i].next(t);
												if (i < count) values[i - 1] = value;
												else this.impulse = value / 1e3;
												done = done && rest;
											}
											if (edges) this.edgeValues = values;
											state.done = done;
											return state;
										}
									};
									/**
									* Measure the duration now, then go back
									* to the start, so a delay shows the
									* start and not the end.
									*/
									generator.calculatedDuration = calcGeneratorDuration(generator);
									generator.next(0);
									this.edgeVelocity = (i) => springs[i + 1].velocity(time);
									return generator;
								}
							};
						}
					}
				}
				/**
				* Each node's progress is a track of an animation that the
				* layout animations starting in this frame share, so they
				* run on one clock. Each has its own transition and
				* completes, or is stopped, by itself.
				*/
				this.motionValue.run(startValueAnimation(getLayoutClock(clockKey), "", this.motionValue, [0, 1e3], {
					...transition,
					velocity: mainVelocity,
					isSync: true,
					onUpdate: (latest) => {
						this.mixTargetDelta(latest);
						options.onUpdate && options.onUpdate(latest);
					},
					onComplete: () => {
						options.onComplete && options.onComplete();
						this.completeAnimation();
					}
				}));
				this.currentAnimation = this.motionValue.animation;
				notifyLayoutAnimationStart(this.currentAnimation, this);
				if (this.resumingFrom) this.resumingFrom.currentAnimation = this.currentAnimation;
				this.pendingAnimation = void 0;
			});
		}
		completeAnimation() {
			if (this.resumingFrom) {
				this.resumingFrom.currentAnimation = void 0;
				this.resumingFrom.preserveOpacity = void 0;
			}
			this.getStack()?.exitAnimationComplete();
			this.resumingFrom = this.currentAnimation = this.animationValues = this.edgeValues = this.edgeVelocity = this.impulse = void 0;
			this.notifyListeners("animationComplete");
		}
		finishAnimation() {
			if (this.currentAnimation) {
				this.edgeValues = this.impulse = void 0;
				this.mixTargetDelta?.(animationTarget);
				this.currentAnimation.stop();
			}
			this.completeAnimation();
		}
		applyTransformsToTarget() {
			const lead = this.getLead();
			const { targetWithTransforms, layout, latestValues } = lead;
			let { target } = lead;
			if (!targetWithTransforms || !target || !layout) return;
			/**
			* If we're only animating position, and this element isn't the lead element,
			* then instead of projecting into the lead box we instead want to calculate
			* a new target that aligns the two boxes but maintains the layout shape.
			*/
			if (this !== lead && this.layout && shouldAnimatePositionOnly(this.options.animationType, this.layout.layoutBox, layout.layoutBox)) {
				const { layoutBox } = this.layout;
				const leadTarget = target;
				target = this.target || createBox();
				alignAxis(target.x, leadTarget.x, layoutBox.x);
				alignAxis(target.y, leadTarget.y, layoutBox.y);
			}
			copyBoxInto(targetWithTransforms, target);
			/**
			* Apply the latest user-set transforms to the targetBox to produce the targetBoxFinal.
			* This is the final box that we will then project into by calculating a transform delta and
			* applying it to the corrected box.
			*/
			transformBox(targetWithTransforms, latestValues);
			/**
			* Update the delta between the corrected box and the final target box, after
			* user-set transforms are applied to it. This will be used by the renderer to
			* create a transform style that will reproject the element from its layout layout
			* into the desired bounding box.
			*/
			calcBoxDelta(this.projectionDeltaWithTransform, this.layoutCorrected, targetWithTransforms, latestValues);
		}
		registerSharedNode(layoutId, node) {
			if (!this.sharedNodes.has(layoutId)) {
				this.sharedNodes.set(layoutId, new NodeStack());
				this.stacksChanged++;
			}
			this.sharedNodes.get(layoutId).add(node);
			const config = node.options.initialPromotionConfig;
			node.promote({
				transition: config?.transition,
				preserveFollowOpacity: config?.shouldPreserveFollowOpacity ? config.shouldPreserveFollowOpacity(node) : void 0
			});
		}
		isLead() {
			const stack = this.getStack();
			return stack ? stack.lead === this : true;
		}
		getLead() {
			return this.getStack()?.lead || this;
		}
		getPrevLead() {
			return this.getStack()?.prevLead;
		}
		getStack() {
			const { layoutId } = this.options;
			if (!layoutId) return;
			const { root } = this;
			const key = root.stacksChanged + ":" + layoutId;
			if (this.stackFor !== key) {
				this.stack = root.sharedNodes.get(layoutId);
				this.stackFor = key;
			}
			return this.stack;
		}
		promote({ needsReset, transition, preserveFollowOpacity } = {}) {
			this.getStack()?.promote(this, preserveFollowOpacity);
			if (needsReset) {
				this.projectionDelta = void 0;
				this.needsReset = true;
			}
			if (transition) this.setOptions({ transition });
		}
		relegate() {
			return this.getStack()?.relegate(this) || false;
		}
		resetSkewAndRotation() {
			const { visualElement } = this.options;
			if (!visualElement) return;
			/**
			* An unrolled check for rotation values. Most elements don't have any rotation and
			* skipping the loop and new object creation is 50% faster.
			* If there's no distorting values, we don't need to do any more.
			*/
			const { latestValues } = visualElement;
			if (!hasDistortingTransform(latestValues)) return;
			const resetValues = {};
			[
				"z",
				"skew",
				"skewZ",
				...angleTransforms
			].forEach((key) => {
				if (latestValues[key]) {
					resetValues[key] = latestValues[key];
					visualElement.setStaticValue(key, 0);
					if (this.animationValues) this.animationValues[key] = 0;
				}
			});
			visualElement.render();
			for (const key in resetValues) {
				visualElement.setStaticValue(key, resetValues[key]);
				if (this.animationValues) this.animationValues[key] = resetValues[key];
			}
			visualElement.scheduleRender();
		}
		applyProjectionStyles(targetStyle, styleProp) {
			if (!this.instance || this.isSVG) return;
			/**
			* Write a style the projection owns, unless it's what was last
			* written (see `written`).
			*/
			const { written } = this;
			const write = (key, value) => {
				if (written[key] !== value) targetStyle[key] = written[key] = value;
			};
			const lead = this.getLead();
			/**
			* Give this element a layer while it has a projection
			* transform (see layerBudget), and take it away after. An
			* element with a will-change of its own keeps that.
			*/
			const setLayer = (isLayer) => {
				if ((isLayer || this.wroteLayer) && !styleProp?.willChange && !this.latestValues.willChange) {
					this.wroteLayer = isLayer;
					write("willChange", isLayer ? "transform" : "");
				}
			};
			/**
			* Without crossfade, a new lead hides the previous one, as it's
			* usually unmounting. One that gave its layoutId away keeps
			* rendering, so only hide nodes that follow another.
			*/
			if (!this.isVisible && lead !== this) {
				write("visibility", "hidden");
				setLayer();
				return;
			}
			const transformTemplate = this.getTransformTemplate();
			if (this.needsReset) {
				this.needsReset = false;
				write("visibility", "");
				write("opacity", "");
				write("pointerEvents", resolveMotionValue(styleProp?.pointerEvents) || "");
				targetStyle.transform = transformTemplate ? transformTemplate(this.latestValues, "") : "none";
				setLayer();
				return;
			}
			if (!this.projectionDelta || !this.layout || !lead.target) {
				if (this.options.layoutId || this.needsShow) {
					this.needsShow = false;
					write("visibility", "");
					write("opacity", this.latestValues.opacity !== void 0 ? this.latestValues.opacity : 1);
					write("pointerEvents", resolveMotionValue(styleProp?.pointerEvents) || "");
				}
				if (this.hasProjected && !hasTransform(this.latestValues)) {
					targetStyle.transform = transformTemplate ? transformTemplate({}, "") : "none";
					this.hasProjected = false;
				}
				setLayer();
				return;
			}
			write("visibility", "");
			const valuesToRender = lead.animationValues || lead.latestValues;
			let transform = buildProjectionTransform(lead !== this || hasScale(this.latestValues) || has2DTranslate(this.latestValues) ? (this.applyTransformsToTarget(), this.projectionDeltaWithTransform) : this.projectionDelta, this.treeScale, valuesToRender);
			setLayer(transform !== "none" && this.hasLayer);
			if (transformTemplate) transform = transformTemplate(valuesToRender, transform);
			targetStyle.transform = transform;
			const { x, y } = this.projectionDelta;
			write("transformOrigin", `${x.origin * 100}% ${y.origin * 100}% 0`);
			write("opacity", lead.animationValues ? lead === this ? valuesToRender.opacity ?? this.latestValues.opacity ?? 1 : this.preserveOpacity ? this.latestValues.opacity : valuesToRender.opacityExit : lead === this ? valuesToRender.opacity !== void 0 ? valuesToRender.opacity : "" : valuesToRender.opacityExit !== void 0 ? valuesToRender.opacityExit : 0);
			/**
			* Apply scale correction
			*/
			for (const key in scaleCorrectors) {
				if (valuesToRender[key] === void 0) continue;
				const { correct, applyTo, isCSSVariable } = scaleCorrectors[key];
				/**
				* Only apply scale correction to the value if we have an
				* active projection transform. Otherwise these values become
				* vulnerable to distortion if the element changes size without
				* a corresponding layout animation.
				*/
				const corrected = transform === "none" ? valuesToRender[key] : correct(valuesToRender[key], lead);
				if (applyTo) {
					const num = applyTo.length;
					for (let i = 0; i < num; i++) targetStyle[applyTo[i]] = corrected;
				} else if (isCSSVariable) targetStyle.setProperty(key, corrected);
				else targetStyle[key] = corrected;
			}
			/**
			* Disable pointer events on follow components. This is to ensure
			* that if a follow component covers a lead component it doesn't block
			* pointer events on the lead.
			*/
			if (this.options.layoutId) write("pointerEvents", lead === this ? resolveMotionValue(styleProp?.pointerEvents) || "" : "none");
		}
		clearSnapshot() {
			this.resumeFrom = this.snapshot = this.dragSnapshot = this.dragAncestor = void 0;
		}
		resetTree() {
			this.root.nodes.forEach((node) => node.currentAnimation?.stop());
			this.root.nodes.forEach(clearMeasurements);
			this.root.sharedNodes.clear();
			this.root.stacksChanged++;
		}
	};
}
/**
* Add a node to the nodes its root walks on every update and every
* projection frame, if it takes part in layout: it has a layout option, it's
* told its layout will update, or it's an ancestor of a node that does. So a
* component that only animates values costs those walks nothing.
*/
function joinTree(node, force) {
	const { options } = node;
	if (!node.inTree && (force || options.layout || options.layoutId || options.alwaysMeasureLayout || !node.parent || options.visualElement?.getProps().onBeforeLayoutMeasure)) {
		node.inTree = true;
		node.parent && joinTree(node.parent, true);
		if (node.instance) {
			node.root.nodes.add(node);
			/**
			* A node that joins as it's told to update, or as an ancestor
			* of one, has missed the start of an update that's under way.
			*/
			force && node.root.isUpdating && node.resetSkewAndRotation();
		}
	}
}
/**
* Nodes are depth-ordered, so a dragged ancestor's layout is updated before
* its descendants'.
*/
function updateLayout(node) {
	node.updateLayout();
	followDraggedAncestor(node);
}
function notifyLayoutUpdate(node) {
	const snapshot = node.resumeFrom?.snapshot || node.snapshot;
	if (node.isLead() && node.layout && snapshot && node.hasListeners("didUpdate")) {
		const { layoutBox: layout, measuredBox: measuredLayout } = node.layout;
		const { animationType } = node.options;
		const isShared = snapshot.source !== node.layout.source;
		const resizeSnapshot = (box, to) => {
			if (animationType === "size") eachAxis((axis) => {
				const length = calcLength(box[axis]);
				box[axis].min = to[axis].min;
				box[axis].max = box[axis].min + length;
			});
			else if (animationType === "x" || animationType === "y") {
				const snapAxis = animationType === "x" ? "y" : "x";
				copyAxisInto(box[snapAxis], to[snapAxis]);
			} else if (shouldAnimatePositionOnly(animationType, snapshot.layoutBox, layout)) eachAxis((axis) => {
				const length = calcLength(to[axis]);
				box[axis].max = box[axis].min + length;
				/**
				* Ensure relative target gets resized and rerendererd
				*/
				if (node.relativeTarget && !node.currentAnimation) {
					node.isProjectionDirty = true;
					node.relativeTarget[axis].max = node.relativeTarget[axis].min + length;
				}
			});
		};
		const snapshotBox = isShared ? snapshot.measuredBox : snapshot.layoutBox;
		resizeSnapshot(snapshotBox, layout);
		const layoutDelta = createDelta();
		calcBoxDelta(layoutDelta, layout, snapshot.layoutBox);
		const visualDelta = createDelta();
		calcBoxDelta(visualDelta, isShared ? node.applyTransform(measuredLayout, true) : layout, snapshotBox);
		const hasLayoutChanged = !isDeltaZero(layoutDelta);
		let hasRelativeLayoutChanged = false;
		const relativeParent = node.getClosestProjectingParent();
		/**
		* A snapshot from another element is only relative to this node's
		* relativeParent if it's a layoutRoot that contains both. A node can
		* hold one without resumeFrom, when the element it came from changed
		* layoutId but stayed mounted (see switchLayoutId), or a remix
		* layout exit cleared it (see markLayoutExit).
		*/
		if (!isShared || relativeParent?.options.layoutRoot && node.resumeFrom?.path.includes(relativeParent)) {
			/**
			* If the relativeParent is itself resuming from a different element then
			* the relative snapshot is not relavent
			*/
			if (relativeParent && !relativeParent.resumeFrom) {
				const { snapshot: parentSnapshot, layout: parentLayout } = relativeParent;
				if (parentSnapshot && parentLayout) {
					const anchor = node.options.layoutAnchor || void 0;
					/**
					* A shared snapshot includes the transforms of the old
					* element's ancestors below the layoutRoot, as they
					* aren't shared with the new element.
					*/
					const relativeSnapshot = createBox();
					calcRelativePosition(relativeSnapshot, isShared ? node.resumeFrom.applyTransform(snapshot.layoutBox, true, void 0, true, relativeParent.depth + 1) : snapshot.layoutBox, parentSnapshot.layoutBox, anchor);
					const relativeLayout = createBox();
					calcRelativePosition(relativeLayout, layout, parentLayout.layoutBox, anchor);
					/**
					* A shared snapshot is resized in page space, above, so
					* resize it relative to the layoutRoot too.
					*/
					isShared && resizeSnapshot(relativeSnapshot, relativeLayout);
					if (!boxEqualsRounded(relativeSnapshot, relativeLayout)) hasRelativeLayoutChanged = true;
					if (relativeParent.options.layoutRoot) {
						node.relativeTarget = relativeLayout;
						node.relativeTargetOrigin = relativeSnapshot;
						node.relativeParent = relativeParent;
					}
				}
			}
		}
		node.notifyListeners("didUpdate", {
			layout,
			snapshot,
			delta: visualDelta,
			layoutDelta,
			hasLayoutChanged,
			hasRelativeLayoutChanged
		});
	} else if (node.isLead()) node.options.onExitComplete?.();
	/**
	* Clearing transition
	* TODO: Investigate why this transition is being passed in as {type: false } from Framer
	* and why we need it at all
	*/
	node.options.transition = void 0;
}
function propagateDirtyNodes(node) {
	/**
	* Increase debug counter for nodes encountered this frame
	*/
	statsBuffer.countProjection?.(0);
	if (!node.parent) return;
	/**
	* If this node isn't projecting, propagate isProjectionDirty. It will have
	* no performance impact but it will allow the next child that *is* projecting
	* but *isn't* dirty to just check its parent to see if *any* ancestor needs
	* correcting.
	*/
	if (!node.isProjecting()) node.isProjectionDirty = node.parent.isProjectionDirty;
	/**
	* Propagate isSharedProjectionDirty and isTransformDirty
	* throughout the whole tree. A future revision can take another look at
	* this but for safety we still recalcualte shared nodes.
	*/
	node.isSharedProjectionDirty || (node.isSharedProjectionDirty = !!(node.isProjectionDirty || node.parent.isProjectionDirty || node.parent.isSharedProjectionDirty));
	node.isTransformDirty || (node.isTransformDirty = node.parent.isTransformDirty);
}
function cleanDirtyNodes(node) {
	node.isProjectionDirty = node.isSharedProjectionDirty = node.isTransformDirty = false;
}
function clearSnapshot(node) {
	node.clearSnapshot();
}
function clearMeasurements(node) {
	node.clearMeasurements();
}
function forceLayoutMeasure(node) {
	node.isLayoutDirty = true;
	node.updateLayout();
}
function clearIsLayoutDirty(node) {
	node.isLayoutDirty = false;
}
/**
* A dragged node doesn't layout animate, so it jumps to its new layout. Shift
* its descendants' snapshots by the same amount, so they only animate layout
* changes relative to it, rather than lagging behind.
*
* If its drag ended since the snapshot (e.g. drag disabled from onDrag), it
* layout animates again, so its descendants mustn't follow its jump.
*/
function followDraggedAncestor(node) {
	const { snapshot, dragAncestor } = node;
	const to = dragAncestor?.isAnimationBlocked && dragAncestor.layout;
	if (!snapshot || !to || node.resumeFrom || node.isAnimationBlocked) return;
	const from = dragAncestor.dragSnapshot;
	eachAxis((axis) => translateAxis(snapshot.layoutBox[axis], to.layoutBox[axis].min - from.layoutBox[axis].min));
}
/**
* Ready `node`, an ancestor of a node about to be measured: move its
* accelerated transforms to the main thread, reset its transform when
* layouts are measured, and read its scroll.
*/
function prepareAncestor(node) {
	node.shouldResetTransform = true;
	demoteTransforms(node);
	/**
	* Percentage translates resolve against layoutBox dimensions,
	* so ancestors with them must be re-measured after transform reset.
	*/
	if (typeof node.latestValues.x === "string" || typeof node.latestValues.y === "string") node.isLayoutDirty = true;
	node.updateScroll("snapshot");
}
/**
* Measure a dragged node before the DOM changes, as willUpdate() would. Its
* drag follows layout changes that its component doesn't have to render for
* (e.g. it's memoized), by how far it moves from this snapshot. Its last
* layout won't do: it can predate a scroll that its drag has already
* followed, or include transforms of ancestors that this update resets.
*/
function snapshotDragged(node) {
	if (node.isAnimationBlocked && node.layout) {
		node.path.forEach(prepareAncestor);
		demoteTransforms(node);
		node.dragSnapshot = node.measure();
	}
}
/**
* When a node is animation-blocked (e.g. during drag) and its component
* didn't re-render (memoized), willUpdate() is never called so there's
* no snapshot. Use the one startUpdate() took (or, if it took none or the
* node was dragged since, its previous layout) and mark dirty so
* resetTransform/updateLayout/notifyLayoutUpdate process it normally.
*/
function ensureDraggedNodesSnapshotted(node) {
	if (node.isAnimationBlocked && node.layout && !node.isLayoutDirty) {
		node.snapshot = node.dragSnapshot || node.layout;
		node.isLayoutDirty = true;
	}
}
/**
* If a node's relative parent is about to be re-measured but the node isn't
* (e.g. it's in another LayoutGroup), its relative target is out of date.
* If it's layout animating, re-measure it too, so its relative target keeps
* resolving against current layouts. Otherwise its layout is still valid
* relative to its parent, so drop the relative target, and any targetDelta
* left over from a finished animation while an ancestor still animates, to be
* rebuilt from its layout.
*/
function syncRelativeLayout(node) {
	if (node.relativeTarget && node.relativeParent?.isLayoutDirty) {
		if (node.currentAnimation) node.isLayoutDirty = true;
		else {
			node.targetDelta = void 0;
			node.removeRelativeTarget();
		}
	}
}
function resetTransformStyle(node) {
	const { visualElement } = node.options;
	if (visualElement?.getProps().onBeforeLayoutMeasure) visualElement.notify("BeforeLayoutMeasure");
	node.resetTransform();
}
function finishAnimation(node) {
	node.finishAnimation();
	node.targetDelta = node.relativeTarget = node.target = void 0;
	node.isProjectionDirty = true;
}
function resolveTargetDelta(node) {
	node.resolveTargetDelta();
}
function calcProjection(node) {
	node.calcProjection();
}
function resetSkewAndRotation(node) {
	node.resetSkewAndRotation();
}
/**
* Build an axis delta that moves the layout's edges by these offsets (px).
*/
function edgesToDelta(output, delta, layout, min, max) {
	const length = layout.max - layout.min;
	const scale = length ? Math.max(0, (length + max - min) / length) : 1;
	const origin = output.originPoint = delta.originPoint;
	output.origin = delta.origin;
	output.scale = scale;
	output.translate = layout.min + min - (origin + (layout.min - origin) * scale);
}
function mixAxisDeltaLinear(output, delta, p) {
	output.translate = mixNumber(delta.translate, 0, p);
	output.scale = mixNumber(delta.scale, 1, p);
	output.origin = delta.origin;
	output.originPoint = delta.originPoint;
}
function mixAxis(output, from, to, p) {
	output.min = mixNumber(from.min, to.min, p);
	output.max = mixNumber(from.max, to.max, p);
}
function mixBox(output, from, to, p) {
	mixAxis(output.x, from.x, to.x, p);
	mixAxis(output.y, from.y, to.y, p);
}
/**
* Whether the projection can write over a key's style. While an element
* projects, a frame that writes its projection writes these keys first,
* as the projection might have written over them, and no other key.
*/
var isProjectionStyle = (key) => transformProps.has(key) || !!scaleCorrectors[key] || /^(transform|origin|opacity|visibility|pointerEvents)/.test(key);
/**
* The shared animations of the layout animations starting in this frame,
* by the transition their nodes were given. Nodes given the same one, like
* those of one animateLayout(), or none, like a component's, share one.
* Its controls (pause, time, speed) are the clock's, so nodes given
* different transitions don't share one.
*/
var clocks;
function getLayoutClock(key) {
	if (!clocks) {
		clocks = /* @__PURE__ */ new Map();
		/**
		* Start them once every node starting this frame has joined, which
		* they do in this step.
		*/
		frame.update(startLayoutClocks, false, true);
	}
	let ref = clocks.get(key);
	ref || clocks.set(key, ref = {});
	return ref;
}
function startLayoutClocks() {
	const started = clocks;
	clocks = void 0;
	started.forEach((ref) => ref.animation?.start());
}
function hasOpacityCrossfade(node) {
	return node.animationValues?.opacityExit !== void 0;
}
var defaultLayoutTransition = {
	duration: .45,
	ease: [
		.4,
		0,
		.1,
		1
	]
};
/**
* Align an axis to the start of another, keeping the length of a layout axis.
* The length is read first, as output can be the layout axis itself.
*/
function alignAxis(output, from, layout) {
	output.max = calcLength(layout) + (output.min = from.min);
}
function shouldAnimatePositionOnly(animationType, snapshot, layout) {
	return animationType === "position" || animationType === "preserve-aspect" && !isNear(aspectRatio(snapshot), aspectRatio(layout), .2);
}
function checkNodeWasScrollRoot(node) {
	return node !== node.root && node.scroll?.wasRoot;
}
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/projection/node/DocumentProjectionNode.mjs
var DocumentProjectionNode = /* @__PURE__ */ createProjectionNode({
	attachResizeListener: (ref, notify) => addDomEvent(ref, "resize", notify),
	measureScroll: () => {
		const scroll = measureDocumentScroll();
		const { body } = document;
		const style = body && getComputedStyle(body);
		/**
		* Locking scroll with a fixed body and top: -scrollY moves
		* the scroll offset from the document to the body. Keep
		* measuring in page coordinates across lock and unlock.
		*/
		if (style?.position === "fixed") {
			const { left, top } = body.getBoundingClientRect();
			scroll.x || (scroll.x = Math.max(0, parseFloat(style.marginLeft) - left));
			scroll.y || (scroll.y = Math.max(0, parseFloat(style.marginTop) - top));
		}
		return scroll;
	},
	checkIsScrollRoot: () => true
});
// D:/反重力/antigravity/scratch/patter/node_modules/motion-dom/dist/es/projection/node/HTMLProjectionNode.mjs
var HTMLProjectionNode = /* @__PURE__ */ createProjectionNode({
	measureScroll: (instance) => ({
		x: instance.scrollLeft,
		y: instance.scrollTop
	}),
	defaultParent: () => {
		if (!rootProjectionNode.current) {
			const documentNode = new DocumentProjectionNode({});
			documentNode.mount(window);
			documentNode.setOptions({ layoutScroll: true });
			rootProjectionNode.current = documentNode;
		}
		return rootProjectionNode.current;
	},
	resetTransform: (instance, value) => {
		instance.style.transform = value !== void 0 ? value : "none";
	},
	checkIsScrollRoot: (instance) => window.getComputedStyle(instance).position === "fixed"
});
require_jsx_runtime();
var import_react = /* @__PURE__ */ __toESM(require_react(), 1);
/**
* Track whether we've taken any snapshots yet. If not,
* we can safely skip notification of didUpdate.
*
* Difficult to capture in a test but to prevent flickering
* we must set this to true either on update or unmount.
* Running `next-env/layout-id` in Safari will show this behaviour if broken.
*/
var hasTakenAnySnapshot = false;
/**
* The projection node is created with the props from the component's first
* render, so keep these in sync as they can change (or be enabled) later.
*/
var layoutOptions = ({ layout, layoutDependency, layoutAnchor }) => ({
	layout,
	layoutDependency,
	layoutAnchor,
	animationType: typeof layout === "string" ? layout : "both"
});
/**
* Move a mounted node to its new layoutId's stack, as an unmount and remount
* would. Returns a takeover to run once every node in the commit has had the
* chance to change its layoutId.
*/
var switchLayoutId = (projection, layoutId) => {
	const { snapshot } = projection;
	const stack = projection.getStack();
	stack?.remove(projection);
	/**
	* If this node led the old stack (so remove() made it the prevLead of
	* the new lead), the new lead animates from this node's snapshot, which
	* it now holds. Unlike a node that unmounts, this one stays mounted, so
	* unlink them: the new lead mustn't read this node's snapshot after it
	* changes, or stop or share its animation.
	*/
	const lead = stack?.lead;
	if (stack?.prevLead === projection && lead.resumeFrom === projection) lead.resumeFrom = lead.currentAnimation = projection.resumingFrom = void 0;
	projection.options.layoutId = layoutId;
	/**
	* A node that followed another no longer does, so clear the styles
	* that hid it.
	*/
	if (!layoutId) {
		projection.needsShow = true;
		return;
	}
	projection.root.registerSharedNode(layoutId, projection);
	/**
	* Like a mounting node, this one animates from the lead it replaces.
	* But if that lead is still on screen with this layoutId (e.g. an open
	* card moving to another thumbnail), this node is already on screen
	* too, so it takes over instantly: it keeps its own snapshot, and the
	* lead is hidden, as at the end of a crossfade. A lead that left the
	* stack in this commit (e.g. layoutId={selected ? "x" : undefined})
	* is animated from, as is one that's exiting.
	*/
	return () => {
		const { resumeFrom } = projection;
		if (resumeFrom?.isPresent !== false && projection.getStack().members.includes(resumeFrom)) {
			resumeFrom.hide();
			projection.resumeFrom = void 0;
			projection.snapshot = snapshot;
		}
	};
};
/**
* A component's projection node, once it has one that takes part in layout
* updates. A component that fetches the layout feature renders this before
* it arrives, and one with only drag has a node that only measures.
*/
var nodeOf = ({ projection }) => projection?.isMeasureOnly ? void 0 : projection;
/**
* Drives a component's projection node from React's commit. A class, for
* getSnapshotBeforeUpdate: the only point React gives to measure a layout
* before it changes.
*
* A component that fetches the layout feature mounts MeasureLayoutShell
* instead, before this code arrives. Its instances run these methods as
* their own once it has, so the methods use only what both classes have:
* `props`, `node`, `takeOver`, `attach()` and `safeToRemove()`.
*/
var MeasureLayoutWithContext = class extends import_react.Component {
	/**
	* This only mounts projection nodes for components that
	* need measuring, we might want to do it for all components
	* in order to incorporate transforms
	*/
	componentDidMount() {
		this.attach();
	}
	/**
	* Set a projection node up, when this mounts or when the node is made
	* later.
	*/
	attach() {
		const { visualElement, layoutGroup, switchLayoutGroup, layoutId } = this.props;
		const projection = nodeOf(visualElement);
		globalProjectionState.hasEverUpdated = true;
		if (projection && projection !== this.node) {
			this.node = projection;
			layoutGroup.group?.add(projection);
			layoutId && switchLayoutGroup?.register?.(projection);
			if (hasTakenAnySnapshot) projection.root.didUpdate();
			/**
			* Without `layout` or `drag`, this only renders while there's a
			* layoutId, so a mounted node can gain one here.
			*/
			if (projection.options.layoutId !== layoutId) switchLayoutId(projection, layoutId)?.();
			projection.addEventListener("animationComplete", () => this.safeToRemove());
			projection.setOptions({
				...layoutOptions(this.props),
				onExitComplete: () => this.safeToRemove()
			});
		}
	}
	getSnapshotBeforeUpdate(prevProps) {
		const { layoutDependency, layoutId, drag, isPresent } = this.props;
		this.attach();
		const projection = this.node;
		if (!projection) return null;
		/**
		* TODO: We use this data in relegate to determine whether to
		* promote a previous element. There's no guarantee its presence data
		* will have updated by this point - if a bug like this arises it will
		* have to be that we markForRelegation and then find a new lead some other way,
		* perhaps in didUpdate
		*/
		projection.isPresent = isPresent;
		this.takeOver = prevProps.layoutId !== layoutId ? (projection.willUpdate(), switchLayoutId(projection, layoutId)) : void 0;
		projection.setOptions(layoutOptions(this.props));
		hasTakenAnySnapshot = true;
		if (drag || prevProps.layoutDependency !== layoutDependency || layoutDependency === void 0 || prevProps.isPresent !== isPresent) projection.willUpdate();
		else this.safeToRemove();
		if (prevProps.isPresent !== isPresent) {
			if (isPresent) projection.promote();
			else if (!projection.relegate())
 /**
			* If there's another stack member taking over from this one,
			* it's in charge of the exit animation and therefore should
			* be in charge of the safe to remove. Otherwise we call it here.
			*/
			frame.postRender(() => {
				projection.getStack()?.members.length || this.safeToRemove();
			});
		}
		return null;
	}
	componentDidUpdate() {
		const projection = this.node;
		if (projection) {
			this.takeOver?.();
			projection.root.didUpdate();
			microtask.postRender(() => {
				if (!projection.currentAnimation && projection.isLead()) this.safeToRemove();
			});
		}
	}
	componentWillUnmount() {
		const { layoutGroup, switchLayoutGroup: promoteContext } = this.props;
		const projection = this.node;
		hasTakenAnySnapshot = true;
		if (projection) {
			projection.scheduleCheckAfterUnmount();
			layoutGroup.group?.remove(projection);
			promoteContext?.deregister?.(projection);
			this.node = void 0;
		}
	}
	safeToRemove() {
		this.props.safeToRemove?.();
	}
	render() {
		return null;
	}
};
// D:/反重力/antigravity/scratch/patter/node_modules/framer-motion/dist/es/motion/features/layout-fetched.mjs
/**
* The layout feature as a component fetches it. The component has had its
* MeasureLayoutShell from the first render, so this brings the projection
* node and the methods the shell runs.
*/
var layout = { layout: {
	ProjectionNode: HTMLProjectionNode,
	Lifecycle: MeasureLayoutWithContext
} };
export { layout };
