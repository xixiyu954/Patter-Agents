// Patter v6.1 · 天青听雨 · 玉兆灵枢
// Shared channel catalogue, provenance rendering and cockpit shell.
// All React elements are created by the host runtime.

type P6WorkerKind = "api" | "codex" | "antigravity";
type P6FleetEngine = "native" | "codex_cli" | "claude_cli";

interface P6ChannelData {
  sites: P6Site[];
  keys: P6ApiKey[];
  groups: P6Group[];
  offers: P6Offer[];
  agents: P6ExternalAgent[];
}

interface P6SourceInfo {
  source: string;
  siteName: string;
  groupName: string;
  multiplier?: number;
  model: string;
  local: boolean;
  hint?: string;
}

interface P6Channel extends P6SourceInfo {
  id: string;
  workerKind: P6WorkerKind;
  siteId: string | null;
  groupId: string | null;
  keyId: string | null;
  agentId?: string;
  protocol: string;
  callable: boolean;
}

interface P6RouteRecord {
  workerKind?: string | null;
  engine?: string | null;
  siteId?: string | null;
  siteName?: string | null;
  groupId?: string | null;
  groupName?: string | null;
  multiplier?: number | null;
  model?: string | null;
  modelId?: string | null;
  resolvedModelId?: string | null;
  agentName?: string | null;
  sourceLabel?: string | null;
}

interface P6ExtendedOffer extends P6Offer {
  groupId?: string | null;
  keyId?: string | null;
  protocol?: string;
  apiProtocol?: string;
  endpoint?: string;
  supportsResponses?: boolean;
}

interface P6RoutePrefill extends P6FleetPrefill {
  channelId?: string;
}

interface P6HostRuntime {
  React: HostReact67;
  jsx: HostJsx67;
  jsxs: HostJsx67;
  Fragment: unknown;
}

type P6Choice = [string, string, boolean?];

function p6StatusText(value: unknown): string {
  const text = value instanceof Error ? value.message : String(value ?? "");
  return text.replace(/(\d+(?:\.\d+)?)\s*ms\b/gi, (_all, n: string) => {
    const seconds = Number(n) / 1000;
    return seconds < 0.01 ? "瞬时" : `${Number(seconds.toFixed(2))} 秒`;
  });
}

async function p6Quiet(fn: () => any): Promise<any> {
  try {
    return await fn();
  } catch {
    return null;
  }
}

function p6AgentKind(agent: P6ExternalAgent): "antigravity" | "codex" | "claude" | "gemini" | "other" {
  const text = `${agent.id} ${agent.name}`.toLowerCase();
  if (/anti[\s_-]*gravity/.test(text)) return "antigravity";
  if (/codex/.test(text)) return "codex";
  if (/claude/.test(text)) return "claude";
  if (/gemini/.test(text)) return "gemini";
  return "other";
}

function p6AgentByKind(
  agents: P6ExternalAgent[],
  kind: "antigravity" | "codex" | "claude" | "gemini"
): P6ExternalAgent | undefined {
  return agents.find((a) => p6AgentKind(a) === kind && a.installed)
    || agents.find((a) => p6AgentKind(a) === kind);
}

function p6EngineName(engine?: string | null): string {
  if (engine === "codex_cli" || engine === "codex") return "本机 Codex CLI";
  if (engine === "claude_cli") return "本机 Claude Code CLI";
  if (engine === "antigravity") return "本机 Antigravity";
  if (engine === "native" || engine === "api") return "内置灵枢 Agent";
  return "执行源未回传";
}

function p6MultiplierLabel(multiplier?: number | null): string {
  if (typeof multiplier !== "number" || !Number.isFinite(multiplier) || multiplier < 0) return "";
  return `${Number(multiplier.toFixed(8))}x`;
}

function p6GroupLabel(groupName: string, multiplier?: number | null): string {
  const factor = p6MultiplierLabel(multiplier);
  const rawName = groupName.trim() || "默认分组";
  // 种子/同步分组名常自带倍率尾巴（如「Pro 账户超稳分组 7x」），剥掉再拼，避免「7x 7x」。
  const name = rawName.replace(/\s*\d+(?:\.\d+)?\s*x$/i, "").trim() || rawName;
  if (factor) return `${name} ${factor}`;
  return /\d+(?:\.\d+)?\s*x$/i.test(rawName) ? rawName : `${name} · 倍率未回传`;
}

// 6.1.2 通道密钥匹配（站点级回退，与主进程 chatService 选 Key 口径一致）：
// 分组绑定密钥优先 → 无分组密钥（同站通用）→ 同站任意启用密钥。
// 中转站 Key 的分组绑定在服务端，本地 group_id 只是记账标签，不作可调用性门。
function p6PickSiteKey(
  siteKeys: Array<{ id: string; groupId: string | null }>,
  groupId: string | null,
  offerKeyId?: string | null
): { id: string; groupId: string | null } | undefined {
  if (offerKeyId) {
    const offered = siteKeys.find((k) => k.id === offerKeyId);
    if (offered) return offered;
  }
  if (groupId) {
    const grouped = siteKeys.find((k) => k.groupId === groupId);
    if (grouped) return grouped;
  }
  return siteKeys.find((k) => !k.groupId) || siteKeys[0];
}

function p6SourceText(info: P6SourceInfo): string {
  const path = info.local
    ? `${info.source} · ${info.siteName || "本地直连"}`
    : `${info.source} · ${info.siteName || "站点未回传"} · ${p6GroupLabel(info.groupName, info.multiplier)}`;
  return `${path} → ${info.model || "模型未回传"}${info.hint ? ` · ${info.hint}` : ""}`;
}

function p6ProtocolLabel(offer?: P6ExtendedOffer): string {
  const raw = `${offer?.protocol || ""} ${offer?.apiProtocol || ""} ${offer?.endpoint || ""}`;
  if (/responses/i.test(raw) || offer?.supportsResponses === true) return "原生 Responses";
  if (/chat|completions/i.test(raw) || offer?.supportsResponses === false) return "Chat";
  return "Responses / Chat · 待确认";
}

function p6ChannelIdentity(
  workerKind: P6WorkerKind,
  siteId: string | null,
  groupId: string | null,
  groupName: string,
  model: string,
  agentId = ""
): string {
  return JSON.stringify([workerKind, siteId, groupId, groupName, model, agentId]);
}

function p6CloudChannels(data: P6ChannelData): P6Channel[] {
  const result: P6Channel[] = [];

  for (const site of data.sites) {
    const siteGroups = data.groups.filter((g) => g.siteId === site.id);
    const siteKeys = data.keys.filter((k) => k.siteId === site.id && k.enabled);
    const siteOffers = data.offers.filter((o) => o.siteId === site.id) as P6ExtendedOffer[];
    const rows = new Map<string, P6Channel>();

    const add = (
      rawModel: string,
      group?: P6Group,
      offer?: P6ExtendedOffer,
      fallback = false
    ) => {
      const model = String(rawModel || "").trim();
      if (!model || /^antigravity(?:-|$)/i.test(model)) return;

      const groupId = group?.id || offer?.groupId || null;
      const groupName = String(offer?.groupName || group?.groupName || "").trim();
      const multiplier = typeof offer?.multiplier === "number" && Number.isFinite(offer.multiplier)
        ? offer.multiplier
        : typeof group?.multiplier === "number" && Number.isFinite(group.multiplier)
          ? group.multiplier
          : undefined;

      const key = p6PickSiteKey(siteKeys, groupId, offer?.keyId) as P6ApiKey | undefined;

      const id = p6ChannelIdentity("api", site.id, groupId, groupName, model);
      const previous = rows.get(id);
      if (previous && !offer) return;
      if (previous && offer && previous.callable && previous.keyId && offer.callable === false) return;

      rows.set(id, {
        id,
        workerKind: "api",
        source: "内置灵枢 Agent",
        siteId: site.id,
        siteName: site.name,
        groupId,
        groupName,
        multiplier,
        model,
        keyId: key?.id || null,
        local: false,
        protocol: p6ProtocolLabel(offer),
        callable: offer?.callable !== false,
        hint: fallback
          ? "默认候选 · 未核实模型目录"
          : offer?.callable === false
            ? "通道暂不可调用"
            : undefined
      });
    };

    for (const offer of siteOffers) {
      const model = String(offer.modelId || "").trim();
      if (!model) continue;

      const exactGroups = offer.groupId
        ? siteGroups.filter((g) => g.id === offer.groupId)
        : offer.groupName
          ? siteGroups.filter((g) => g.groupName === offer.groupName)
          : siteGroups.filter((g) => Array.isArray(g.models) && g.models.includes(model));

      if (exactGroups.length > 0) {
        for (const group of exactGroups) add(model, group, offer);
      } else {
        add(model, undefined, offer);
      }
    }

    for (const group of siteGroups) {
      for (const model of Array.isArray(group.models) ? group.models : []) {
        add(model, group);
      }
    }

    if (rows.size === 0) {
      if (siteGroups.length > 0) {
        for (const group of siteGroups) {
          add("gpt-6.3-astra", group, undefined, true);
        }
      } else {
        add("gpt-6.3-astra", undefined, undefined, true);
      }
    }

    const deduped = new Map<string, P6Channel>();
    for (const channel of rows.values()) {
      const dedupeKey = `${channel.groupName.trim().toLowerCase()}|${channel.model.toLowerCase()}`;
      const existing = deduped.get(dedupeKey);
      if (!existing) { deduped.set(dedupeKey, channel); continue; }
      const score = (c: P6Channel) =>
        Number(Boolean(c.keyId && c.callable)) * 2 + Number(c.callable);
      const better = score(channel) > score(existing)
        || (score(channel) === score(existing)
          && (channel.multiplier ?? Number.POSITIVE_INFINITY) < (existing.multiplier ?? Number.POSITIVE_INFINITY));
      if (better) deduped.set(dedupeKey, channel);
    }

    const ordered = Array.from(deduped.values()).sort((a, b) => {
      const readyA = Number(Boolean(a.keyId && a.callable));
      const readyB = Number(Boolean(b.keyId && b.callable));
      if (readyA !== readyB) return readyB - readyA;
      if (a.model === "gpt-6.3-astra" && b.model !== a.model) return -1;
      if (b.model === "gpt-6.3-astra" && a.model !== b.model) return 1;
      return a.model.localeCompare(b.model);
    });

    result.push(...ordered);
  }

  return result;
}

function p6DefaultChannel(channels: P6Channel[]): P6Channel {
  const ready = channels.filter((c) => c.callable && c.keyId);
  const first = ready.find((c) => c.model === "gpt-6.3-astra")
    || ready[0]
    || channels.find((c) => c.model === "gpt-6.3-astra")
    || channels[0];

  if (first) return first;

  return {
    id: "p6-unconfigured",
    source: "内置灵枢 Agent",
    workerKind: "api",
    siteId: null,
    siteName: "尚未配置中转站",
    groupId: null,
    groupName: "",
    model: "gpt-6.3-astra",
    keyId: null,
    protocol: "Responses / Chat · 待确认",
    callable: false,
    local: false,
    hint: "请先配置中转站与密钥"
  };
}

