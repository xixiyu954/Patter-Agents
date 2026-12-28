'use strict'
// Reuse the pinned app's React, IPC and business controllers, with a single
// application root. Refuse to build against ambiguous or moved boundaries.
const assert=require('node:assert/strict')
const esbuild=require('esbuild')
function point(source,marker){
 const offset=source.indexOf(marker)
 assert.ok(offset>=0 && source.lastIndexOf(marker)===offset,'Missing or ambiguous shell boundary '+marker)
 return offset
}
function span(source,from,to,insert=''){
 const lo=point(source,from),hi=point(source,to)
 assert.ok(hi>lo,'Reversed shell boundaries '+from+' / '+to)
 return source.slice(0,lo)+insert+source.slice(hi)
}
function single(source,needle,replacement=''){
 const i=point(source,needle)
 return source.slice(0,i)+replacement+source.slice(i+needle.length)
}
function entry(source){
 const start=point(source,'import { n as __toESM, t as __commonJSMin }')
 const end=point(source,'var import_react$1 = /* @__PURE__ */ __toESM(require_react(), 1)')
 const runtime=source.slice(start,end)
 for(const name of ['require_react','require_jsx_runtime','require_client','require_react_dom'])point(runtime,'var '+name+' =')
 return [
  'import { createStudioRoot, bindP621Portal } from "./extension-v55.js";',runtime,
  'const React=require_react(), {jsx,jsxs}=require_jsx_runtime();',
  'bindP621Portal(()=>require_react_dom().createPortal);',
  'const Workspace=createStudioRoot({React, jsx, jsxs, Fragment:React.Fragment});',
  'require_client().createRoot(document.getElementById("root")).render(jsx(React.StrictMode,{children:jsx(Workspace,{})}));'
 ].join('\n')
}

// Transplanted into the renderer without capturing Node APIs. Status is
// informational and may never block the workspace or control its appearance.
function createStudioRoot(host){
 const {React,jsx}=host
 const StudioWorkspace=createStudioWorkspace(host)
 return function Root(){
  const [status,setStatus]=React.useState(null)
  React.useEffect(()=>{
   const ecosystem=window.patter?.ecosystem
   if(!ecosystem)return
   let disposed=false,inFlight=false,dirty=false
   const sync=async()=>{
    if(disposed)return
    if(document.hidden||inFlight){dirty=true;return}
    inFlight=true
    dirty=false
    try{
     const next=await ecosystem.status()
     if(!disposed)setStatus(next)
    }catch{if(!disposed)setStatus(null)}
    finally{inFlight=false;if(dirty&&!disposed&&!document.hidden)void sync()}
   }
   const resume=()=>{if(!document.hidden)void sync()}
   document.addEventListener('visibilitychange',resume)
   const off=ecosystem.onState?.(sync)
   void sync()
   return ()=>{disposed=true;document.removeEventListener('visibilitychange',resume);off?.()}
  },[])
  return jsx(StudioWorkspace,{ecoStatus:status})
 }
}

