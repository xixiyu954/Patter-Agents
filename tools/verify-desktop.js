"use strict";
// Isolated startup integration. Real SQLite, migration, preload, IPC and
// services. Electron window, OS profile, CLI discovery and network are fakes.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const Module = require("node:module");
const { EventEmitter } = require("node:events");
const root = path.join(__dirname, "..");

test("Packaged preview boots, exercises fleet UI and persists IPC chat in SQLite", { timeout: 30000 }, async t => {
	const temp = fs.mkdtempSync(path.join(os.tmpdir(), "patter-boot-"));
	const ready = Promise.withResolvers();
	const handlers = new Map();
	const paths = { temp, userData: temp, appData: temp };
	const app = Object.assign(new EventEmitter(), {
		setName() {}, getPath: key => paths[key] || temp, setPath: (key, dir) => { paths[key] = dir; },
		getAppPath: () => root, isPackaged: true, getVersion: () => require("../package.json").version,
		whenReady: async () => {}, isReady: () => true, quit() {}, exit: code => ready.reject(Error("exit " + code))
	});
	const ipcRenderer = new EventEmitter();
	let client, sender;
	class BrowserWindow extends EventEmitter {
		webContents = Object.assign(new EventEmitter(), {
			setWindowOpenHandler() {}, send: (channel, ...args) => ipcRenderer.emit(channel, {}, ...args)
		});
		isDestroyed() { return false; }
		isMinimized() { return false; }
		loadURL() { return Promise.resolve(); }
		loadFile(file) {
			sender = this.webContents;
			sender.mainFrame = { url: require("node:url").pathToFileURL(file).href };
			ready.resolve(file); return Promise.resolve(); }
		setTitleBarOverlay() {}
		setBackgroundColor() {}
		show() {}
		focus() {}
	}
	const electron = {
		app, BrowserWindow, ipcRenderer,
		dialog: { showErrorBox: (_, text) => ready.reject(Error(text)) },
		ipcMain: { handle(channel, fn) {
			assert.equal(handlers.has(channel), false, "duplicate IPC " + channel);
			handlers.set(channel, fn);
		} },
		contextBridge: { exposeInMainWorld: (_, api) => { client = api; } },
		safeStorage: { isEncryptionAvailable: () => false },
		globalShortcut: { register: () => false, unregister() {} },
		screen: { getPrimaryDisplay: () => ({ workAreaSize: { width: 1400, height: 880 } }) }
	};
	ipcRenderer.invoke = async (channel, ...args) => {
		assert.ok(handlers.has(channel), "missing IPC " + channel);
		return handlers.get(channel)({ sender, senderFrame: sender.mainFrame }, ...args);
	};
	const originalLoad = Module._load;
	const originalHome = os.homedir;
	const url = process.env.ELECTRON_RENDERER_URL;
	delete process.env.ELECTRON_RENDERER_URL;
	process.resourcesPath = path.join(root, "resources");
	process.argv.push("--smoke-test");
	os.homedir = () => temp;
	Module._load = function(name, ...args) {
		if (name === "electron") return electron;
		return originalLoad.call(this, name, ...args);
	};
	t.after(async () => {
		for (const fn of app.listeners("before-quit")) await fn({ preventDefault() {} });
		Module._load = originalLoad;
		os.homedir = originalHome;
		if (url !== undefined) process.env.ELECTRON_RENDERER_URL = url;
		delete process.resourcesPath;
		process.argv.pop();
		fs.rmSync(temp, { recursive: true, force: true });
	});
	t.mock.method(require("../out/main/services/agents/agentConnectorRegistry").AgentConnectorRegistry.prototype, "listAll", async () => []);
	t.mock.method(require("../out/main/services/agents/externalAgentManager").ExternalAgentManager.prototype, "list", async () => []);
	t.mock.method(require("../out/main/services/network/networkProxyService").NetworkProxyService.prototype, "fetch", async url => {
		if (url === "https://relay.test/v1/responses") {
			return Response.json({ error: { message: "Invalid tools parameter; do-not-echo" } }, { status: 400 });
		}
		assert.equal(url, "https://relay.test/v1/chat/completions");
		return new Response('data: {"choices":[{"delta":{"content":"答复"}}]}\n\ndata: [DONE]\n\n',
			{ headers: { "content-type": "text/event-stream" } });
	});
	require("../out/preload/index.js");
	const metadata = require("../package.json");
	metadata.patterPreview = true;
	t.after(() => { delete metadata.patterPreview; });
	require("../out/main/index.js");
	assert.equal(await ready.promise, path.join(root, "out/renderer-v55/index.html"));
	assert.notEqual(paths.userData, temp);
	assert.equal(paths.userData, paths.sessionData);
	const data = await client.bootstrap();
	const fleet = await client.ecosystem.fleetList();
	assert.equal(fleet.capability.available, true, fleet.capability.reason);
	await exerciseFleetUi(client, t, temp);
	assert.equal(data.gateway.running, false);
	assert.ok(data.skills.length > 0);
	assert.ok(data.vault.dbPath.startsWith(fs.realpathSync.native(paths.userData) + path.sep));
	assert.equal(data.apiKeys.length, 0);
	await client.settings.setTheme("paper");
	assert.equal((await client.bootstrap()).theme, "paper");
	const site = await client.sites.add({ name: "test", baseUrl: "https://relay.test", panelKind: "generic-openai" });
	const key = await client.keys.add({ siteId: site.id, apiKey: "fixture-only", groupId: null, label: "fixture" });
	const conv = await client.chat.createConversation({ title: "Integration" });
	const seen = [];
	const off = client.onStream(e => seen.push(e.kind));
	const result = await client.chat.sendMessage({
		conversationId: conv.id, content: "你好", mode: "direct", workerKind: "api", permissionMode: "ask",
		siteId: site.id, keyId: key.id, model: "chat"
	});
	off();
	assert.equal(result.assistantMessage.content, "答复");
	assert.deepEqual(seen, ["delta", "complete"]);
	assert.deepEqual((await client.chat.listMessages(conv.id)).map(m => m.content), ["你好", "答复"]);
	const report = await client.runs.start({
		conversationId: conv.id, mode: "execute", prompt: "Explain the request", routingStrategy: "manual",
		preferredSiteId: site.id, preferredModel: "gpt-6.3-astra"
	});
	assert.equal(report.run.status, "failed");
	assert.equal(report.run.errorCode, "UPSTREAM_HTTP_400");
	assert.equal(report.routingAttempts.length, 1);
	assert.equal(report.routingAttempts[0].status, "failed");
	const last = (await client.chat.listMessages(conv.id)).at(-1);
	assert.match(last.content, /HTTP 400.*tools/);
	assert.doesNotMatch(last.content, /do-not-echo|未配置|离线工作流/);
	assert.equal((await client.bootstrap()).conversations.find(c => c.id === conv.id).status, "idle");
});

