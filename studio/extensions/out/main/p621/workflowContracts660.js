"use strict";

/**
 * Patter v6.6.0 — Workflow DSL Validator, Node Contracts & Safe Expression Resolver
 * Inspired by Dify DSL 0.7.0 static graph checks and n8n CVE-2025-68613 zero-eval hardening.
 */

const DSL_VERSION = "patter-workflow/0.7.0";

const FORBIDDEN_PATH_SEGMENTS = new Set(["__proto__", "constructor", "prototype"]);

const NODE_REGISTRY = Object.freeze({
  start: {
    kind: "start",
    label: "触发入口",
    outputHandles: ["default"],
    declaredOutputs: ["query", "payload"],
    configSchema: {
      triggerMode: { type: "enum", values: ["manual", "schedule", "event"], default: "manual" }
    }
  },
  llm: {
    kind: "llm",
    label: "大模型节点",
    outputHandles: ["default"],
    declaredOutputs: ["text", "json"],
    configSchema: {
      model: { type: "string", required: true },
      promptTemplate: { type: "string", required: true },
      stripThinkTags: { type: "boolean", default: true }
    }
  },
  agent: {
    kind: "agent",
    label: "多智能体节点",
    outputHandles: ["default"],
    declaredOutputs: ["result", "artifacts"],
    configSchema: {
      agentId: { type: "string", required: true },
      taskPrompt: { type: "string", required: true },
      sandboxMode: { type: "enum", values: ["task-only", "read-only"], default: "task-only" }
    }
  },
  if_else: {
    kind: "if_else",
    label: "条件分支",
    outputHandles: ["true", "false"],
    declaredOutputs: ["matched", "branch"],
    configSchema: {
      selector: { type: "string", required: true },
      operator: { type: "enum", values: ["equals", "contains", "truthy", "gt", "lt"], default: "truthy" },
      compareValue: { type: "any", required: false }
    }
  },
  tool: {
    kind: "tool",
    label: "工具 / MCP 节点",
    outputHandles: ["default"],
    declaredOutputs: ["data", "status"],
    configSchema: {
      toolName: { type: "string", required: true },
      providerType: { type: "enum", values: ["builtin", "mcp", "local-skill"], default: "builtin" },
      wrapUntrusted: { type: "boolean", default: true }
    }
  },
  memory_read: {
    kind: "memory_read",
    label: "长期记忆检索",
    outputHandles: ["default"],
    declaredOutputs: ["items", "summary"],
    configSchema: {
      namespace: { type: "string", default: "global" },
      queryTemplate: { type: "string", required: true },
      limit: { type: "number", default: 5 }
    }
  },
  human_input: {
    kind: "human_input",
    label: "人工审批节点",
    outputHandles: ["approved", "rejected"],
    declaredOutputs: ["decision", "comment"],
    configSchema: {
      promptTitle: { type: "string", required: true },
      requireReasonOnReject: { type: "boolean", default: true }
    }
  },
  end: {
    kind: "end",
    label: "终态输出",
    outputHandles: [],
    declaredOutputs: [],
    configSchema: {
      outputs: { type: "array", required: true }
    }
  }
});

/**
 * Safe zero-eval property lookup blocking prototype pollution / Node context escape.
 */
function lookupSafePath(contextMap, pathStr) {
  const parts = String(pathStr || "").split(".").filter(Boolean);
  if (parts.length < 2) {
    return { found: false, value: undefined, blocked: false };
  }
  for (const seg of parts) {
    if (FORBIDDEN_PATH_SEGMENTS.has(seg)) {
      return { found: false, value: undefined, blocked: true };
    }
  }
  let cur = contextMap;
  for (const seg of parts) {
    if (cur == null || typeof cur !== "object" || !Object.prototype.hasOwnProperty.call(cur, seg)) {
      return { found: false, value: undefined, blocked: false };
    }
    cur = cur[seg];
  }
  return { found: true, value: cur, blocked: false };
}

/**
 * Resolves {{#nodeId.field#}} template strings strictly without eval / Function.
 */