function renderer(source){
 const cut=(a,b,replacement)=>{source=span(source,a,b,replacement)}
 const change=(a,b)=>{source=single(source,a,b)}
 // The old host rendered two more applications and subscribed both to
 // shortcuts and status polling even with their entire DOM hidden.
 source=source.slice(0,point(source,'const sz67Colors = {'))+'\n'+createStudioRoot.toString()+
  '\nexport {createStudioRoot, bindP621Portal};\n'
 cut('function P6ChannelButton(props) {','var PatterHome = (() => {',
  'return {el,div,btn,input,area,pick,title,badges};\n}\n')
 change('const { div, el, btn, title, badges, P6ChannelButton, P6ChannelPopover } = createP6ChannelKit(host);','const {div,el}=createP6ChannelKit(host);')
 change('const { P6WaterTank, P6MiniMoonGate, P6MoonGateStage } = createP6Visuals(host);')
 cut('const { P6AmbientLayer, useP6AmbientPause, useP6CardCaustic, P6ConduitCanvas } = createP6Motion(host);',
     'const [activeTab, setActiveTab] = React.useState("cockpit");','return function StudioController(props) {\n        ')
 change('function createP6SuzhouCockpit(host) {','function createStudioWorkspace(host) {')
 change('const [guideOpen, setGuideOpen] = React.useState(false);')
 cut('// Blueprint defaults: BP1 night auto','const [selection, setSelection] = React.useState(null);')
 change('const [visualPreview, setVisualPreview] = React.useState(null);')
 change('const [phaseIndex, setPhaseIndex] = React.useState(-1);')
 change('const readerEndRef = React.useRef(null);')
 cut('// 6.2.1 integration: assembly plan for selected model + decompose switch.', 'const approvalCtrl = useP6ApprovalController(showToast);')
 cut('const closeGuide = () => {','const chooseChannel = (channel) => {')
 change('setGuideOpen(p621ShouldGuide(boot));')
 cut('React.useEffect(() => {\n            if (centerView === "conversation" && readerEndRef.current) {','const handleSend = async () => {')
 change('setNoMatchError(routeError);','setStreamError("当前通道没有匹配的模型，草稿已保留。请切换通道后重试。");')
 source=source.replaceAll('setAssemblyPlan(null);','').replaceAll('setVisualPreview(null);','')
  .replace(/setPhaseIndex\([^;\n]*\);/g,'')
 cut('const handleEnhance = () => runAction(async () => {','const selectedState = p621ChannelState(selectedChannel);',
  'const effectiveVisual=streaming?"thinking":realVisual;\n        ')
 cut('const waterState = p621WaterState(waterPct);','const activeConv = conversations.find((c) => c.id === activeConvId);')
 cut('const channelDetail = ` · ${selectedModel}', 'const renderTreasury = () => jsx(P6TreasuryPage, {')
 cut('const renderStatusBar = () => div("p6-header__telemetry pt-statusbar", [','const secondary={kanban:"board"')
 cut('const dockTabs = [','return div(`p6-shell ')
 cut('div("p6-titlebar-drag", el("span", "",','toast ? div("p6-cockpit-toast",',
  'studioPanel,jsx(Bridge.Ocean,{}),\n            ')
 cut('el("main", "p6-main p6-view-enter", [','activeTab === "kanban" ? jsx(P6KanbanPage, {',
  'studioSurface?null:wrapPage(el("main","br-work",[\n                ')
 cut('], { "data-route": readyRoute },','channelAnchor ? jsx(Channels,{',
  '], {"data-route":readyRoute},bridgeRoute)),\n            ')
 cut('"data-motion": effectiveMotion,\n            "data-visual-state": effectiveVisual,','style: { "--pt-dock-w":',
  '"data-motion":bridgeReduced?"static":"light","data-visual-state":effectiveVisual,"data-state":readyRoute,\n            ')
 change('style: { "--pt-dock-w": `${props.dock.widthPx}px` }')
 // Remove cross-page exports too, so their factories cannot re-register.
 cut('function P6HistoryDrawer(props) {','const ptMdFence = ', 'return {P6KanbanPage,P6SkillsAgentsPage,P6WorkbenchOpsPage};\n}\n')
 change('P6WorkbenchOpsPage, P6HistoryDrawer } = createP6SecondaryViews(host);','P6WorkbenchOpsPage } = createP6SecondaryViews(host);')
 change('const { P6RollingNumber } = createP6Motion(host);')
 cut('const title = props.mode === "site"','function P6TreasuryPage(props) {','}\n    ')
 cut('return jsxs("div", {\n            className: "p6-page pt-quota-page",','return { P6QuickAddModal, P6QuotaCard, P6TreasuryPage };','}\n    ')
 cut('function P6ApprovalPill(props) {','function P6ApprovalDrawer(props) {')
 cut('return jsx("div", {\n            className: "p6-approval-overlay",','return { useP6ApprovalController, P6ApprovalPill, P6ApprovalDrawer };','}\n    ')
 source=source.replaceAll('useP6ApprovalController, P6ApprovalPill, P6ApprovalDrawer','useP6ApprovalController, P6ApprovalDrawer')
 cut('return jsx("div", {\n            className: "p6-modal-backdrop",\n            onMouseDown: e =>','function P6OrcaFleetPage(props) {','}\n    ')
 cut('const renderTaskCard = (task, columnId) => {','const Catalog = PatterHome.createCatalog(','}\n    ')
 cut('installHubItem\n        });\n        \n        return jsxs("div", {','function P6WorkbenchOpsPage(props) {','installHubItem\n        });\n    }\n    ')
 cut('emergencyStop,resetEmergencyStop,triggerWorkflow\n        });\n        return jsxs("div", {','return {P6KanbanPage,P6SkillsAgentsPage,P6WorkbenchOpsPage};','emergencyStop,resetEmergencyStop,triggerWorkflow\n        });\n    }\n    ')
 cut('const [lotSiteId, setLotSiteId] = React.useState("");','const ready = (typeof document !== "undefined" && document.fonts && document.fonts.ready)',
  'React.useEffect(()=>{let cancelled=false;\n            ')
 change('return { P6QuickAddModal, P6QuotaCard, P6TreasuryPage };','return { P6QuickAddModal, P6TreasuryPage };')
 cut('// --- settings section: archive (BP4)', '// ---- renderer-extension/cockpit/p621/2-assemblyChip.ts')
 cut('registerCockpitSlot("home.veins.node", {','const pt621AgentEventLabels = {')
 const result=esbuild.transformSync(source,{target:'chrome130',format:'esm',treeShaking:true,minifySyntax:true,legalComments:'inline'})
 assert.doesNotMatch(result.code,/pt-nav-classic|p6-dock-wrap|P621Sky|P621Rain|classicMode|P6ConduitCanvas|__patterAccept|setPhaseIndex|ui_memory_nebula/)
 return result.code
}

module.exports={entry,renderer,span}