function p6LocalChannel(agent: P6ExternalAgent, requestedModel: string): P6Channel | null {
  const kind = p6AgentKind(agent);
  if (kind !== "antigravity" && kind !== "codex") return null;

  const model = kind === "antigravity"
    ? "antigravity-local"
    : requestedModel.trim() && !/^antigravity/i.test(requestedModel)
      ? requestedModel.trim()
      : "gpt-6.3-astra";

  return {
    id: p6ChannelIdentity(kind, null, null, "", model, agent.id),
    workerKind: kind,
    source: p6EngineName(kind),
    agentId: agent.id,
    siteId: null,
    siteName: "本地直连",
    groupId: null,
    groupName: "",
    keyId: null,
    model,
    local: true,
    protocol: "本机 CLI",
    callable: agent.installed,
    hint: agent.installed ? "零中转消耗" : "未安装"
  };
}

function p6CodexRelay(channel: P6Channel, agent: P6ExternalAgent): P6Channel {
  return {
    ...channel,
    id: p6ChannelIdentity(
      "codex",
      channel.siteId,
      channel.groupId,
      channel.groupName,
      channel.model,
      agent.id
    ),
    workerKind: "codex",
    source: "本机 Codex CLI",
    agentId: agent.id,
    callable: channel.callable && agent.installed,
    local: false
  };
}

function p6ResolveChannel(
  selected: P6Channel | null,
  channels: P6Channel[],
  agents: P6ExternalAgent[]
): P6Channel {
  if (!selected || selected.id === "p6-unconfigured") return p6DefaultChannel(channels);

  if (selected.local) {
    const agent = agents.find((a) => a.id === selected.agentId);
    const current = agent ? p6LocalChannel(agent, selected.model) : null;
    return current || {
      ...selected,
      keyId: null,
      callable: false,
      hint: "本机智能体已不可用"
    };
  }

  const cloud = channels.find((c) =>
    c.siteId === selected.siteId
    && c.groupId === selected.groupId
    && c.groupName === selected.groupName
    && c.model === selected.model
  );

  if (!cloud) {
    return { ...selected, keyId: null, callable: false, hint: "通道已变更，请重新选择" };
  }

  if (selected.workerKind === "codex") {
    const agent = agents.find((a) => a.id === selected.agentId && a.installed);
    return agent
      ? p6CodexRelay(cloud, agent)
      : { ...selected, keyId: null, callable: false, hint: "Codex CLI 已不可用" };
  }

  return cloud;
}

function p6RouteForRecord(
  record: P6RouteRecord,
  channels: P6Channel[],
  agents: P6ExternalAgent[]
): P6Channel | null {
  const model = String(record.resolvedModelId || record.modelId || record.model || "");
  const kind = record.workerKind || record.engine || "";

  if (kind === "antigravity" || model === "antigravity-local") {
    const agent = p6AgentByKind(agents, "antigravity");
    return agent ? p6LocalChannel(agent, model) : null;
  }

  if ((kind === "codex" || kind === "codex_cli") && !record.siteId && !record.siteName) {
    const agent = p6AgentByKind(agents, "codex");
    return agent ? p6LocalChannel(agent, model) : null;
  }

  const candidates = channels.filter((c) =>
    (!model || c.model === model)
    && (!record.siteId || c.siteId === record.siteId)
    && (!record.siteName || c.siteName === record.siteName)
    && (!record.groupId || c.groupId === record.groupId)
    && (!record.groupName || c.groupName === record.groupName)
  );

  if (!candidates.length) return null;

  const best = candidates.find((c) => c.keyId && c.callable) || candidates[0];
  if (kind === "codex" || kind === "codex_cli") {
    const agent = p6AgentByKind(agents, "codex");
    if (agent) return p6CodexRelay(best, agent);
  }

  return best;
}

function p6DescribeSource(
  record: P6RouteRecord,
  channels: P6Channel[],
  remembered?: P6SourceInfo | null,
  fallbackEngine = ""
): P6SourceInfo {
  const model = String(record.resolvedModelId || record.modelId || record.model || remembered?.model || "");
  const kind = String(record.workerKind || record.engine || fallbackEngine || "");
  const explicitSite = String(record.siteName || "");
  const siteId = String(record.siteId || "");
  const explicitGroup = String(record.groupName || "");

  const matchesRemembered = Boolean(
    remembered
    && (!explicitSite || explicitSite === remembered.siteName)
    && (!explicitGroup || explicitGroup === remembered.groupName)
    && (!model || model === remembered.model)
    && (!kind || p6EngineName(kind) === remembered.source)
    && (!siteId || channels.some((c) => c.siteId === siteId && c.siteName === remembered.siteName))
  );

  const prior = matchesRemembered ? remembered : null;
  const localKind = kind === "antigravity" || kind === "codex"
    || kind === "codex_cli" || kind === "claude_cli";
  const local = model === "antigravity-local"
    || Boolean(prior?.local)
    || (localKind && !siteId && !explicitSite);

  const source = String(
    record.agentName
    || record.sourceLabel
    || (kind ? p6EngineName(kind) : "")
    || prior?.source
    || (model === "antigravity-local" ? "本机 Antigravity" : "")
    || (siteId || explicitSite ? "内置灵枢 Agent" : "执行源未回传")
  );

  if (local) {
    return {
      source,
      siteName: "本地直连",
      groupName: "",
      model: model || "CLI 默认模型",
      local: true,
      hint: prior?.hint || "本机执行"
    };
  }

  const matching = channels.filter((c) =>
    (!model || c.model === model)
    && (!siteId || c.siteId === siteId)
    && (!explicitSite || c.siteName === explicitSite)
    && (!record.groupId || c.groupId === record.groupId)
    && (!explicitGroup || c.groupName === explicitGroup)
  );

  const sites = Array.from(new Set(matching.map((c) => c.siteName)));
  const unique = matching.length === 1 ? matching[0] : null;
  const siteName = explicitSite || prior?.siteName
    || (sites.length === 1 ? sites[0] : "")
    || (sites.length > 1 ? "多站候选 · 未回传" : "站点未回传");

  const knownGroup = explicitGroup || prior?.groupName || unique?.groupName || "";
  const multiplier = typeof record.multiplier === "number"
    ? record.multiplier
    : prior?.multiplier ?? unique?.multiplier;

  return {
    source,
    siteName,
    groupName: knownGroup || (unique && !unique.groupName ? "默认分组" : "分组未回传"),
    multiplier,
    model: model || "模型未回传",
    local: false,
    hint: prior?.hint
      || (!explicitSite && !siteId && unique ? "按模型目录推断" : undefined)
  };
}

function p6ChannelOptionLabel(channel: P6Channel): string {
  if (channel.local) {
    return `[${channel.source} · 本地直连] ${channel.model}`;
  }
  return `[${channel.siteName} · ${p6GroupLabel(channel.groupName, channel.multiplier)}] ${channel.model} · ${channel.keyId ? "密钥就绪" : "待配密钥"}${channel.callable ? "" : " · 暂不可用"}`;
}

