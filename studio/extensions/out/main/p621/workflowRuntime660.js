"use strict";

/**
 * Patter v6.6.0 — Visual Workflow Execution Engine & Builtin Template Library
 * Combines n8n immutable item pipeline + pairedItem lineage, Dify branch handles,
 * TRAE Lakeview execution trace, and v6.5.0 sandboxGuard650 untrusted-input wrapping.
 */

const {
  DSL_VERSION,
  lookupSafePath,
  resolveSafeExpression,
  sanitizeModelOutput,
  validateWorkflowDsl
} = require("./workflowContracts660");
const { wrapUntrustedInput } = require("./sandboxGuard650");

const WORKFLOW_TEMPLATES = Object.freeze([
  {
    id: "tpl_daily_intel_brief",
    name: "每日竞品与资讯情报简报",
    category: "research",
    version: DSL_VERSION,
    graph: {
      nodes: [
        { id: "start_1", kind: "start", label: "每日触发", config: { triggerMode: "schedule" } },
        { id: "mem_1", kind: "memory_read", label: "读取历史关注点", config: { namespace: "research", queryTemplate: "{{#start_1.query#}}", limit: 5 } },
        { id: "tool_1", kind: "tool", label: "抓取最新动态", config: { toolName: "web_fetch", providerType: "builtin", wrapUntrusted: true } },
        { id: "llm_1", kind: "llm", label: "提炼结构化简报", config: { model: "default", promptTemplate: "结合背景{{#mem_1.summary#}}整理{{#tool_1.data#}}", stripThinkTags: true } },
        { id: "end_1", kind: "end", label: "输出简报", config: { outputs: [{ variable: "brief_markdown", selector: "llm_1.text" }] } }
      ],
      edges: [
        { source: "start_1", target: "mem_1", sourceHandle: "default" },
        { source: "mem_1", target: "tool_1", sourceHandle: "default" },
        { source: "tool_1", target: "llm_1", sourceHandle: "default" },
        { source: "llm_1", target: "end_1", sourceHandle: "default" }
      ]
    }
  },
  {
    id: "tpl_code_review_sandbox",
    name: "多智能体代码审查与审批流",
    category: "engineering",
    version: DSL_VERSION,
    graph: {
      nodes: [
        { id: "start_1", kind: "start", label: "提交补丁", config: { triggerMode: "manual" } },
        { id: "agent_1", kind: "agent", label: "安全与红线审查", config: { agentId: "reviewer", taskPrompt: "审查{{#start_1.query#}}", sandboxMode: "task-only" } },
        { id: "cond_1", kind: "if_else", label: "是否存在高风险", config: { selector: "agent_1.result", operator: "contains", compareValue: "HIGH_RISK" } },
        { id: "human_1", kind: "human_input", label: "人工安全拍板", config: { promptTitle: "检测到高风险变更，是否放行？", requireReasonOnReject: true } },
        { id: "end_safe", kind: "end", label: "自动通过", config: { outputs: [{ variable: "auto_report", selector: "agent_1.result" }] } },
        { id: "end_reviewed", kind: "end", label: "人工审批完成", config: { outputs: [{ variable: "manual_decision", selector: "human_1.decision" }] } }
      ],
      edges: [
        { source: "start_1", target: "agent_1", sourceHandle: "default" },
        { source: "agent_1", target: "cond_1", sourceHandle: "default" },
        { source: "cond_1", target: "human_1", sourceHandle: "true" },
        { source: "cond_1", target: "end_safe", sourceHandle: "false" },
        { source: "human_1", target: "end_reviewed", sourceHandle: "approved" }
      ]
    }
  },
  {
    id: "tpl_multi_channel_content",
    name: "多渠道内容共创流水线",
    category: "content",
    version: DSL_VERSION,
    graph: {
      nodes: [
        { id: "start_1", kind: "start", label: "输入选题", config: { triggerMode: "manual" } },
        { id: "llm_outline", kind: "llm", label: "生成结构大纲", config: { model: "default", promptTemplate: "为{{#start_1.query#}}生成大纲", stripThinkTags: true } },
        { id: "agent_draft", kind: "agent", label: "撰写正文与脚本", config: { agentId: "writer", taskPrompt: "基于{{#llm_outline.text#}}写作", sandboxMode: "task-only" } },
        { id: "end_1", kind: "end", label: "汇总成品", config: { outputs: [{ variable: "final_script", selector: "agent_draft.result" }] } }
      ],
      edges: [
        { source: "start_1", target: "llm_outline", sourceHandle: "default" },
        { source: "llm_outline", target: "agent_draft", sourceHandle: "default" },
        { source: "agent_draft", target: "end_1", sourceHandle: "default" }
      ]
    }
  }
]);

function evaluateCondition(value, operator, compareValue) {
  switch (operator) {
    case "equals":
      return value === compareValue;
    case "contains":
      return String(value == null ? "" : value).includes(String(compareValue == null ? "" : compareValue));
    case "gt":
      return Number(value) > Number(compareValue);
    case "lt":
      return Number(value) < Number(compareValue);
    case "truthy":
    default:
      return Boolean(value);
  }
}

/**
 * Executes a validated workflow DSL with immutable item lineage and Lakeview trace.
 */
