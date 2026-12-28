'use strict'
// Only build the selected pane. The native shell continues to own all IPC,
// approvals, conversation state and window shortcuts across route changes.
module.exports=hook=>{
 // Keep the complete cause by the composer. A long response must not turn
 // the short-lived status message into an overlay covering the workspace.
 hook('const msg = p6StatusText(e);\n                setStreamError(msg);',
      'const msg = PatterHome.bridgeRequestError(e);\n                setStreamError(msg);')
 hook('showToast(`派发失败：${msg}`);',
      'showToast(msg.length>80||/[\\r\\n]/.test(msg)?"发送失败，请在会话中查看详情。":"发送失败："+msg);')
 // An explicitly opened empty drawer should stay open. Only collapse when
 // the last formerly pending approval clears. Do not suppress new requests.
 const pending='const [drawerOpen, setDrawerOpen] = React.useState(false);'
 hook(pending,pending+'\n        const hadPending = React.useRef(false);')
 hook('setPending(rows);','if(hadPending.current && !rows.length)setDrawerOpen(false);\n                    hadPending.current=rows.length>0;\n                    setPending(rows);')
 const navigate='const navigate = (tab, settings = false) => {'
 hook(navigate,'const navigate = (tab, settings = false, group = "general") => {\n            if(tab==="ops"&&settings)setBridgeGroup(group);')
 const settings='const renderSettings = () => jsx(P6WorkbenchOpsPage, {'
 hook(settings,settings+`
            bridgeNight:studioNight,bridgeTheme:studioTheme,
            bridgeReduced,bridgeMotion,bridgeGroup,bridgeFleet:()=>navigate("ops"),`)
}