function createP6ChannelKit(host: P6HostRuntime) {
  const { React, jsx, jsxs } = host;

  function el(
    tag: string,
    className: string,
    children: unknown,
    extra: Record<string, unknown> = {},
    key?: string
  ): HostElement67 {
    const render = Array.isArray(children) ? jsxs : jsx;
    return render(tag, { className, ...extra, children }, key);
  }

  function div(
    className: string,
    children: unknown,
    extra: Record<string, unknown> = {},
    key?: string
  ): HostElement67 {
    return el("div", className, children, extra, key);
  }

  function btn(
    label: string,
    action: () => unknown,
    variant = "p6-btn--sm",
    disabled = false,
    extra: Record<string, unknown> = {},
    key?: string
  ): HostElement67 {
    return jsx("button", {
      type: "button",
      className: `p6-btn ${variant}`,
      disabled,
      onClick: () => { void action(); },
      ...extra,
      children: label
    }, key);
  }

  function input(
    value: string,
    onChange: (value: string) => void,
    placeholder: string,
    extra: Record<string, unknown> = {}
  ): HostElement67 {
    return jsx("input", {
      className: "p6-input",
      value,
      placeholder,
      "aria-label": placeholder,
      onChange: (e: { target: { value: string } }) => onChange(e.target.value),
      ...extra
    });
  }

  function area(
    value: string,
    onChange: (value: string) => void,
    placeholder: string,
    rows = 2,
    extra: Record<string, unknown> = {}
  ): HostElement67 {
    return jsx("textarea", {
      className: "p6-input",
      value,
      rows,
      placeholder,
      "aria-label": placeholder,
      onChange: (e: { target: { value: string } }) => onChange(e.target.value),
      ...extra
    });
  }

  function pick(
    label: string,
    value: string,
    choices: P6Choice[],
    onChange: (value: string) => void,
    extra: Record<string, unknown> = {}
  ): HostElement67 {
    return jsx("select", {
      className: "p6-select",
      "aria-label": label,
      title: choices.find((c) => c[0] === value)?.[1] || label,
      value,
      onChange: (e: { target: { value: string } }) => onChange(e.target.value),
      ...extra,
      children: choices.map(([id, text, disabled]) =>
        jsx("option", { value: id, disabled: Boolean(disabled), children: text }, id)
      )
    });
  }

  function title(glyph: string, text: string): HostElement67 {
    return div("p6-card__title", [
      el("span", "p6-seal p6-seal--sm", glyph),
      el("span", "", text)
    ]);
  }

  function badges(info: P6SourceInfo, compact = false): HostElement67 {
    return div(`p6-source-line ${compact ? "p6-source-line--compact" : ""}`, [
      el("span", `p6-source-badge ${info.local ? "p6-source-badge--local" : ""}`, info.source),
      el("span", "p6-source-station", info.siteName || "站点未回传"),
      !info.local ? el("span", "p6-source-group p6-num", p6GroupLabel(info.groupName, info.multiplier)) : null,
      el("span", "p6-source-arrow", "→", { "aria-hidden": true }),
      el("span", "p6-source-model p6-num", info.model || "模型未回传"),
      info.hint ? el("span", "p6-source-hint", info.hint) : null
    ], { title: p6SourceText(info) });
  }

  function P6ChannelButton(props: {
    channel: P6Channel;
    expanded: boolean;
    disabled?: boolean;
    compact?: boolean;
    onOpen: (anchor: HTMLElement) => void;
  }): HostElement67 {
    const c = props.channel;
    const ready = c.callable && (c.local || Boolean(c.keyId));

    return jsxs("button", {
      type: "button",
      className: `p6-channel-btn ${props.compact ? "p6-channel-btn--compact" : ""} ${props.expanded ? "is-open" : ""}`,
      "aria-label": `切换智能体与中转通道：${p6SourceText(c)}`,
      "aria-haspopup": "dialog",
      "aria-expanded": props.expanded,
      "aria-controls": props.expanded ? "p6-channel-popover" : undefined,
      disabled: props.disabled,
      title: `${p6SourceText(c)} · ${c.protocol}`,
      onClick: (e: { currentTarget: HTMLElement }) => props.onOpen(e.currentTarget),
      children: [
        el("span", `p6-channel-emblem ${c.local ? "is-local" : ""}`, c.workerKind === "api" ? "灵" : c.workerKind === "codex" ? "C" : "A"),
        el("span", "p6-channel-btn__body", [
          el("span", "p6-channel-btn__top", [
            el("span", "p6-source-badge", c.source),
            el("span", "p6-channel-btn__station", c.local ? "本地直连 · 零中转消耗" : c.siteName)
          ]),
          el("span", "p6-channel-btn__bottom", [
            !c.local ? el("span", "p6-channel-btn__group", p6GroupLabel(c.groupName, c.multiplier)) : null,
            el("strong", "p6-channel-btn__model p6-num", c.model),
            !ready ? el("span", "p6-channel-warning", c.local ? "不可用" : c.keyId ? "暂不可用" : "待配密钥") : null
          ])
        ]),
        el("span", "p6-channel-chevron", props.expanded ? "▾" : "▴", { "aria-hidden": true })
      ]
    });
  }

  function P6ChannelPopover(props: {
    anchor: HTMLElement;
    selected: P6Channel;
    data: P6ChannelData;
    channels: P6Channel[];
    onChoose: (channel: P6Channel) => void;
    onClose: () => void;
    onManageAgents: () => void;
    onAddKey: (siteId: string) => void;
    onAddSite: () => void;
    onTreasury: () => void;
  }): HostElement67 {
    const [query, setQuery] = React.useState("");
    const [tab, setTab] = React.useState<"all" | "cloud" | "local">("cloud");
    const [relayKind, setRelayKind] = React.useState<"api" | "codex">(
      props.selected.workerKind === "codex" && !props.selected.local ? "codex" : "api"
    );
    const [codexModel, setCodexModel] = React.useState(
      props.selected.model === "antigravity-local" ? "gpt-6.3-astra" : props.selected.model
    );

    const panelRef = React.useRef<HTMLElement | null>(null);
    const searchRef = React.useRef<HTMLInputElement | null>(null);

    React.useEffect(() => {
      const panel = panelRef.current;
      const anchor = props.anchor;
      if (!panel) return;

      const nativePanel = panel as HTMLElement & {
        showPopover?: () => void;
        hidePopover?: () => void;
      };

      try {
        if (nativePanel.showPopover) {
          nativePanel.showPopover();
        } else {
          panel.removeAttribute("popover");
        }
      } catch {
        panel.removeAttribute("popover");
      }

      const position = () => {
        if (!anchor.isConnected) {
          props.onClose();
          return;
        }
        const rect = anchor.getBoundingClientRect();
        const width = Math.min(590, Math.max(0, window.innerWidth - 24));
        const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
        const above = Math.max(0, rect.top - 20);
        const below = Math.max(0, window.innerHeight - rect.bottom - 20);
        const up = above >= 340 || above >= below;
        const room = up ? above : below;
        const useViewport = room < 250;

        panel.style.width = `${width}px`;
        panel.style.left = `${left}px`;
        panel.style.right = "auto";
        panel.style.maxHeight = `${Math.max(120, Math.min(660, useViewport ? window.innerHeight - 24 : room))}px`;
        panel.style.top = useViewport ? "12px" : up ? "auto" : `${rect.bottom + 8}px`;
        panel.style.bottom = useViewport ? "auto" : up ? `${window.innerHeight - rect.top + 8}px` : "auto";
        panel.setAttribute("data-placement", up ? "top" : "bottom");
      };

      const outside = (e: Event) => {
        const target = e.target as Node | null;
        if (target && !panel.contains(target) && !anchor.contains(target)) props.onClose();
      };

      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          props.onClose();
          if (anchor.isConnected) anchor.focus();
          return;
        }
        if (e.key !== "Tab") return;
        const focusable = Array.from(panel.querySelectorAll<HTMLElement>(
          "button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex='0']"
        )).filter((node) => node.getClientRects().length > 0);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      };

      position();
      searchRef.current?.focus();
      document.addEventListener("pointerdown", outside, true);
      document.addEventListener("keydown", onKey, true);
      window.addEventListener("resize", position);
      window.addEventListener("scroll", position, true);

      return () => {
        document.removeEventListener("pointerdown", outside, true);
        document.removeEventListener("keydown", onKey, true);
        window.removeEventListener("resize", position);
        window.removeEventListener("scroll", position, true);
        try { nativePanel.hidePopover?.(); } catch {}
      };
    }, [props.anchor]);

    const codex = p6AgentByKind(props.data.agents, "codex");
    const normalized = query.toLowerCase().trim();
    const terms = normalized.split(/\s+/).filter(Boolean);
    const matches = (text: string) => terms.every((t) => text.toLowerCase().includes(t));

    const localAgents = [...props.data.agents]
      .filter((a) => matches(`${a.name} ${a.id} ${a.family || ""} 本机 CLI ${a.installed ? "已安装" : "未安装"} ${a.description || ""}`))
      .sort((a, b) => Number(b.installed) - Number(a.installed));

    const siteSections = props.data.sites.map((site) => ({
      site,
      rows: props.channels.filter((c) =>
        c.siteId === site.id
        && matches(`${c.siteName} ${c.groupName} ${p6MultiplierLabel(c.multiplier)} ${c.model} ${c.protocol} ${c.keyId ? "密钥就绪" : "待配密钥"} 内置灵枢 Agent API 中转云端`)
      )
    })).filter((section) => section.rows.length > 0);

    const localVisible = tab !== "cloud";
    const cloudVisible = tab !== "local";
    const hasResults = (localVisible && localAgents.length > 0)
      || (cloudVisible && siteSections.length > 0);

    return jsxs("section", {
      ref: panelRef,
      id: "p6-channel-popover",
      className: "p6-channel-popover",
      popover: "manual",
      role: "dialog",
      "aria-label": "智能体与中转通道选择",
      "data-testid": "p6-channel-popover",
      children: [
        div("p6-channel-popover__head", [
          title("路", "智能体 × 中转通道"),
          btn("关闭", props.onClose, "p6-btn--xs")
        ]),
        div("p6-channel-popover__search", [
          input(query, setQuery, "搜索智能体、站点、分组、倍率或模型…", {
            ref: searchRef,
            type: "search",
            autoComplete: "off"
          }),
          btn("司库管理", props.onTreasury, "p6-btn--sm")
        ]),
        div("p6-channel-tabs", ([
          ["all", "全部"],
          ["cloud", "中转云端 API"],
          ["local", "本机智能体"]
        ] as Array<["all" | "cloud" | "local", string]>).map(([id, label]) =>
          jsx("button", {
            type: "button",
            className: `p6-channel-tab ${tab === id ? "is-active" : ""}`,
            "aria-pressed": tab === id,
            onClick: () => setTab(id),
            children: label
          }, id)
        ), { "aria-label": "筛选通道类型" }),

        div("p6-channel-popover__scroll", [
          localVisible ? div("p6-channel-section", [
            div("p6-channel-section__head", [
              el("strong", "", `本机外部智能体 (${localAgents.length})`),
              btn("百工技能 ↗", props.onManageAgents, "p6-btn--xs p6-btn--ghost")
            ]),
            localAgents.length === 0 && !normalized
              ? div("p6-channel-empty", "尚未检测到本机智能体，可前往百工技能重新扫描。")
              : null,

            ...localAgents.map((agent) => {
              const kind = p6AgentKind(agent);
              const route = p6LocalChannel(agent, codexModel);
              const selectable = Boolean(route && agent.installed);
              const active = Boolean(
                route && props.selected.local && props.selected.agentId === agent.id
              );
              return div(`p6-channel-row ${active ? "is-selected" : ""}`, [
                jsxs("button", {
                  type: "button",
                  className: "p6-channel-row__main",
                  "aria-pressed": active,
                  onClick: () => {
                    if (route && selectable) props.onChoose(route);
                    else props.onManageAgents();
                  },
                  children: [
                    div("p6-channel-row__title", [
                      el("span", "p6-source-badge p6-source-badge--local", "本机 CLI"),
                      el("strong", "p6-channel-row__model", agent.name),
                      active ? el("span", "p6-channel-current", "✓ 当前") : null
                    ]),
                    div("p6-channel-row__meta", [
                      el("span", agent.installed ? "p6-channel-ready" : "p6-channel-warning", agent.installed ? "已安装" : "未安装"),
                      el("span", "", agent.enabled ? "已启用" : "未启用"),
                      el("span", "", "零中转消耗"),
                      agent.version ? el("span", "p6-num", `v${agent.version}`) : null,
                      !route ? el("span", "", "仅支持百工管理") : null
                    ]),
                    route && kind === "codex" ? el("span", "p6-channel-row__detail", `本地模型：${codexModel.trim() || "gpt-6.3-astra"}`) : null,
                    route && kind === "antigravity" ? el("span", "p6-channel-row__detail", "antigravity-local · 本地直连") : null
                  ]
                }),
                btn(
                  selectable ? "切换" : agent.installed ? "管理" : "安装",
                  () => {
                    if (route && selectable) props.onChoose(route);
                    else props.onManageAgents();
                  },
                  selectable ? "p6-btn--xs p6-btn--primary" : "p6-btn--xs"
                )
              ], {}, agent.id);
            }),

            codex?.installed ? div("p6-channel-codex-model", [
              el("label", "p6-label", "本机 Codex CLI 模型", { htmlFor: "p6-codex-local-model" }),
              input(codexModel, setCodexModel, "填写 Codex CLI 可用模型", {
                id: "p6-codex-local-model",
                className: "p6-input p6-num"
              }),
              el("span", "p6-source-hint", "本机直连不使用中转密钥；模型是否可用由本机 CLI 配置决定。")
            ]) : null
          ]) : null,

          cloudVisible ? div("p6-channel-section", [
            div("p6-channel-section__head", [
              el("strong", "", `中转站模型通道 (${siteSections.reduce((n, s) => n + s.rows.length, 0)})`),
              btn("+ 中转站", props.onAddSite, "p6-btn--xs")
            ]),

            codex?.installed ? div("p6-channel-relay-switch", [
              el("span", "p6-label", "中转执行智能体"),
              div("p6-seg", [
                jsx("button", {
                  type: "button",
                  className: `p6-seg__btn ${relayKind === "api" ? "is-active" : ""}`,
                  onClick: () => setRelayKind("api"),
                  children: "内置灵枢 Agent"
                }),
                jsx("button", {
                  type: "button",
                  className: `p6-seg__btn ${relayKind === "codex" ? "is-active" : ""}`,
                  onClick: () => setRelayKind("codex"),
                  children: "本机 Codex CLI"
                })
              ])
            ]) : null,

            props.data.sites.length === 0 ? div("p6-channel-empty", [
              el("span", "", "尚未配置中转站。"),
              btn("添加中转站", props.onAddSite, "p6-btn--sm p6-btn--primary")
            ]) : null,

            ...siteSections.map(({ site, rows }) =>
              div("p6-channel-site", [
                div("p6-channel-site__head", [
                  el("strong", "", site.name),
                  el("span", "p6-source-hint p6-num", `${rows.length} 个模型通道`),
                  btn("+ 密钥", () => props.onAddKey(site.id), "p6-btn--xs")
                ]),
                ...rows.map((cloud) => {
                  const channel = relayKind === "codex" && codex?.installed
                    ? p6CodexRelay(cloud, codex)
                    : cloud;
                  const active = props.selected.id === channel.id;
                  return div(`p6-channel-row ${active ? "is-selected" : ""}`, [
                    jsxs("button", {
                      type: "button",
                      className: "p6-channel-row__main",
                      disabled: !channel.callable && Boolean(channel.keyId),
                      "aria-pressed": active,
                      title: p6SourceText(channel),
                      onClick: () => props.onChoose(channel),
                      children: [
                        div("p6-channel-row__title", [
                          el("span", "p6-source-badge", channel.source),
                          el("strong", "p6-channel-row__model p6-num", channel.model),
                          active ? el("span", "p6-channel-current", "✓ 当前") : null
                        ]),
                        div("p6-channel-row__meta", [
                          el("span", "p6-source-station", channel.siteName),
                          el("span", "p6-source-group p6-num", p6GroupLabel(channel.groupName, channel.multiplier)),
                          el("span", channel.keyId ? "p6-channel-ready" : "p6-channel-warning", channel.keyId ? "密钥就绪" : "待配密钥"),
                          el("span", "p6-channel-protocol", channel.protocol)
                        ]),
                        channel.hint ? el("span", "p6-channel-row__detail", channel.hint) : null
                      ]
                    }),
                    !channel.keyId
                      ? btn("配密钥", () => props.onAddKey(site.id), "p6-btn--xs")
                      : btn(active ? "已选" : "切换", () => props.onChoose(channel), "p6-btn--xs p6-btn--primary", !channel.callable)
                  ], {}, channel.id);
                })
              ], {}, site.id)
            )
          ]) : null,

          !hasResults && normalized ? div("p6-channel-empty", [
            el("span", "", `没有匹配“${query.trim()}”的通道。`),
            btn("清除搜索", () => setQuery(""), "p6-btn--xs")
          ]) : null
        ]),

        div("p6-channel-popover__foot", [
          el("span", "p6-source-hint", "当前执行通道"),
          badges(props.selected, true)
        ])
      ]
    });
  }

  return { el, div, btn, input, area, pick, title, badges, P6ChannelButton, P6ChannelPopover };
}

