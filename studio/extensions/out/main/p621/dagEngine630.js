"use strict";

/*
 * Patter v6.3.0 (Round 2) — 自动任务拆解与 DAG 编排引擎
 * 借鉴：WorkBuddy 多步骤规划、Kimi Work 集群并行波次、LangGraph 状态图、OpenCode Plan/Build
 * 纯 CommonJS，零外部依赖，可直接接入 decomposePrototype.js 与舰队调度器。
 */

const { randomUUID } = require("node:crypto");

const BUILTIN_TEMPLATES = Object.freeze({
  "research-report": {
    id: "research-report",
    name: "深度调研与报告交付",
    nodes: [
      { id: "scope", title: "拆解调研问题与检索关键词", agent: "native", dependsOn: [], estMinutes: 2 },
      { id: "gather", title: "多源信息检索与原始资料采集", agent: "native", dependsOn: ["scope"], estMinutes: 5 },
      { id: "verify", title: "交叉核验数据与来源引用", agent: "native", dependsOn: ["gather"], estMinutes: 3 },
      { id: "synthesize", title: "撰写结构化报告与可视化表格", agent: "native", dependsOn: ["verify"], estMinutes: 4 }
    ]
  },
  "code-refactor": {
    id: "code-refactor",
    name: "隔离 Worktree 代码重构与回归",
    nodes: [
      { id: "audit", title: "扫描目标模块依赖与风险边界", agent: "claude_cli", dependsOn: [], estMinutes: 3 },
      { id: "plan", title: "生成接口契约与红灯测试用例", agent: "claude_cli", dependsOn: ["audit"], estMinutes: 4 },
      { id: "implement", title: "并行实现模块改动（受限于边界）", agent: "codex_cli", dependsOn: ["plan"], estMinutes: 6 },
      { id: "verify", title: "运行全量回归与静态门禁检查", agent: "native", dependsOn: ["implement"], estMinutes: 3 }
    ]
  },
  "multi-file-batch": {
    id: "multi-file-batch",
    name: "本机多文件批量处理与汇总",
    nodes: [
      { id: "inventory", title: "扫描授权目录建立文件清单", agent: "native", dependsOn: [], estMinutes: 2 },
      { id: "transform", title: "按规则批量清洗/转换文件", agent: "codex_cli", dependsOn: ["inventory"], estMinutes: 5 },
      { id: "summary", title: "生成校验汇总表与异常清单", agent: "native", dependsOn: ["transform"], estMinutes: 2 }
    ]
  }
});

function nodeId(raw) {
  if (typeof raw !== "string" || !raw.trim()) throw new Error("存在缺少有效 id 的节点");
  return raw.trim();
}