function resolveSafeExpression(template, contextMap) {
  const raw = String(template == null ? "" : template);
  const unresolved = [];
  const blocked = [];
  const resolved = raw.replace(/\{\{#([^#]+)#\}\}/g, (full, expr) => {
    const trimmed = String(expr || "").trim();
    const res = lookupSafePath(contextMap || {}, trimmed);
    if (res.blocked) {
      blocked.push(trimmed);
      return full;
    }
    if (!res.found) {
      unresolved.push(trimmed);
      return full;
    }
    return typeof res.value === "object" ? JSON.stringify(res.value) : String(res.value);
  });
  return {
    text: resolved,
    unresolved,
    blocked,
    ok: unresolved.length === 0 && blocked.length === 0
  };
}

/**
 * Strips model reasoning tags (<think>...</think>) before passing outputs downstream.
 */
function sanitizeModelOutput(text) {
  return String(text == null ? "" : text)
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim();
}

/**
 * Strict static validator for Patter Workflow DSL (Dify 0.7.0 inspired).
 */
function validateWorkflowDsl(dsl) {
  const errors = [];
  const warnings = [];

  if (!dsl || typeof dsl !== "object") {
    return { valid: false, errors: ["DSL must be a non-null object"], warnings };
  }
  if (typeof dsl.version !== "string" || !dsl.version.startsWith("patter-workflow/")) {
    errors.push(`Unsupported or missing DSL version: ${dsl.version}`);
  }
  const graph = dsl.graph;
  if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
    return { valid: false, errors: ["DSL must contain graph.nodes[] and graph.edges[]"], warnings };
  }

  const nodeMap = new Map();
  const startNodes = [];
  const endNodes = [];

  for (const node of graph.nodes) {
    if (!node || typeof node.id !== "string" || !/^[A-Za-z0-9_]{1,50}$/.test(node.id)) {
      errors.push(`Invalid node id (must match ^[A-Za-z0-9_]{1,50}$): ${node && node.id}`);
      continue;
    }
    if (nodeMap.has(node.id)) {
      errors.push(`Duplicate node id: ${node.id}`);
      continue;
    }
    if (typeof node.kind !== "string" || !Object.hasOwn(NODE_REGISTRY, node.kind)) {
      errors.push(`Unknown node kind "${node.kind}" on node "${node.id}"`);
      continue;
    }
    nodeMap.set(node.id, node);
    if (node.kind === "start") startNodes.push(node);
    if (node.kind === "end") endNodes.push(node);
  }

  if (startNodes.length !== 1) {
    errors.push(`Workflow must have exactly 1 start node, found ${startNodes.length}`);
  }
  if (endNodes.length < 1) {
    errors.push("Workflow must have at least 1 end node");
  }

  // Unique terminal output variable names across all end nodes (Dify import rule)
  const terminalVars = new Set();
  for (const endNode of endNodes) {
    const outputs = (endNode.config && Array.isArray(endNode.config.outputs)) ? endNode.config.outputs : [];
    if (outputs.length === 0) {
      errors.push(`End node "${endNode.id}" must declare at least one output variable`);
    }
    for (const out of outputs) {
      const varName = out && typeof out.variable === "string" ? out.variable.trim() : "";
      if (!varName) {
        errors.push(`End node "${endNode.id}" has an output with empty variable name`);
      } else if (terminalVars.has(varName)) {
        errors.push(`Duplicate terminal output variable "${varName}" across end nodes`);
      } else {
        terminalVars.add(varName);
      }
    }
  }

  // Edge validation + adjacency list + in-degree for Kahn cycle check
  const adj = new Map();
  const inDegree = new Map();
  for (const id of nodeMap.keys()) {
    adj.set(id, []);
    inDegree.set(id, 0);
  }

  for (const edge of graph.edges) {
    if (!edge || !nodeMap.has(edge.source) || !nodeMap.has(edge.target)) {
      errors.push(`Edge references missing node: ${edge && edge.source} -> ${edge && edge.target}`);
      continue;
    }
    if (edge.source === edge.target) {
      errors.push(`Self-loop detected on node "${edge.source}"`);
      continue;
    }
    const srcNode = nodeMap.get(edge.source);
    const spec = NODE_REGISTRY[srcNode.kind];
    const handle = edge.sourceHandle || "default";
    if (spec.outputHandles.length > 0 && !spec.outputHandles.includes(handle)) {
      errors.push(`Invalid sourceHandle "${handle}" for node "${edge.source}" (${srcNode.kind})`);
    }
    adj.get(edge.source).push(edge.target);
    inDegree.set(edge.target, (inDegree.get(edge.target) || 0) + 1);
  }

  for (const [id, node] of nodeMap) {
    if (node.kind === "end" && adj.get(id).length) errors.push(`End node "${id}" cannot have outgoing edges`);
    if (node.kind !== "end" && !adj.get(id).length) errors.push(`Non-terminal node "${id}" has no outgoing edge`);
  }

  // Cycle detection (Kahn's topological sort)
  const queue = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }
  const topoOrder = [];
  while (queue.length > 0) {
    const cur = queue.shift();
    topoOrder.push(cur);
    for (const nxt of adj.get(cur) || []) {
      const nextDeg = inDegree.get(nxt) - 1;
      inDegree.set(nxt, nextDeg);
      if (nextDeg === 0) queue.push(nxt);
    }
  }
  if (topoOrder.length !== nodeMap.size) {
    errors.push("Cycle detected in workflow graph");
  }

  // Reachability from start node
  if (startNodes.length === 1) {
    const visited = new Set();
    const stack = [startNodes[0].id];
    while (stack.length > 0) {
      const cur = stack.pop();
      if (visited.has(cur)) continue;
      visited.add(cur);
      for (const nxt of adj.get(cur) || []) {
        if (!visited.has(nxt)) stack.push(nxt);
      }
    }
    for (const id of nodeMap.keys()) {
      if (!visited.has(id)) {
        errors.push(`Unreachable node detected: "${id}"`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    topoOrder
  };
}

module.exports = {
  DSL_VERSION,
  NODE_REGISTRY,
  lookupSafePath,
  resolveSafeExpression,
  sanitizeModelOutput,
  validateWorkflowDsl
};