function createP6SuzhouCockpit(host: P6HostRuntime) {
  const { React, jsx, jsxs } = host;
  const { div, el, btn, title, badges, P6ChannelButton, P6ChannelPopover } = createP6ChannelKit(host);
  const { P6WaterTank, P6MiniMoonGate, P6MoonGateStage } = createP6Visuals(host);
  const { P6QuickAddModal, P6QuotaCard, P6TreasuryPage } = createP6QuotaViews(host);
  const { P6KanbanPage, P6SkillsAgentsPage, P6WorkbenchOpsPage, P6HistoryDrawer } = createP6SecondaryViews(host);
  const { useP6ApprovalController, P6ApprovalPill, P6ApprovalDrawer } = createP6ApprovalGate(host);
  const { P6OrcaFleetPage } = createP6OrcaFleetView(host);
  const { P6AmbientLayer, useP6AmbientPause, useP6CardCaustic, P6ConduitCanvas } = createP6Motion(host);

  return function P6SuzhouCockpit(props: {
    ecoStatus: Status67 | null;
    muted: boolean;
    onToggleAudio: () => void;
    onOpenGarden: () => void;
    onExitToClassic: () => void;
    motionLevel?: string;
  }): HostElement67 {
    useP6AmbientPause();
    useP6CardCaustic();
    const [activeTab, setActiveTab] = React.useState<P6TabId>("cockpit");
    const [centerView, setCenterView] = React.useState<P6CenterView>("mirror");
    const [showResourceSheet, setShowResourceSheet] = React.useState(false);
    const [historyOpen, setHistoryOpen] = React.useState(false);
    const [modalMode, setModalMode] = React.useState<"site" | "key" | "calibrate" | null>(null);
    const [modalSiteId, setModalSiteId] = React.useState("");

    const [sites, setSites] = React.useState<P6Site[]>([]);
    const [keys, setKeys] = React.useState<P6ApiKey[]>([]);
    const [lots, setLots] = React.useState<P6Lot[]>([]);
    const [groups, setGroups] = React.useState<P6Group[]>([]);
    const [analytics, setAnalytics] = React.useState<P6QuotaAnalytics | null>(null);
    const [conversations, setConversations] = React.useState<P6Conversation[]>([]);
    const [activeConvId, setActiveConvId] = React.useState("");
    const [messages, setMessages] = React.useState<P6Message[]>([]);
    const [tasks, setTasks] = React.useState<P6Task[]>([]);
    const [agents, setAgents] = React.useState<P6ExternalAgent[]>([]);
    const [skills, setSkills] = React.useState<P6Skill[]>([]);
    const [offers, setOffers] = React.useState<P6Offer[]>([]);
    const [gatewayRunning, setGatewayRunning] = React.useState(false);
    const [gatewayPort, setGatewayPort] = React.useState(8787);
    const [appVersion, setAppVersion] = React.useState("6.1.3");
    const [fleetPrefill, setFleetPrefill] = React.useState<P6RoutePrefill | null>(null);

    const [selection, setSelection] = React.useState<P6Channel | null>(null);
    const [channelAnchor, setChannelAnchor] = React.useState<HTMLElement | null>(null);
    const [reasoningEffort, setReasoningEffort] = React.useState("xhigh");
    const [contextBudgetK, setContextBudgetK] = React.useState(1000);
    const [workspacePath, setWorkspacePath] = React.useState("");
    const [draft, setDraft] = React.useState("");

    const [streaming, setStreaming] = React.useState(false);
    const [realVisual, setRealVisual] = React.useState<P6VisualState>("idle");
    const [visualPreview, setVisualPreview] = React.useState<P6VisualState | null>(null);
    const [phaseIndex, setPhaseIndex] = React.useState(-1);
    const [busyAction, setBusyAction] = React.useState(false);
    const [toast, setToast] = React.useState("");
    const [streamError, setStreamError] = React.useState("");

    const readerEndRef = React.useRef<HTMLElement | null>(null);
    const activeConvRef = React.useRef("");
    const toastTimerRef = React.useRef<number | null>(null);
    const userLockedMirrorRef = React.useRef(false);
    const refreshSeq = React.useRef(0);
    const messageSeq = React.useRef(0);
    const runSeq = React.useRef(0);
    const runRef = React.useRef<{
      seq: number;
      conversationId: string;
      channel: P6Channel;
      text: string;
      previousIds: Set<string>;
    } | null>(null);
    const messageSources = React.useRef(new Map<string, P6SourceInfo>());
    const conversationChannels = React.useRef(new Map<string, P6Channel>());
    const taskSources = React.useRef(new Map<string, P6SourceInfo>());
    const fleetSources = React.useRef(new Map<string, P6SourceInfo>());
    const initialBoot = React.useRef(false);
    const mounted = React.useRef(true);

    const data: P6ChannelData = { sites, keys, groups, offers, agents };
    const channelCache = React.useRef<{
      data: P6ChannelData;
      channels: P6Channel[];
    } | null>(null);

    if (!channelCache.current
      || channelCache.current.data.sites !== sites
      || channelCache.current.data.keys !== keys
      || channelCache.current.data.groups !== groups
      || channelCache.current.data.offers !== offers) {
      channelCache.current = { data, channels: p6CloudChannels(data) };
    }

    const channels = channelCache.current.channels;
    const selectedChannel = p6ResolveChannel(selection, channels, agents);
    const selectedWorkerKind = selectedChannel.workerKind;
    const selectedSiteId = selectedChannel.siteId;
    const selectedGroupName = selectedChannel.groupName;
    const selectedModel = selectedChannel.model;
    const activeSite = sites.find((s) => s.id === selectedSiteId) || null;
    const channelReady = selectedChannel.callable
      && (selectedChannel.local || Boolean(selectedChannel.siteId && selectedChannel.keyId));

    const showToast = (msg: string) => {
      if (!mounted.current) return;
      setToast(p6StatusText(msg));
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => setToast(""), 4200);
    };

    const approvalCtrl = useP6ApprovalController(showToast);

    const openModal = (mode: "site" | "key" | "calibrate", siteId = "") => {
      setChannelAnchor(null);
      setModalSiteId(siteId);
      setModalMode(mode);
    };

    const navigate = (tab: P6TabId) => {
      setChannelAnchor(null);
      setActiveTab(tab);
    };

    const chooseChannel = (channel: P6Channel) => {
      if (runRef.current) {
        showToast("当前任务正在执行，请在推演结束后切换通道");
        return;
      }
      setSelection(channel);
      setChannelAnchor(null);
      setStreamError("");
      if (activeConvRef.current) conversationChannels.current.set(activeConvRef.current, channel);
      if (!channel.local && !channel.keyId) {
        showToast(`已选择 ${channel.siteName} · ${channel.model}，请补配对应分组密钥`);
      } else {
        showToast(`已切换：${p6SourceText(channel)}`);
      }
    };

    const toggleChannels = (anchor: HTMLElement) => {
      setChannelAnchor((old) => old === anchor ? null : anchor);
    };

    const handleJumpToFleet = (
      goalText: string,
      mode: "split" | "race" = "split",
      channelId?: string
    ) => {
      setFleetPrefill({
        goal: goalText.trim(),
        repoRoot: workspacePath || undefined,
        mode,
        nonce: Date.now(),
        channelId: channelId || (!selectedChannel.local ? selectedChannel.id : undefined)
      });
      navigate("ops");
    };

    const loadMessages = async (
      convId: string,
      completedRun?: {
        channel: P6Channel;
        text: string;
        previousIds: Set<string>;
      } | null
    ) => {
      const bridge = p6Bridge();
      if (!bridge?.chat?.listMessages || !convId) return;
      const seq = ++messageSeq.current;
      try {
        const list = await bridge.chat.listMessages(convId);
        if (!mounted.current || seq !== messageSeq.current || activeConvRef.current !== convId) return;
        const next: P6Message[] = Array.isArray(list) ? list : [];

        if (completedRun) {
          let start = -1;
          for (let i = next.length - 1; i >= 0; i--) {
            if (next[i].sender === "user" && next[i].content.trim() === completedRun.text
              && !completedRun.previousIds.has(next[i].id)) {
              start = i;
              break;
            }
          }
          if (start >= 0) {
            for (let i = start + 1; i < next.length; i++) {
              const message = next[i];
              if (message.sender === "user") break;
              if (message.sender === "assistant" && !completedRun.previousIds.has(message.id)) {
                messageSources.current.set(`${convId}:${message.id}`, completedRun.channel);
              }
            }
          }
        }
        setMessages(next);
      } catch (e) {
        if (seq === messageSeq.current && activeConvRef.current === convId) {
          showToast(`读取玉简失败：${p6StatusText(e)}`);
        }
      }
    };

    const loadAllData = async () => {
      const bridge = p6Bridge();
      if (!bridge) return;
      const seq = ++refreshSeq.current;

      const [boot, qa, extList, taskList, offerList, gw, upd, skRes] = await Promise.all([
        p6Quiet(() => bridge.bootstrap?.()),
        p6Quiet(() => bridge.quotaPool?.getAnalytics?.()),
        p6Quiet(() => bridge.externalAgents?.list?.()),
        p6Quiet(() => bridge.tasks?.list?.()),
        p6Quiet(() => bridge.offers?.list?.({})),
        p6Quiet(() => bridge.gateway?.status?.()),
        p6Quiet(() => bridge.updater?.getState?.()),
        p6Quiet(() => bridge.skills?.list?.())
      ]);

      if (!mounted.current || seq !== refreshSeq.current) return;

      const rawAgents = Array.isArray(extList) && extList.length > 0
        ? extList
        : Array.isArray(boot?.externalAgents)
          ? boot.externalAgents
          : Array.isArray(extList)
            ? extList
            : null;

      const normalizedAgents: P6ExternalAgent[] = rawAgents
        ? rawAgents.map((a: Record<string, any>) => ({
            id: String(a.manifest?.id || a.id || ""),
            name: String(a.manifest?.name || a.name || a.manifest?.shortName || a.manifest?.id || "智能体"),
            family: String(a.manifest?.category || a.family || ""),
            installed: Boolean(a.installed),
            enabled: Boolean(a.enabled),
            version: a.detectedVersion || a.version || null,
            gatewayConnected: Boolean(a.gatewayConnected),
            installHint: String(a.manifest?.installCommand || a.installHint || ""),
            description: String(a.manifest?.description || a.manifest?.summary || a.description || "")
          })).filter((a: P6ExternalAgent) => Boolean(a.id))
        : [];

      const nextOffers: P6Offer[] = Array.isArray(offerList)
        ? offerList
        : Array.isArray(offerList?.offers)
          ? offerList.offers
          : Array.isArray(boot?.offers)
            ? boot.offers
            : [];

      if (rawAgents) setAgents(normalizedAgents);
      if (Array.isArray(offerList) || Array.isArray(offerList?.offers) || Array.isArray(boot?.offers)) {
        setOffers(nextOffers);
      }

      if (boot) {
        const nextSites: P6Site[] = Array.isArray(boot.sites) ? boot.sites : [];
        const nextKeys: P6ApiKey[] = Array.isArray(boot.apiKeys)
          ? boot.apiKeys
          : Array.isArray(boot.keys) ? boot.keys : [];
        const nextLots: P6Lot[] = Array.isArray(boot.purchaseLots)
          ? boot.purchaseLots
          : Array.isArray(boot.lots) ? boot.lots : [];
        const nextGroups: P6Group[] = Array.isArray(boot.groups) ? boot.groups : [];
        const nextConvs: P6Conversation[] = Array.isArray(boot.conversations) ? boot.conversations : [];

        setSites(nextSites);
        setKeys(nextKeys);
        setLots(nextLots);
        setGroups(nextGroups);
        setConversations(nextConvs);

        if (!initialBoot.current && !runRef.current) {
          initialBoot.current = true;
          const first = nextConvs[0];
          if (first && !activeConvRef.current) {
            activeConvRef.current = first.id;
            setActiveConvId(first.id);
            if (first.reasoningEffort) setReasoningEffort(first.reasoningEffort);
            if (first.contextBudgetK) setContextBudgetK(first.contextBudgetK);
            setWorkspacePath(first.workspacePath || "");
            const bootChannels = p6CloudChannels({
              sites: nextSites,
              keys: nextKeys,
              groups: nextGroups,
              offers: nextOffers,
              agents: normalizedAgents
            });
            const prior = p6RouteForRecord(first, bootChannels, normalizedAgents);
            if (prior) setSelection((old) => old || prior);
            void loadMessages(first.id);
          }
        }
      }

      if (qa) setAnalytics(qa);
      if (Array.isArray(taskList)) setTasks(taskList);
      else if (Array.isArray(taskList?.tasks)) setTasks(taskList.tasks);
      if (gw) {
        setGatewayRunning(Boolean(gw.running));
        if (typeof gw.port === "number") setGatewayPort(gw.port);
      }
      if (upd?.currentVersion) setAppVersion(String(upd.currentVersion).replace(/^v/i, ""));
      if (Array.isArray(skRes?.skills)) setSkills(skRes.skills);
      else if (Array.isArray(skRes)) setSkills(skRes);
    };

    React.useEffect(() => {
      mounted.current = true;
      void loadAllData();
      const poll = window.setInterval(() => {
        if (!document.hidden) void loadAllData();
      }, 8000);
      return () => {
        mounted.current = false;
        refreshSeq.current++;
        messageSeq.current++;
        window.clearInterval(poll);
        if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      };
    }, []);

    React.useEffect(() => {
      const bridge = p6Bridge();
      if (!bridge?.onStream) return;

      const unsub = bridge.onStream((evt: Record<string, any>) => {
        if (!evt || !mounted.current) return;

        const run = runRef.current;
        const cid = String(evt.conversationId || activeConvRef.current || "");
        if (!cid || cid !== activeConvRef.current) return;
        if (run && run.conversationId && cid !== run.conversationId) return;

        if (evt.kind === "delta") {
          if (!run) return;
          setVisualPreview(null);
          setStreaming(true);
          setRealVisual("thinking");
          setPhaseIndex(2);
          if (!userLockedMirrorRef.current) setCenterView("conversation");

          const msgId = String(evt.messageId || `streaming-live-${run.seq}`);
          const delta = String(evt.textDelta || "");
          messageSources.current.set(`${cid}:${msgId}`, run.channel);

          setMessages((prev) => {
            const idx = prev.findIndex((m) => m.id === msgId);
            if (idx >= 0) {
              const copy = [...prev];
              copy[idx] = {
                ...copy[idx],
                content: `${copy[idx].content || ""}${delta}`,
                streaming: true
              };
              return copy;
            }

            return [...prev, {
              id: msgId,
              conversationId: cid,
              sender: "assistant",
              content: delta,
              model: String(evt.model || run.channel.model),
              siteName: evt.siteName || (run.channel.local ? null : run.channel.siteName),
              streaming: true
            }];
          });
        } else if (evt.kind === "complete" || evt.kind === "aborted") {
          if (!run) return;
          runRef.current = null;
          setStreaming(false);
          setRealVisual(evt.kind === "complete" ? "done" : "idle");
          setPhaseIndex(evt.kind === "complete" ? 5 : -1);
          if (evt.kind === "complete" && !userLockedMirrorRef.current) setCenterView("conversation");
          void loadMessages(cid, run);
          void loadAllData();
        }
      });

      return () => { try { unsub?.(); } catch {} };
    }, []);

    React.useEffect(() => {
      if (centerView === "conversation" && readerEndRef.current) {
        // M36 用户上翻时不抢滚：仅当已贴近底部（240px 内）才跟随流式输出
        const scroller = readerEndRef.current.closest(".p6-reader__scroll") as HTMLElement | null;
        const nearBottom = !scroller
          || scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 240;
        if (nearBottom) {
          try { readerEndRef.current.scrollIntoView({ behavior: "auto", block: "end" }); } catch {}
        }
      }
    }, [messages, streaming, centerView]);

    const handleSend = async () => {
      const text = draft.trim();
      if (!text || runRef.current || streaming) return;

      const bridge = p6Bridge();
      if (!bridge?.chat?.sendMessage) {
        showToast("当前环境无法连接聊天服务");
        return;
      }

      const route = selectedChannel;

      if (!route.local && !route.siteId) {
        openModal("site");
        showToast("请先添加一个中转站，或选择已安装的本机智能体");
        return;
      }

      // 站点级回退：通道未绑到具体密钥时，同站任意启用密钥即可发送（不跨站借用）。
      const siteKey = route.local
        ? null
        : p6PickSiteKey(keys.filter((k) => k.siteId === route.siteId && k.enabled), route.groupId, route.keyId);
      if (!route.local && !siteKey) {
        openModal("key", route.siteId || "");
        showToast("所选中转站还没有启用密钥，请先配一把（不跨站借用密钥）");
        return;
      }

      if (!route.callable) {
        showToast(route.hint || "当前通道不可用，请重新选择");
        return;
      }

      if (!route.local) {
        const validKey = keys.some((k) =>
          k.siteId === route.siteId && k.enabled && (!siteKey || k.id === siteKey.id)
        );
        if (!validKey) {
          showToast("所选中转站的密钥已停用或被删除，请重新配置");
          return;
        }
      }

      const run = {
        seq: ++runSeq.current,
        conversationId: activeConvRef.current,
        channel: route,
        text,
        previousIds: new Set(messages.map((m) => m.id))
      };
      runRef.current = run;
      messageSeq.current++;
      setStreamError("");
      setChannelAnchor(null);
      setVisualPreview(null);
      setStreaming(true);
      setRealVisual("thinking");
      setPhaseIndex(0);
      userLockedMirrorRef.current = false;

      const localMessageId = `local-user-${run.seq}-${Date.now()}`;

      try {
        let convId = activeConvRef.current;
        const config = {
          model: selectedModel,
          siteId: route.local ? null : selectedSiteId,
          reasoningEffort,
          contextBudgetK,
          workspacePath: workspacePath || null
        };

        if (!convId) {
          const created = await bridge.chat.createConversation({
            title: text.slice(0, 28),
            ...config
          });
          if (!created?.id) throw new Error("未能取得新会话编号");
          convId = String(created.id);
          if (runRef.current !== run) return;
          activeConvRef.current = convId;
          setActiveConvId(convId);
        } else {
          await bridge.chat.updateConversation(convId, config);
        }

        if (runRef.current !== run) return;
        run.conversationId = convId;
        conversationChannels.current.set(convId, route);

        setMessages((prev) => [...prev, {
          id: localMessageId,
          conversationId: convId,
          sender: "user",
          content: text,
          createdAt: new Date().toISOString()
        }]);
        setDraft("");
        setPhaseIndex(1);

        await bridge.chat.sendMessage({
          conversationId: convId,
          content: text,
          mode: "direct",
          workerKind: selectedWorkerKind,
          siteId: route.local ? null : selectedSiteId,
          keyId: route.local ? null : (siteKey?.id || route.keyId),
          model: selectedWorkerKind === "antigravity" ? "antigravity-local" : selectedModel,
          permissionMode: "auto-edit",
          reasoningEffort,
          contextBudgetK
        });

        if (runRef.current !== run) return;
        runRef.current = null;
        setStreaming(false);
        setRealVisual("done");
        setPhaseIndex(5);
        if (!userLockedMirrorRef.current) setCenterView("conversation");
        await loadMessages(convId, run);
        void loadAllData();
      } catch (e) {
        if (runRef.current !== run) return;
        runRef.current = null;
        const msg = p6StatusText(e);
        setStreamError(msg);
        setDraft((old) => old || text);
        setStreaming(false);
        setRealVisual("idle");
        setPhaseIndex(-1);
        setMessages((prev) => prev
          .filter((m) => m.id !== localMessageId)
          .map((m) => m.streaming ? { ...m, streaming: false } : m));
        showToast(`派发失败：${msg}`);
      }
    };

    const handleAbort = async () => {
      const bridge = p6Bridge();
      const run = runRef.current;
      if (!run) return;

      try {
        if (run.conversationId) {
          if (!bridge?.chat?.abort) throw new Error("中止服务不可用");
          await bridge.chat.abort(run.conversationId);
        }

        if (runRef.current === run) {
          runRef.current = null;
          setStreaming(false);
          setRealVisual("idle");
          setPhaseIndex(-1);
          if (run.conversationId) void loadMessages(run.conversationId, run);
        }
        showToast("已中止当前推演");
      } catch (e) {
        showToast(`中止失败：${p6StatusText(e)}`);
      }
    };

    const handleNewTask = async () => {
      if (runRef.current) {
        showToast("请先结束当前推演");
        return;
      }
      const bridge = p6Bridge();
      if (!bridge?.chat?.createConversation) return;

      try {
        const created = await bridge.chat.createConversation({
          title: "新灵枢任务",
          model: selectedModel,
          siteId: selectedChannel.local ? null : selectedSiteId,
          reasoningEffort,
          contextBudgetK,
          workspacePath: workspacePath || null
        });
        if (!created?.id) throw new Error("未能创建会话");
        const id = String(created.id);
        messageSeq.current++;
        activeConvRef.current = id;
        conversationChannels.current.set(id, selectedChannel);
        setActiveConvId(id);
        setMessages([]);
        setCenterView("mirror");
        setRealVisual("idle");
        setVisualPreview(null);
        setPhaseIndex(-1);
        setStreamError("");
        navigate("cockpit");
        void loadAllData();
      } catch (e) {
        showToast(p6StatusText(e));
      }
    };

    const handleSelectConv = async (convId: string) => {
      if (runRef.current && activeConvRef.current !== convId) {
        showToast("请先结束当前推演再切换会话");
        return;
      }

      const found = conversations.find((c) => c.id === convId);
      const retained = conversationChannels.current.get(convId);

      if (retained) {
        setSelection(retained);
      } else if (found) {
        setSelection(p6RouteForRecord(found, channels, agents));
      }

      if (found) {
        setReasoningEffort(found.reasoningEffort || "xhigh");
        setContextBudgetK(found.contextBudgetK || 1000);
        setWorkspacePath(found.workspacePath || "");
      }

      activeConvRef.current = convId;
      setActiveConvId(convId);
      setStreamError("");
      setVisualPreview(null);
      setRealVisual("idle");
      setPhaseIndex(-1);
      navigate("cockpit");
      setCenterView("conversation");
      if (!runRef.current) {
        setMessages([]);
        await loadMessages(convId);
      }
    };

    const runAction = async (fn: () => Promise<unknown>, refresh = true) => {
      if (busyAction) return;
      setBusyAction(true);
      try {
        await fn();
        if (refresh) await loadAllData();
      } catch (e) {
        showToast(p6StatusText(e));
      } finally {
        setBusyAction(false);
      }
    };

    const handleInspectAll = () => runAction(async () => {
      const bridge = p6Bridge();
      if (!bridge?.inspectAll) throw new Error("巡检服务不可用");
      const res = await bridge.inspectAll();
      showToast(res?.summary || "全站巡检与容灾测速完成");
    });

    const handleSyncSite = (siteId: string) => runAction(async () => {
      const bridge = p6Bridge();
      if (!bridge?.sites?.syncFromSession) throw new Error("余额同步服务不可用");
      const res = await bridge.sites.syncFromSession(siteId);
      showToast(res?.message || (res?.ok ? "余额已同步" : "同步未成功，可手工校准"));
    });

    const handleEnhance = () => runAction(async () => {
      const bridge = p6Bridge();
      if (!bridge?.enhancer?.enhance || !draft.trim()) return;
      const original = draft;
      const res = await bridge.enhancer.enhance({
        conversationId: activeConvRef.current || "draft",
        rawPrompt: original.trim(),
        style: "structured"
      });
      if (res?.enhancedPrompt) {
        setDraft((old) => old === original ? String(res.enhancedPrompt) : old);
        showToast("已完成指令润色与结构化");
      }
    }, false);

    const effectiveVisual: P6VisualState = streaming ? "thinking" : visualPreview ?? realVisual;
    // M02/M05 动效等级：stage67 下发（full/light/essential/static/suspended）；
    // 舰队页并发降 essential；thinking 本身不降级（修正误判反杀）。
    const effectiveMotion = activeTab === "ops" && (props.motionLevel === "full" || props.motionLevel === "light" || !props.motionLevel)
      ? "essential"
      : props.motionLevel || "light";
    const waterPct = p6ComputePoolWaterPercent(analytics);
    const installedAgents = agents.filter((a) => a.installed);
    const sortedAgents = [...agents].sort((a, b) => Number(b.installed) - Number(a.installed));
    const activeConv = conversations.find((c) => c.id === activeConvId);
    const isReading = activeTab === "cockpit" && centerView === "conversation";
    const lastText = messages[messages.length - 1]?.content || "";
    const keyError = /离线工作流|未配置.*密钥|HTTP 401|HTTP 403|NO_ACTIVE_API_KEY/i.test(`${streamError} ${lastText}`);
    const modelOptions = Array.from(new Set([
      "gpt-6.3-astra",
      ...channels.map((c) => c.model),
      ...(!selectedChannel.local ? [selectedModel] : [])
    ]));

    const pulseStatus = streaming
      ? "灵枢推演中"
      : selectedChannel.local
        ? channelReady ? "本机直连" : "本机不可用"
        : !selectedChannel.keyId
          ? "待配密钥"
          : selectedChannel.callable ? "通道就绪" : "通道受限";

    const routeSummary = selectedChannel.local
      ? `${selectedChannel.source} · 本地直连 → ${selectedModel}`
      : `${selectedChannel.source} · ${selectedChannel.siteName} · ${p6GroupLabel(selectedGroupName, selectedChannel.multiplier)} → ${selectedModel}`;

    const preset = (effort: string, budget: number, text: string) => {
      setReasoningEffort(effort);
      setContextBudgetK(budget);
      setDraft((old) => old || text);
    };

    const renderTier = (
      label: string,
      current: string,
      options: Array<[string, string]>,
      value: string,
      change: (next: string) => void
    ) => div("p6-tier-box", [
      div("p6-tier-head", [
        el("span", "", label),
        el("strong", "p6-num", current)
      ]),
      div("p6-seg p6-seg--thumb", [
        el("span", "p6-seg__thumb", "", {
          "aria-hidden": true,
          style: {
            width: `calc(${100 / options.length}% - 3px)`,
            transform: `translateX(${Math.max(0, options.findIndex(([id]) => id === value)) * 100}%)`
          }
        }),
        ...options.map(([id, text]) =>
        jsx("button", {
          type: "button",
          className: `p6-seg__btn ${value === id ? "is-active" : ""}`,
          "aria-pressed": value === id,
          disabled: streaming,
          onClick: () => change(id),
          children: text
        }, id)
        )
      ])
    ]);

    const renderReader = () => el("section", "p6-reader", [
      div("p6-reader__head", [
        div("p6-flex-row p6-reader-route", [
          jsx(P6MiniMoonGate, {
            visualState: effectiveVisual,
            onClick: () => { userLockedMirrorRef.current = true; setCenterView("mirror"); }
          }),
          div("p6-reader-route__body", [
            el("strong", "p6-reader-route__title", activeConv?.title || "当前玉简会话"),
            badges(selectedChannel, true),
            el("span", "p6-source-hint p6-num", `${p6EffortLabel(reasoningEffort)} · ${p6BudgetLabel(contextBudgetK)} · 128K 输出`)
          ])
        ]),
        div("p6-flex-row", [
          btn("复制 MD", async () => {
            if (!activeConvRef.current) return;
            try {
              const md = await p6Bridge()?.chat?.exportMarkdown?.(activeConvRef.current);
              if (!md) throw new Error("未取得可导出的 Markdown");
              await navigator.clipboard.writeText(String(md));
              showToast("已复制整篇 Markdown 到剪贴板");
            } catch (e) {
              showToast(`复制失败：${p6StatusText(e)}`);
            }
          }, "p6-btn--xs"),
          btn("新建", handleNewTask, "p6-btn--xs", streaming)
        ])
      ]),

      div("p6-reader__scroll", [
        messages.length === 0 ? div("p6-channel-empty", [
          el("strong", "", "玉简尚空，静待落笔"),
          el("span", "", "在左侧选择智能体与中转通道，输入指令后点击「落子派发」。")
        ]) : messages.map((message) => {
          const isUser = message.sender === "user";
          const remembered = messageSources.current.get(`${message.conversationId}:${message.id}`);
          const source = p6DescribeSource(message, channels, remembered);

          return el("article", `p6-msg ${isUser ? "p6-msg--user" : ""} ${message.streaming ? "is-streaming" : ""}`, [
            div("p6-msg__meta p6-msg__meta--source", [
              isUser
                ? el("strong", "", "你")
                : message.sender === "assistant"
                  ? badges(source, true)
                  : el("strong", "", message.sender === "system" ? "系统" : message.sender),
              typeof message.costCny === "number" && message.costCny > 0
                ? el("span", "p6-num", p6FmtCny(message.costCny, 4))
                : null,
              message.streaming ? el("span", "p6-channel-ready", "流式凝结中…") : null
            ]),
            div("p6-msg__bubble", [
              isUser
                ? div("", message.content, { style: { whiteSpace: "pre-wrap" } })
                : p6RenderMarkdown(host, message.content),
              message.streaming ? el("span", "p6-stream-caret", "", { "aria-hidden": true }) : null
            ])
          ], {}, message.id);
        }),

        streamError || (!selectedChannel.local && keyError) ? div("p6-route-error", [
          el("span", "", streamError || "检测到中转站密钥缺失或失效，请检查当前通道。"),
          !selectedChannel.local && keyError
            ? btn("立即填入 API Key", () => openModal("key", activeSite?.id || ""), "p6-btn--sm p6-btn--primary")
            : null
        ], { role: "alert" }) : null,
        jsx("div", { ref: readerEndRef })
      ])
    ], { "aria-label": "玉简对话阅读区" });

    const renderCockpit = () => div(`p6-cockpit ${isReading ? "p6-cockpit--reading" : ""}`, [
      div("p6-col-left", [
        el("section", "p6-card", [
          div("p6-hero-banner", [
            div("p6-vertical-seal", "雨过天青"),
            div("p6-hero-text", [
              div("p6-hero-sub", "汝窑天青 · 苏州博物馆几何水镜"),
              el("h1", "p6-hero-h1", "青瓷听雨 · 玉兆灵枢"),
              div("p6-hero-desc", selectedChannel.local
                ? `${selectedChannel.source} · 本地直连 · 不使用中转密钥`
                : `${selectedChannel.protocol} · ${p6EffortLabel(reasoningEffort)}推理 · ${p6BudgetLabel(contextBudgetK)} 上下文`)
            ])
          ]),
          div("p6-tier-grid", [
            renderTier(
              "思考深度",
              `${p6EffortLabel(reasoningEffort)} · ${reasoningEffort}`,
              [["off", "关闭"], ["medium", "均衡"], ["high", "深入"], ["xhigh", "极深"]],
              reasoningEffort,
              setReasoningEffort
            ),
            renderTier(
              "上下文境",
              `${p6BudgetLabel(contextBudgetK)} · 128K出`,
              [["32", "32K"], ["128", "128K"], ["256", "256K"], ["1000", "1M"]],
              String(contextBudgetK),
              (next) => setContextBudgetK(Number(next))
            )
          ]),
          jsx(P6WaterTank, {
            waterPercent: waterPct,
            leftText: `曲水流觞 · 有效输入 ${contextBudgetK >= 1000 ? "864K" : `${Math.round(contextBudgetK * 0.72)}K`} / 总额 ${p6FmtUsd(analytics?.totalBalanceUsd)}`,
            rightLabel: waterPct === null ? "待同步" : `水位 ${waterPct}%`
          })
        ], { "aria-label": "推理与上下文档位控台" }),

        el("section", "p6-card p6-composer-card", [
          div("p6-card__head p6-composer-route-head", [
            title("筹", "运筹 · 玉简台"),
            btn("+ 新简", handleNewTask, "p6-btn--xs", streaming)
          ]),

          jsx("textarea", {
            className: "p6-composer-textarea",
            placeholder: "落笔起意，派发任务——Enter 派发，Shift+Enter 换行…",
            value: draft,
            onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
            onKeyDown: (e: KeyboardEvent & { nativeEvent?: KeyboardEvent }) => {
              if (e.key === "Enter" && !e.shiftKey && !e.isComposing
                && !e.nativeEvent?.isComposing && e.keyCode !== 229) {
                e.preventDefault();
                void handleSend();
              }
            }
          }),

          div("p6-chip-row", [
            btn("深度架构", () => preset("xhigh", 1000, "请对当前项目做深度架构体检与重构方案设计："), "", streaming, { className: "p6-chip" }),
            btn("代码审查", () => preset("high", 256, "请审查以下代码的可靠性、竞态与性能瓶颈："), "", streaming, { className: "p6-chip" }),
            btn("1M 长文研判", () => preset("xhigh", 1000, "请结合全部上下文做长文深度研判与可执行清单："), "", streaming, { className: "p6-chip" }),
            btn("润色指令", handleEnhance, "", busyAction || !draft.trim(), { className: "p6-chip" }),
            btn(workspacePath ? "已挂工作区" : "挂载工作区", async () => {
              try {
                const picked = await p6Bridge()?.workspace?.pickFolder?.();
                if (picked?.path) {
                  setWorkspacePath(String(picked.path));
                  showToast(`已挂载工作区：${picked.path}`);
                }
              } catch (e) { showToast(p6StatusText(e)); }
            }, "", streaming, { className: "p6-chip", title: workspacePath || "选择工作区" }),
            btn("派至 Orca 舰队 ↗", () => handleJumpToFleet(
              draft || "在隔离 Git Worktree 中并行拆解并完成当前研发任务"
            ), "", false, {
              className: "p6-chip p6-chip--accent",
              title: "将当前指令派至多智能体舰队"
            })
          ]),

          div("p6-live-log p6-live-log--route", [
            div("p6-live-log__row", [
              el("span", "p6-live-log__tag", streaming ? "推演" : "静候"),
              el("span", "p6-live-log__text", streamError
                ? `上次派发受阻：${streamError}`
                : streaming
                  ? `正在通过 ${selectedChannel.source} 推演（${p6EffortLabel(reasoningEffort)} · ${p6BudgetLabel(contextBudgetK)}）…`
                  : channelReady
                    ? selectedChannel.local ? "本机智能体已就绪，本次不使用中转额度。" : "所选站点与分组密钥已就绪。"
                    : selectedChannel.hint || "当前通道待配密钥，请点击下方选择器配置。")
            ]),
            div("p6-channel-state-line", [
              el("span", channelReady ? "p6-channel-ready" : "p6-channel-warning",
                selectedChannel.local ? channelReady ? "本机就绪" : "本机不可用"
                  : selectedChannel.keyId ? selectedChannel.callable ? "密钥就绪" : "暂不可用" : "待配密钥"),
              el("span", "p6-channel-protocol", selectedChannel.protocol),
              !selectedChannel.local && selectedChannel.siteId && !selectedChannel.keyId
                ? btn("补配密钥", () => openModal("key", selectedChannel.siteId || ""), "p6-btn--xs")
                : null
            ])
          ]),

          div("p6-composer-foot p6-composer-foot--channels", [
            jsx(P6ChannelButton, {
              channel: selectedChannel,
              expanded: Boolean(channelAnchor),
              disabled: streaming,
              onOpen: toggleChannels
            }),
            div("p6-composer-actions", [
              btn(analytics?.settings?.autoRelayFailover ? "容灾设置 ↗" : "容灾已关 · 设置 ↗",
                () => navigate("treasury"), "p6-btn--sm", false, { title: "配置自动容灾切站与密钥池" }),
              btn("四柱看板", () => navigate("kanban")),
              streaming
                ? btn("中止推演", handleAbort, "p6-btn--danger")
                : btn("落子派发", handleSend, "p6-btn--primary", !draft.trim(), {
                    title: routeSummary,
                    "data-testid": "p6-send-message"
                  })
            ])
          ])
        ], { "aria-label": "运筹玉简台" })
      ]),

      div("p6-col-center", [
        div("p6-stage-top", [
          el("span", "p6-flex-row", [
            el("span", `p6-dot ${effectiveVisual === "idle" ? "p6-dot--muted" : "p6-dot--live"}`, ""),
            el("span", "p6-stage-state-label", effectiveVisual === "thinking"
              ? "灵枢推演 · 五脉齐发"
              : effectiveVisual === "done" ? "玉润落成 · 玉简已结" : "静候听雨 · 玉兆待命", {}, effectiveVisual)
          ]),
          div("p6-flex-row", [
            btn("灵枢视图", () => {
              userLockedMirrorRef.current = true;
              setCenterView("mirror");
            }, `p6-btn--xs ${centerView === "mirror" ? "p6-btn--primary" : "p6-btn--ghost"}`),
            btn(`玉简对话 (${messages.length})`, () => {
              userLockedMirrorRef.current = false;
              setCenterView("conversation");
              if (activeConvRef.current && !runRef.current) void loadMessages(activeConvRef.current);
            }, `p6-btn--xs ${centerView === "conversation" ? "p6-btn--primary" : "p6-btn--ghost"}`),
            isReading ? btn(showResourceSheet ? "收起司库" : "司库/智能体",
              () => setShowResourceSheet((v) => !v), "p6-btn--xs") : null
          ])
        ]),
        centerView === "mirror" ? jsx(P6MoonGateStage, {
          visualState: effectiveVisual,
          isPreview: visualPreview !== null && !streaming,
          contextBudgetK,
          activeModel: selectedModel,
          phaseIndex: visualPreview === "thinking" ? 2 : visualPreview === "done" ? 5 : phaseIndex,
          hasConversation: messages.length > 0,
          onOpenConversation: () => {
            userLockedMirrorRef.current = false;
            setCenterView("conversation");
          },
          onSelectPreview: (state: P6VisualState | null) => setVisualPreview(state)
        }) : renderReader()
      ]),

      !isReading || showResourceSheet ? div("p6-col-right", [
        jsx(P6QuotaCard, {
          analytics,
          sites,
          busy: busyAction,
          onInspectAll: () => { void handleInspectAll(); },
          onSyncSite: (sid: string) => { void handleSyncSite(sid); },
          onOpenTreasury: () => navigate("treasury"),
          onOpenAddSite: () => openModal("site"),
          onOpenAddKey: (sid: string) => openModal("key", sid),
          onOpenCalibrate: (sid: string) => openModal("calibrate", sid)
        }),
        el("section", "p6-card", [
          div("p6-card__head", [
            title("工", "百工 · 智能体矩阵"),
            div("p6-flex-row", [
              el("span", "p6-health-tag p6-num", `${installedAgents.length}/${agents.length} READY`),
              btn("全部 ↗", () => navigate("skills"), "p6-btn--xs p6-btn--ghost")
            ])
          ]),
          div("p6-scroll-list", sortedAgents.length === 0
            ? div("p6-channel-empty", "尚未检测到本机智能体")
            : sortedAgents.slice(0, 6).map((agent) => {
                const route = p6LocalChannel(agent, selectedModel);
                const selectable = Boolean(route && agent.installed);
                return div("p6-agent-row p6-agent-row--interactive", [
                  div("p6-agent-route-label", [
                    el("strong", "", agent.name),
                    el("span", "p6-source-hint", `本机 CLI · ${agent.installed ? "已安装" : "未安装"}${agent.version ? ` · v${agent.version}` : ""}`)
                  ]),
                  btn(selectable
                    ? selectedChannel.local && selectedChannel.agentId === agent.id ? "当前" : "切换"
                    : agent.installed ? "管理" : "安装",
                    () => {
                      if (route && selectable) chooseChannel(route);
                      else navigate("skills");
                    }, "p6-btn--xs", streaming && selectable)
                ], {}, agent.id);
              }))
        ], { "aria-label": "百工智能体矩阵" })
      ], {
        style: isReading && showResourceSheet ? {
          position: "fixed",
          right: 16,
          top: 108,
          bottom: 72,
          width: 340,
          zIndex: 1100,
          background: "rgba(248,251,250,0.98)",
          padding: 10,
          borderRadius: 22,
          border: "1px solid var(--p6-border)",
          boxShadow: "0 18px 48px rgba(24,46,44,0.18)"
        } : undefined
      }) : null
    ]);

    const renderTreasury = () => jsx(P6TreasuryPage, {
      analytics,
      sites,
      keys,
      lots,
      groups,
      busy: busyAction,
      onRefresh: () => { void loadAllData(); },
      onInspectAll: () => { void handleInspectAll(); },
      onSyncSite: (sid: string) => { void handleSyncSite(sid); },
      onProbeSite: (sid: string) => runAction(async () => {
        const res = await p6Bridge()!.sites.probe(sid);
        showToast(res?.message || "探测完成");
      }),
      onOpenLogin: (sid: string) => runAction(async () => {
        await p6Bridge()!.sites.openLoginWindow(sid);
        showToast("已打开中转站隔离登录窗口，登录完成后点击「同步余额」");
      }, false),
      onTestKey: (kid: string) => runAction(async () => {
        const res = await p6Bridge()!.keys.testModels(kid);
        showToast(res?.ok
          ? `密钥连通有效（检测到 ${res.models?.length ?? 0} 个模型）`
          : `测活失败：${res?.message || "请检查密钥"}`);
      }),
      onDeleteKey: (kid: string) => runAction(async () => {
        await p6Bridge()!.keys.delete(kid);
        showToast("已移除 API 密钥");
      }),
      onDeleteSite: (sid: string, name: string) => runAction(async () => {
        await p6Bridge()!.sites.delete(sid);
        showToast(`已删除中转站「${name}」`);
      }),
      onOpenAddSite: () => openModal("site"),
      onOpenAddKey: (sid: string) => openModal("key", sid),
      onOpenCalibrate: (sid: string) => openModal("calibrate", sid),
      onUpdatePoolSettings: (patch: Record<string, unknown>) => runAction(async () => {
        await p6Bridge()!.quotaPool.updateSettings(patch);
        showToast("容灾与选路策略已更新");
      }),
      onAddLot: (sid: string, paidCny: number, receivedUsd: number, note: string) => runAction(async () => {
        await p6Bridge()!.pricing.addLot({ siteId: sid, paidCny, receivedUsd, note });
        showToast(`已入账充值批次 ¥${paidCny} → $${receivedUsd}`);
      })
    });

    const dockTabs: Array<[P6TabId, string]> = [
      ["cockpit", "天青驾驶舱"],
      ["kanban", "四柱看板"],
      ["treasury", "司库额度"],
      ["skills", "百工技能"],
      ["ops", "灵枢舰队"]
    ];

    return div(`p6-shell ${streaming ? "is-streaming" : ""} ${effectiveVisual === "done" ? "is-done" : ""}`, [
      div("p6-titlebar-drag", el("span", "", `Patter · 淅语 v${appVersion} — 天青听雨 · 玉兆灵枢`)),

      jsx("svg", {
        className: "p6-bg-geometry",
        viewBox: "0 0 1440 900",
        preserveAspectRatio: "xMidYMid slice",
        "aria-hidden": true,
        children: jsxs("g", {
          fill: "none",
          stroke: "#2c7a74",
          strokeOpacity: "0.08",
          strokeWidth: "1.2",
          children: [
            jsx("polyline", { points: "0,720 260,540 520,660 880,450 1180,620 1440,480" }),
            jsx("polyline", { points: "0,780 340,620 720,760 1080,560 1440,700" }),
            jsx("circle", { cx: "720", cy: "450", r: "290", strokeOpacity: "0.07" }),
            jsx("circle", { cx: "720", cy: "450", r: "390", strokeOpacity: "0.045", strokeDasharray: "6 10" })
          ]
        })
      }),

      jsx(P6AmbientLayer, {}),
      jsx(P6ConduitCanvas, { visualState: effectiveVisual, motionLevel: effectiveMotion, phaseIndex }),

      el("header", "p6-header", [
        div("p6-header__brand", [
          el("span", `p6-seal ${effectiveVisual === "done" ? "is-stamped" : ""}`, "淅"),
          el("span", "p6-header__title", "淅语 · 天青听雨"),
          el("span", "p6-header__sub", "苏式水镜 · 多智能体灵枢")
        ]),
        div("p6-header__telemetry", [
          el("span", "p6-pill p6-pill--accent", [
            el("span", "p6-dot p6-dot--live", ""),
            "云端直连"
          ], { title: "纯云端直连（本地网关已移除）" }),
          el("span", "p6-pill p6-num", [
            (analytics?.todaySavingCny ?? 0) > 0.001 ? "今日已省 " : "可核实资产 ",
            el("strong", "", (analytics?.todaySavingCny ?? 0) > 0.001
              ? `${p6FmtCny(analytics?.todaySavingCny)} (${analytics?.todaySavingPercent ?? 0}%)`
              : p6FmtCny(analytics?.verifiableAssetCny))
          ]),
          el("span", `p6-pill ${channelReady || streaming ? "p6-pill--accent" : "p6-pill--warn"}`, [
            "灵脉状态 ",
            el("strong", "", pulseStatus)
          ], { title: routeSummary })
        ]),
        div("p6-header__actions", [
          jsx(P6ApprovalPill, {
            count: approvalCtrl.pending.length,
            hasHighRisk: approvalCtrl.pending.some((p: P6PendingApproval) =>
              /merge|discard|command|script/i.test(String(p.payload?.toolName || p.actionType || ""))),
            onClick: () => approvalCtrl.openDrawer()
          }),
          btn(props.muted ? "听雨琴音" : "琴音已启", props.onToggleAudio, "p6-btn--sm", false, { title: "快捷键 Alt+M" }),
          btn("赏雨", props.onOpenGarden, "p6-btn--sm", false, { title: "快捷键 Alt+Z" }),
          btn(`玉简 (${conversations.length})`, () => setHistoryOpen(true)),
          btn("经典视图", props.onExitToClassic, "p6-btn--sm p6-btn--ghost", false, { title: "随时切回旧版经典布局" })
        ])
      ]),

      toast ? div("p6-cockpit-toast", toast, { role: "status", "aria-live": "polite" }) : null,

      el("main", "p6-main p6-view-enter", [
        activeTab === "cockpit" ? renderCockpit() : null,

        activeTab === "kanban" ? jsx(P6KanbanPage, {
          tasks,
          defaultModel: selectedModel,
          selectedChannel,
          channels,
          agents,
          taskSources: taskSources.current,
          onRefresh: () => { void loadAllData(); },
          onToast: showToast,
          onOpenConversation: (cid?: string) => {
            if (cid) void handleSelectConv(cid);
            else navigate("cockpit");
          },
          onSendToFleet: (goal: string, channelId?: string) => handleJumpToFleet(goal, "split", channelId),
          onCompose: (text: string, channel: P6Channel | null, effort?: string, budget?: number) => {
            if (runRef.current) {
              showToast("请先结束当前推演");
              return;
            }
            if (channel) chooseChannel(channel);
            if (effort) setReasoningEffort(effort);
            if (budget) setContextBudgetK(budget);
            setDraft(text);
            navigate("cockpit");
          }
        }) : null,

        activeTab === "treasury" ? renderTreasury() : null,

        activeTab === "skills" ? jsx(P6SkillsAgentsPage, {
          skills,
          agents,
          selectedChannel,
          onSelectAgent: (agent: P6ExternalAgent) => {
            const route = p6LocalChannel(agent, selectedModel);
            if (!route || !agent.installed) return;
            if (runRef.current) {
              showToast("请先结束当前推演");
              return;
            }
            chooseChannel(route);
            navigate("cockpit");
          },
          onRefresh: () => { void loadAllData(); },
          onToast: showToast
        }) : null,

        activeTab === "ops" ? jsx(P6OrcaFleetPage, {
          ecoStatus: props.ecoStatus,
          analytics,
          sites,
          keys,
          groups,
          offers,
          agents,
          selectedChannel,
          fleetSources: fleetSources.current,
          modelOptions,
          workspacePath,
          gatewayRunning,
          gatewayPort,
          appVersion,
          pendingApprovalCount: approvalCtrl.pending.length,
          prefill: fleetPrefill,
          onConsumePrefill: () => setFleetPrefill(null),
          onOpenApprovals: () => approvalCtrl.openDrawer(),
          onEnterApprovalOp: approvalCtrl.enterActiveMode,
          onLeaveApprovalOp: approvalCtrl.leaveActiveMode,
          onRefreshAll: () => { void loadAllData(); },
          onToast: showToast,
          renderOpsTab: () => jsx(P6WorkbenchOpsPage, {
            ecoStatus: props.ecoStatus,
            gatewayRunning,
            gatewayPort,
            appVersion,
            onRefreshAll: () => { void loadAllData(); },
            onToast: showToast
          })
        }) : null
      ], {}, activeTab),

      el("footer", "p6-dock-wrap", [
        el("nav", "p6-dock", dockTabs.map(([id, label]) =>
          jsx("button", {
            type: "button",
            className: `p6-dock__tab ${activeTab === id ? "is-active" : ""}`,
            "aria-current": activeTab === id ? "page" : undefined,
            "data-tab-id": id,
            onClick: () => navigate(id),
            children: label
          }, id)
        ), { "aria-label": "主导航栏" }),
        streaming ? btn("急停中止", handleAbort, "p6-btn--danger") : null
      ]),

      channelAnchor ? jsx(P6ChannelPopover, {
        anchor: channelAnchor,
        selected: selectedChannel,
        data,
        channels,
        onChoose: chooseChannel,
        onClose: () => setChannelAnchor(null),
        onManageAgents: () => navigate("skills"),
        onAddKey: (siteId: string) => openModal("key", siteId),
        onAddSite: () => openModal("site"),
        onTreasury: () => navigate("treasury")
      }) : null,

      jsx(P6ApprovalDrawer, {
        open: approvalCtrl.drawerOpen,
        pending: approvalCtrl.pending,
        decidingIds: approvalCtrl.decidingIds,
        focusId: approvalCtrl.focusId,
        onClose: approvalCtrl.closeDrawer,
        onRefresh: () => { void approvalCtrl.refresh(); },
        onDecide: (id: string, decision: any, reason?: string) => {
          void approvalCtrl.decide(id, decision, reason);
        }
      }),

      jsx(P6QuickAddModal, {
        mode: modalMode,
        sites,
        groups,
        initialSiteId: modalSiteId,
        onClose: () => setModalMode(null),
        onDone: (msg: string) => {
          setModalMode(null);
          void loadAllData();
          showToast(msg);
        }
      }),

      jsx(P6HistoryDrawer, {
        open: historyOpen,
        conversations,
        activeConvId,
        channels,
        conversationChannels: conversationChannels.current,
        onClose: () => setHistoryOpen(false),
        onSelect: (cid: string) => { void handleSelectConv(cid); },
        onNew: () => { void handleNewTask(); },
        onDelete: async (cid: string) => {
          if (runRef.current?.conversationId === cid) {
            showToast("请先结束该会话的推演");
            return;
          }
          try {
            await p6Bridge()!.chat.deleteConversation(cid);
            conversationChannels.current.delete(cid);
            for (const messageKey of Array.from(messageSources.current.keys())) {
              if (messageKey.startsWith(`${cid}:`)) messageSources.current.delete(messageKey);
            }
            if (activeConvRef.current === cid) {
              messageSeq.current++;
              activeConvRef.current = "";
              setActiveConvId("");
              setMessages([]);
              setStreamError("");
              setCenterView("mirror");
            }
            void loadAllData();
          } catch (e) { showToast(p6StatusText(e)); }
        }
      })
    ], { "data-tab": activeTab, "data-motion": effectiveMotion, "data-visual-state": effectiveVisual });
  };
}