async function exerciseFleetUi(client, t, temp) {
	const { JSDOM } = require("jsdom");
	const js = require(path.join(root, "node_modules/esbuild")).buildSync({
		entryPoints: [path.join(root,"out/renderer-v55/assets/index-v55.js")],
		bundle:true,format:"iife",write:false,logLevel:"error",define:{"import.meta.url":JSON.stringify("https://patter.test/assets/index-v55.js")}
	}).outputFiles[0].text;
	const w = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>',{runScripts:"outside-only",pretendToBeVisual:true,url:"https://patter.test/"}).window;
	t.after(()=>w.close());
	w.patter = client;
	w.structuredClone=structuredClone;
	w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder;
	w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}});
	w.IntersectionObserver=w.ResizeObserver=class{observe(){} unobserve(){} disconnect(){}};
	w.HTMLElement.prototype.scrollIntoView=function(){};
	w.HTMLElement.prototype.scrollTo=function(){};
	w.HTMLCanvasElement.prototype.getContext=()=>null;
	w.CSS = {supports:()=>false,escape:s=>s};
	w.fetch=async()=>new Response("");
	// Launch and list responses for this UI scenario are fixtures. No worktrees or model calls.
	w.eval(js);
	await new Promise(resolve=>setTimeout(resolve,1200));

	assert.ok(w.document.querySelectorAll("button").length>4);

	const tick = (ms=180)=>new Promise(r=>setTimeout(r,ms));
	const findButton = name=>[...w.document.querySelectorAll("button")].find(b=>b.textContent.includes(name));

	const fleetButton = findButton("灵枢舰队") || findButton("舰队");
	if(fleetButton){fleetButton.click();await tick(500)}

	w.document.querySelector('[data-testid="p6-open-fleet-launcher"]').click();await tick();
	for (const [preset,n] of [["故障排查",2],["调研成稿",2],["研发交付",4]]) {
		findButton(preset).click();await tick();
		assert.equal(w.document.querySelectorAll('.p6-dependency[aria-pressed="true"]').length,n);
	}
	const check=w.document.querySelector('.p6-handoff-option input');
	assert.equal(check.checked,false);
	assert.ok(w.document.body.textContent.includes("design → build + tests → review"));
	check.click();await tick();
	assert.equal(check.checked,true);

	const fill = async (prefix,value)=>{
		const el=[...w.document.querySelectorAll('input,textarea')].find(el=>el.placeholder?.startsWith(prefix));
		Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set.call(el,value);
		el.dispatchEvent(new w.Event("input",{bubbles:true})); await tick(45);
	};
	await fill("选择 Git 仓库",temp);await fill("例：完成用户","开发排期");
	const launch=client.ecosystem.fleetLaunch, list=client.ecosystem.fleetList;
	let payload, fake;
	client.ecosystem.fleetLaunch=async p=>{
		payload=p;
		fake={fleetId:"fixture-id",createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),goal:p.goal,repoRoot:p.repoRoot,status:"failed",canRetry:true,shareResults:p.shareResults,workers:p.tasks.map((t,i)=>({...t,taskId:t.id,workerId:t.id,summary:"testsummary",status:i===3?"failed":"awaiting_review",logs:[],annotations:[],changedFiles:["index.ts"],diffText:"PRIVATE-DIFF",worktreePath:"",reviewStatus:"pending"}))};
		return {accepted:true,fleetId:fake.fleetId,session:fake};
	};
	client.ecosystem.fleetList=async ()=>({...await list(),sessions:fake?[fake]:[]});
	const first=w.document.querySelector(".p6-dependency");
	first.click();await tick();findButton("起航舰队").click();await tick();
	assert.ok(!payload && w.document.body.textContent.includes("循环依赖"));
	first.click();await tick();findButton("起航舰队").click();await tick(420);
	assert.equal(payload.shareResults,true);assert.equal(payload.tasks[3].dependsOn.join(","),"build,tests");
	assert.ok(findButton("重试未成功项"));
	findButton("交付报告").click();await tick();
	const fleetReport=w.document.querySelector(".p6-fleet-report");
	assert.ok(fleetReport.textContent.includes("1 个重叠"));assert.ok(!fleetReport.textContent.includes("PRIVATE-DIFF"));

	client.ecosystem.fleetLaunch=launch;client.ecosystem.fleetList=list;
	w.close();
}
