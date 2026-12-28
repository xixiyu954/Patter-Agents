'use strict'
module.exports=hook=>{
 const kit='const { div, el, btn, title, badges, P6ChannelButton, P6ChannelPopover } = createP6ChannelKit(host);'
 hook(kit,kit+'\n        const {Channels,History}=PatterHome.createSurfaces(host.React,PatterHome.BridgeIcon(host.React));')
 hook('channelAnchor ? jsx(P6ChannelPopover, {',`channelAnchor ? jsx(Channels,{
                bridgeNight:studioNight,findAgent:p6AgentByKind,localRoute:p6LocalChannel,
                codexRoute:p6CodexRelay,source:p6SourceText,`)
 hook('historyOpen ? jsx(P6HistoryDrawer, {',`historyOpen ? jsx(History,{
                bridgeNight:studioNight,effort:p6EffortLabel,budget:p6BudgetLabel,time:p621HistoryTime,`)
 for(const needle of ['activeTab === "kanban" ? jsx(P6KanbanPage, {','activeTab === "skills" ? jsx(P6SkillsAgentsPage, {',
 'const renderTreasury = () => jsx(P6TreasuryPage, {','jsx(P6QuickAddModal, {']){
  hook(needle,needle+'\n                bridgeNight:studioNight,')
 }
}