function validateAndScheduleDag(nodes) {
  if (!Array.isArray(nodes) || nodes.length === 0 || nodes.length > 24) {
    throw new Error("DAG 节点数量必须在 1 到 24 之间");
  }
  const byId = new Map();
  for (const n of nodes) {
    const id = nodeId(n?.id);
    if (byId.has(id)) {
      throw new Error(`存在重复节点 id: ${id}`);
    }
    byId.set(id, {
      id,
      title: String(n.title || n.id).trim(),
      agent: String(n.agent || "native").trim(),
      dependsOn: Array.isArray(n.dependsOn) ? [...new Set(n.dependsOn.map(nodeId))] : [],
      estMinutes: Math.max(1, Number(n.estMinutes) || 2),
      modelOverride: n.modelOverride ? String(n.modelOverride).trim() : null
    });
  }

  const inDegree = new Map();
  const adj = new Map();
  for (const [id, node] of byId.entries()) {
    inDegree.set(id, 0);
    adj.set(id, []);
  }
  for (const [id, node] of byId.entries()) {
    for (const dep of node.dependsOn) {
      if (!byId.has(dep)) {
        throw new Error(`节点 ${id} 依赖了不存在的节点 ${dep}`);
      }
      if (dep === id) {
        throw new Error(`节点 ${id} 不能自依赖`);
      }
      adj.get(dep).push(id);
      inDegree.set(id, inDegree.get(id) + 1);
    }
  }

  // Kahn's algorithm producing parallel execution waves
  const waves = [];
  let frontier = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) frontier.push(id);
  }
  frontier.sort();

  let visited = 0;
  const earliestFinish = new Map();
  const prevOnCritical = new Map();

  while (frontier.length > 0) {
    waves.push([...frontier]);
    const next = [];
    for (const id of frontier) {
      visited++;
      const node = byId.get(id);
      let maxDepFinish = 0;
      let criticalParent = null;
      for (const dep of node.dependsOn) {
        const depFinish = earliestFinish.get(dep) || 0;
        if (depFinish > maxDepFinish) {
          maxDepFinish = depFinish;
          criticalParent = dep;
        }
      }
      earliestFinish.set(id, maxDepFinish + node.estMinutes);
      prevOnCritical.set(id, criticalParent);

      for (const child of adj.get(id)) {
        const deg = inDegree.get(child) - 1;
        inDegree.set(child, deg);
        if (deg === 0) next.push(child);
      }
    }
    next.sort();
    frontier = next;
  }

  if (visited !== byId.size) {
    throw new Error("检测到任务依赖环路，请移除循环依赖后重试");
  }

  // Reconstruct critical path
  let endNode = null;
  let totalCriticalMinutes = 0;
  for (const [id, finish] of earliestFinish.entries()) {
    if (finish > totalCriticalMinutes) {
      totalCriticalMinutes = finish;
      endNode = id;
    }
  }
  const criticalPath = [];
  let cursor = endNode;
  while (cursor) {
    criticalPath.unshift(cursor);
    cursor = prevOnCritical.get(cursor);
  }

  return {
    nodeCount: byId.size,
    waves,
    maxParallelism: Math.max(...waves.map((w) => w.length)),
    criticalPath,
    estimatedMinutes: totalCriticalMinutes,
    nodes: Array.from(byId.values())
  };
}

function reviseDraft(draft, revision) {
  if (!draft || !Array.isArray(draft.nodes)) {
    throw new Error("无效的拆解草案");
  }
  const rev = revision && typeof revision === "object" ? revision : {};
  const removeSet = new Set(Array.isArray(rev.removeNodeIds) ? rev.removeNodeIds.map(nodeId) : []);
  const reassign = new Map(Object.entries(rev.reassign || {}).map(([id, agent]) => [nodeId(id), agent]));
  const retained = deps => Array.isArray(deps) ? deps.map(nodeId).filter(id => !removeSet.has(id)) : [];
  const addNodes = Array.isArray(rev.addNodes) ? rev.addNodes : [];

  const updated = draft.nodes
    .map(n => ({...n, id: nodeId(n?.id)}))
    .filter((n) => !removeSet.has(n.id))
    .map((n) => ({
      ...n,
      agent: reassign.get(n.id) || n.agent,
      dependsOn: retained(n.dependsOn)
    }));

  for (const added of addNodes) {
    updated.push({
      id: added.id === undefined ? `step_${randomUUID().slice(0, 6)}` : nodeId(added.id),
      title: added.title || "新增子任务",
      agent: added.agent || "native",
      dependsOn: retained(added.dependsOn),
      estMinutes: added.estMinutes || 2
    });
  }

  const schedule = validateAndScheduleDag(updated);
  return {
    ...draft,
    revision: (Number(draft.revision) || 1) + 1,
    updatedAt: Date.now(),
    nodes: schedule.nodes,
    schedule
  };
}

function createDraftFromTemplate(templateId, goal) {
  const tpl = BUILTIN_TEMPLATES[templateId];
  if (!tpl) throw new Error(`未知模板: ${templateId}`);
  const schedule = validateAndScheduleDag(tpl.nodes);
  return {
    draftId: randomUUID(),
    templateId: tpl.id,
    goal: String(goal || tpl.name).trim(),
    revision: 1,
    createdAt: Date.now(),
    nodes: schedule.nodes,
    schedule
  };
}

module.exports = {
  BUILTIN_TEMPLATES,
  validateAndScheduleDag,
  reviseDraft,
  createDraftFromTemplate
};