async function executeWorkflow(dsl, initialInputs = {}, hooks = {}) {
  const validation = validateWorkflowDsl(dsl);
  if (!validation.valid) {
    return {
      status: "invalid",
      errors: validation.errors,
      outputs: {},
      trace: []
    };
  }

  const nodeMap = new Map(dsl.graph.nodes.map((n) => [n.id, n]));
  const outgoing = new Map();
  for (const n of dsl.graph.nodes) outgoing.set(n.id, []);
  for (const e of dsl.graph.edges) outgoing.get(e.source).push(e);

  const startNode = dsl.graph.nodes.find((n) => n.kind === "start");
  const contextMap = {};
  const activeNodes = new Set([startNode.id]);
  const trace = [];
  const finalOutputs = {};

  for (const nodeId of validation.topoOrder) {
    if (!activeNodes.has(nodeId)) {
      trace.push({ nodeId, kind: nodeMap.get(nodeId).kind, status: "skipped", latencyMs: 0 });
      continue;
    }

    const node = nodeMap.get(nodeId);
    const t0 = Date.now();
    // Immutable envelope (n8n pattern)
    const inputSnapshot = Object.freeze({ ...initialInputs });
    let nodeOutput = {};
    let selectedHandle = "default";

    try {
      if (node.kind === "start") {
        nodeOutput = {
          query: inputSnapshot.query || "",
          payload: inputSnapshot.payload || null,
          pairedItem: { item: 0, sourceNode: "trigger" }
        };
      } else if (node.kind === "if_else") {
        const res = lookupSafePath(contextMap, node.config && node.config.selector);
        const matched = evaluateCondition(res.value, node.config && node.config.operator, node.config && node.config.compareValue);
        selectedHandle = matched ? "true" : "false";
        nodeOutput = { matched, branch: selectedHandle, pairedItem: { item: 0, sourceNode: nodeId } };
      } else if (node.kind === "human_input") {
        const resumeDecision = hooks.humanDecisions && Object.hasOwn(hooks.humanDecisions, node.id)
          ? hooks.humanDecisions[node.id] : null;
        if (!resumeDecision || !Object.hasOwn(resumeDecision, "approved") || typeof resumeDecision.approved !== "boolean") {
          trace.push({
            nodeId,
            kind: node.kind,
            status: "paused_for_human",
            promptTitle: (node.config && node.config.promptTitle) || "等待人工确认",
            latencyMs: Date.now() - t0
          });
          return {
            status: "paused_for_human",
            pausedNodeId: node.id,
            checkpoint: { contextMap: { ...contextMap }, pendingNodeId: node.id },
            outputs: finalOutputs,
            trace
          };
        }
        selectedHandle = resumeDecision.approved ? "approved" : "rejected";
        nodeOutput = {
          decision: selectedHandle,
          comment: resumeDecision.comment || "",
          pairedItem: { item: 0, sourceNode: nodeId }
        };
      } else if (node.kind === "end") {
        const decls = (node.config && node.config.outputs) || [];
        for (const decl of decls) {
          const looked = lookupSafePath(contextMap, decl.selector);
          finalOutputs[decl.variable] = looked.found ? looked.value : null;
        }
        nodeOutput = { ...finalOutputs };
      } else {
        // llm / agent / tool / memory_read via pluggable executor hook
        const promptField = node.config && (node.config.promptTemplate || node.config.taskPrompt || node.config.queryTemplate || "");
        const exprRes = resolveSafeExpression(promptField, contextMap);
        if (!exprRes.ok) {
          throw new Error(`Unsafe or unresolved expression on ${node.id}: blocked=[${exprRes.blocked.join(",")}] unresolved=[${exprRes.unresolved.join(",")}]`);
        }
        const handler = hooks.onExecuteNode;
        if (typeof handler !== "function") throw new Error("Workflow executor is not connected");
        const rawOut = await handler(node, exprRes.text, contextMap);

        const cloned = { ...(rawOut || {}) };
        if (node.kind === "llm" && node.config && node.config.stripThinkTags !== false && typeof cloned.text === "string") {
          cloned.text = sanitizeModelOutput(cloned.text);
        }
        if (node.kind === "tool" && node.config && node.config.wrapUntrusted !== false && typeof cloned.data === "string") {
          cloned.data = wrapUntrustedInput(node.config.toolName || node.id, cloned.data);
        }
        cloned.pairedItem = { item: 0, sourceNode: nodeId };
        nodeOutput = cloned;
      }

      contextMap[nodeId] = Object.freeze({ ...nodeOutput });
      trace.push({
        nodeId,
        kind: node.kind,
        status: "succeeded",
        selectedHandle,
        pairedItem: nodeOutput.pairedItem || null,
        latencyMs: Date.now() - t0
      });

      for (const edge of outgoing.get(nodeId) || []) {
        const edgeHandle = edge.sourceHandle || "default";
        if (edgeHandle === selectedHandle) {
          activeNodes.add(edge.target);
        }
      }
    } catch (err) {
      if (node.continueOnFail) {
        contextMap[nodeId] = Object.freeze({ error: err.message, pairedItem: { item: 0, sourceNode: nodeId } });
        trace.push({
          nodeId,
          kind: node.kind,
          status: "failed_continued",
          error: err.message,
          latencyMs: Date.now() - t0
        });
        for (const edge of outgoing.get(nodeId) || []) {
          activeNodes.add(edge.target);
        }
      } else {
        trace.push({
          nodeId,
          kind: node.kind,
          status: "failed",
          error: err.message,
          latencyMs: Date.now() - t0
        });
        return {
          status: "failed",
          failedNodeId: nodeId,
          error: err.message,
          outputs: finalOutputs,
          trace
        };
      }
    }
  }

  return {
    status: "succeeded",
    outputs: finalOutputs,
    trace
  };
}

module.exports = {
  WORKFLOW_TEMPLATES,
  executeWorkflow
};
